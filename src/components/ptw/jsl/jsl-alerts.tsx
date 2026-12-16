"use client";

// The notices of the Common Work Permit behind one button: closed it only says how many there
// are ("3 alerts"), and a click opens them in a pop-up (client, 2026-12-12; pop-up 2026-12-16).
// They are the printed "Very Important" notes, the printed emergency notice and, on a new permit,
// the server's check of the form. A scanned paper permit also opens the pop-up by itself once the
// scan has been checked, listing what is still to fill in; on paper these are alerts only, they
// never stop the permit (client, 2026-12-16). Points that do stop a permit made in the tool are
// counted in red on the closed line, so a greyed-out button never goes unexplained.

import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { SECTION_LABEL, issuesBySection, type Issue, type JslDefinition } from "@/lib/ptw/jsl-cwp";

/** The pop-up the alerts are read in: a scrolling list and one button to close it and go on. */
export function AlertsDialog({ open, onOpenChange, title, description, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-3">
        <DialogHeader className="pr-6">
          <DialogTitle className="flex items-center gap-2 text-base">
            <AlertTriangle size={18} className="shrink-0 text-amber-600" aria-hidden /> {title}
          </DialogTitle>
          {description && <DialogDescription className="text-sm">{description}</DialogDescription>}
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 space-y-2 overflow-y-auto px-1">{children}</div>
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>OK, continue</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FormAlerts({ def, issues = [], check, children, open: openProp, onOpenChange, issuesTitle, note }: {
  def: JslDefinition;
  issues?: Issue[];
  /** The server's check of a form being filled in; left out on a saved permit. */
  check?: { checking: boolean; verified: boolean };
  /** Shown at the right of the line: the submit button. */
  children?: React.ReactNode;
  /** The pop-up, when the page opens it itself (after a scan); otherwise only the button does. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Heading of the form's points when none of them stops the permit. */
  issuesTitle?: string;
  /** A line at the top of the pop-up. */
  note?: React.ReactNode;
}) {
  const [openSelf, setOpenSelf] = useState(false);
  const open = openProp ?? openSelf;
  const setOpen = onOpenChange ?? setOpenSelf;
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warning");
  const hasImportant = !!def.importantNotes?.length;
  const count = issues.length + (hasImportant ? 1 : 0) + (def.emergencyNote ? 1 : 0);
  const status = check?.checking ? "Checking the form…"
    : check && !check.verified ? "The form could not be checked just now. It is checked again when you submit."
    : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {count > 0 && (
            <Button type="button" variant="outline" onClick={() => setOpen(true)} aria-haspopup="dialog"
              className={errs.length ? "border-rose-300 text-rose-800" : "border-amber-300 text-amber-900"}>
              <AlertTriangle size={14} aria-hidden /> {count} alert{count === 1 ? "" : "s"}
            </Button>
          )}
          {errs.length > 0 && <span className="text-sm font-medium text-rose-800">{errs.length} to complete</span>}
          {check?.verified && !issues.length && (
            <span className="flex items-center gap-1 text-sm text-emerald-800"><CheckCircle2 size={14} aria-hidden /> The form is complete</span>
          )}
          {status && <span className="text-xs text-slate-600">{status}</span>}
        </div>
        {children && <div className="ml-auto">{children}</div>}
      </div>
      {count > 0 && (
        <AlertsDialog open={open} onOpenChange={setOpen} title={`${count} alert${count === 1 ? "" : "s"}`} description={note}>
          {issues.length > 0 && <IssueList errs={errs} warns={warns} title={issuesTitle} />}
          {hasImportant && <ImportantNotes def={def} />}
          {def.emergencyNote && <EmergencyNote def={def} />}
        </AlertsDialog>
      )}
    </div>
  );
}

/** The server's points, grouped by section of the form. */
function IssueList({ errs, warns, title }: { errs: Issue[]; warns: Issue[]; title?: string }) {
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="font-medium">
        {errs.length ? `${errs.length} thing${errs.length === 1 ? "" : "s"} to complete` : title ?? "Points for the issuer to note"}
        {warns.length && errs.length ? ` · ${warns.length} to note` : ""}
      </div>
      {Object.entries(issuesBySection([...errs, ...warns])).map(([section, points]) => (
        <div key={section}>
          <div className="text-xs font-semibold uppercase tracking-wide text-amber-800">{SECTION_LABEL[section] ?? section}</div>
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {points.map((i, n) => (
              <li key={n} className={cn(i.severity === "warning" && "text-slate-700")}>{i.message}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** "Very Important:" at the foot of the front (final form). */
function ImportantNotes({ def }: { def: JslDefinition }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="font-medium">Very important</div>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs">
        {def.importantNotes?.map((n) => <li key={n}>{n}</li>)}
      </ol>
    </div>
  );
}

function EmergencyNote({ def }: { def: JslDefinition }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div>
        <div>{def.emergencyNote}</div>
        {def.emergencyContacts.length > 0 && (
          <div className="mt-0.5 text-xs">
            {def.emergencyContacts.map((c) => `${c.unit}: ${c.numbers.join(" / ")}`).join(" · ")}
          </div>
        )}
      </div>
    </div>
  );
}
