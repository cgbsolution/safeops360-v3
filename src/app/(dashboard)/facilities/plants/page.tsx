import { backendFetch } from "@/lib/backend/fetch";
import { PageHeader } from "@/components/page-header";
import { requirePermission } from "@/lib/auth/server";
import { PlantsRegister } from "@/components/plants/plants-register";
import { NewPlantButton } from "@/components/plants/new-plant-dialog";
import type { PlantRegister } from "@/lib/plants/plant-admin";

export const dynamic = "force-dynamic";

export default async function PlantsPage() {
  await requirePermission("FACILITY.READ");

  let data: PlantRegister = { plants: [], canCreate: false, unitTypes: [] };
  let error: string | null = null;
  try {
    data = await backendFetch<PlantRegister>("/api/plant-admin");
  } catch (e: any) {
    error = e?.message ?? "Failed to load plants";
  }

  return (
    <div>
      <PageHeader
        title="Plants"
        breadcrumbs={[{ label: "Facilities", href: "/facilities" }, { label: "Plants" }]}
        description="Every plant (factory site) in one place. Add a plant, edit its details, areas and departments, choose who can reach it, or archive it."
        action={data.canCreate ? <NewPlantButton unitTypes={data.unitTypes} /> : undefined}
      />
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">{error}</div>
      ) : (
        <PlantsRegister data={data} />
      )}
    </div>
  );
}
