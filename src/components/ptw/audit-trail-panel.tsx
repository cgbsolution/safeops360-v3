"use client";

import {
  Ban,
  CheckCircle2,
  Clock,
  Edit3,
  FilePlus2,
  FlaskConical,
  Hourglass,
  Lock,
  PauseCircle,
  PlayCircle,
  Printer,
  ShieldCheck,
  TimerReset,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, parseApiDate } from "@/lib/utils";
import type { AuditEvent, AuditIcon, AuditTone } from "@/lib/ptw/audit-trail";

type Approval = {
  id: string;
  step: string;
  decision: string;
  comments: string | null;
  conditions: string | null;
  decidedAt: string | Date;
  approver: { name: string; designation: string | null } | null;
};

const TONE: Record<AuditTone, string> = {
  neutral: "bg-slate-100 text-slate-600 border-slate-200",
  good: "bg-emerald-100 text-emerald-700 border-emerald-200",
  bad: "bg-rose-100 text-rose-700 border-rose-200",
  warn: "bg-amber-100 text-amber-700 border-amber-200",
  info: "bg-blue-100 text-blue-700 border-blue-200",
};

const ICON: Record<AuditIcon, { Icon: typeof Clock; color: string; ring: string }> = {
  raise: { Icon: FilePlus2, color: "text-blue-600", ring: "border-blue-300" },
  approve: { Icon: CheckCircle2, color: "text-emerald-600", ring: "border-emerald-300" },
  reject: { Icon: XCircle, color: "text-rose-600", ring: "border-rose-300" },
  close: { Icon: Lock, color: "text-emerald-700", ring: "border-emerald-300" },
  cancel: { Icon: Ban, color: "text-rose-600", ring: "border-rose-300" },
  suspend: { Icon: PauseCircle, color: "text-amber-600", ring: "border-amber-300" },
  resume: { Icon: PlayCircle, color: "text-emerald-600", ring: "border-emerald-300" },
  extend: { Icon: TimerReset, color: "text-blue-600", ring: "border-blue-300" },
  gas: { Icon: FlaskConical, color: "text-emerald-600", ring: "border-emerald-300" },
  expire: { Icon: Hourglass, color: "text-rose-600", ring: "border-rose-300" },
  note: { Icon: Edit3, color: "text-slate-500", ring: "border-slate-200" },
};

/** One row per act on the permit: who did it and when (built by buildPermitAuditTrail). */
export function AuditTrailPanel({ events, note }: { events: AuditEvent[]; note?: string | null }) {
  return (
    <Card>
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <Clock size={16} /> Audit Trail
          </CardTitle>
          <CardDescription className="text-xs">
            Who did what on this permit, and when.{note ? ` ${note}` : ""}
          </CardDescription>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="print:hidden"
          onClick={() => window.print()}
        >
          <Printer size={14} /> Print
        </Button>
      </CardHeader>
      <CardContent>
        {events.length === 0 ? (
          <div className="text-xs text-slate-500">No events yet.</div>
        ) : (
          <ol className="relative border-l border-slate-200 ml-2 space-y-3">
            {events.map((e) => {
              const { Icon, color, ring } = ICON[e.icon] ?? ICON.note;
              const tone = e.icon === "gas" && e.badge ? "text-rose-600" : color;
              return (
                <li key={e.key} className="ml-4 relative">
                  <span
                    className={`absolute -left-[26px] top-1 flex items-center justify-center w-5 h-5 rounded-full border bg-white ${ring}`}
                  >
                    <Icon size={11} className={tone} />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{e.title}</span>
                      {e.step && <span className="text-xs text-slate-500">{e.step}</span>}
                      {e.badge && <Badge className={`${TONE[e.badge.tone]} text-[10px]`}>{e.badge.text}</Badge>}
                      <span className="text-[11px] text-slate-500">
                        {e.by ?? "—"} · {formatDateTime(parseApiDate(e.at))}
                      </span>
                    </div>
                    {e.detail && (
                      <div className="text-xs text-slate-600 mt-0.5 whitespace-pre-wrap">{e.detail}</div>
                    )}
                    {e.conditions && (
                      <div className="text-xs text-amber-700 mt-0.5">
                        <span className="font-medium">Conditions: </span>
                        {e.conditions}
                      </div>
                    )}
                    {e.readings && e.readings.length > 0 && (
                      <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap gap-2">
                        {e.readings.map((r, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5"
                          >
                            <span className="font-medium">{r.parameter}</span>
                            <span>{r.value}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Standalone Approvals + Isolations summary cards ──────────────────


export function ApprovalsCard({ approvals }: { approvals: Approval[] }) {
  if (approvals.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <ShieldCheck size={16} /> Approvals ({approvals.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {approvals.map((a) => (
          <div
            key={a.id}
            className="flex items-start justify-between gap-2 rounded-md border border-slate-200 bg-white p-2 text-xs"
          >
            <div>
              <div className="font-medium">{a.step.replace(/_/g, " ")}</div>
              <div className="text-slate-500">
                {a.approver?.name ?? "—"} · {formatDateTime(parseApiDate(a.decidedAt))}
              </div>
              {a.comments && (
                <div className="mt-1 whitespace-pre-wrap text-slate-700">{a.comments}</div>
              )}
              {a.conditions && (
                <div className="mt-0.5 text-amber-700">
                  <span className="font-medium">Conditions: </span>
                  {a.conditions}
                </div>
              )}
            </div>
            <Badge
              className={
                a.decision === "APPROVED"
                  ? "bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px]"
                  : "bg-rose-100 text-rose-700 border-rose-200 text-[10px]"
              }
            >
              {a.decision}
            </Badge>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function IsolationsCard({
  isolations,
}: {
  isolations: {
    id: string;
    isolationType: string;
    description: string;
    isolationPointTag: string;
    lotoTagNumber: string | null;
    isolationVerifiedAt: string | Date | null;
    restoredAt: string | Date | null;
  }[];
}) {
  if (isolations.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Isolations ({isolations.length})</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-1.5 text-xs">
          {isolations.map((i) => (
            <div
              key={i.id}
              className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-2"
            >
              <div>
                <div className="font-medium text-slate-800">
                  {i.isolationPointTag} ·{" "}
                  <span className="text-slate-500">{i.isolationType}</span>
                </div>
                <div className="text-slate-600">{i.description}</div>
                {i.lotoTagNumber && (
                  <div className="text-[10px] text-slate-500">LOTO {i.lotoTagNumber}</div>
                )}
              </div>
              <div className="flex flex-col items-end gap-0.5">
                {i.isolationVerifiedAt ? (
                  <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px]">
                    Verified
                  </Badge>
                ) : (
                  <Badge className="bg-amber-100 text-amber-700 border-amber-200 text-[10px]">
                    Pending
                  </Badge>
                )}
                {i.restoredAt && (
                  <Badge className="bg-slate-100 text-slate-700 border-slate-200 text-[10px]">
                    Restored
                  </Badge>
                )}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
