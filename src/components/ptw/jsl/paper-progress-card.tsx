// Where a permit digitised from paper stands. It replaces the approval stepper: a paper
// permit is issued, worked and closed on paper, so nothing is approved in the tool. It is
// digitised, then closed by scanning the closed paper (PaperClosurePanel).

import { Ban, CheckCircle2, Circle, FileScan, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { manualEntryText, plantTimeText, type ManualEntry } from "@/lib/ptw/jsl-cwp";
import { cn } from "@/lib/utils";

type StepState = "done" | "current" | "todo" | "stopped";

export function PaperProgressCard({
  status, paperSerialNo, digitisedBy, digitisedAt, closedFromPaper, closedAt, outcome, cancelledAt, lateSubmitted, manualEntry,
}: {
  status: string;
  paperSerialNo: string | null;
  digitisedBy: string | null;
  digitisedAt: string | null;
  /** `notes`: what the closed paper was missing when it was closed anyway (2026-12-16). */
  closedFromPaper: { byName: string; at: string; notes?: string[] } | null | undefined;
  closedAt: string | null;
  outcome: string | null;
  cancelledAt: string | null;
  /** Submitted after it was closed on paper: recorded directly as closed, never open. */
  lateSubmitted?: { byName: string; at: string } | null;
  /** How much of the scan was typed or corrected by hand (OCR Accuracy tab). */
  manualEntry?: ManualEntry | null;
}) {
  const closed = status === "CLOSED";
  const cancelled = status === "CANCELLED" || status === "REJECTED";
  const expired = status === "EXPIRED";
  const outcomeText = outcome === "COMPLETED" ? "job completed" : outcome === "PARTIALLY_COMPLETED" ? "job partly completed" : null;

  const steps: { title: string; detail: string; state: StepState }[] = [
    {
      title: (paperSerialNo ? `Digitised from paper permit no. ${paperSerialNo}` : "Digitised from the paper permit")
        + (lateSubmitted ? " after it was closed" : ""),
      detail: [digitisedBy ? `by ${digitisedBy}` : null, digitisedAt ? plantTimeText(digitisedAt) : null,
        manualEntry ? manualEntryText(manualEntry) : null].filter(Boolean).join(" · "),
      state: "done",
    },
    {
      title: "Work on the paper permit",
      detail: closed
        ? "Issued, worked and closed on paper."
        : cancelled
          ? "Withdrawn in the tool."
          : expired
            ? "The validity on the paper has passed. When the closure on the paper is signed, close it from the closed paper."
            : "Issued on paper. The signatures, gas tests and extensions are kept on the paper, not approved here.",
      state: closed ? "done" : cancelled ? "stopped" : "current",
    },
    cancelled
      ? { title: "Cancelled", detail: cancelledAt ? plantTimeText(cancelledAt) : "", state: "stopped" }
      : {
          title: lateSubmitted ? "Recorded directly as closed" : closedFromPaper ? "Closed from the scanned closed paper" : closed ? "Closed on paper" : "Close from the closed paper",
          detail: closed
            ? [lateSubmitted ? "Late submitted: closed on the paper before it was scanned"
                : closedFromPaper ? `by ${closedFromPaper.byName}` : "Already closed on the paper when it was digitised",
               plantTimeText(closedFromPaper?.at ?? closedAt), outcomeText].filter(Boolean).join(" · ")
            : "Scan the closed paper permit when the closure is signed. Anything missing on the paper is an alert and is recorded with the closure.",
          state: closed ? "done" : "todo",
        },
  ];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <FileScan size={18} /> Paper permit
          {lateSubmitted && <Badge className="border-amber-300 bg-amber-50 text-amber-800">Late submitted</Badge>}
        </CardTitle>
        <CardDescription>Run on paper: nothing is approved in the tool.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-3 sm:grid-cols-3">
          {steps.map((s, i) => (
            <li key={i} className={cn("flex gap-2 rounded-lg border px-3 py-2",
              s.state === "current" ? "border-primary-300 bg-primary-50" : s.state === "stopped" ? "border-rose-200 bg-rose-50" : "border-slate-200")}>
              <span className="mt-0.5 shrink-0">
                {s.state === "done" ? <CheckCircle2 size={16} className="text-emerald-600" />
                  : s.state === "stopped" ? <Ban size={16} className="text-rose-600" />
                    : s.state === "current" ? <Circle size={16} className="fill-primary-200 text-primary-700" />
                      : <Lock size={16} className="text-slate-400" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-800">{s.title}</span>
                {s.detail && <span className="block text-xs text-slate-600">{s.detail}</span>}
              </span>
            </li>
          ))}
        </ol>
        {closedFromPaper?.notes && closedFromPaper.notes.length > 0 && (
          <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <div className="font-medium">Noted when it was closed from the paper</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{closedFromPaper.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
