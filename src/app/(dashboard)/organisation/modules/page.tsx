// Organisation → Module Visibility. The Super Admin's screen: hide or show any
// module screen for the whole organisation — every plant, every user, at once.
//
// Guarded on Super Admin identity (ORGANISATION.MODULES grant, the SUPER_ADMIN
// role, or the anchor email). The Python API applies the same test to every
// read and write, so this guard is defence in depth, not the boundary.

import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { isSuperAdmin, SUPER_ADMIN_PERMISSION } from "@/lib/auth/super-admin";
import { OrganisationModuleGrid } from "@/components/licensing/organisation-module-grid";

export const dynamic = "force-dynamic";

export default async function OrganisationModulesPage() {
  if (!(await isSuperAdmin())) {
    const params = new URLSearchParams({
      code: SUPER_ADMIN_PERMISSION,
      reason: "Organisation-wide module visibility is managed by the Super Admin.",
    });
    redirect(`/access-denied?${params.toString()}`);
  }

  return (
    <div>
      <PageHeader
        title="Module visibility"
        description="Hide or show modules and screens for the whole organisation. Applies to every plant and every user."
        breadcrumbs={[{ label: "Organisation" }, { label: "Module visibility" }]}
      />
      <OrganisationModuleGrid />
    </div>
  );
}
