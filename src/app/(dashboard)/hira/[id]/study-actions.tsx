"use client";

// Moves a study through its lifecycle from the study page. The backend has
// always had submit / approve / activate; the page never called them, so a
// study raised from the UI stayed DRAFT for ever (2026-12-10, found while
// writing the JSL user manual). The server re-checks HIRA.UPDATE / HIRA.APPROVE
// and the from-status on every call; hiding a button is only UX.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { usePermission } from "@/components/auth/can";
import { parseApiError } from "@/lib/api-error";

type Step = { action: "submit" | "approve" | "activate"; label: string; hint: string; permission: string };

const NEXT_STEP: Record<string, Step> = {
  DRAFT: {
    action: "submit",
    label: "Start the study",
    hint: "Marks the study In progress while the team assesses each activity.",
    permission: "HIRA.UPDATE"
  },
  IN_PROGRESS: {
    action: "submit",
    label: "Send for team review",
    hint: "Entries are written. The team checks the assessment together.",
    permission: "HIRA.UPDATE"
  },
  TEAM_REVIEW: {
    action: "submit",
    label: "Send for approval",
    hint: "The team agrees. An approver (HSE Manager or Plant Head) signs it off.",
    permission: "HIRA.UPDATE"
  },
  APPROVAL_PENDING: {
    action: "approve",
    label: "Approve study",
    hint: "Approves the study and starts its review clock.",
    permission: "HIRA.APPROVE"
  },
  APPROVED: {
    action: "activate",
    label: "Make the study active",
    hint: "Puts the study in the live risk register.",
    permission: "HIRA.APPROVE"
  }
};

export function StudyStatusActions({
  studyId,
  status,
  entryCount,
  entriesNotApproved
}: {
  studyId: string;
  status: string;
  entryCount: number;
  entriesNotApproved: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const step = NEXT_STEP[status];
  const allowed = usePermission(step?.permission ?? "HIRA.UPDATE");
  if (!step || !allowed) return null;

  const blockedNoEntries = step.action === "submit" && status !== "DRAFT" && entryCount === 0;

  function run() {
    setError(null);
    startTransition(async () => {
      const res = await fetch(`/api/hira/studies/${studyId}/${step.action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      if (!res.ok) {
        setError(await parseApiError(res, "Could not move the study on"));
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Next step</div>
      <p className="mt-1 text-xs text-slate-600">{step.hint}</p>
      {step.action !== "submit" && entriesNotApproved > 0 && (
        <p className="mt-1 text-xs text-amber-800">
          {entriesNotApproved} of {entryCount} {entryCount === 1 ? "entry is" : "entries are"} not approved yet.
        </p>
      )}
      {blockedNoEntries && <p className="mt-1 text-xs text-amber-800">Add at least one entry first.</p>}
      <Button
        className="mt-2 w-full"
        variant={step.action === "submit" ? "default" : "success"}
        onClick={run}
        disabled={pending || blockedNoEntries}
      >
        {pending ? "Saving…" : step.label}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
