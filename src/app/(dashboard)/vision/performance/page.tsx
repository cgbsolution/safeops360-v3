// Rule Performance: camera × rule precision, reject reasons, trend,
// auto-promote controls. Brief §7.1 screen 8.
import { Suspense } from "react";
import { VisionHeader } from "@/components/vision/vision-header";
import { PerformanceScreen } from "@/components/vision/performance";
import { visionPageContext, type VisionSearchParams } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionPerformancePage(props: { searchParams: Promise<VisionSearchParams> }) {
  const sp = await props.searchParams;
  const { plants, plantId } = await visionPageContext(sp);
  return (
    <div>
      <VisionHeader
        active="performance"
        plantId={sp.plant ?? null}
        description="How often each camera × rule is right, as judged by reviewers. Auto-promotion is earned here, per binding."
      />
      <Suspense fallback={null}>
        <PerformanceScreen plants={plants} defaultPlantId={plantId} />
      </Suspense>
    </div>
  );
}
