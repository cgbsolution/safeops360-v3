// Gateways: the on-site edge boxes (list, register flow with the one-time
// enrolment code + docker command). Brief §7.1 screen 2.
import { Suspense } from "react";
import { VisionHeader } from "@/components/vision/vision-header";
import { GatewaysScreen } from "@/components/vision/gateways";
import { visionPageContext, type VisionSearchParams } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionGatewaysPage(props: { searchParams: Promise<VisionSearchParams> }) {
  const sp = await props.searchParams;
  const { plants, plantId } = await visionPageContext(sp);
  return (
    <div>
      <VisionHeader
        active="gateways"
        plantId={sp.plant ?? null}
        description="Each gateway reads its cameras on site, blurs faces before anything leaves the plant, and talks to SafeOps360 over outbound HTTPS only."
      />
      <Suspense fallback={null}>
        <GatewaysScreen plants={plants} defaultPlantId={plantId} />
      </Suspense>
    </div>
  );
}
