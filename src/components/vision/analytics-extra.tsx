"use client";

// Vision's domain panels under the shared Tier-2 Analytics contract (flow
// "vision"): the shift × hour heatmap of findings and camera coverage hours.
// A heatmap is not one of the contract's visual types (Phase 0 §16), so it
// rides in `analyticsExtra` like Inspections and Training do. Coverage hours
// of zero are "cannot be computed", never 0% compliance.

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { DataQualityFlag } from "@/components/analytics/contract";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { fmtHours, heatTone, toHeatGrid } from "@/lib/vision/format";
import type { CoveragePayload, HeatmapPayload } from "@/lib/vision/types";
import { useAsync } from "./use-vision";
import { ErrorBox, Loading, Section } from "./ui";

export function HeatmapView({ payload }: { payload: HeatmapPayload | null | undefined }) {
  const g = toHeatGrid(payload);
  if (!g.rows.length || g.total === 0) {
    return <div className="py-6 text-center text-xs text-slate-500">No camera findings in this window.</div>;
  }
  return (
    <div className="overflow-x-auto">
      <div className="inline-grid min-w-full gap-px" style={{ gridTemplateColumns: `7rem repeat(24, minmax(1.6rem, 1fr))` }}>
        <div />
        {g.hours.map((h) => (
          <div key={h} className="text-center text-[10px] tabular-nums text-slate-500">
            {String(h).padStart(2, "0")}
          </div>
        ))}
        {g.rows.map((r) => (
          <React.Fragment key={r.key}>
            <div className="truncate pr-2 text-xs text-slate-700" title={r.label}>
              {r.label}
            </div>
            {r.counts.map((c, h) => (
              <div
                key={h}
                className={cn("flex h-7 items-center justify-center rounded-sm text-[10px] tabular-nums", heatTone(c, g.max))}
                title={`${r.label} · ${String(h).padStart(2, "0")}:00 · ${c} finding${c === 1 ? "" : "s"}`}
              >
                {c || ""}
              </div>
            ))}
          </React.Fragment>
        ))}
      </div>
      <div className="mt-2 text-[11px] text-slate-500">
        {g.total} findings · darkest cell {g.max} · hours are plant-local
      </div>
    </div>
  );
}

export function CoverageView({ payload }: { payload: CoveragePayload | null | undefined }) {
  const items = (payload?.items ?? []).map((i) => ({ ...i, h: i.hours ?? (i.onlineSeconds != null ? i.onlineSeconds / 3600 : null) }));
  const total = payload?.totalHours ?? items.reduce((a, b) => a + (b.h ?? 0), 0);
  if (!items.length || !total) {
    return (
      <DataQualityFlag
        metric="Camera coverage hours"
        incompleteCount={items.length || 1}
        totalCount={items.length || 1}
        field="camera online time"
        scope="cameras"
        blocking
        reason="No camera reported online time in this window, so coverage — and the camera-observed PPE compliance rate built on it — cannot be computed. It is not zero."
      />
    );
  }
  const max = Math.max(1, ...items.map((i) => i.h ?? 0));
  return (
    <div>
      <div className="mb-2 text-sm text-slate-700">
        <span className="text-2xl font-bold tabular-nums text-slate-900">{fmtHours(total)}</span> of camera coverage across {items.length} camera
        {items.length === 1 ? "" : "s"}
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Camera</TableHead>
            <TableHead>Area</TableHead>
            <TableHead className="w-1/2">Online hours</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items
            .slice()
            .sort((a, b) => (b.h ?? 0) - (a.h ?? 0))
            .map((i) => (
              <TableRow key={i.cameraId}>
                <TableCell className="text-sm">{i.cameraName ?? i.cameraId.slice(0, 8)}</TableCell>
                <TableCell className="text-xs text-slate-600">{i.areaName ?? "—"}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 rounded-full bg-slate-100">
                      <div className={cn("h-2 rounded-full", i.h ? "bg-emerald-500" : "bg-slate-200")} style={{ width: `${((i.h ?? 0) / max) * 100}%` }} />
                    </div>
                    <span className="w-16 text-right text-xs tabular-nums text-slate-700">{i.h == null ? "—" : fmtHours(i.h)}</span>
                  </div>
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Reads ?plant= and ?months= from the Analytics tab's SegmentBar. */
export function VisionAnalyticsExtra({ defaultPlantId }: { defaultPlantId: string | null }) {
  const sp = useSearchParams();
  const plantId = sp?.get("plant") || defaultPlantId || null;
  const months = Number(sp?.get("months")) || 12;
  const from = React.useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - months);
    return d.toISOString().slice(0, 10);
  }, [months]);
  const heat = useAsync<HeatmapPayload>(`heat:${plantId}:${from}`, () => visionApi.heatmap({ plantId, from }));
  const cov = useAsync<CoveragePayload>(`cov:${plantId}:${from}`, () => visionApi.coverage({ plantId, from }));
  return (
    <div className="mt-6 grid gap-4">
      <Section title="Findings by shift and hour" description="Every candidate (accepted, rejected or pending), by plant-local hour of first sighting.">
        <ErrorBox error={heat.error} />
        {heat.data ? <HeatmapView payload={heat.data} /> : !heat.error ? <Loading /> : null}
      </Section>
      <Section title="Camera coverage" description="Hours each camera was online and analysed — the denominator for camera-observed PPE compliance.">
        <ErrorBox error={cov.error} />
        {cov.data ? <CoverageView payload={cov.data} /> : !cov.error ? <Loading /> : null}
      </Section>
    </div>
  );
}
