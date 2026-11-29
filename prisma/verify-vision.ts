// Read-only verification of the SafeOps Vision rollout (docs/vision/ARCHITECTURE.md).
//   npx tsx prisma/verify-vision.ts      (npm run verify:vision — alias vision:verify)
//
// SELECTs only, and every query runs inside ONE transaction opened with
// `SET TRANSACTION READ ONLY`, so even a mistaken write would be refused by
// Postgres itself. Exit code 1 when any check fails.
//
// Checks:
//   1. the 21 Vision tables and the 4 columns added to existing tables exist
//   2. the rule catalogue has its 14 rule definitions
//   3. the 9 VISION* permissions exist and each is held by ≥ 1 active role
//   4. somebody holds VISION.REVIEW and VISION_PRIVACY.ADMIN
//   5. the privacy invariants live in the DATABASE: the blurApplied CHECK on
//      VisionEvidence and the two append-only triggers
//   6. row counts per Vision table (informational)
//   7. a plant with Vision disabled has 0 candidates and 0 detection events

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const TABLES = [
  "VisionSettings", "VisionPlantSettings", "VisionGateway", "VisionGatewayHeartbeat", "VisionGatewayCommand",
  "VisionCamera", "VisionCameraStatusLog", "VisionCameraCoverage", "VisionZone", "VisionRuleDef",
  "VisionRuleBinding", "VisionConfigVersion", "VisionDetectionEvent", "VisionCandidate", "VisionCandidateEvent",
  "VisionEvidence", "VisionReview", "VisionRulePerformance", "VisionPatrolSchedule", "VisionPatrolRun",
  "VisionClipAccessLog",
];
const COLUMNS: [string, string][] = [
  ["Observation", "sourceChannel"], ["Observation", "visionCandidateId"],
  ["ScorecardPeriod", "cameraPpeCompliancePct"], ["ScorecardPeriod", "visionReviewMedianHours"],
];
const RULE_CODES = [
  "PPE_HELMET_MISSING", "PPE_VEST_MISSING", "ZONE_INTRUSION", "VEHICLE_PERSON_PROXIMITY", "PEDESTRIAN_OFF_WALKWAY",
  "EXIT_BLOCKED", "PERSON_DOWN", "SMOKE_FIRE", "HOT_WORK_NO_PERMIT", "WORK_AT_HEIGHT_NO_HARNESS",
  "PHONE_NEAR_MACHINERY", "GUARD_ZONE_ENTRY_NO_LOTO", "NVR_NATIVE_EVENT", "PATROL_VLM",
];
const PERMISSIONS = [
  "VISION.READ", "VISION.REVIEW", "VISION.CONFIGURE", "VISION_GATEWAY.ADMIN", "VISION_CLIP.VIEW",
  "VISION_CLIP.DOWNLOAD", "VISION_PERFORMANCE.ADMIN", "VISION_PRIVACY.ADMIN", "VISION_PATROL.MANAGE",
];
const CRITICAL = ["VISION.REVIEW", "VISION_PRIVACY.ADMIN"];
const TRIGGERS = ["VisionClipAccessLog_append_only", "VisionReview_append_only"];

let failures = 0;
const ok = (msg: string) => console.log(`  ✓ ${msg}`);
const bad = (msg: string) => {
  failures += 1;
  console.log(`  ✗ ${msg}`);
};

type Q = <T = any>(sql: string, ...params: unknown[]) => Promise<T[]>;

async function verify(q: Q) {
  console.log("── 1. schema ──────────────────────────────────────────────");
  const have = new Set(
    (await q<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      TABLES,
    )).map((r) => r.table_name),
  );
  const missingTables = TABLES.filter((t) => !have.has(t));
  if (missingTables.length) bad(`${TABLES.length - missingTables.length}/${TABLES.length} tables — missing: ${missingTables.join(", ")}`);
  else ok(`${TABLES.length}/${TABLES.length} Vision tables present`);
  for (const [t, c] of COLUMNS) {
    const r = await q(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
      t, c,
    );
    if (r.length) ok(`${t}."${c}" present`);
    else bad(`${t}."${c}" MISSING`);
  }

  console.log("\n── 2. rule catalogue ──────────────────────────────────────");
  if (have.has("VisionRuleDef")) {
    const rules = (await q<{ code: string }>(`SELECT "code" FROM "VisionRuleDef"`)).map((r) => r.code);
    const missing = RULE_CODES.filter((c) => !rules.includes(c));
    const extra = rules.filter((c) => !RULE_CODES.includes(c));
    if (rules.length === 14 && !missing.length) ok(`14 rule definitions`);
    else bad(`${rules.length} rule definitions (expected 14)${missing.length ? `; missing ${missing.join(", ")}` : ""}${extra.length ? `; unexpected ${extra.join(", ")}` : ""}`);
  } else bad("VisionRuleDef missing — rule catalogue not checked");

  console.log("\n── 3-4. permissions ───────────────────────────────────────");
  const perms = await q<{ code: string; roles: number; users: number }>(
    `SELECT p."code",
            count(DISTINCT rp."roleId") FILTER (WHERE r."isActive")::int AS roles,
            count(DISTINCT ur."userId") FILTER (WHERE r."isActive" AND (ur."validTo" IS NULL OR ur."validTo" > now()))::int AS users
       FROM "Permission" p
       LEFT JOIN "RolePermission" rp ON rp."permissionId" = p."id"
       LEFT JOIN "Role" r ON r."id" = rp."roleId"
       LEFT JOIN "UserRole" ur ON ur."roleId" = r."id"
      WHERE p."code" = ANY($1::text[])
      GROUP BY p."code"`,
    PERMISSIONS,
  );
  const byCode = new Map(perms.map((p) => [p.code, p]));
  for (const code of PERMISSIONS) {
    const p = byCode.get(code);
    if (!p) bad(`${code.padEnd(26)} MISSING — run prisma/apply-vision-permissions.ts`);
    else if (p.roles < 1) bad(`${code.padEnd(26)} exists but no active role holds it`);
    else ok(`${code.padEnd(26)} ${p.roles} role(s), ${p.users} user(s)`);
  }
  for (const code of CRITICAL) {
    const p = byCode.get(code);
    if (!p || p.roles < 1) bad(`nobody holds ${code}`);
    else if (p.users < 1) console.log(`  ⚠ ${code} is granted to ${p.roles} role(s) but no user has those roles yet`);
    else ok(`${code} has holders`);
  }

  console.log("\n── 5. privacy invariants in the database ──────────────────");
  if (have.has("VisionEvidence")) {
    const checks = await q<{ conname: string; def: string }>(
      `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = '"VisionEvidence"'::regclass AND contype = 'c'`,
    );
    const blur = checks.find((c) => /"?blurApplied"?\s*=\s*true/i.test(c.def));
    if (blur) ok(`VisionEvidence CHECK ${blur.def}`);
    else bad("VisionEvidence has no CHECK (\"blurApplied\" = true)");
  } else bad("VisionEvidence missing — blur CHECK not checked");
  const trig = (await q<{ tgname: string; rel: string }>(
    `SELECT t.tgname, c.relname AS rel FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE NOT t.tgisinternal AND t.tgname = ANY($1::text[])`,
    TRIGGERS,
  ));
  for (const name of TRIGGERS) {
    const t = trig.find((x) => x.tgname === name);
    if (t) ok(`append-only trigger ${name} on ${t.rel}`);
    else bad(`append-only trigger ${name} MISSING`);
  }

  console.log("\n── 6. row counts ──────────────────────────────────────────");
  for (const t of TABLES) {
    if (!have.has(t)) continue;
    const [{ n }] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM "${t}"`);
    console.log(`    ${t.padEnd(24)} ${n}`);
  }

  console.log("\n── 7. plants with Vision disabled hold no Vision findings ─");
  if (have.has("VisionCandidate") && have.has("VisionDetectionEvent") && have.has("VisionPlantSettings")) {
    const enabled = await q<{ plantId: string; code: string }>(
      `SELECT s."plantId", p."code" FROM "VisionPlantSettings" s JOIN "Plant" p ON p."id" = s."plantId" WHERE s."enabled"`,
    );
    console.log(`    plants enabled: ${enabled.length ? enabled.map((e) => e.code).join(", ") : "none"}`);
    for (const t of ["VisionCandidate", "VisionDetectionEvent"]) {
      const rows = await q<{ code: string | null; n: number }>(
        `SELECT p."code", count(*)::int AS n FROM "${t}" x LEFT JOIN "Plant" p ON p."id" = x."plantId"
          WHERE NOT EXISTS (SELECT 1 FROM "VisionPlantSettings" s WHERE s."plantId" = x."plantId" AND s."enabled")
          GROUP BY p."code" ORDER BY 2 DESC`,
      );
      const total = rows.reduce((a, r) => a + r.n, 0);
      if (total === 0) ok(`${t}: 0 rows for disabled plants`);
      else bad(`${t}: ${total} row(s) for disabled plants (${rows.map((r) => `${r.code ?? "?"}=${r.n}`).join(", ")})`);
    }
  } else bad("Vision tables missing — disabled-plant check not run");
}

async function main() {
  console.log("SafeOps Vision — read-only verification\n");
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const [{ ro }] = (await tx.$queryRawUnsafe(`SELECT current_setting('transaction_read_only') AS ro`)) as { ro: string }[];
      if (ro !== "on") throw new Error(`transaction is not read-only (transaction_read_only=${ro}); stopping`);
      const q: Q = (sql, ...params) => tx.$queryRawUnsafe(sql, ...params) as any;
      await verify(q);
    },
    { timeout: 120_000, maxWait: 20_000 },
  );
  console.log(failures ? `\n❌ ${failures} check(s) failed.` : "\n✅ SafeOps Vision verification passed.");
  if (failures) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("verification failed:", e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
