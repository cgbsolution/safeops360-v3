// Camera detail: blurred snapshot with zones, area mapping, linked equipment,
// status history, recent candidates.
import { VisionHeader } from "@/components/vision/vision-header";
import { CameraDetailScreen } from "@/components/vision/cameras";
import { visionEquipment, visionPageContext } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionCameraDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { plants } = await visionPageContext({});
  const equipment = await visionEquipment(plants.map((p) => p.id));
  return (
    <div>
      <VisionHeader active="cameras" title="Camera" crumbs={[{ label: "Cameras", href: "/vision/cameras" }, { label: "Camera" }]} />
      <CameraDetailScreen cameraId={id} equipment={equipment ?? []} />
    </div>
  );
}
