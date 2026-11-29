// Zone Editor: draw / edit zone polygons on the blurred snapshot, foot-point
// preview, two-point distance calibration. Brief §7.1 screen 4.
import { VisionHeader } from "@/components/vision/vision-header";
import { ZoneEditorScreen } from "@/components/vision/zone-editor";
import { visionEquipment, visionPageContext } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionZoneEditorPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { plants } = await visionPageContext({});
  const equipment = await visionEquipment(plants.map((p) => p.id));
  return (
    <div>
      <VisionHeader
        active="cameras"
        title="Zone editor"
        crumbs={[
          { label: "Cameras", href: "/vision/cameras" },
          { label: "Camera", href: `/vision/cameras/${id}` },
          { label: "Zones" },
        ]}
      />
      <ZoneEditorScreen cameraId={id} equipment={equipment ?? []} />
    </div>
  );
}
