"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Ban, CheckCircle2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fmtClock, typeInfo, type OpsPin, type OpsZone, type ZoneGuidance } from "@/lib/ptw/ops";
import { CcError, CcSkeleton } from "./panel";
import { APP_TIME_ZONE, parseApiDate } from "@/lib/utils";

export type GuidanceFetcher = (areaId: string) => Promise<ZoneGuidance>;

const STATE = {
  allowed: { label: "Allowed", cls: "text-emerald-700", Icon: CheckCircle2 },
  conditional: { label: "Conditional", cls: "text-amber-700", Icon: AlertCircle },
  blocked: { label: "Blocked", cls: "text-rose-700", Icon: Ban },
} as const;

const STATUS_LABEL: Record<string, string> = { ACTIVE: "Active", ISSUED: "Issued", SUSPENDED: "Suspended" };

/** A main-location tile (or "Location not specified") selected on the map: the permits on
 *  site there, each opening the permit. Site guidance is kept per area, not per location. */
export function LocationPermits({ zone, pins, onOpenPermit }: { zone: OpsZone; pins: OpsPin[]; onOpenPermit: (permitId: string) => void }) {
  const none = zone.kind === "none";
  const n = zone.areaIds?.length ?? 0;
  return (
    <section aria-label={`Permits in ${zone.name}`} aria-live="polite" className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{none ? zone.name : `Main location · ${zone.name}`}</h3>
        <span className="text-xs text-slate-500">
          {none ? "Permits whose written location matches no area of the plant" : `${n} area${n === 1 ? "" : "s"}`}
        </span>
      </div>
      {pins.length === 0 ? (
        <p className="text-sm text-slate-500">No permits on site here now.</p>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white">
          {pins.map((p) => {
            const info = typeInfo(p.type);
            const where = p.areaName ?? (p.location ? `Written: ${p.location}` : "No location written");
            return (
              <li key={p.permitId}>
                <Button
                  type="button"
                  variant="bare"
                  size="bare"
                  onClick={() => onOpenPermit(p.permitId)}
                  aria-label={`${p.number}, ${info.label}, ${where}. Open permit`}
                  className="flex w-full items-center gap-3 whitespace-normal px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-slate-900"
                        style={{ background: info.color }} aria-hidden>
                    {info.glyph}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900">{p.number} · {info.label}</span>
                    <span className="block truncate text-xs text-slate-500">{where}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                    {p.overdue ? (
                      <Badge className="border-rose-200 bg-rose-50 text-rose-700">Overdue</Badge>
                    ) : (
                      <>{STATUS_LABEL[p.status] ?? p.status}{p.validTo ? ` · until ${fmtClock(p.validTo)}` : ""}</>
                    )}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Guidance for the selected zone. Refetches when the zone changes and when the
 *  board refreshes (refreshKey), so a new impairment shows up without a click. */
export function ZoneGuidanceStrip({ areaId, fetcher, refreshKey }: { areaId: string | null; fetcher: GuidanceFetcher; refreshKey?: string }) {
  const [g, setG] = useState<ZoneGuidance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!areaId) return;
    let live = true;
    setLoading(true);
    fetcher(areaId)
      .then((x) => { if (live) { setG(x); setError(null); } })
      .catch((e) => { if (live) setError(e?.message ?? "Could not load guidance"); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [areaId, fetcher, refreshKey]);

  const current = g && g.areaId === areaId ? g : null;

  return (
    <section aria-label="Zone guidance" aria-live="polite" className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      {!areaId ? (
        <p className="text-sm text-slate-500">Select a zone on the map to see its site guidance.</p>
      ) : !current && loading ? (
        <CcSkeleton rows={3} />
      ) : !current && error ? (
        <CcError message={error} />
      ) : current ? (
        <>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Site guidance · {current.areaName}</h3>
            <span className="text-xs text-slate-500">
              {current.areaOwner ? `Area owner: ${current.areaOwner}` : "No area owner set"}
              {current.updatedAt ? ` · updated ${parseApiDate(current.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: APP_TIME_ZONE })}` : ""}
            </span>
          </div>

          {current.impairments.map((i) => (
            <div key={i.id} role="alert" className="mb-3 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
              <span>
                <strong>Impairment {i.code}</strong> — {i.systemName}
                {i.plannedRestoreAt ? ` out of service until ${fmtClock(i.plannedRestoreAt)}` : " out of service"}. {i.effect}.
                {i.precautions.length > 0 && <> Precautions: {i.precautions.join("; ")}.</>}
              </span>
            </div>
          ))}

          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Permits in this zone</div>
              {current.permitTypeRules.length ? (
                <ul className="space-y-1.5">
                  {current.permitTypeRules.map((r) => {
                    const s = STATE[r.state] ?? STATE.conditional;
                    return (
                      <li key={r.permitType} className="flex items-start gap-2 text-sm">
                        <s.Icon size={15} className={`mt-0.5 shrink-0 ${s.cls}`} aria-hidden />
                        <span className="text-slate-700">
                          <span className="font-medium">{typeInfo(r.permitType).label}</span>{" "}
                          <span className={s.cls}>{s.label}</span>
                          {r.conditionText ? <span className="text-slate-500"> — {r.conditionText}</span> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No permit-type rules set for this zone.</p>
              )}
              {current.restrictedHours && <p className="mt-2 text-xs text-amber-800">Restricted: {current.restrictedHours}</p>}
            </div>
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Standing instructions</div>
              {current.instructions.length ? (
                <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
                  {current.instructions.map((it) => <li key={it}>{it}</li>)}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">None recorded.</p>
              )}
            </div>
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Mandatory PPE</div>
              <div className="flex flex-wrap gap-1.5">
                {current.mandatoryPpe.length
                  ? current.mandatoryPpe.map((p) => <Badge key={p} className="border-slate-200 bg-white text-slate-700">{p}</Badge>)
                  : <span className="text-sm text-slate-500">None recorded.</span>}
              </div>
            </div>
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Emergency</div>
              <dl className="space-y-1 text-sm text-slate-700">
                <div><dt className="inline text-slate-500">Assembly: </dt><dd className="inline">{current.assemblyPoint ?? "not set"}</dd></div>
                <div><dt className="inline text-slate-500">Extinguishers: </dt><dd className="inline">{current.extinguisherLocations ?? "not set"}</dd></div>
                <div><dt className="inline text-slate-500">Area owner: </dt><dd className="inline">{current.areaOwner ?? "not set"}</dd></div>
              </dl>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
