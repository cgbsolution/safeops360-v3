"use client";

// Vision Overview (brief §7.1 screen 1): fleet health, pending review with
// ageing, today's accepted findings by rule / area, active escalations,
// auto-promote states. Every tile links into the filtered list. One request
// (GET /api/vision/overview?plantId=), refreshed every 60 s while visible.

import Link from "next/link";
import { RefreshCw, Siren } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { fmtAgo, label } from "@/lib/vision/format";
import { AGE_BUCKETS } from "@/lib/vision/queue";
import type { AutoPromoteState, GatewayStatus, OverviewCount, PlantOption, PlantSettings, VisionOverview } from "@/lib/vision/types";
import { PlantPicker } from "./controls";
import { useAsync, usePlantParam, useVisionCapabilities } from "./use-vision";
import { AccessNote, EmptyState, ErrorBox, Loading, NoticeBox, Section, SeverityBadge, SupplementNotice, TextLink, VisionTile } from "./ui";

const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("en-IN"));

export function withPlant(href: string, plantId: string | null) {
  if (!plantId || href.includes("plant=")) return href;
  return `${href}${href.includes("?") ? "&" : "?"}plant=${encodeURIComponent(plantId)}`;
}

const queueHref = (plantId: string | null, extra: Record<string, string> = {}) => {
  const sp = new URLSearchParams({ tab: "register", ...extra });
  if (plantId) sp.set("plant", plantId);
  return `/vision?${sp.toString()}`;
};

function CountList({ items, empty, hrefFor }: { items: OverviewCount[]; empty: string; hrefFor: (c: OverviewCount) => string }) {
  if (!items.length) return <div className="py-3 text-xs text-slate-400">{empty}</div>;
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <ul className="space-y-1.5">
      {items.slice(0, 8).map((c) => (
        <li key={c.key}>
          <Button asChild variant="bare" size="bare" className="block w-full rounded-md">
            <Link href={c.href || hrefFor(c)} className="block rounded-md px-1 py-0.5 hover:bg-slate-50">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-slate-700">{c.label || label(c.key)}</span>
                <span className="font-semibold tabular-nums text-slate-900">{c.count}</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded-full bg-slate-100">
                <div className="h-1.5 rounded-full bg-primary-600" style={{ width: `${Math.round((c.count / max) * 100)}%` }} />
              </div>
            </Link>
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Pure view — renders from the payload alone. */
export function OverviewView({
  data,
  plantId,
  plantSettings,
  canConfigure,
}: {
  data: VisionOverview;
  plantId: string | null;
  plantSettings?: PlantSettings | null;
  canConfigure?: boolean;
}) {
  const gw = data.gateways ?? {};
  const by = (gw.byStatus ?? {}) as Partial<Record<GatewayStatus, number>>;
  const cams = data.cameras ?? {};
  const fps = data.fps ?? {};
  const pending = data.pendingReview ?? {};
  const accepted = data.acceptedToday ?? {};
  const esc = data.escalations ?? {};
  const ap = (data.autoPromote?.byState ?? {}) as Partial<Record<AutoPromoteState, number>>;
  const gwHref = withPlant("/vision/gateways", plantId);
  const camHref = withPlant("/vision/cameras", plantId);
  const perfHref = withPlant("/vision/performance", plantId);
  const offlineCams = Math.max(0, (cams.total ?? 0) - (cams.online ?? 0));
  const fpsTone =
    fps.achieved != null && fps.target != null && fps.target > 0 ? (fps.achieved / fps.target < 0.8 ? "warn" : "good") : undefined;
  const buckets: OverviewCount[] =
    pending.buckets && pending.buckets.length
      ? pending.buckets
      : AGE_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: 0 }));
  const disabled = plantSettings && !plantSettings.enabled && plantSettings.effective?.enabled !== true;

  return (
    <div>
      {disabled ? (
        <NoticeBox tone="warn" className="mb-4">
          SafeOps Vision is <strong>off for this plant</strong>. Gateways can be registered and cameras configured, but detections
          from this plant are rejected until it is enabled.{" "}
          {canConfigure ? (
            <TextLink href={withPlant("/vision/settings", plantId)} className="font-medium underline">
              Enable it in Settings
            </TextLink>
          ) : (
            "Ask a Vision administrator to enable it."
          )}
        </NoticeBox>
      ) : null}

      <Section title="Fleet health" contentClassName="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <VisionTile title="Gateways online" value={n(by.ONLINE ?? 0)} sub={`of ${n(gw.total ?? 0)} registered`} tone={(by.ONLINE ?? 0) > 0 ? "good" : undefined} href={gw.href || gwHref} />
        <VisionTile title="Degraded" value={n(by.DEGRADED ?? 0)} sub="camera offline, queue backlog or licence" tone={(by.DEGRADED ?? 0) > 0 ? "warn" : undefined} href={withPlant("/vision/gateways?status=DEGRADED", plantId)} />
        <VisionTile title="Offline" value={n(by.OFFLINE ?? 0)} sub="3 missed heartbeats" tone={(by.OFFLINE ?? 0) > 0 ? "bad" : "good"} href={withPlant("/vision/gateways?status=OFFLINE", plantId)} />
        <VisionTile title="Cameras online" value={`${n(cams.online ?? 0)} / ${n(cams.total ?? 0)}`} sub={offlineCams ? `${offlineCams} not streaming` : "all streaming"} tone={offlineCams ? "warn" : cams.total ? "good" : undefined} href={cams.href || camHref} />
        <VisionTile
          title="Frame rate"
          value={fps.achieved != null ? `${fps.achieved.toFixed(1)} fps` : "—"}
          sub={fps.target != null ? `target ${fps.target.toFixed(1)} fps (sum of cameras)` : "no camera reporting"}
          tone={fpsTone}
          href={fps.href || camHref}
        />
        <VisionTile title="Pending enrolment" value={n(by.PENDING_ENROLMENT ?? 0)} sub={`${n(by.REVOKED ?? 0)} revoked`} href={withPlant("/vision/gateways?status=PENDING_ENROLMENT", plantId)} />
      </Section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Waiting for review" className="lg:col-span-1" action={<Badge className="border-amber-200 bg-amber-50 text-amber-800">{n(pending.total ?? 0)} pending</Badge>}>
          <div className="grid grid-cols-2 gap-2">
            {buckets.map((b) => (
              <VisionTile
                key={b.key}
                title={b.label || b.key}
                value={n(b.count)}
                tone={b.key === "gt24h" && b.count > 0 ? "bad" : b.key === "4to24h" && b.count > 0 ? "warn" : undefined}
                href={b.href || queueHref(plantId, { age: b.key })}
              />
            ))}
          </div>
          <div className="mt-3">
            <Button asChild size="sm" className="w-full">
              <Link href={pending.href || queueHref(plantId)}>Open the review queue</Link>
            </Button>
          </div>
        </Section>

        <Section title="Accepted today, by rule" action={<span className="text-xs text-slate-500">{n(accepted.total ?? (accepted.byRule ?? []).reduce((a, b) => a + b.count, 0))} total</span>}>
          <CountList
            items={accepted.byRule ?? []}
            empty="No camera findings accepted today."
            hrefFor={(c) => queueHref(plantId, { status: "ACCEPTED", ruleCode: c.key, range: "today" })}
          />
        </Section>

        <Section title="Accepted today, by area">
          <CountList
            items={accepted.byArea ?? []}
            empty="No camera findings accepted today."
            hrefFor={(c) => queueHref(plantId, { status: "ACCEPTED", areaId: c.key, range: "today" })}
          />
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section
          title={
            <span className="inline-flex items-center gap-1.5">
              <Siren size={14} className="text-rose-600" /> Active escalations
            </span>
          }
          className="lg:col-span-2"
          action={<Badge className={(esc.active ?? 0) > 0 ? "border-rose-200 bg-rose-50 text-rose-800" : "border-slate-200 bg-slate-100 text-slate-700"}>{n(esc.active ?? 0)} active</Badge>}
        >
          <SupplementNotice compact className="mb-3" />
          {(esc.items ?? []).length === 0 ? (
            <div className="py-3 text-xs text-slate-400">No unacknowledged person-down, smoke / fire or high-severity proximity findings.</div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(esc.items ?? []).map((e) => (
                <li key={e.candidateId}>
                  <Button asChild variant="bare" size="bare" className="block w-full">
                    <Link href={e.href || withPlant(`/vision/candidates/${e.candidateId}`, plantId)} className="flex items-center gap-3 px-1 py-2 hover:bg-slate-50">
                      <SeverityBadge severity={e.severity ?? "HIGH"} />
                      <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                        <span className="font-mono text-xs text-primary-700">{e.number ?? e.candidateId.slice(0, 8)}</span> · {e.ruleName || label(e.ruleCode)}
                        {e.areaName ? ` · ${e.areaName}` : ""}
                      </span>
                      <Badge className={e.escalationState === "ESCALATED" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-800"}>
                        {label(e.escalationState ?? "NOTIFIED")}
                        {e.escalationLevel ? ` · level ${e.escalationLevel}` : ""}
                      </Badge>
                      <span className="shrink-0 text-[11px] text-slate-500">{fmtAgo(e.notifiedAt)}</span>
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Auto-promote" description="Per camera × rule binding. Suspended bindings need an admin to resume them.">
          <div className="grid grid-cols-2 gap-2">
            <VisionTile title="On" value={n(ap.ON ?? 0)} tone={(ap.ON ?? 0) > 0 ? "good" : undefined} href={withPlant("/vision/performance?state=ON", plantId)} />
            <VisionTile title="Eligible" value={n(ap.ELIGIBLE ?? 0)} sub="thresholds met, not on" href={withPlant("/vision/performance?state=ELIGIBLE", plantId)} />
            <VisionTile title="Suspended" value={n(ap.SUSPENDED ?? 0)} tone={(ap.SUSPENDED ?? 0) > 0 ? "bad" : undefined} href={withPlant("/vision/performance?state=SUSPENDED", plantId)} />
            <VisionTile title="Off" value={n(ap.OFF ?? 0)} href={data.autoPromote?.href || perfHref} />
          </div>
        </Section>
      </div>
    </div>
  );
}

export function VisionOverviewScreen({ plants, defaultPlantId }: { plants: PlantOption[]; defaultPlantId: string | null }) {
  const [plantId, setPlant] = usePlantParam(defaultPlantId);
  const caps = useVisionCapabilities(plantId);
  const ov = useAsync<VisionOverview>(`overview:${plantId ?? ""}`, () => visionApi.overview(plantId), { pollMs: 60_000 });
  const ps = useAsync<PlantSettings[]>("plant-settings", () => visionApi.plantSettings());
  const mine = (ps.data ?? []).find((p) => p.plantId === plantId) ?? null;

  if (caps.loaded && !caps.can("VISION.READ")) {
    return <AccessNote>You don&rsquo;t have access to SafeOps Vision at this plant (VISION.READ). Ask an administrator if you should.</AccessNote>;
  }
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PlantPicker plants={plants} value={plantId} onChange={setPlant} />
        <Button variant="outline" size="sm" onClick={ov.reload} disabled={ov.loading}>
          <RefreshCw size={14} className={cn("mr-1.5", ov.loading && "animate-spin")} /> Refresh
        </Button>
        {ov.data?.generatedAt ? (
          <span className="ml-auto text-[11px] text-slate-500">updated {fmtAgo(ov.data.generatedAt)} · auto-refresh 60 s</span>
        ) : null}
      </div>
      <ErrorBox error={ov.error && ov.data ? `${ov.error}. Showing the last loaded figures.` : ov.error} />
      {!plantId && plants.length === 0 ? (
        <EmptyState title="No plant available">Your account has no plant in scope, so there is nothing to show.</EmptyState>
      ) : ov.data ? (
        <OverviewView data={ov.data} plantId={plantId} plantSettings={ps.data ? mine ?? { plantId: plantId ?? "", enabled: false, enrichmentEnabled: null, patrolEnabled: null, retentionDaysAccepted: null, retentionDaysRejected: null, serviceUserId: null, escalationRoles: null } : null} canConfigure={caps.can("VISION.CONFIGURE")} />
      ) : !ov.error ? (
        <Loading label="Loading the Vision overview…" />
      ) : null}
    </div>
  );
}
