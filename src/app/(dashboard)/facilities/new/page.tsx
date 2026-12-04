import { backendFetch } from "@/lib/backend/fetch";
import { PageHeader } from "@/components/page-header";
import { requirePermission } from "@/lib/auth/server";
import type { PlantRegister } from "@/lib/plants/plant-admin";
import { AddFactoryWizard, type SiteOption } from "./add-factory-wizard";

export const dynamic = "force-dynamic";

export default async function NewFactoryPage(props: { searchParams: Promise<{ siteId?: string }> }) {
  await requirePermission("FACILITY.CREATE");
  const sp = await props.searchParams;

  // One call gives the plants (each with its factory profile, if any), whether
  // this user may add a brand-new plant, and the unit types in use.
  let register: PlantRegister = { plants: [], canCreate: false, unitTypes: [] };
  let error: string | null = null;
  try {
    register = await backendFetch<PlantRegister>("/api/plant-admin");
  } catch (e: any) {
    error = e?.message ?? "Failed to load sites";
  }

  const sites: SiteOption[] = register.plants
    .filter((p) => !p.archived)
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      state: p.state,
      location: p.location,
      linked: !!p.profile,
    }));
  const initialSiteId = sites.find((s) => s.id === sp.siteId && !s.linked)?.id;

  return (
    <div>
      <PageHeader
        title="Add Factory"
        breadcrumbs={[{ label: "Facilities", href: "/facilities" }, { label: "Add Factory" }]}
        description="A factory is a plant (site) plus its profile: buildings, workforce, processes and licences. Pick an existing plant, or add a new one here."
      />
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">{error}</div>
      ) : (
        <AddFactoryWizard
          sites={sites}
          initialSiteId={initialSiteId}
          canCreatePlant={register.canCreate}
          unitTypes={register.unitTypes}
        />
      )}
    </div>
  );
}
