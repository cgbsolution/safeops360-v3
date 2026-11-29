// SafeOps Vision workspace: Overview (default) · Review Queue (the register)
// · Analytics (shared Tier-2 contract, flow "vision", + heatmap / coverage) ·
// Signals (module VISION). The set-up screens are cross-route tabs.
// Not licence-gated: VISION.* permissions + the per-plant switch are the gates
// (docs/vision/ARCHITECTURE.md §2); every screen fetches capabilities and the
// backend re-checks each call.

import { Suspense } from "react";
import { RegisterWorkspacePane } from "@/components/analytics/register-workspace";
import { VisionHeader } from "@/components/vision/vision-header";
import { VisionOverviewScreen } from "@/components/vision/overview";
import { ReviewQueueScreen } from "@/components/vision/review-queue";
import { VisionAnalyticsExtra } from "@/components/vision/analytics-extra";
import { resolveTab } from "@/lib/registers";
import { visionPageContext, type VisionSearchParams } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionPage(props: { searchParams: Promise<VisionSearchParams> }) {
  const sp = await props.searchParams;
  const tab = resolveTab("vision", sp.tab);
  const { plants, plantId } = await visionPageContext(sp);

  if (tab === "analytics" || tab === "signals") {
    return (
      <RegisterWorkspacePane
        register="vision"
        tab={tab}
        searchParams={props.searchParams}
        analyticsExtra={
          tab === "analytics" ? (
            <Suspense fallback={null}>
              <VisionAnalyticsExtra defaultPlantId={plantId} />
            </Suspense>
          ) : undefined
        }
      />
    );
  }

  if (tab === "register") {
    return (
      <div>
        <VisionHeader
          active="register"
          plantId={sp.plant ?? null}
          description="Camera findings waiting for a decision. Accept to raise a Safety Observation; reject with a reason. Nothing is lost in between."
        />
        <Suspense fallback={null}>
          <ReviewQueueScreen plants={plants} defaultPlantId={plantId} />
        </Suspense>
      </div>
    );
  }

  return (
    <div>
      <VisionHeader
        active="overview"
        plantId={sp.plant ?? null}
        description="CCTV findings become reviewable candidates, then Safety Observations. Faces are blurred on site before anything leaves the plant."
      />
      <Suspense fallback={null}>
        <VisionOverviewScreen plants={plants} defaultPlantId={plantId} />
      </Suspense>
    </div>
  );
}
