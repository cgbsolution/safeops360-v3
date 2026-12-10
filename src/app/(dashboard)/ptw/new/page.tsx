import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { PermitForm, type HiraPrefill } from "../permit-form";
import { requirePermission } from "@/lib/auth/server";
import { backendFetch } from "@/lib/backend/fetch";
import { JslNewPermit } from "@/components/ptw/jsl/jsl-new-permit";
import type { FormatForPlant } from "@/lib/ptw/jsl-cwp";
import { ACTIVE_PLANT } from "@/lib/plants/plant-admin";

export const dynamic = "force-dynamic";

export default async function NewPermitPage(
  props: { searchParams: Promise<{ hiraEntryId?: string; hiraEntryHazardId?: string; scan?: string; plantId?: string }> }
) {
  const user = await requirePermission("PTW.CREATE");
  const searchParams = await props.searchParams;
  const plants = await prisma.plant.findMany({ where: ACTIVE_PLANT, include: { areas: true }, orderBy: { name: "asc" } });

  // Default the wizard to the originator's home plant. The session carries it,
  // but fall back to a DB lookup if it's missing so the wizard never opens on
  // an unrelated (and often empty) plant.
  let defaultPlantId = ((user as any)?.plantId as string | undefined) ?? null;
  if (!defaultPlantId && (user as any)?.id) {
    const me = await prisma.user.findUnique({
      where: { id: (user as any).id as string },
      select: { plantId: true },
    });
    defaultPlantId = me?.plantId ?? null;
  }
  // An archived home plant is not offered, so don't open the wizard on it.
  if (defaultPlantId && !plants.some((p) => p.id === defaultPlantId)) defaultPlantId = null;
  // ?plantId= wins: the JSL form's plant switcher and the standard wizard's
  // hand-over both navigate here with it.
  if (searchParams.plantId && plants.some((p) => p.id === searchParams.plantId)) {
    defaultPlantId = searchParams.plantId;
  }

  // Opened from a HIRA hazard row's Create-PTW prompt. The backend re-checks
  // that the hazard really is permit-flagged and 409s otherwise; a failed
  // prefill degrades to the ordinary blank wizard rather than blocking the
  // user from raising a permit at all.
  let hiraPrefill: HiraPrefill | null = null;
  if (searchParams.hiraEntryId && searchParams.hiraEntryHazardId) {
    hiraPrefill = await backendFetch<HiraPrefill>(
      `/api/hira/entries/${searchParams.hiraEntryId}/hazards/${searchParams.hiraEntryHazardId}/ptw-prefill`
    ).catch(() => null);
  }

  // Plants on their own permit format (JSL Hisar: the Common Work Permit) get
  // that form instead of the wizard. A failed lookup falls back to the wizard.
  const formatPlants = await backendFetch<{ plants: Record<string, string> }>("/api/ptw/formats/plants")
    .then((r) => r.plants)
    .catch(() => ({} as Record<string, string>));
  const wantedPlantId = hiraPrefill?.plantId ?? defaultPlantId;
  const formatPlantId = wantedPlantId && formatPlants[wantedPlantId] ? wantedPlantId : null;
  const format = formatPlantId
    ? await backendFetch<FormatForPlant>(`/api/ptw/formats/for-plant?plantId=${encodeURIComponent(formatPlantId)}`).catch(() => null)
    : null;

  if (format && format.format && formatPlantId) {
    const plant = plants.find((p) => p.id === formatPlantId)!;
    // The final form's "Department:-" and "Contractor / Agency (if any):-" lines.
    const [departments, contractors] = format.definition.hasDepartment || format.definition.hasContractor
      ? await Promise.all([
          prisma.department.findMany({ where: { plantId: plant.id, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
          prisma.contractorCompany.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        ])
      : [[], []];
    return (
      <div className="max-w-6xl">
        <PageHeader
          title="New Work Permit"
          description={`${format.definition.header.title} · ${plant.name}`}
          breadcrumbs={[{ label: "Permits", href: "/ptw?tab=register" }, { label: "New" }]}
        />
        <JslNewPermit
          def={format.definition}
          readiness={format.readiness}
          plant={{ id: plant.id, name: plant.name }}
          plants={plants.map((p) => ({ id: p.id, name: p.name }))}
          areas={plant.areas.map((a) => ({ id: a.id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name))}
          departments={departments}
          contractors={contractors}
          currentUser={{ id: (user as any).id as string, name: ((user as any).name as string) ?? "You" }}
          initialMode={searchParams.scan === "1" ? "paper" : "digital"}
          hira={hiraPrefill ? {
            hiraEntryId: hiraPrefill.hiraEntryId,
            hiraEntryHazardId: hiraPrefill.hiraEntryHazardId,
            studyNumber: hiraPrefill.studyNumber,
            areaId: hiraPrefill.areaId,
            location: hiraPrefill.specificLocation ?? hiraPrefill.location,
            scopeOfWork: hiraPrefill.scopeOfWork,
          } : null}
        />
      </div>
    );
  }

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="New Permit to Work"
        description="Initiate a permit request for high-risk work"
        breadcrumbs={[{ label: "Permits", href: "/ptw?tab=register" }, { label: "New" }]}
      />
      <PermitForm
        plants={plants.map((p) => ({ id: p.id, name: p.name, areas: p.areas.map((a) => ({ id: a.id, name: a.name })) }))}
        defaultPlantId={defaultPlantId}
        hiraPrefill={hiraPrefill}
        openScan={searchParams.scan === "1"}
        formatPlantIds={Object.keys(formatPlants)}
      />
    </div>
  );
}
