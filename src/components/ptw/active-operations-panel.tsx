"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon,
  Clock,
  FlaskConical,
  Loader2,
  Plus,
  Send,
  Timer,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { UserPicker } from "@/components/ui/user-picker";
import { readApiError } from "@/lib/client-errors";
import { formatDateTime, parseApiDate } from "@/lib/utils";
import {
  EvidenceCapture,
  evidenceComplete,
  evidencePayload,
  useEvidenceCapture,
} from "@/components/ptw/evidence-capture";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Checkbox } from "@/components/ui/checkbox";

type GasParam = { parameter: string; lowLimit?: number; highLimit?: number; unit?: string };
type GasStatus = {
  hasGasPlan: boolean;
  refreshFrequencyMinutes?: number;
  parametersToTest?: GasParam[] | null;
  instrumentSerial?: string | null;
  lastReadingAt?: string | null;
  lastIsExceedance?: boolean;
  refreshDueBy?: string | null;
};

type CrewMember = {
  id: string;
  userId: string;
  role: string;
  removedAt: string | Date | null;
  user: { id: string; name: string; designation?: string | null };
};

type Extension = {
  id: string;
  newValidTo: string | Date;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  approverComments?: string | null;
};

export function ActiveOperationsPanel({
  permitId,
  plantId,
  status,
  validTo,
  type,
  workCrew,
  extensions,
  canAct,
  canDecideExtension,
  canRequestExtension,
  jslExtension = null,
}: {
  permitId: string;
  plantId: string;
  status: string;
  validTo: string | Date;
  type: string;
  workCrew: CrewMember[];
  extensions: Extension[];
  canAct: boolean;
  /** May approve/reject a pending extension. MUST mirror the backend rule in
   *  `decide_extension` (Issuer / Safety Officer / Plant Head / HSE / Admin) —
   *  gating this on the narrower suspend/resume role hid the decision buttons
   *  from a Plant Head the backend would have accepted. */
  canDecideExtension: boolean;
  /** May raise an extension request. Defaults to canAct. JSL permits widen it
   *  to the receiver, who fills the paper's handover / extension row. */
  canRequestExtension?: boolean;
  /** JSL Common Work Permit: extensions are 4 h in total, same workers only, and
   *  gas re-tests go in the form's own gas log (so the generic section is hidden). */
  jslExtension?: { maxHours: number; heading: string } | null;
}) {
  const live = status === "ACTIVE" || status === "SUSPENDED";
  // EXPIRED keeps a reduced panel. An extension request exists precisely
  // BECAUSE the validity window is running out, so hiding the whole panel the
  // moment the permit expired took the pending request's Approve/Reject with
  // it — the request could then never be decided by anyone, in any role.
  // Gas testing and crew changes have no meaning on an expired permit and stay
  // hidden; deciding an outstanding extension is the one thing that does.
  const hasPendingExtension = extensions.some((e) => e.status === "PENDING");
  const expiredWithPending = status === "EXPIRED" && hasPendingExtension;
  if (!live && !expiredWithPending) return null;

  const requiresGasTest = live && !jslExtension && (type === "HOT_WORK" || type === "CONFINED_SPACE");

  return (
    <div className="space-y-4">
      <ValidityCountdown validTo={validTo} status={status} />
      {requiresGasTest && (
        <GasTestSection permitId={permitId} active={status === "ACTIVE"} />
      )}
      <ExtensionSection
        permitId={permitId}
        validTo={validTo}
        extensions={extensions}
        canDecide={canDecideExtension}
        canRequest={live && (canRequestExtension ?? canAct)}
        permitLive={live}
        jsl={jslExtension}
      />
      {live && (
        <CrewChangeSection permitId={permitId} plantId={plantId} crew={workCrew} canAct={canAct} />
      )}
    </div>
  );
}

// ─── Validity countdown ───────────────────────────────────────────────

function ValidityCountdown({ validTo, status }: { validTo: string | Date; status: string }) {
  const target = parseApiDate(validTo).getTime();
  // No clock until mounted: the server render and the first browser render must
  // match (a ticking value read on both sides never does).
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const remaining = now === null ? 1 : target - now;
  const expired = now !== null && remaining <= 0;
  const hours = Math.floor(Math.abs(remaining) / 3_600_000);
  const minutes = Math.floor((Math.abs(remaining) % 3_600_000) / 60_000);
  const seconds = Math.floor((Math.abs(remaining) % 60_000) / 1_000);

  const isWarn = now !== null && !expired && remaining < 30 * 60_000;

  return (
    <Card
      className={[
        "border-2",
        expired
          ? "border-rose-300 bg-rose-50"
          : isWarn
          ? "border-amber-300 bg-amber-50"
          : "border-emerald-200 bg-emerald-50",
      ].join(" ")}
    >
      <CardContent className="p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Timer
            size={28}
            className={
              expired ? "text-rose-700" : isWarn ? "text-amber-700" : "text-emerald-700"
            }
          />
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              {expired ? "Permit expired" : "Time remaining"}
            </div>
            <div
              className={[
                "font-mono text-2xl font-semibold tabular-nums",
                expired
                  ? "text-rose-800"
                  : isWarn
                  ? "text-amber-800"
                  : "text-emerald-800",
              ].join(" ")}
            >
              {now === null ? "--:--:--" : (
                <>
                  {expired ? "-" : ""}
                  {String(hours).padStart(2, "0")}:{String(minutes).padStart(2, "0")}:
                  {String(seconds).padStart(2, "0")}
                </>
              )}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-slate-500">Valid till</div>
          <div className="text-sm font-medium text-slate-800">
            {formatDateTime(parseApiDate(validTo))}
          </div>
          {status === "SUSPENDED" && (
            <Badge className="bg-amber-100 text-amber-800 border-amber-200 mt-1 text-[10px]">
              Currently suspended
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Gas test section ─────────────────────────────────────────────────

function GasTestSection({ permitId, active }: { permitId: string; active: boolean }) {
  const [status, setStatus] = useState<GasStatus | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [instrument, setInstrument] = useState("");
  const router = useRouter();

  async function reload() {
    const r = await fetch(`/api/ptw/${permitId}/gas-test/status`);
    if (r.ok) setStatus(await r.json());
  }
  useEffect(() => {
    reload();
  }, [permitId]);

  const refreshDue = status?.refreshDueBy ? parseApiDate(status.refreshDueBy).getTime() : null;
  const overdue = refreshDue !== null && refreshDue < Date.now();

  async function submit() {
    if (!status?.parametersToTest) return;
    const readings = status.parametersToTest
      .map((p) => ({
        parameter: p.parameter,
        value: parseFloat(values[p.parameter] || ""),
      }))
      .filter((r) => !Number.isNaN(r.value));
    if (readings.length !== (status.parametersToTest?.length ?? 0)) {
      setError("Enter a numeric value for every parameter.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const r = await fetch(`/api/ptw/${permitId}/gas-test/reading`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          readings,
          instrumentSerial: instrument || status?.instrumentSerial || null,
          isPreEntry: !status?.lastReadingAt,
        }),
      });
      if (r.ok) {
        setShowForm(false);
        setValues({});
        await reload();
        router.refresh();
        return;
      }
      setError(await readApiError(r, "Failed to save reading"));
    } finally {
      setSubmitting(false);
    }
  }

  if (!status?.hasGasPlan) {
    return null;
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <FlaskConical size={16} /> Gas Test Refresh
        </CardTitle>
        <CardDescription className="text-xs">
          Refresh every {status.refreshFrequencyMinutes} min while crew is in the area.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid sm:grid-cols-3 gap-2 text-xs">
          <div className="p-2 rounded-md border bg-slate-50">
            <div className="text-[10px] uppercase text-slate-500">Last reading</div>
            <div className="font-medium">
              {status.lastReadingAt
                ? formatDateTime(parseApiDate(status.lastReadingAt))
                : "— none yet —"}
            </div>
          </div>
          <div
            className={[
              "p-2 rounded-md border",
              overdue ? "bg-rose-50 border-rose-200" : "bg-slate-50",
            ].join(" ")}
          >
            <div className="text-[10px] uppercase text-slate-500">Next due</div>
            <div className="font-medium">
              {status.refreshDueBy
                ? formatDateTime(parseApiDate(status.refreshDueBy))
                : "—"}
            </div>
            {overdue && (
              <div className="text-[10px] text-rose-700 mt-0.5 flex items-center gap-1">
                <Clock size={10} /> Overdue
              </div>
            )}
          </div>
          <div className="p-2 rounded-md border bg-slate-50">
            <div className="text-[10px] uppercase text-slate-500">Instrument</div>
            <div className="font-medium">{status.instrumentSerial ?? "—"}</div>
          </div>
        </div>

        {status.lastIsExceedance && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-2 flex items-start gap-1.5">
            <AlertOctagon size={14} className="mt-0.5 shrink-0" />
            <span>
              Last reading was an exceedance. Permit auto-suspended pending a fresh site safety check.
            </span>
          </div>
        )}

        {!showForm && active && (
          <Button size="sm" variant="outline" onClick={() => setShowForm(true)}>
            <Plus size={14} /> Record Reading
          </Button>
        )}

        {showForm && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(status.parametersToTest ?? []).map((p) => (
                <div key={p.parameter} className="space-y-1">
                  <Label className="text-[11px]">
                    {p.parameter} {p.unit ? `(${p.unit})` : ""}
                  </Label>
                  <Input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    value={values[p.parameter] ?? ""}
                    onChange={(e) =>
                      setValues((v) => ({ ...v, [p.parameter]: e.target.value }))
                    }
                    placeholder={
                      p.lowLimit !== undefined && p.highLimit !== undefined
                        ? `${p.lowLimit}–${p.highLimit}`
                        : ""
                    }
                  />
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Instrument serial</Label>
              <Input
                value={instrument}
                onChange={(e) => setInstrument(e.target.value)}
                placeholder={status.instrumentSerial ?? "Defaults to plan instrument"}
              />
            </div>
            {error && <div className="text-xs text-rose-700">{error}</div>}
            <div className="flex gap-2">
              <Button size="sm" onClick={submit} disabled={submitting}>
                {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Save Reading
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowForm(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Extension section ────────────────────────────────────────────────

function ExtensionSection({
  permitId,
  validTo,
  extensions,
  canDecide,
  canRequest,
  permitLive,
  jsl = null,
}: {
  permitId: string;
  validTo: string | Date;
  extensions: Extension[];
  /** May approve/reject a pending request. */
  canDecide: boolean;
  /** May raise a NEW request. The backend rejects "Cannot extend a EXPIRED
   *  permit", so the form is not offered once the window has closed. */
  canRequest: boolean;
  permitLive: boolean;
  jsl?: { maxHours: number; heading: string } | null;
}) {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const [sameWorkers, setSameWorkers] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  // Closed-loop rebuild: extension request + decision are lifecycle actions —
  // GPS + signature evidence required (photo optional).
  const evidenceState = useEvidenceCapture();
  const evidenceReady = evidenceComplete(evidenceState, {
    requirePhoto: false,
    requireDeclaration: false,
  });

  const pending = extensions.filter((e) => e.status === "PENDING");

  async function request() {
    setBusy(true);
    setError("");
    try {
      const isoTo = new Date(`${newDate}T${newTime || "23:59"}:00`).toISOString();
      const r = await fetch(`/api/ptw/${permitId}/active/extension`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newValidTo: isoTo, reason, evidence: evidencePayload(evidenceState),
          ...(jsl ? { sameWorkers } : {}),
        }),
      });
      if (r.ok) {
        setShow(false);
        setReason("");
        router.refresh();
        return;
      }
      setError(await readApiError(r, "Failed to request extension"));
    } finally {
      setBusy(false);
    }
  }

  async function decide(extId: string, d: "APPROVED" | "REJECTED") {
    setBusy(true);
    try {
      const r = await fetch(`/api/ptw/${permitId}/active/extension/${extId}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: d, evidence: evidencePayload(evidenceState) }),
      });
      if (r.ok) {
        setDecidingId(null);
        router.refresh();
      } else setError(await readApiError(r, "Failed to decide extension"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Clock size={16} /> Extensions
        </CardTitle>
        <CardDescription className="text-xs">
          Current validity ends {formatDateTime(parseApiDate(validTo))}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {extensions.length > 0 ? (
          <div className="space-y-1.5">
            {extensions.map((e) => (
              <div
                key={e.id}
                className="flex items-center justify-between gap-2 p-2 rounded-md border border-slate-200 bg-white text-xs"
              >
                <div>
                  <div className="font-medium">
                    Until {formatDateTime(parseApiDate(e.newValidTo))}
                  </div>
                  <div className="text-slate-600 truncate max-w-md">{e.reason}</div>
                </div>
                {e.status === "PENDING" && canDecide ? (
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      onClick={() => { setDecision("APPROVED"); setDecidingId(e.id); }}
                      disabled={busy}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => { setDecision("REJECTED"); setDecidingId(e.id); }}
                      disabled={busy}
                    >
                      Reject
                    </Button>
                  </div>
                ) : (
                  <Badge
                    className={
                      e.status === "APPROVED"
                        ? "bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px]"
                        : e.status === "REJECTED"
                        ? "bg-rose-100 text-rose-700 border-rose-200 text-[10px]"
                        : "bg-amber-100 text-amber-700 border-amber-200 text-[10px]"
                    }
                  >
                    {e.status}
                  </Badge>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-500">No extension requests yet.</div>
        )}

        {decidingId && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="text-xs font-medium text-slate-700">
              {decision === "APPROVED" ? "Approve" : "Reject"} this extension —
              field evidence is recorded on the permit's audit trail.
            </div>
            <EvidenceCapture permitId={permitId} requirePhoto={false} state={evidenceState} />
            {error && <div className="text-xs text-rose-700">{error}</div>}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => decide(decidingId, decision)} disabled={busy || !evidenceReady}>
                Confirm {decision === "APPROVED" ? "Approval" : "Rejection"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDecidingId(null)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {!show && !decidingId && pending.length === 0 && canRequest && (
          <Button size="sm" variant="outline" onClick={() => setShow(true)}>
            <Plus size={14} /> Request Extension
          </Button>
        )}

        {!permitLive && pending.length > 0 && (
          <p className="text-xs text-slate-600">
            This permit has expired with an extension still awaiting a decision. Approving it
            restores the validity window; rejecting it leaves the permit expired and it must be
            closed out. No new extension can be raised while the permit is expired.
          </p>
        )}

        {show && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="grid sm:grid-cols-2 gap-2">
              <div>
                <Label className="text-[11px]">New end date</Label>
                <Input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                />
              </div>
              <div>
                <Label className="text-[11px]">New end time</Label>
                <Input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label className="text-[11px]">Reason *</Label>
              <Textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why does this permit need more time?"
              />
            </div>
            {jsl && (
              <div className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                <div>{jsl.heading}. Up to {jsl.maxHours} h in total beyond the permit&apos;s original end; record a fresh gas test first where one is needed.</div>
                <Label className="flex items-start gap-2 text-xs font-normal text-amber-900">
                  <Checkbox checked={sameWorkers} onChange={(e) => setSameWorkers(e.target.checked)} className="mt-0.5" />
                  The workers are the same as on the permit.
                </Label>
              </div>
            )}
            <EvidenceCapture permitId={permitId} requirePhoto={false} state={evidenceState} />
            {error && <div className="text-xs text-rose-700">{error}</div>}
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={request}
                disabled={busy || !newDate || reason.length < 5 || !evidenceReady || (!!jsl && !sameWorkers)}
              >
                Submit Request
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShow(false)}
                disabled={busy}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Crew change section ──────────────────────────────────────────────

function CrewChangeSection({
  permitId,
  plantId,
  crew,
  canAct,
}: {
  permitId: string;
  plantId: string;
  crew: CrewMember[];
  canAct: boolean;
}) {
  const router = useRouter();
  const [showAdd, setShowAdd] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeReason, setRemoveReason] = useState("");
  const [pickedUser, setPickedUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const active = crew.filter((c) => !c.removedAt);
  const removed = crew.filter((c) => !!c.removedAt);

  async function add() {
    if (!pickedUser) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/ptw/${permitId}/active/crew`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: pickedUser, role: "WORKER" }),
      });
      if (r.ok) {
        setShowAdd(false);
        setPickedUser(null);
        router.refresh();
        return;
      }
      setError(await readApiError(r, "Failed to add crew"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(crewId: string) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/ptw/${permitId}/active/crew/${crewId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: removeReason || "Removed mid-permit" }),
      });
      if (r.ok) {
        setRemoving(null);
        setRemoveReason("");
        router.refresh();
        return;
      }
      setError(await readApiError(r, "Failed to remove crew"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <UserPlus size={16} /> Crew on Site
        </CardTitle>
        <CardDescription className="text-xs">
          Adding or removing crew mid-permit suspends the permit and forces a fresh site safety check.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {active.length === 0 && (
          <div className="text-xs text-slate-500">No active crew.</div>
        )}
        {active.map((c) => (
          <div
            key={c.id}
            className="flex items-center justify-between p-2 rounded-md border border-slate-200 bg-white text-xs"
          >
            <div>
              <div className="font-medium">{c.user.name}</div>
              <div className="text-slate-500">
                {c.role} {c.user.designation ? `· ${c.user.designation}` : ""}
              </div>
            </div>
            {canAct && removing !== c.id && (
              <Button size="sm" variant="outline" onClick={() => setRemoving(c.id)}>
                <UserMinus size={12} /> Remove
              </Button>
            )}
            {removing === c.id && (
              <div className="flex items-center gap-1">
                <Input
                  className="w-40 text-xs"
                  value={removeReason}
                  onChange={(e) => setRemoveReason(e.target.value)}
                  placeholder="Reason"
                />
                <Button size="sm" onClick={() => remove(c.id)} disabled={busy}>
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRemoving(null)}
                  disabled={busy}
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
        ))}

        {removed.length > 0 && (
          <Collapsible className="text-xs text-slate-500">
            <CollapsibleTrigger className="w-full cursor-pointer text-left">
              {removed.length} previously removed
            </CollapsibleTrigger>
            <CollapsibleContent>
            <ul className="space-y-1 mt-1">
              {removed.map((c) => (
                <li key={c.id} className="text-slate-500">
                  {c.user.name} — removed (line-through)
                </li>
              ))}
            </ul>
            </CollapsibleContent>
          </Collapsible>
        )}

        {canAct && !showAdd && (
          <Button size="sm" variant="outline" onClick={() => setShowAdd(true)}>
            <UserPlus size={12} /> Add Crew
          </Button>
        )}

        {showAdd && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
            <UserPicker
              value={pickedUser}
              onChange={(id) => setPickedUser(id)}
              filter={{ plantId: plantId || undefined }}
              placeholder="Search and add"
            />
            {error && <div className="text-xs text-rose-700">{error}</div>}
            <div className="flex gap-2">
              <Button size="sm" onClick={add} disabled={busy || !pickedUser}>
                Add
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setShowAdd(false);
                  setPickedUser(null);
                }}
                disabled={busy}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
