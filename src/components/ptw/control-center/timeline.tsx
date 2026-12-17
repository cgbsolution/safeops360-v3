"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { activeRows, fmtClock, pctInWindow, typeInfo, type ControlCenterPayload } from "@/lib/ptw/ops";
import { cn, parseApiDate } from "@/lib/utils";
import { CcPanel } from "./panel";
import { APP_TIME_ZONE } from "@/lib/utils";

const ROW_H = 46;
const BAR_H = 10;
const LABEL_W = 170;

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

export function Timeline({ data, loading, error, onOpenPermit }: {
  data: ControlCenterPayload | null;
  loading?: boolean;
  error?: string | null;
  onOpenPermit: (id: string) => void;
}) {
  const now = useMinute();
  const rows = data ? activeRows(data.timeline) : [];
  // Legend: the permit types drawn, in their colours.
  const types = [...new Set(rows.flatMap((r) => r.bars.map((b) => b.type)))];
  const start = data ? parseApiDate(data.filters.windowStart) : null;
  const end = data ? parseApiDate(data.filters.windowEnd) : null;
  const nowPct = start && end ? pctInWindow(now, start, end) : null;
  const showNow = start && end && now >= start && now <= end;
  const title = data?.filters.range === "7d" ? "Last 7 days — active permits by area"
    : data?.filters.range === "shift" ? "This shift — active permits by area" : "Today's timeline — active permits by area";

  return (
    <CcPanel
      title={title}
      right={
        <ul className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600" aria-label="Timeline legend">
          <li className="text-slate-500">Active (type colour){types.length ? ":" : ""}</li>
          {types.map((t) => (
            <li key={t} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-5 rounded-sm" style={{ background: typeInfo(t).color }} aria-hidden />
              {typeInfo(t).label}
            </li>
          ))}
        </ul>
      }
      state={!data && loading ? "loading" : !data && error ? "error" : "ready"}
      error={error}
      empty={data && !rows.length ? "No active permits in this period." : undefined}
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
              {rows.map((row) => {
                const key = row.areaId ?? "none";
                const bars = row.bars;
                const lanes = Math.max(1, ...bars.map((b) => b.lane + 1));
                return (
                  <div key={key} className="flex border-t border-slate-100" style={{ minHeight: ROW_H }}>
                    <div className="flex shrink-0 items-center pr-3 text-sm text-slate-700" style={{ width: LABEL_W }}>
                      <span className="min-w-0 truncate">{row.areaName}</span>
                    </div>
                    <div className="relative flex-1" style={{ height: Math.max(ROW_H, lanes * 15 + 8) }}>
                      {bars.map((b) => {
                        const l = pctInWindow(b.start, start, end);
                        const r = pctInWindow(b.end, start, end);
                        const label = `${b.number} · ${typeInfo(b.type).label} · ${fmtClock(b.start)}–${fmtClock(b.validTo)} · active${b.holder ? ` · ${b.holder}` : ""}`;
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
                            <span className="block w-full rounded-sm" style={{ height: BAR_H, background: typeInfo(b.type).color }} />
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
