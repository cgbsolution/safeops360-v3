"use client";

// OCR Accuracy (/ptw?tab=ocr-accuracy): for each paper permit that was scanned, how much of it
// had to be typed or corrected by hand before it was submitted, and the plant's rate over time.
// Reads GET /api/ptw/formats/jsl/ocr-accuracy; the comparison itself is done by the server when
// the permit is created (app/services/ptw_formats/ocr_accuracy.py).
//
// Chart rules (src/lib/design/midnight.ts): one measure per chart, one hue, the value printed.

import { Fragment, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import { ChevronDown, RefreshCw, ScanLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Select, SelectItem } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePolling } from "@/hooks/use-polling";
import { CHROME, NEUTRAL_BAR } from "@/lib/design/midnight";
import { cn, humanize, parseApiDate } from "@/lib/utils";
import { plantTimeText, type ManualField, type OcrAccuracy, type OcrPermitRow } from "@/lib/ptw/jsl-cwp";

type PlantOption = { id: string; name: string };
const PERIODS = [["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last 12 months"]] as const;
const KIND: Record<ManualField["kind"], string> = { filled: "Missed by the scan", corrected: "Read wrongly", removed: "Not on the paper" };
const n = (v: number) => v.toLocaleString("en-IN");

export function OcrAccuracyPanel({ plants, defaultPlantId }: { plants: PlantOption[]; defaultPlantId: string | null }) {
  const [plant, setPlant] = useState<string>(defaultPlantId ?? plants[0]?.id ?? "");
  const [days, setDays] = useState("90");
  const { data, error, loading, refresh } = usePolling<OcrAccuracy>(
    plant ? `/api/ptw/formats/jsl/ocr-accuracy?plantId=${encodeURIComponent(plant)}&days=${days}` : null, { intervalMs: 300_000 }
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">OCR accuracy of scanned permits</h2>
          <p className="text-xs text-slate-500">
            How much of each scanned paper permit was typed or corrected by hand before it was submitted. Lower is better.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {plants.length > 1 && (
            <Select value={plant} onValueChange={(v) => v && setPlant(v)} className="h-9 w-60" aria-label="Plant">
              {plants.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </Select>
          )}
          <Select value={days} onValueChange={(v) => v && setDays(v)} className="h-9 w-40" aria-label="Period">
            {PERIODS.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}
          </Select>
          <Button type="button" variant="outline" size="sm" onClick={refresh} disabled={loading || !plant}>
            <RefreshCw size={14} className={cn(loading && "animate-spin")} /> Refresh
          </Button>
        </div>
      </div>
      {error && <Note>{data ? `${error}. Showing the last loaded figures.` : error}</Note>}
      {data?.truncated && <Note>Only the newest 500 permits of this period are counted. Pick a shorter period to see all of it.</Note>}
      {!data ? (!error && <LoadingTiles />) : data.summary.permits === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
          <ScanLine size={22} className="mx-auto mb-2 text-slate-400" aria-hidden />
          No paper permit was scanned in this period. Each one appears here as soon as it is submitted.
        </div>
      ) : (
        <OcrAccuracyBody d={data} />
      )}
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{children}</div>;
}

function LoadingTiles() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

/** Everything below the filters. Exported for the render test. */
export function OcrAccuracyBody({ d }: { d: OcrAccuracy }) {
  const s = d.summary;
  const read = s.pct === null ? null : Math.round((100 - s.pct) * 10) / 10;
  const tiles = [
    { label: "Filled by hand", value: s.pct === null ? "—" : `${s.pct}%`, sub: s.pct === null ? "No scanned permit tracked yet" : `${n(s.byHand)} of ${n(s.fields)} fields` },
    { label: "Read correctly", value: read === null ? "—" : `${read}%`, sub: "Kept exactly as the scan read it" },
    { label: "Scanned permits", value: n(s.scanned), sub: `${n(s.untouched)} needed no change` },
    { label: "Missed by the scan", value: n(s.filled), sub: "Left blank, typed in by hand" },
    { label: "Read wrongly", value: n(s.corrected + s.removed), sub: s.removed ? `${n(s.corrected)} corrected, ${n(s.removed)} removed` : "Corrected by hand" },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t.label}</div>
            <div className="mt-0.5 text-2xl font-bold tabular-nums text-slate-900">{t.value}</div>
            <div className="text-[11px] text-slate-500">{t.sub}</div>
          </div>
        ))}
      </div>
      {s.scanned > 0 && (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr))]">
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Filled by hand, week by week</CardTitle>
              <CardDescription className="text-xs">Share of the fields on the permits scanned in the week starting on that Monday.</CardDescription>
            </CardHeader>
            <CardContent><WeekBars points={d.trend} /></CardContent>
          </Card>
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Fields most often entered by hand</CardTitle>
              <CardDescription className="text-xs">Where the reading needs to improve first.</CardDescription>
            </CardHeader>
            <CardContent><TopFields rows={d.topFields} /></CardContent>
          </Card>
        </div>
      )}
      <PermitTable rows={d.permits} />
      {(s.typed > 0 || s.notTracked > 0) && (
        <p className="text-xs text-slate-500">
          {s.typed > 0 && `${n(s.typed)} typed in from the paper with no scan: not counted in the rates above. `}
          {s.notTracked > 0 && `${n(s.notTracked)} digitised before this was tracked, so what was typed is not known.`}
        </p>
      )}
    </div>
  );
}

function WeekBars({ points }: { points: OcrAccuracy["trend"] }) {
  const config: ChartConfig = { pct: { label: "Filled by hand (%)", color: NEUTRAL_BAR } };
  const data = points.map((p) => ({
    ...p,
    label: parseApiDate(`${p.week}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" }),
  }));
  const tick = { fontSize: 11, fill: CHROME.muted };
  return (
    <ChartContainer config={config} className="h-[220px] w-full">
      <BarChart data={data} margin={{ top: 20, right: 8, bottom: 0, left: -10 }}>
        <CartesianGrid stroke={CHROME.grid} vertical={false} />
        <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: CHROME.axis }} interval="preserveStartEnd" minTickGap={12} />
        <YAxis tick={tick} tickLine={false} axisLine={false} width={44} unit="%" tickCount={6} allowDecimals={false} domain={[0, (max: number) => Math.min(100, Math.max(10, Math.ceil(max / 10) * 10))]} />
        <ChartTooltip cursor={{ fill: "rgba(11,11,11,0.04)" }} content={<ChartTooltipContent />} />
        <Bar dataKey="pct" name="Filled by hand (%)" fill="var(--color-pct)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
          {data.length <= 8 && <LabelList dataKey="pct" position="top" formatter={(v: unknown) => `${v ?? 0}%`} style={{ fontSize: 11, fill: "#334155" }} />}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}

function TopFields({ rows }: { rows: OcrAccuracy["topFields"] }) {
  if (!rows.length) return <div className="py-6 text-center text-sm text-slate-500">Nothing had to be entered by hand.</div>;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <ol className="space-y-2">
      {rows.slice(0, 8).map((r) => (
        <li key={`${r.section}|${r.label}`} className="text-xs">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-slate-700" title={`${r.section}: ${r.label}`}>
              {r.label} <span className="text-slate-400">· {r.section}</span>
            </span>
            <span className="shrink-0 tabular-nums text-slate-900">{r.count}× <span className="text-slate-500">on {r.permits} permit{r.permits === 1 ? "" : "s"}</span></span>
          </div>
          <div className="mt-1 h-1.5 rounded bg-slate-100">
            <div className="h-1.5 rounded" style={{ width: `${(100 * r.count) / max}%`, background: NEUTRAL_BAR }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function PermitTable({ rows }: { rows: OcrPermitRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 25);
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Permit by permit</CardTitle>
        <CardDescription className="text-xs">Open a row to see each field: what the scan read and what was entered.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead>Permit</TableHead>
                <TableHead>Paper no.</TableHead>
                <TableHead>Digitised</TableHead>
                <TableHead className="w-56">Filled by hand</TableHead>
                <TableHead className="text-right">Missed</TableHead>
                <TableHead className="text-right">Read wrongly</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-28"><span className="sr-only">Fields</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => (
                <Fragment key={r.id}>
                  <TableRow>
                    <TableCell className="whitespace-nowrap font-medium">
                      <Link href={`/ptw/${r.id}`} className="text-primary-700 hover:underline">{r.number}</Link>
                    </TableCell>
                    <TableCell className="tabular-nums">{r.paperSerialNo ?? "—"}</TableCell>
                    <TableCell className="text-xs text-slate-600">
                      <div className="whitespace-nowrap">{plantTimeText(r.createdAt)}</div>
                      {r.digitisedBy && <div className="text-slate-500">{r.digitisedBy}</div>}
                    </TableCell>
                    <TableCell><ByHand r={r} /></TableCell>
                    <TableCell className="text-right tabular-nums">{r.mode === "scan" ? r.filled : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.mode === "scan" ? (r.corrected ?? 0) + (r.removed ?? 0) : "—"}</TableCell>
                    <TableCell><Badge className="whitespace-nowrap border-slate-200 bg-slate-50 text-slate-700">{humanize(r.status)}</Badge></TableCell>
                    <TableCell className="text-right">
                      {r.mode === "scan" && r.fields.length > 0 && (
                        <Button type="button" variant="ghost" size="sm" className="h-8" aria-expanded={open === r.id}
                          aria-label={`Fields entered by hand on ${r.number}`} onClick={() => setOpen(open === r.id ? null : r.id)}>
                          {open === r.id ? "Hide" : "Fields"} <ChevronDown size={14} className={cn("transition-transform", open === r.id && "rotate-180")} />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                  {open === r.id && (
                    <TableRow className="bg-slate-50 hover:bg-slate-50">
                      <TableCell colSpan={8} className="p-3"><FieldList fields={r.fields} more={(r.byHand ?? 0) - r.fields.length} /></TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
        {rows.length > shown.length && (
          <div className="mt-3 text-center">
            <Button type="button" variant="outline" size="sm" onClick={() => setAll(true)}>Show all {n(rows.length)} permits</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ByHand({ r }: { r: OcrPermitRow }) {
  if (r.mode === null) return <span className="text-xs text-slate-500">Not tracked</span>;
  if (r.mode === "typed") return <span className="text-xs text-slate-600">Typed in, no scan read</span>;
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <span className="font-semibold tabular-nums text-slate-900">{r.pct}%</span>
        <span className="text-xs tabular-nums text-slate-500">{r.byHand} of {r.total} fields</span>
      </div>
      <div className="mt-1 h-1.5 rounded bg-slate-100">
        <div className="h-1.5 rounded" style={{ width: `${r.pct ?? 0}%`, background: NEUTRAL_BAR }} />
      </div>
    </div>
  );
}

function FieldList({ fields, more }: { fields: ManualField[]; more: number }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <Table className="table-fixed text-xs">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[30%]">Field</TableHead>
            <TableHead className="w-[16%]">Why</TableHead>
            <TableHead>The scan read</TableHead>
            <TableHead>Entered by hand</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fields.map((f, i) => (
            <TableRow key={i}>
              <TableCell className="align-top"><div className="break-words text-slate-800">{f.label}</div><div className="text-slate-500">{f.section}</div></TableCell>
              <TableCell className="align-top text-slate-700">{KIND[f.kind] ?? f.kind}</TableCell>
              <TableCell className="break-words align-top text-slate-600">{f.read ?? "(blank)"}</TableCell>
              <TableCell className="break-words align-top font-medium text-slate-900">{f.entered ?? "(removed)"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {more > 0 && <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">and {more} more</div>}
    </div>
  );
}
