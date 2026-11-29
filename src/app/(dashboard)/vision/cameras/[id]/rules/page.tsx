// Rule Bindings for one camera: catalogue with maturity + availability,
// thresholds / schedule / severity / PPE, auto-promote eligibility and
// precision, Publish config (diff + confirm). Brief §7.1 screen 5.
import { VisionHeader } from "@/components/vision/vision-header";
import { RuleBindingsScreen } from "@/components/vision/rule-bindings";
import { visionEquipment, visionPageContext } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionRuleBindingsPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { plants } = await visionPageContext({});
  const equipment = await visionEquipment(plants.map((p) => p.id));
  return (
    <div>
      <VisionHeader
        active="cameras"
        title="Rule bindings"
        crumbs={[
          { label: "Cameras", href: "/vision/cameras" },
          { label: "Camera", href: `/vision/cameras/${id}` },
          { label: "Rules" },
        ]}
      />
      <RuleBindingsScreen cameraId={id} equipment={equipment} />
    </div>
  );
}
