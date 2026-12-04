import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { requirePermission } from "@/lib/auth/server";
import { getAccessiblePlantIds } from "@/lib/dashboard/scope";
import { NewSubmissionForm } from "./new-submission-form";
import { ACTIVE_PLANT } from "@/lib/plants/plant-admin";

export const dynamic = "force-dynamic";

export default async function NewManhoursPage() {
  await requirePermission("MANHOURS.CREATE");
  const accessibleIds = await getAccessiblePlantIds("MANHOURS.READ");
  const plants = await prisma.plant.findMany({
    where: { ...ACTIVE_PLANT, ...(accessibleIds ? { id: { in: accessibleIds } } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true }
  });
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="New Manhours Submission"
        description="Pick the plant and reporting month — we'll create or open the matching submission and drop you into the wizard."
        breadcrumbs={[{ label: "Manhours", href: "/manhours" }, { label: "New" }]}
      />
      <NewSubmissionForm plants={plants} />
    </div>
  );
}
