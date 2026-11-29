// Targeted, idempotent grant of the SafeOps Vision permissions (docs/vision/ARCHITECTURE.md §6).
//
// Surgical upsert (NOT seed-rbac.ts, which is destructive): touches only the nine
// VISION* permission rows below and their role grants. Safe against prod.
//   npx tsx prisma/apply-vision-permissions.ts      (npm run db:apply-vision-permissions — alias vision:permissions)
//
// Two-segment MODULE.ACTION codes (no three-segment code exists on the platform);
// every row is stored with module "VISION" so the nine group together.
//
//   VISION.READ                see Vision screens and data (plant-scoped lists)
//   VISION.REVIEW              accept / reject / merge camera candidates — the
//                              human gate between a detection and an observation
//   VISION.CONFIGURE           cameras, zones, rule bindings, config publish, settings
//   VISION_GATEWAY.ADMIN       register / revoke / rotate edge gateways (device credentials)
//   VISION_CLIP.VIEW           open blurred keyframes and clips (every URL is logged)
//   VISION_CLIP.DOWNLOAD       download clips — ALSO needs VisionSettings.clipDownloadAllowed
//   VISION_PERFORMANCE.ADMIN   auto-promote enable / suspend / resume (audited)
//   VISION_PRIVACY.ADMIN       privacy & retention settings, clip access log, dataset export
//   VISION_PATROL.MANAGE       virtual safety walk schedules and run-now
//
// Roles that do not exist in this deployment are skipped and reported, never created.
// The script prints the role × permission matrix and THROWS if nobody holds
// VISION.REVIEW (candidates could never be reviewed) or VISION_PRIVACY.ADMIN
// (nobody could ever change retention or read the access log).
// The backend caches permissions for up to 5 minutes per process.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

type Grant = { roleCode: string; scope: "ALL_PLANTS" | "OWN_PLANT" };
const all = (...codes: string[]): Grant[] => codes.map((roleCode) => ({ roleCode, scope: "ALL_PLANTS" }));
const own = (...codes: string[]): Grant[] => codes.map((roleCode) => ({ roleCode, scope: "OWN_PLANT" }));

const READERS: Grant[] = [
  ...all("SYSTEM_ADMIN", "ADMIN", "CORPORATE_HSE", "HSE_MANAGER"),
  ...own("PLANT_HEAD", "PLANT_HSE_HEAD", "SAFETY_OFFICER", "SUPERVISOR", "FACTORY_MANAGER"),
];

const PERMISSIONS: { code: string; action: string; description: string; grants: Grant[] }[] = [
  {
    code: "VISION.READ", action: "READ",
    description: "View SafeOps Vision screens: gateways, cameras, candidates, performance, analytics",
    grants: READERS,
  },
  {
    code: "VISION.REVIEW", action: "REVIEW",
    description: "Accept, reject or merge camera candidates in the Vision review queue",
    grants: [...all("SYSTEM_ADMIN", "CORPORATE_HSE", "HSE_MANAGER"), ...own("PLANT_HSE_HEAD", "SAFETY_OFFICER", "SUPERVISOR")],
  },
  {
    code: "VISION.CONFIGURE", action: "CONFIGURE",
    description: "Configure Vision cameras, zones and rule bindings, publish gateway config, change Vision settings",
    grants: [...all("SYSTEM_ADMIN", "ADMIN", "HSE_MANAGER"), ...own("PLANT_HSE_HEAD")],
  },
  {
    code: "VISION_GATEWAY.ADMIN", action: "ADMIN",
    description: "Register, revoke and rotate SafeOps Vision edge gateways",
    grants: all("SYSTEM_ADMIN", "ADMIN"),
  },
  {
    code: "VISION_CLIP.VIEW", action: "VIEW",
    description: "Open blurred Vision keyframes and clips (every view is logged)",
    grants: READERS,
  },
  {
    code: "VISION_CLIP.DOWNLOAD", action: "DOWNLOAD",
    description: "Download Vision clips (also requires clip download to be enabled in privacy settings)",
    grants: all("SYSTEM_ADMIN", "HSE_MANAGER"),
  },
  {
    code: "VISION_PERFORMANCE.ADMIN", action: "ADMIN",
    description: "Enable, suspend or resume auto-promotion of Vision rules (audited)",
    grants: all("SYSTEM_ADMIN", "CORPORATE_HSE", "HSE_MANAGER"),
  },
  {
    code: "VISION_PRIVACY.ADMIN", action: "ADMIN",
    description: "Manage Vision privacy and retention settings, read the clip access log, export datasets",
    grants: all("SYSTEM_ADMIN", "ADMIN"),
  },
  {
    code: "VISION_PATROL.MANAGE", action: "MANAGE",
    description: "Manage virtual safety walk schedules and run a patrol now",
    grants: [...all("SYSTEM_ADMIN", "HSE_MANAGER"), ...own("PLANT_HSE_HEAD")],
  },
];

const CRITICAL = ["VISION.REVIEW", "VISION_PRIVACY.ADMIN"];

async function main() {
  console.log("Applying SafeOps Vision permissions…\n");
  const missing = new Set<string>();
  for (const p of PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      create: { code: p.code, module: "VISION", action: p.action, description: p.description },
      update: { description: p.description },
    });
    let granted = 0;
    for (const g of p.grants) {
      const role = await prisma.role.findUnique({ where: { code: g.roleCode } });
      if (!role) {
        missing.add(g.roleCode);
        continue;
      }
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        create: { roleId: role.id, permissionId: perm.id, scope: g.scope },
        update: { scope: g.scope },
      });
      granted += 1;
    }
    console.log(`  ✓ ${p.code.padEnd(26)} → ${granted}/${p.grants.length} roles`);
  }
  if (missing.size) console.log(`\n  – roles not present, skipped: ${[...missing].sort().join(", ")}`);

  // holder matrix: role × permission, A = ALL_PLANTS, P = OWN_PLANT (any other scope shown by initial)
  const rows = await prisma.rolePermission.findMany({
    where: { permission: { code: { in: PERMISSIONS.map((p) => p.code) } } },
    include: { role: true, permission: true },
  });
  const roles = [...new Set(rows.map((r) => r.role.code))].sort();
  const short = (c: string) => c.replace("VISION_", "").replace("VISION.", "");
  console.log("\n  Holder matrix (A = all plants, P = own plant):");
  console.log(`  ${"ROLE".padEnd(22)} ${PERMISSIONS.map((p) => short(p.code).padEnd(18)).join("")}`);
  for (const rc of roles) {
    const cells = PERMISSIONS.map((p) => {
      const g = rows.find((r) => r.role.code === rc && r.permission.code === p.code);
      const mark = !g ? "·" : g.scope === "ALL_PLANTS" ? "A" : g.scope === "OWN_PLANT" ? "P" : g.scope[0];
      const inactive = g && !g.role.isActive ? "(inactive)" : "";
      return (mark + inactive).padEnd(18);
    });
    console.log(`  ${rc.padEnd(22)} ${cells.join("")}`);
  }

  for (const code of CRITICAL) {
    const holders = rows.filter((r) => r.permission.code === code && r.role.isActive).length;
    if (!holders) {
      throw new Error(
        `No active role holds ${code} — ` +
          (code === "VISION.REVIEW"
            ? "camera candidates could be raised but never reviewed."
            : "nobody could change Vision privacy/retention or read the clip access log."),
      );
    }
  }
  console.log("\n✅ SafeOps Vision permissions in place.");
}

main()
  .catch((e) => {
    console.error("❌ Permission apply failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
