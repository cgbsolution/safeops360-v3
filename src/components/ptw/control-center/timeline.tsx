"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { fmtClock, pctInWindow, typeInfo, type ControlCenterPayload, type OpsBar } from "@/lib/ptw/ops";
import { cn, parseApiDate } from "@/lib/utils";
import { CcPanel } from "./panel";
import { APP_TIME_ZONE } from "@/lib/utils";

const ROW_H = 46;
const BAR_H = 10;
const LABEL_W = 170;
// One colour per state, used by the bars and the legend alike (user, 2026-12-17: a bar's
// colour must be its legend colour). Before, active bars took the permit-type colour, so
// active cold work drew in the Closed grey and excavation in pink, neither in the legend.
const ACTIVE = "#f59e0b";
const OVERRUN = "repeating-linear-gradient(135deg, #fb7185 0 4px, #9f1239 4px 8px)";
const SCHEDULED = "#94a3b8";
const CLOSED = "#94a3b8";

function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function ticks(start: Date, end: Date): { label: string }[] {
  const span = end.getTime() - start.getTime();
  const days = span > 36 * 3600_000;
  return Array.from({ length: 5 }, (_, i) => {
    const at = new Date(start.getTime() + (span * i) / 4);
    const label = days
      ? at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: APP_TIME_ZONE })
      : i === 4 && span === 24 * 3600_000 ? "24:00" : fmtClock(at);
    return { label };
  });
}

function barStyle(kind: OpsBar["kind"]): React.CSSProperties {
  switch (kind) {
    case "overrun":
      return { background: OVERRUN };
    case "closed":
      return { background: CLOSED };
    case "scheduled":
      return { background: "transparent", border: `1.5px dashed ${SCHEDULED}` };
    default:
      return { background: ACTIVE };
  }
}

const LEGEND: { kind: OpsBar["kind"]; label: string }[] = [
  { kind: "active", label: "Active" },
  { kind: "overrun", label: "Overrun" },
  { kind: "scheduled", label: "Scheduled" },
  { kind: "closed", label: "Closed" },
];

const KIND_LABEL = { active: "active", overrun: "overrun — past validity, not closed", scheduled: "scheduled", closed: "closed" };

export function Timeline({ data, loading, error, onOpenPermit }: {
  data: ControlCenterPayload | null;
  loading?: boolean;
  error?: string | null;
  onOpenPermit: (id: string) => void;
}) {
  const now = useMinute();
  // Rows the user expanded to see the bars that did not fit (the server's `more`).
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleRow = (key: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const start = data ? parseApiDate(data.filters.windowStart) : null;
  const end = data ? parseApiDate(data.filters.windowEnd) : null;
  const nowPct = start && end ? pctInWindow(now, start, end) : null;
  const showNow = start && end && now >= start && now <= end;
  const title = data?.filters.range === "7d" ? "Last 7 days — validity windows by area"
    : data?.filters.range === "shift" ? "This shift — validity windows by area" : "Today's timeline — validity windows by area";

  return (
    <CcPanel
      title={title}
      right={
        <ul className="flex flex-wrap gap-3 text-[11px] text-slate-600" aria-label="Timeline legend">
          {LEGEND.map((l) => (
            <li key={l.kind} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-5 rounded-sm" style={barStyle(l.kind)} aria-hidden />
              {l.label}
            </li>
          ))}
        </ul>
      }
      state={!data && loading ? "loading" : !data && error ? "error" : "ready"}
      error={error}
      empty={data && !data.timeline.length ? "No permit windows in this period." : undefined}
    >
      {data && start && end && (
        <div className="overflow-x-auto">
          <div className="relative" style={{ minWidth: 640 }}>
            <div className="flex text-[11px] text-slate-500" style={{ paddingLeft: LABEL_W }}>
              <div className="relative h-5 flex-1">
                {ticks(start, end).map((t, i) => (
                  <span key={i} className={cn("absolute tabular-nums", i * 25 >= 100 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${i * 25}%` }}>{t.label}</span>
                ))}
              </div>
            </div>
            <div className="relative">
              {data.timeline.map((row) => {
                const key = row.areaId ?? "none";
                const more = row.more ?? [];
                const open = more.length > 0 && expanded.has(key);
                const bars = open ? [...row.bars, ...more] : row.bars;
                const lanes = Math.max(1, ...bars.map((b) => b.lane + 1));
                return (
                  <div key={key} className="flex border-t border-slate-100" style={{ minHeight: ROW_H }}>
                    <div className="flex shrink-0 items-center pr-3 text-sm text-slate-700" style={{ width: LABEL_W }}>
                      <span className="min-w-0 truncate">{row.areaName}</span>
                      {row.hidden > 0 && (more.length ? (
                        <Button
                          type="button"
                          variant="link"
                          size="bare"
                          className="ml-1 h-auto shrink-0 p-0 text-[11px]"
                          aria-expanded={open}
                          aria-label={open ? `Show fewer permits in ${row.areaName}` : `Show ${row.hidden} more permit${row.hidden === 1 ? "" : "s"} in ${row.areaName}`}
                          onClick={() => toggleRow(key)}
                        >
                          {open ? "show less" : `+${row.hidden} more`}
                        </Button>
                      ) : <span className="ml-1 text-[11px] text-slate-400">+{row.hidden}</span>)}
                    </div>
                    <div className="relative flex-1" style={{ height: Math.max(ROW_H, lanes * 15 + 8) }}>
                      {bars.map((b) => {
                        const l = pctInWindow(b.start, start, end);
                        const r = pctInWindow(b.end, start, end);
                        const label = `${b.number} · ${typeInfo(b.type).label} · ${fmtClock(b.start)}–${fmtClock(b.validTo)} · ${KIND_LABEL[b.kind]}${b.holder ? ` · ${b.holder}` : ""}`;
                        return (
                          <Button
                            key={b.permitId}
                            type="button"
                            variant="bare"
                            size="bare"
                            title={label}
                            aria-label={`${label}. Open permit`}
                            onClick={() => onOpenPermit(b.permitId)}
                            className="absolute flex items-center"
                            style={{ left: `${l}%`, width: `max(${r - l}%, 6px)`, top: 4 + b.lane * 15, height: 14 }}
                          >
                            <span className="block w-full rounded-sm" style={{ height: BAR_H, ...barStyle(b.kind) }} />
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {showNow && nowPct !== null && (
                <div
                  className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-primary-600"
                  style={{ left: `calc(${LABEL_W}px + (100% - ${LABEL_W}px) * ${nowPct / 100})` }}
                  aria-hidden
                >
                  <span className="absolute -top-1 left-1 rounded-full bg-primary-600 px-1.5 text-[10px] font-bold text-white">NOW</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </CcPanel>
  );
}
