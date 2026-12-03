// One-off applier for plant permit formats — the JSL Hisar "Common Work Permit"
// (IS 17893:2023). Two things, both additive and idempotent:
//
//   1. Table "PermitFormRecord": one row per permit raised on a plant format,
//      holding what only the client's form has (work types ticked, the 13
//      front checks, LOTO table, persons with Ht fit, back-side Done/NA answers,
//      paper signatures, closure ticks). Nothing existing is altered.
//
//   2. WorkflowDefinition PTW / recordType "JSL_CWP": the paper's own chain,
//        Raised by Permit Receiver → Issuer Approval → Area In-charge Approval
//        → Receiver Accepts Permit → Area In-charge Closure
//      (the receiver declares work completed and the issuer records the
//      handback between acceptance and closure, as for every permit).
//      Created only when absent. An existing definition is never rewritten:
//      live instances point at its step ids. Differences are reported instead.
//
// Until BOTH exist the backend refuses to raise JSL permits (503 with a
// pointer here) and every other plant is unaffected: the backend never maps
// PermitFormRecord on Permit and reads it inside a SAVEPOINT, so a missing
// table cannot 500 a Permit query.
//
//   npx tsx prisma/apply-ptw-format-ddl.ts        (npm run db:apply-ptw-format)
//
// Applied through the Prisma client's connection, like the other apply-*.ts
// scripts (`prisma db push` would drop hand-DDL tables). The model is also in
// schema.prisma so a later push keeps the table.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS "PermitFormRecord" (
     "id" TEXT PRIMARY KEY,
     "permitId" TEXT NOT NULL,
     "formatCode" TEXT NOT NULL,
     "formatVersion" INTEGER NOT NULL,
     "source" TEXT NOT NULL DEFAULT 'DIGITAL',
     "paperSerialNo" TEXT,
     "unit" TEXT,
     "areaInchargeId" TEXT,
     "data" JSONB NOT NULL DEFAULT '{}'::jsonb,
     "scanMeta" JSONB,
     "createdById" TEXT NOT NULL,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
   )`,
  // One format record per permit.
  `CREATE UNIQUE INDEX IF NOT EXISTS "PermitFormRecord_permitId_key" ON "PermitFormRecord" ("permitId")`,
  `CREATE INDEX IF NOT EXISTS "PermitFormRecord_formatCode_idx" ON "PermitFormRecord" ("formatCode")`,
  // The workflow routes the Area In-charge steps on this column.
  `CREATE INDEX IF NOT EXISTS "PermitFormRecord_areaInchargeId_idx" ON "PermitFormRecord" ("areaInchargeId")`,
  `DO $$ BEGIN
     ALTER TABLE "PermitFormRecord" ADD CONSTRAINT "PermitFormRecord_permitId_fkey"
       FOREIGN KEY ("permitId") REFERENCES "Permit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
   EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN
     ALTER TABLE "PermitFormRecord" ADD CONSTRAINT "PermitFormRecord_areaInchargeId_fkey"
       FOREIGN KEY ("areaInchargeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
   EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN
     ALTER TABLE "PermitFormRecord" ADD CONSTRAINT "PermitFormRecord_createdById_fkey"
       FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
   EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
];

// Step names are read by code: "Receiver Accepts Permit" is the engine's
// PTW_ACCEPT_STEP (the receiver's signed acceptance at site), and the backend's
// ptw_formats/service.py positions digitised paper permits on "Area In-charge
// Approval" / "Area In-charge Closure". Do not rename.
const JSL_STEPS = [
  { sequence: 1, stepType: "MAKER", name: "Raised by Permit Receiver" },
  {
    sequence: 2, stepType: "CHECKER", name: "Issuer Approval", approverField: "ISSUER", slaHours: 2,
    escalationRole: "HSE_MANAGER",
    notes: "Read the whole permit, front and back. Approving signs the declaration as Permit Issuer.",
  },
  {
    sequence: 3, stepType: "CHECKER", name: "Area In-charge Approval", approverField: "areaInchargeId", slaHours: 2,
    escalationRole: "HSE_MANAGER",
    notes: "Approving signs the declaration as Area In-charge. The receiver then accepts at site and the work may start.",
  },
  {
    sequence: 4, stepType: "ASSIGNEE_TASK", name: "Receiver Accepts Permit", approverField: "RECEIVER", slaHours: 4,
    escalationRole: "HSE_MANAGER",
  },
  {
    sequence: 5, stepType: "CLOSURE", name: "Area In-charge Closure", approverField: "areaInchargeId",
    escalationRole: "HSE_MANAGER",
    notes: "After the receiver's closure ticks and the issuer's handback: close the permit as Area In-charge.",
  },
];

async function applyTable() {
  for (const sql of STATEMENTS) {
    const label = sql.replace(/\s+/g, " ").slice(0, 78);
    try {
      await prisma.$executeRawUnsafe(sql);
      console.log(`  ok   ${label}…`);
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (/already exists|duplicate/i.test(msg)) {
        console.log(`  skip ${label}… (already present)`);
        continue;
      }
      throw e;
    }
  }
  const rows = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'PermitFormRecord'`
  );
  if (!rows.length) throw new Error("PermitFormRecord is missing after apply.");
  const idx = await prisma.$queryRawUnsafe<{ indexname: string }[]>(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'PermitFormRecord_permitId_key'`
  );
  if (!idx.length) throw new Error("Unique index PermitFormRecord_permitId_key is missing: one permit could get two form records.");
}

async function applyWorkflow() {
  const existing = await prisma.workflowDefinition.findMany({
    where: { module: "PTW", recordType: "JSL_CWP" },
    include: { steps: { orderBy: { sequence: "asc" } } },
  });
  if (existing.length) {
    const def = existing.find((d) => d.isActive) ?? existing[0];
    const have = def.steps.map((s) => `${s.sequence}:${s.stepType}:${s.name}:${s.approverField ?? ""}`);
    const want = JSL_STEPS.map((s) => `${s.sequence}:${s.stepType}:${s.name}:${(s as any).approverField ?? ""}`);
    const same = have.length === want.length && have.every((h, i) => h === want[i]);
    console.log(`  skip WorkflowDefinition PTW/JSL_CWP (already present, ${def.isActive ? "active" : "INACTIVE"})`);
    if (!same) {
      console.warn("  ⚠  Its steps differ from this script's. Not changed (live instances use its step ids):");
      console.warn(`     have: ${have.join(" | ")}`);
      console.warn(`     want: ${want.join(" | ")}`);
    }
    if (!def.isActive) console.warn("  ⚠  It is inactive: the backend will refuse JSL permits until it is activated.");
    return;
  }
  const def = await prisma.workflowDefinition.create({
    data: {
      module: "PTW",
      recordType: "JSL_CWP",
      name: "PTW — JSL Common Work Permit",
      description:
        "JSL Hisar Common Work Permit (IS 17893:2023): Receiver raises and signs → Issuer → Area In-charge → " +
        "Receiver accepts at site → Receiver declares completion, Issuer hands back → Area In-charge closes.",
      isActive: true,
      steps: { create: JSL_STEPS },
    },
  });
  console.log(`  ok   WorkflowDefinition PTW/JSL_CWP created (${def.id}, ${JSL_STEPS.length} steps)`);
}

async function main() {
  await applyTable();
  await applyWorkflow();
  console.log("\n✅  JSL Common Work Permit ready: PermitFormRecord + workflow PTW/JSL_CWP.");
  console.log("    No existing table was altered. Next: npx prisma generate.");
  console.log("    Plants using it: JSL-HSR (backend FORMAT_BY_PLANT_CODE; env PTW_FORMAT_BY_PLANT overrides).");
}

main()
  .catch((e) => {
    console.error("❌  Apply failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
