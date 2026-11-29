// Virtual Safety Walk: schedules, runs, findings gallery. Brief §7.1 screen 9.
import { Suspense } from "react";
import { VisionHeader } from "@/components/vision/vision-header";
import { PatrolScreen } from "@/components/vision/patrol";
import { visionPageContext, type VisionSearchParams } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionPatrolPage(props: { searchParams: Promise<VisionSearchParams> }) {
  const sp = await props.searchParams;
  const { plants, plantId } = await visionPageContext(sp);
  return (
    <div>
      <VisionHeader
        active="patrol"
        plantId={sp.plant ?? null}
        description="On a schedule, each camera sends one blurred frame for a housekeeping and condition check: spills, unsafe stacking, loose cables, blocked access."
      />
      <Suspense fallback={null}>
        <PatrolScreen plants={plants} defaultPlantId={plantId} />
      </Suspense>
    </div>
  );
}
