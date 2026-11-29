// Cameras: list with status, filters by plant / area / gateway, add camera.
// Brief §7.1 screen 3.
import { Suspense } from "react";
import { VisionHeader } from "@/components/vision/vision-header";
import { CamerasScreen } from "@/components/vision/cameras";
import { visionEquipment, visionPageContext, type VisionSearchParams } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionCamerasPage(props: { searchParams: Promise<VisionSearchParams> }) {
  const sp = await props.searchParams;
  const { plants, plantId } = await visionPageContext(sp);
  const equipment = await visionEquipment(plants.map((p) => p.id));
  return (
    <div>
      <VisionHeader
        active="cameras"
        plantId={sp.plant ?? null}
        description="Cameras are read through a gateway. Camera logins stay on the gateway; SafeOps360 stores only a stream reference."
      />
      <Suspense fallback={null}>
        <CamerasScreen plants={plants} defaultPlantId={plantId} equipment={equipment ?? []} />
      </Suspense>
    </div>
  );
}
