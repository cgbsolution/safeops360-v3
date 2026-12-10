// Super Admin identity — the organisation owner, who decides which modules and
// screens the whole organisation sees (Organisation → Modules).
//
// Mirrors _is_super_admin() in the Python licensing router, deliberately. Three
// independent paths, any of which suffices, so an RBAC edit or reseed can never
// leave the organisation with nobody able to reach the module screen:
//   1. the ORGANISATION.MODULES permission (the canonical grant),
//   2. the SUPER_ADMIN role code on the user record or any of their role rows,
//   3. the configured anchor email (SUPER_ADMIN_EMAIL) — break-glass.
//
// Keep the two in step: the Python API is the real boundary. A stricter guard
// here would lock the Super Admin out of a screen the API would serve; a looser
// one would render a page whose every request 403s.

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { can, getUserRoleCodes } from "@/lib/auth/permissions";

export const SUPER_ADMIN_ROLE_CODE = "SUPER_ADMIN";
export const SUPER_ADMIN_PERMISSION = "ORGANISATION.MODULES";

/** The anchor account, from SUPER_ADMIN_EMAIL. Must match the Python setting. */
export function superAdminAnchorEmail(): string {
  return (process.env.SUPER_ADMIN_EMAIL ?? "info@cgbindia.com").trim().toLowerCase();
}

export async function isSuperAdmin(): Promise<boolean> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return false;
  const user = session.user as any;

  const email = (user.email ?? "").trim().toLowerCase();
  if (email && email === superAdminAnchorEmail()) return true;
  if ((user.role ?? "").toUpperCase() === SUPER_ADMIN_ROLE_CODE) return true;

  if (user.id) {
    const result = await can(user.id, SUPER_ADMIN_PERMISSION, {});
    if (result.allowed) return true;
    const codes = await getUserRoleCodes(user.id);
    if (codes.includes(SUPER_ADMIN_ROLE_CODE)) return true;
  }
  return false;
}
