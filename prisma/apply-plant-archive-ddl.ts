// One-off applier for Facilities → Plants (plant archive). Additive and
// idempotent: two nullable columns on "Plant", nothing else is touched.
//
//   "archivedAt"   — set when a plant is archived; NULL = active
//   "archivedById" — who archived it
//
// Run this BEFORE deploying the frontend or backend that knows these columns:
// both the Prisma client and SQLAlchemy name every Plant column in their
// SELECTs, so a deploy without the columns would fail every plant query.
//
//   npx tsx prisma/apply-plant-archive-ddl.ts        (npm run db:apply-plant-archive)
//
// Applied through the Prisma client's connection like the other apply-*.ts
// scripts (`prisma db push` would drop hand-DDL tables). The fields are also in
// schema.prisma so a later push keeps them.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const STATEMENTS: string[] = [
  `ALTER TABLE "Plant" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3)`,
  `ALTER TABLE "Plant" ADD COLUMN IF NOT EXISTS "archivedById" TEXT`,
];

async function main() {
  for (const sql of STATEMENTS) {
    await prisma.$executeRawUnsafe(sql);
    console.log("ok:", sql);
  }
  const cols = await prisma.$queryRawUnsafe<{ column_name: string; data_type: string }[]>(
    `SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = 'Plant' AND column_name IN ('archivedAt', 'archivedById') ORDER BY 1`
  );
  console.log("Plant columns now:", cols.map((c) => `${c.column_name} ${c.data_type}`).join(", "));
  if (cols.length !== 2) throw new Error("expected both archive columns on Plant");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
