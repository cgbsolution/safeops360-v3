import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { ObservationForm } from "../observation-form";
import { requirePermission } from "@/lib/auth/server";
import { ACTIVE_PLANT } from "@/lib/plants/plant-admin";

export const dynamic = "force-dynamic";

export default async function NewObservationPage(props: { searchParams: Promise<{ plantId?: string }> }) {
  const user = await requirePermission("OBSERVATION.CREATE");
  const { plantId: urlPlantId } = await props.searchParams;
  // Areas by name so the form's first area is the same one the copilot assumes
  // when it switches the plant (it orders them the same way).
  const plants = await prisma.plant.findMany({
    where: ACTIVE_PLANT,
    include: { areas: { orderBy: [{ name: "asc" }, { id: "asc" }] } },
    orderBy: { name: "asc" }
  });
  // The form opens on the active plant, the same one the sidebar and the API use:
  // the plant switcher's ?plantId=, else the user's home plant; the first plant
  // only when neither is an active plant.
  const homePlantId = ((user as { plantId?: string | null } | undefined)?.plantId) ?? null;
  const defaultPlantId =
    [urlPlantId, homePlantId].find((id) => !!id && plants.some((p) => p.id === id)) ?? plants[0]?.id ?? "";

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="New Safety Observation"
        description="Report a safe or unsafe act/condition for review and action"
        breadcrumbs={[{ label: "Observations", href: "/observations" }, { label: "New" }]}
      />
      <ObservationForm
        plants={plants.map((p) => ({ id: p.id, name: p.name, areas: p.areas.map((a) => ({ id: a.id, name: a.name })) }))}
        defaultPlantId={defaultPlantId}
      />
    </div>
  );
}
