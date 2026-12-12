"use client";

// The notices of the Common Work Permit on one line: closed it only says how many there
// are ("3 alerts"), and a click opens them (client, 2026-12-12). They are the printed
// "Very Important" notes, the printed emergency notice and, on a new permit, the server's
// check of the form. Points that stop the permit being sent are also counted in red on the
// closed line, so a greyed-out button never goes unexplained.

import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { SECTION_LABEL, issuesBySection, type Issue, type JslDefinition } from "@/lib/ptw/jsl-cwp";

export function FormAlerts({ def, issues = [], check, children }: {
  def: JslDefinition;
  issues?: Issue[];
  /** The server's check of a form being filled in; left out on a saved permit. */
  check?: { checking: boolean; verified: boolean };
  /** Shown at the right of the line: the submit button. */
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warning");
  const hasImportant = !!def.importantNotes?.length;
  const count = issues.length + (hasImportant ? 1 : 0) + (def.emergencyNote ? 1 : 0);
  const status = check?.checking ? "Checking the form…"
    : check && !check.verified ? "The form could not be checked just now. It is checked again when you submit."
    : null;

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {count > 0 && (
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline"
                className={errs.length ? "border-rose-300 text-rose-800" : "border-amber-300 text-amber-900"}>
                <AlertTriangle size={14} aria-hidden /> {count} alert{count === 1 ? "" : "s"}
                <ChevronDown size={14} aria-hidden className={cn("transition-transform", open && "rotate-180")} />
              </Button>
            </CollapsibleTrigger>
          )}
          {errs.length > 0 && <span className="text-sm font-medium text-rose-800">{errs.length} to complete</span>}
          {check?.verified && !issues.length && (
            <span className="flex items-center gap-1 text-sm text-emerald-800"><CheckCircle2 size={14} aria-hidden /> The form is complete</span>
          )}
          {status && <span className="text-xs text-slate-600">{status}</span>}
        </div>
        {children && <div className="ml-auto">{children}</div>}
      </div>
      <CollapsibleContent className="space-y-2">
        {issues.length > 0 && <IssueList errs={errs} warns={warns} />}
        {hasImportant && <ImportantNotes def={def} />}
        {def.emergencyNote && <EmergencyNote def={def} />}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The server's points, grouped by section of the form. */
function IssueList({ errs, warns }: { errs: Issue[]; warns: Issue[] }) {
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="font-medium">
        {errs.length ? `${errs.length} thing${errs.length === 1 ? "" : "s"} to complete` : "Points for the issuer to note"}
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
