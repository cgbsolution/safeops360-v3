// Backend links (fall alerts, overview tiles, the daily digest) point to /vision/review.
// Send a finding to its own page and everything else to the Review Queue, keeping the filters.
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const PASS = ["view", "status", "severity", "ruleCode", "areaId", "cameraId", "flag", "age", "q"];

export default async function VisionReviewRedirect(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await props.searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : sp[k]) as string | undefined;
  const candidate = one("candidate");
  if (candidate) redirect(`/vision/candidates/${encodeURIComponent(candidate)}`);
  const q = new URLSearchParams({ tab: "register" });
  const plant = one("plantId") ?? one("plant");
  if (plant) q.set("plant", plant);
  for (const k of PASS) {
    const v = one(k);
    if (v) q.set(k, v);
  }
  if (one("reviewedFrom")) q.set("range", "today");
  redirect(`/vision?${q.toString()}`);
}
