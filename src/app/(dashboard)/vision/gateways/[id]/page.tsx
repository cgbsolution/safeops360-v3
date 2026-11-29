// Gateway detail: heartbeat timeline, hardware, queue depth, licence state,
// agent / config / model versions; re-issue code, rotate token, revoke.
import { VisionHeader } from "@/components/vision/vision-header";
import { GatewayDetailScreen } from "@/components/vision/gateways";

export const dynamic = "force-dynamic";

export default async function VisionGatewayDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  return (
    <div>
      <VisionHeader active="gateways" title="Gateway" crumbs={[{ label: "Gateways", href: "/vision/gateways" }, { label: "Gateway" }]} />
      <GatewayDetailScreen gatewayId={id} />
    </div>
  );
}
