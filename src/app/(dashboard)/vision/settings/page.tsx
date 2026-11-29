// Privacy & Settings: per-plant switch and overrides, detection defaults,
// privacy & retention (privacy admins), evidence access log. Brief §7.1 screen 10.
import { Suspense } from "react";
import { VisionHeader } from "@/components/vision/vision-header";
import { SettingsScreen } from "@/components/vision/settings";
import { visionPageContext, type VisionSearchParams } from "@/lib/vision/server";

export const dynamic = "force-dynamic";

export default async function VisionSettingsPage(props: { searchParams: Promise<VisionSearchParams> }) {
  const sp = await props.searchParams;
  const { plants, plantId } = await visionPageContext(sp);
  return (
    <div>
      <VisionHeader
        active="settings"
        plantId={sp.plant ?? null}
        description="SafeOps Vision is off for a plant until it is switched on here. Every change is recorded in the audit trail."
      />
      <Suspense fallback={null}>
        <SettingsScreen plants={plants} defaultPlantId={plantId} />
      </Suspense>
    </div>
  );
}
