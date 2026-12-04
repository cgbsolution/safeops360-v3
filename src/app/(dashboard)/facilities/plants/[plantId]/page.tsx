import Link from "next/link";
import { notFound } from "next/navigation";
import { Factory, Plus } from "lucide-react";
import { backendFetch } from "@/lib/backend/fetch";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { PlantSettings } from "@/components/plants/plant-settings";
import type { PlantDetail } from "@/lib/plants/plant-admin";

export const dynamic = "force-dynamic";

export default async function PlantSettingsPage(props: {
  params: Promise<{ plantId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requirePermission("FACILITY.READ");
  const { plantId } = await props.params;
  const sp = await props.searchParams;

  let plant: PlantDetail;
  try {
    plant = await backendFetch<PlantDetail>(`/api/plant-admin/${plantId}`);
  } catch {
    notFound();
  }

  const description = [plant.title, [plant.location, plant.state].filter(Boolean).join(", "), plant.unitType]
    .filter(Boolean)
    .join(" · ");

  let action: React.ReactNode = undefined;
  if (plant.profile) {
    action = (
      <Button asChild variant="outline">
        <Link href={`/facilities/${plant.profile.id}`}>
          <Factory size={16} className="mr-1" /> Open factory profile
        </Link>
      </Button>
    );
  } else if (plant.caps.canCreateProfile && !plant.archived) {
    action = (
      <Button asChild>
        <Link href={`/facilities/new?siteId=${plant.id}`}>
          <Plus size={16} className="mr-1" /> Set up factory profile
        </Link>
      </Button>
    );
  }

  return (
    <div>
      <PageHeader
        title={`${plant.code} — ${plant.shortName}`}
        description={description}
        breadcrumbs={[
          { label: "Facilities", href: "/facilities" },
          { label: "Plants", href: "/facilities/plants" },
          { label: plant.code },
        ]}
        action={action}
      />
      <PlantSettings plant={plant} initialTab={sp.tab} />
    </div>
  );
}
