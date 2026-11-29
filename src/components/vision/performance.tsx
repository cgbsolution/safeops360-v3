"use client";

// Rule Performance (brief §7.1 screen 8): camera × rule precision matrix
// (colour-scaled, n shown, n < 20 marked "insufficient data"), reject-reason
// breakdown, daily trend, and the auto-promote controls (enable / disable /
// suspend / resume) — each with a required, audited reason and gated on
// VISION_PERFORMANCE.ADMIN.

import * as React from "react";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { fmtDateTime, fmtPct, label, precisionTone, reasonLabel } from "@/lib/vision/format";
import { autoPromoteActions } from "@/lib/vision/rules";
import type { AutoPromoteAction, AutoPromoteState, PerformanceCell, PerformanceReport, PlantOption, RuleBinding } from "@/lib/vision/types";
import { PlantPicker, ReasonDialog } from "./controls";
import { useAsync, usePlantParam, useUrlParams, useVisionCapabilities } from "./use-vision";
import { AccessNote, AutoPromoteBadge, EmptyState, ErrorBox, Loading, NoticeBox, Section } from "./ui";

const WINDOWS = [
  { value: "30", label: "Last 30 days" },
  { value: "60", label: "Last 60 days" },
  { value: "90", label: "Last 90 days" },
];

const ACTION_LABEL: Record<AutoPromoteAction, string> = { ENABLE: "Enable", DISABLE: "Disable", SUSPEND: "Suspend", RESUME: "Resume" };

export function rejectReasonRows(r: PerformanceReport["rejectReasons"]): { reason: string; count: number }[] {
  if (!r) return [];
  if (Array.isArray(r)) return r.map((x) => ({ reason: String(x.reason), count: Number(x.count) || 0 }));
  return Object.entries(r).map(([reason, count]) => ({ reason, count: Number(count) || 0 }));
}

/** Matrix of cameras × rules. Pure. */
export function PrecisionMatrix({ report, onCell, stateFilter }: { report: PerformanceReport; onCell?: (c: PerformanceCell) => void; stateFilter?: AutoPromoteState | null }) {
  const cells = (report.cells ?? []).filter((c) => !stateFilter || c.autoPromoteState === stateFilter);
  if (!cells.length) return <EmptyState title="No reviewed findings in this window">Precision appears once reviewers have accepted or rejected candidates.</EmptyState>;
  const camNames = new Map<string, string>();
  for (const c of report.cameras ?? []) camNames.set(c.id, c.name);
  const ruleNames = new Map<string, string>();
  for (const r of report.rules ?? []) ruleNames.set(r.code, r.name);
  for (const c of cells) {
    if (!camNames.has(c.cameraId)) camNames.set(c.cameraId, c.cameraName ?? c.cameraId.slice(0, 8));
    if (!ruleNames.has(c.ruleCode)) ruleNames.set(c.ruleCode, c.ruleName ?? label(c.ruleCode));
  }
  const camIds = Array.from(new Set(cells.map((c) => c.cameraId)));
  const ruleCodes = Array.from(new Set(cells.map((c) => c.ruleCode)));
  const at = new Map(cells.map((c) => [`${c.cameraId}|${c.ruleCode}`, c]));
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="min-w-[10rem]">Camera</TableHead>
          {ruleCodes.map((r) => (
            <TableHead key={r} className="min-w-[8rem] text-center text-xs">
              {ruleNames.get(r)}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {camIds.map((cam) => (
          <TableRow key={cam}>
            <TableCell className="text-sm font-medium text-slate-900">{camNames.get(cam)}</TableCell>
            {ruleCodes.map((r) => {
              const c = at.get(`${cam}|${r}`);
              if (!c) return <TableCell key={r} className="text-center text-xs text-slate-300">·</TableCell>;
              const tone = precisionTone(c.precision, c.insufficient);
              return (
                <TableCell key={r} className="p-1">
                  <Button
                    type="button"
                    variant="bare"
                    size="bare"
                    onClick={() => onCell?.(c)}
                    className={cn("block w-full rounded-md px-2 py-1.5 text-center", tone.bg, tone.text, onCell && "hover:ring-2 hover:ring-primary-200")}
                    title={`${camNames.get(cam)} · ${ruleNames.get(r)} · n = ${c.reviewed}`}
                  >
                    <div className="text-sm font-bold tabular-nums">{c.insufficient ? "—" : fmtPct(c.precision)}</div>
                    <div className="text-[10px]">{c.insufficient ? `insufficient data (n = ${c.reviewed})` : `n = ${c.reviewed}`}</div>
                    {c.autoPromoteState !== "OFF" ? (
                      <div className="mt-0.5">
                        <AutoPromoteBadge state={c.autoPromoteState} prefix="" />
                      </div>
                    ) : null}
                  </Button>
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function RejectReasonBars({ report }: { report: PerformanceReport }) {
  const rows = rejectReasonRows(report.rejectReasons).sort((a, b) => b.count - a.count);
  if (!rows.length) return <div className="text-xs text-slate-500">No rejections in this window.</div>;
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = rows.reduce((a, b) => a + b.count, 0);
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.reason}>
          <div className="flex justify-between text-xs">
            <span className="text-slate-700">
              {reasonLabel(r.reason)}
              {r.reason === "AUTHORISED_ACTIVITY" || r.reason === "DUPLICATE" ? <span className="ml-1 text-[10px] text-slate-400">(not counted against precision)</span> : null}
            </span>
            <span className="tabular-nums text-slate-900">
              {r.count} · {Math.round((r.count / total) * 100)}%
            </span>
          </div>
          <div className="mt-0.5 h-1.5 rounded-full bg-slate-100">
            <div className="h-1.5 rounded-full bg-rose-400" style={{ width: `${(r.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PrecisionTrend({ report }: { report: PerformanceReport }) {
  const pts = (report.trend ?? []).slice().sort((a, b) => a.day.localeCompare(b.day));
  if (pts.length < 2) return <div className="text-xs text-slate-500">Not enough days with reviews to draw a trend.</div>;
  const W = 600;
  const H = 120;
  const maxN = Math.max(1, ...pts.map((p) => p.reviewed ?? 0));
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const line = pts
    .map((p, i) => (p.precision == null ? null : `${x(i).toFixed(1)},${(H - p.precision * H).toFixed(1)}`))
    .filter(Boolean)
    .join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-32 w-full" preserveAspectRatio="none" role="img" aria-label="Daily precision and reviews">
        {pts.map((p, i) => {
          const h = ((p.reviewed ?? 0) / maxN) * (H * 0.5);
          return <rect key={p.day} x={x(i) - 3} y={H - h} width={6} height={h} fill="#e2e8f0" />;
        })}
        <line x1={0} x2={W} y1={H - 0.9 * H} y2={H - 0.9 * H} stroke="#059669" strokeDasharray="4 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {line ? <polyline points={line} fill="none" stroke="#1d4ed8" strokeWidth={2} vectorEffect="non-scaling-stroke" /> : null}
      </svg>
      <div className="flex justify-between text-[10px] text-slate-500">
        <span>{pts[0].day}</span>
        <span>blue = daily precision · grey = reviews · dashed = 90%</span>
        <span>{pts[pts.length - 1].day}</span>
      </div>
    </div>
  );
}

function AutoPromoteDialog({
  cell,
  open,
  onOpenChange,
  canAdmin,
  onChanged,
}: {
  cell: PerformanceCell | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  canAdmin: boolean;
  onChanged: () => void;
}) {
  const bindings = useAsync<RuleBinding[]>(open && cell ? `bindings:${cell.cameraId}` : null, () => visionApi.bindings(cell!.cameraId));
  const [pending, setPending] = React.useState<{ binding: RuleBinding; action: AutoPromoteAction } | null>(null);
  const mine = (bindings.data ?? []).filter((b) => cell && b.ruleCode === cell.ruleCode);
  const eligible = cell?.autoPromoteEligible !== false;
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {cell?.cameraName ?? "Camera"} · {cell?.ruleName ?? label(cell?.ruleCode)}
            </DialogTitle>
            <DialogDescription>
              {cell
                ? cell.insufficient
                  ? `Insufficient data: ${cell.reviewed} reviews in the window (20 needed before precision means anything).`
                  : `Precision ${fmtPct(cell.precision)} over ${cell.reviewed} reviews.`
                : ""}{" "}
              Auto-promote turns on only when the rule is eligible, the binding is switched on and the 30-day precision and review count meet its thresholds.
            </DialogDescription>
          </DialogHeader>
          {!eligible ? <NoticeBox>This rule is never auto-promoted (person down, smoke / fire and patrol findings are always reviewed by a person).</NoticeBox> : null}
          {bindings.error ? <p className="text-sm text-rose-700">{bindings.error}</p> : null}
          {!bindings.data && !bindings.error ? <Loading /> : null}
          {bindings.data && mine.length === 0 ? <div className="text-sm text-slate-500">No binding for this rule on this camera.</div> : null}
          <ul className="space-y-2">
            {mine.map((b) => {
              const actions = autoPromoteActions(b, eligible);
              return (
                <li key={b.id} className="rounded-md border border-slate-200 p-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{b.zoneId ? "Zone binding" : "Whole camera"}</span>
                    <AutoPromoteBadge state={b.autoPromoteState} />
                    <span className="text-slate-500">
                      threshold {Math.round(b.autoPromoteThreshold * 100)}% · ≥{b.autoPromoteMinReviews} reviews
                    </span>
                  </div>
                  {b.autoPromoteStateReason ? (
                    <div className="mt-1 text-slate-500">
                      Last change: {b.autoPromoteStateReason}
                      {b.autoPromoteStateChangedAt ? ` (${fmtDateTime(b.autoPromoteStateChangedAt)})` : ""}
                    </div>
                  ) : null}
                  {canAdmin && actions.length ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {actions.map((a) => (
                        <Button key={a} size="sm" variant={a === "SUSPEND" || a === "DISABLE" ? "outline" : "default"} className="h-7" onClick={() => setPending({ binding: b, action: a })}>
                          {ACTION_LABEL[a]}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {!canAdmin ? <p className="text-[11px] text-slate-500">Changing auto-promote needs VISION_PERFORMANCE.ADMIN.</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ReasonDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending ? `${ACTION_LABEL[pending.action]} auto-promote?` : ""}
        description={
          pending?.action === "ENABLE"
            ? "Findings from this binding will become observations without a reviewer once its precision thresholds are met. A spot-check sample still reaches the queue."
            : pending?.action === "RESUME"
              ? "Resume after a suspension. Make sure the cause of the precision drop has been fixed."
              : "Findings from this binding will go back to the review queue."
        }
        requireReason
        minReasonLength={10}
        confirmLabel={pending ? ACTION_LABEL[pending.action] : "Confirm"}
        destructive={pending?.action === "DISABLE"}
        onConfirm={async (reason) => {
          if (!pending) return;
          await visionApi.autoPromote(pending.binding.id, pending.action, reason);
          setPending(null);
          bindings.reload();
          onChanged();
        }}
      />
    </>
  );
}

export function PerformanceScreen({ plants, defaultPlantId }: { plants: PlantOption[]; defaultPlantId: string | null }) {
  const [plantId, setPlant] = usePlantParam(defaultPlantId);
  const [params, setParams] = useUrlParams();
  const days = params.get("days") ?? "30";
  const state = (params.get("state") as AutoPromoteState | null) || null;
  const from = React.useMemo(() => new Date(Date.now() - Number(days || 30) * 86_400_000).toISOString().slice(0, 10), [days]);
  const caps = useVisionCapabilities(plantId);
  const rep = useAsync<PerformanceReport>(`perf:${plantId}:${from}`, () => visionApi.performance({ plantId, from }));
  const [cell, setCell] = React.useState<PerformanceCell | null>(null);

  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant.</AccessNote>;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PlantPicker plants={plants} value={plantId} onChange={setPlant} />
        <Select value={days} onValueChange={(v) => setParams({ days: v === "30" ? null : v })} className="h-9 w-44" aria-label="Window">
          {WINDOWS.map((w) => (
            <SelectItem key={w.value} value={w.value}>
              {w.label}
            </SelectItem>
          ))}
        </Select>
        <Select value={state ?? ""} onValueChange={(v) => setParams({ state: v || null })} className="h-9 w-48" aria-label="Auto-promote state">
          <SelectItem value="">Any auto-promote state</SelectItem>
          {(["ON", "ELIGIBLE", "SUSPENDED", "OFF"] as AutoPromoteState[]).map((s) => (
            <SelectItem key={s} value={s}>
              {label(s)}
            </SelectItem>
          ))}
        </Select>
        <Button variant="outline" size="sm" onClick={rep.reload} disabled={rep.loading}>
          <RefreshCw size={14} className={cn("mr-1.5", rep.loading && "animate-spin")} /> Refresh
        </Button>
        {state ? <Badge className="border-primary-200 bg-primary-50 text-primary-800">Showing {label(state)} only</Badge> : null}
      </div>
      <ErrorBox error={rep.error} />
      {!rep.data ? (
        !rep.error ? <Loading /> : null
      ) : (
        <>
          <Section
            title="Precision by camera and rule"
            description="Precision = accepted ÷ (accepted + rejected as wrong). Authorised-activity and duplicate rejections are correct detections and are excluded. Click a cell for auto-promote controls."
            contentClassName="p-0"
          >
            <PrecisionMatrix report={rep.data} onCell={setCell} stateFilter={state} />
          </Section>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Why findings were rejected">
              <RejectReasonBars report={rep.data} />
            </Section>
            <Section title="Trend">
              <PrecisionTrend report={rep.data} />
            </Section>
          </div>
        </>
      )}
      <AutoPromoteDialog cell={cell} open={!!cell} onOpenChange={(o) => !o && setCell(null)} canAdmin={caps.can("VISION_PERFORMANCE.ADMIN")} onChanged={rep.reload} />
    </div>
  );
}
