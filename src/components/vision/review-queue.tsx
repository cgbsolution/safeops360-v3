"use client";

// Review Queue (brief §7.1 screen 6 — designed for speed) and the phone
// triage layout (§7.3).
//
// Desktop: list (severity, then oldest first; saved views; filters; bulk
// reject) · media (annotated/clean keyframe, clip at 0.5×/1×/2×, event
// timeline, track count) · decision (editable draft, context, secondary
// findings). Keyboard: A / E / R (+1–8) / M / J / K — see lib/vision/review-keys.
// Time on the candidate is shown and sent as timeToDecisionMs.
//
// Phone (< md): a card stack — keyframe, draft summary, accept / reject.
//
// Every button is gated on GET /capabilities; the server re-checks REVIEW at
// the candidate's plant on every call. There is no bulk accept.

import * as React from "react";
import Link from "next/link";
import { BellRing, Check, ChevronLeft, ChevronRight, ExternalLink, GitMerge, PencilLine, RefreshCw, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { pickEvidence } from "@/lib/vision/evidence";
import { REJECT_REASON_LABEL, fmtAgo, label, stripAiMeta } from "@/lib/vision/format";
import { SAVED_VIEWS, bulkSelectable, buildBulkReject, isActionable, mergeTargets, needsSpotCheck, savedViewKey, sortQueue } from "@/lib/vision/queue";
import { canSubmitReject, initialKeyState, reduceKey, rejectBlockMessage, setNote, setReason, type KeyIntent, type QueueKeyState } from "@/lib/vision/review-keys";
import {
  REJECT_REASONS,
  SEVERITIES,
  type AreaOption,
  type CandidateDetail,
  type CandidateListItem,
  type CandidateQuery,
  type DraftObservation,
  type Paged,
  type PlantOption,
  type RejectReason,
  type ReviewBody,
  type ReviewEdits,
  type ReviewOutcome,
  type SecondaryFinding,
} from "@/lib/vision/types";
import { ClipPlayer, EvidenceImage, KeyframeViewer, SnapshotOnlyNote } from "./evidence";
import { PlantPicker } from "./controls";
import {
  CandidateHeadline,
  ContextPanel,
  DecisionTimer,
  DraftEditor,
  EventTimeline,
  KeyLegend,
  QueueRow,
  RejectPanel,
  SecondaryFindings,
  TrackSummary,
  draftIssues,
} from "./review-parts";
import { useAsync, useNow, usePlantParam, useUrlParams, useVisionCapabilities } from "./use-vision";
import { AccessNote, EmptyState, ErrorBox, Kbd, Loading, NoticeBox, Section, SeverityBadge, SupplementNotice } from "./ui";

const PAGE = 50;

/** Draft → editable fields. The template always fills these; enrichment may refine them. */
export function editsFromDraft(d: DraftObservation | null | undefined, c: CandidateListItem): ReviewEdits {
  return {
    title: d?.title ?? `${c.ruleName ?? label(c.ruleCode)} — ${c.areaName ?? "area"}`,
    description: d?.description ?? "",
    observationType: d?.observationType ?? "UNSAFE_ACT",
    categoryCode: d?.categoryCode ?? null,
    subCategoryCode: d?.subCategoryCode ?? null,
    severity: d?.severity ?? c.severity,
    areaId: d?.areaId ?? c.areaId ?? null,
    severityOverrideReason: d?.severityOverrideReason ?? null,
  };
}

const sameEdits = (a: ReviewEdits | null, b: ReviewEdits | null) =>
  !!a &&
  !!b &&
  a.title === b.title &&
  a.description === b.description &&
  a.observationType === b.observationType &&
  a.categoryCode === b.categoryCode &&
  a.subCategoryCode === b.subCategoryCode &&
  a.severity === b.severity &&
  a.areaId === b.areaId &&
  (a.severityOverrideReason ?? "") === (b.severityOverrideReason ?? "");

export function secondaryOf(d: CandidateDetail | null | undefined): SecondaryFinding[] {
  const draft = d?.draft ?? d?.draftObservationJson ?? null;
  if (draft?.secondaryFindings?.length) return draft.secondaryFindings;
  const enr = stripAiMeta(d?.enrichment ?? d?.enrichmentJson ?? null) as { findings?: SecondaryFinding[]; secondaryFindings?: SecondaryFinding[] } | null;
  return (enr?.secondaryFindings ?? enr?.findings ?? []).filter((f) => f && typeof f.title === "string");
}

function ageRange(age: string | null, range: string | null): { from?: string; to?: string } {
  const now = Date.now();
  const h = 3_600_000;
  const iso = (t: number) => new Date(t).toISOString();
  if (range === "today") {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return { from: d.toISOString() };
  }
  switch (age) {
    case "lt1h":
      return { from: iso(now - h) };
    case "1to4h":
      return { from: iso(now - 4 * h), to: iso(now - h) };
    case "4to24h":
      return { from: iso(now - 24 * h), to: iso(now - 4 * h) };
    case "gt24h":
      return { to: iso(now - 24 * h) };
    default:
      return {};
  }
}

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable) return true;
  return !!el.closest?.('[role="listbox"],[role="dialog"],[role="menu"],[role="combobox"],[cmdk-root]');
}

function BulkRejectDialog({ open, onOpenChange, ids, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; ids: string[]; onDone: () => void }) {
  const [reason, setReasonV] = React.useState<RejectReason | "">("");
  const [note, setNoteV] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (open) {
      setReasonV("");
      setNoteV("");
      setError(null);
    }
  }, [open]);
  const submit = async () => {
    const r = buildBulkReject(ids, reason, note);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await visionApi.bulkReject(r.body);
      onDone();
      onOpenChange(false);
    } catch (e: any) {
      setError(e?.message ?? "Bulk reject failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reject {ids.length} candidate{ids.length === 1 ? "" : "s"}</DialogTitle>
          <DialogDescription>One reason applies to all of them. Bulk accept is not offered: every accepted finding is checked one by one.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Reason (required)</Label>
            <Select value={reason} onValueChange={(v) => setReasonV(v as RejectReason)} aria-label="Reject reason" placeholder="Choose a reason">
              <SelectItem value="" disabled>
                Choose a reason
              </SelectItem>
              {REJECT_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {REJECT_REASON_LABEL[r]}
                </SelectItem>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-note">Note{reason === "OTHER" ? " (required)" : " (optional)"}</Label>
            <Textarea id="bulk-note" rows={2} value={note} onChange={(e) => setNoteV(e.target.value)} />
          </div>
          {error ? <p className="text-sm text-rose-700">{error}</p> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={submit} disabled={busy || !reason}>
            Reject {ids.length}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MergeDialog({
  open,
  onOpenChange,
  source,
  targets,
  onMerge,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  source: CandidateListItem | null;
  targets: CandidateListItem[];
  onMerge: (intoId: string) => Promise<void>;
}) {
  const [pick, setPick] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (open) {
      setPick(targets[0]?.id ?? null);
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source?.id]);
  const submit = async () => {
    if (!pick) return;
    setBusy(true);
    setError(null);
    try {
      await onMerge(pick);
      onOpenChange(false);
    } catch (e: any) {
      setError(e?.message ?? "Merge failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Merge {source?.number}</DialogTitle>
          <DialogDescription>Its events move into the candidate you pick (same camera and rule only). This one becomes Merged.</DialogDescription>
        </DialogHeader>
        {targets.length === 0 ? (
          <div className="text-sm text-slate-500">No other candidate from this camera and rule is in the list. Widen the filters to find one.</div>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-y-auto" role="radiogroup" aria-label="Merge into">
            {targets.map((t) => (
              <li key={t.id}>
                <Button
                  type="button"
                  variant="bare"
                  size="bare"
                  role="radio"
                  aria-checked={pick === t.id}
                  onClick={() => setPick(t.id)}
                  className={cn("flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs", pick === t.id ? "border-primary-400 bg-primary-50" : "border-slate-200 hover:bg-slate-50")}
                >
                  <SeverityBadge severity={t.severity} className="px-1.5 py-0 text-[10px]" />
                  <span className="font-mono">{t.number}</span>
                  <span className="truncate text-slate-600">
                    {t.zoneName ?? ""} · {fmtAgo(t.firstSeenAt)} · {t.eventCount} events
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {error ? <p className="text-sm text-rose-700">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !pick}>
            <GitMerge size={14} /> Merge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Phone triage card (§7.3): keyframe, draft summary, accept / reject. Pure. */
export function MobileTriageCard({
  c,
  draft,
  position,
  total,
  canReview,
  busy,
  acceptBlocked,
  onAccept,
  onReject,
  onPrev,
  onNext,
}: {
  c: CandidateListItem;
  draft: DraftObservation | null;
  position: number;
  total: number;
  canReview: boolean;
  busy?: boolean;
  acceptBlocked?: string | null;
  onAccept: () => void;
  onReject: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const spot = needsSpotCheck(c);
  const actionable = isActionable(c);
  return (
    <Card>
      <CardContent className="space-y-3 p-3">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            {position} of {total}
          </span>
          <span className="font-mono">{c.number}</span>
        </div>
        <EvidenceImage evidenceId={c.primaryEvidenceId ?? null} alt="Blurred keyframe" />
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <SeverityBadge severity={draft?.severity ?? c.severity} />
            <span className="text-sm font-semibold text-slate-900">{draft?.title ?? c.ruleName ?? label(c.ruleCode)}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {c.areaName ?? "Area"}
            {c.zoneName ? ` · ${c.zoneName}` : ""} · {fmtAgo(c.firstSeenAt)}
            {c.distinctTrackCount > 1 ? ` · ${c.distinctTrackCount} people` : ""}
          </div>
          {draft?.description ? <p className="mt-1 line-clamp-4 text-sm text-slate-700">{draft.description}</p> : null}
        </div>
        {c.escalationState === "NOTIFIED" || c.escalationState === "ESCALATED" ? <SupplementNotice compact /> : null}
        {acceptBlocked ? <div className="text-[11px] text-amber-700">{acceptBlocked}</div> : null}
        {canReview && actionable ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="destructive" className="h-12 text-base" onClick={onReject} disabled={busy}>
              <X size={18} /> {spot ? "Overturn" : "Reject"}
            </Button>
            <Button variant="success" className="h-12 text-base" onClick={onAccept} disabled={busy || !!acceptBlocked}>
              <Check size={18} /> {spot ? "Confirm" : "Accept"}
            </Button>
          </div>
        ) : !actionable ? (
          <div className="text-xs text-slate-500">Already decided.</div>
        ) : (
          <div className="text-xs text-slate-500">You can view but not review (VISION.REVIEW).</div>
        )}
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" onClick={onPrev} disabled={position <= 1}>
            <ChevronLeft size={14} /> Previous
          </Button>
          <Button asChild variant="link" size="sm">
            <Link href={`/vision/candidates/${c.id}`}>Details</Link>
          </Button>
          <Button variant="outline" size="sm" onClick={onNext} disabled={position >= total}>
            Next <ChevronRight size={14} />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function MobileRejectDialog({ open, onOpenChange, onSubmit, spot }: { open: boolean; onOpenChange: (o: boolean) => void; onSubmit: (r: RejectReason, note: string) => Promise<void>; spot: boolean }) {
  const [reason, setReasonV] = React.useState<RejectReason | null>(null);
  const [note, setNoteV] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (open) {
      setReasonV(null);
      setNoteV("");
    }
  }, [open]);
  const ok = canSubmitReject({ rejectReason: reason, note });
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{spot ? "Overturn: why was it wrong?" : "Reject: pick a reason"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-1.5">
          {REJECT_REASONS.map((r) => (
            <Button key={r} type="button" variant={reason === r ? "default" : "outline"} className="h-11 justify-start" onClick={() => setReasonV(r)}>
              {REJECT_REASON_LABEL[r]}
            </Button>
          ))}
        </div>
        {reason === "OTHER" ? <Textarea rows={2} value={note} onChange={(e) => setNoteV(e.target.value)} placeholder="Note (required for Other)" /> : null}
        <DialogFooter>
          <Button
            variant="destructive"
            className="h-11 w-full"
            disabled={!ok || busy}
            onClick={async () => {
              if (!reason) return;
              setBusy(true);
              try {
                await onSubmit(reason, note.trim());
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {spot ? "Overturn" : "Reject"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewQueueScreen({ plants, defaultPlantId }: { plants: PlantOption[]; defaultPlantId: string | null }) {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [plantId, setPlant] = usePlantParam(defaultPlantId);
  const [params, setParams] = useUrlParams();
  const view = savedViewKey(params.get("view"));
  const status = params.get("status") || null;
  const severity = params.get("severity") || null;
  const ruleCode = params.get("ruleCode") || null;
  const areaId = params.get("areaId") || null;
  const cameraId = params.get("cameraId") || null;
  const flag = params.get("flag") || null;
  const age = params.get("age") || null;
  const range = params.get("range") || null;
  const q = params.get("q") || "";
  // `ids` narrows the list to given findings (e.g. the ones from an analysed video); `select` opens one of them.
  const idsParam = params.get("ids") || "";
  const only = React.useMemo(() => (idsParam ? new Set(idsParam.split(",").filter(Boolean)) : null), [idsParam]);
  const [search, setSearch] = React.useState(q);
  React.useEffect(() => setSearch(q), [q]);

  const window_ = React.useMemo(() => ageRange(age, range), [age, range]);
  const query: CandidateQuery = {
    plantId,
    view: status ? null : view,
    status,
    severity,
    ruleCode,
    areaId,
    cameraId,
    flag,
    suppressed: view === "suppressed" ? "true" : null,
    q: q || null,
    limit: PAGE,
    ...window_,
  };
  const key = JSON.stringify(query);
  const caps = useVisionCapabilities(plantId);
  const canReview = caps.can("VISION.REVIEW");
  const list = useAsync<Paged<CandidateListItem>>(`queue:${key}`, () => visionApi.candidates(query), { pollMs: 30_000 });
  const areas = useAsync<AreaOption[]>(plantId ? `areas:${plantId}` : null, () => visionApi.areas(plantId!));
  // the camera filter's name, even when nothing is left in the list
  const filterCam = useAsync<{ name?: string | null }>(cameraId ? `camname:${cameraId}` : null, () => visionApi.camera(cameraId!));

  const [more, setMore] = React.useState<CandidateListItem[]>([]);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [decided, setDecided] = React.useState<Set<string>>(new Set());
  React.useEffect(() => {
    setMore([]);
    setCursor(null);
    setDecided(new Set());
  }, [key]);
  React.useEffect(() => {
    if (list.data && more.length === 0) setCursor(list.data.nextCursor ?? null);
  }, [list.data, more.length]);

  const items = React.useMemo(() => {
    const seen = new Set<string>();
    const all = [...(list.data?.items ?? []), ...more].filter((c) => {
      if (!c?.id || seen.has(c.id) || decided.has(c.id) || (only && !only.has(c.id))) return false;
      seen.add(c.id);
      return true;
    });
    return sortQueue(all);
  }, [list.data, more, decided, only]);

  const [selectedId, setSelectedId] = React.useState<string | null>(() => params.get("select"));
  const [lastIndex, setLastIndex] = React.useState(0);
  let index = items.findIndex((c) => c.id === selectedId);
  if (index < 0 && items.length) index = Math.min(lastIndex, items.length - 1);
  const selected = index >= 0 ? items[index] : null;
  React.useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id);
    if (index >= 0) setLastIndex(index);
  }, [selected, selectedId, index]);

  const detail = useAsync<CandidateDetail>(selected ? `cand:${selected.id}` : null, () => visionApi.candidate(selected!.id));
  const d = detail.data && selected && detail.data.id === selected.id ? detail.data : null;
  const draft = d?.draft ?? d?.draftObservationJson ?? null;
  // Keyed on the candidate id + its loaded draft, NOT the list row object: the
  // list is re-fetched every 30 s with fresh objects, and recomputing here would
  // reset a reviewer's in-progress edits mid-sentence.
  const selectedRef = React.useRef(selected);
  selectedRef.current = selected;
  const original = React.useMemo(
    () => (selectedRef.current ? editsFromDraft(draft, selectedRef.current) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, selected?.id]
  );
  const [edits, setEdits] = React.useState<ReviewEdits | null>(null);
  const [split, setSplit] = React.useState<number[]>([]);
  const [showIssues, setShowIssues] = React.useState(false);
  React.useEffect(() => {
    setEdits(original);
    setSplit([]);
    setShowIssues(false);
  }, [original]);

  const shownAt = React.useRef<number>(Date.now());
  React.useEffect(() => {
    shownAt.current = Date.now();
  }, [selected?.id]);
  const now = useNow(1000);

  const [ks, setKs] = React.useState<QueueKeyState>(initialKeyState());
  const [busy, setBusy] = React.useState(false);
  const [flash, setFlash] = React.useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = React.useState(false);
  const [bulkOpen, setBulkOpen] = React.useState(false);
  const [mobileReject, setMobileReject] = React.useState(false);
  const [checked, setChecked] = React.useState<Set<string>>(new Set());
  const titleRef = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => setKs((s) => ({ ...s, mode: "browse", rejectReason: null, note: "" })), [selected?.id]);

  const spot = selected ? needsSpotCheck(selected) : false;
  const reviewable = selected ? isActionable(selected) : false;
  const dirty = !!edits && !!original && !sameEdits(edits, original);
  const issues = edits ? draftIssues(edits, original?.severity ?? null) : [];
  const findings = secondaryOf(d);

  const afterDecision = (id: string, msg: string) => {
    setDecided((s) => new Set(s).add(id));
    setChecked((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });
    setSelectedId(null);
    toast({ title: msg, variant: "success" });
    setTimeout(() => list.reload(), 400);
  };

  const decide = async (body: ReviewBody, msg: string | ((r: ReviewOutcome) => string)): Promise<ReviewOutcome | null> => {
    if (!selected) return null;
    setBusy(true);
    setFlash(null);
    try {
      const r = (await visionApi.review(selected.id, { ...body, timeToDecisionMs: Math.max(0, Date.now() - shownAt.current) })) ?? {};
      afterDecision(selected.id, typeof msg === "function" ? msg(r) : msg);
      return r;
    } catch (e: any) {
      setFlash(e?.message ?? "Could not record the decision");
      return null;
    } finally {
      setBusy(false);
    }
  };

  // The observation the last accept raised — kept on screen so the reviewer can open it.
  const [raised, setRaised] = React.useState<{ vc: string; id: string; number: string | null; more: number } | null>(null);

  const accept = async () => {
    if (!selected || !edits || !canReview || !reviewable) return;
    if (spot) {
      await decide({ decision: "SPOT_CHECK_CONFIRM" }, `${selected.number} confirmed`);
      return;
    }
    if (issues.length) {
      setShowIssues(true);
      setKs((s) => ({ ...s, mode: "edit" }));
      setFlash("The draft needs editing before it can be accepted.");
      titleRef.current?.focus();
      return;
    }
    const vc = selected.number;
    const body: ReviewBody = dirty ? { decision: "ACCEPT_EDITED", edits } : { decision: "ACCEPT" };
    if (split.length) body.splitFindings = split.slice().sort((a, b) => a - b);
    const r = await decide(body, (o) => `${vc} accepted → ${o.observationNumber ?? "Safety Observation"}`);
    if (r?.observationId) setRaised({ vc, id: r.observationId, number: r.observationNumber ?? null, more: r.splitObservationIds?.length ?? 0 });
  };

  const reject = async (reason: RejectReason, note: string) => {
    if (!selected || !canReview || !reviewable) return;
    await decide(
      spot ? { decision: "SPOT_CHECK_OVERTURN", rejectReason: reason, ...(note ? { note } : {}) } : { decision: "REJECT", rejectReason: reason, ...(note ? { note } : {}) },
      `${selected.number} ${spot ? "overturned" : "rejected"} · ${REJECT_REASON_LABEL[reason]}`
    );
  };

  const handleIntent = (intent: KeyIntent) => {
    switch (intent.type) {
      case "accept":
        void accept();
        break;
      case "accept_edited":
        void accept();
        break;
      case "open_edit":
        setTimeout(() => titleRef.current?.focus(), 0);
        break;
      case "reject":
        void reject(intent.reason, intent.note);
        break;
      case "blocked":
        setFlash(intent.message);
        break;
      case "open_merge":
        setMergeOpen(true);
        break;
      case "select": {
        const c = items[intent.index];
        if (c) setSelectedId(c.id);
        break;
      }
      default:
        break;
    }
  };

  const stateRef = React.useRef({ ks, index, count: items.length, canReview, spot, reviewable, mergeOpen, bulkOpen, isMobile, busy });
  stateRef.current = { ks, index, count: items.length, canReview, spot, reviewable, mergeOpen, bulkOpen, isMobile, busy };
  const intentRef = React.useRef(handleIntent);
  intentRef.current = handleIntent;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = stateRef.current;
      if (st.isMobile || st.mergeOpen || st.bulkOpen || st.busy) return;
      const typing = isTypingTarget(e.target);
      const passthrough = e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey));
      if (typing && !passthrough) return;
      if (typing && e.key === "Escape") (e.target as HTMLElement).blur?.();
      const res = reduceKey({ ...st.ks, index: Math.max(0, st.index), count: st.count }, e, {
        canReview: st.canReview,
        spotCheck: st.spot,
        reviewable: st.reviewable,
      });
      if (res.intent.type !== "none") e.preventDefault();
      setKs(res.state);
      intentRef.current(res.intent);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const loadMore = async () => {
    if (!cursor) return;
    try {
      const r = await visionApi.candidates({ ...query, cursor });
      setMore((m) => [...m, ...(r.items ?? [])]);
      setCursor(r.nextCursor ?? null);
    } catch (e: any) {
      setFlash(e?.message ?? "Could not load more");
    }
  };

  const selectable = items.filter(bulkSelectable);
  const allChecked = selectable.length > 0 && selectable.every((c) => checked.has(c.id));
  const ev = pickEvidence(d?.evidence ?? [], selected?.primaryEvidenceId ?? null);

  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant to see camera findings.</AccessNote>;

  const filters = (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {SAVED_VIEWS.map((v) => (
          <Button
            key={v.key}
            type="button"
            size="sm"
            variant={!status && view === v.key ? "default" : "outline"}
            className="h-7 px-2 text-xs"
            title={v.hint}
            onClick={() => setParams({ view: v.key === "pending" ? null : v.key, status: null })}
          >
            {v.label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select value={severity ?? ""} onValueChange={(v) => setParams({ severity: v || null })} className="h-8 text-xs" aria-label="Severity">
          <SelectItem value="">Any severity</SelectItem>
          {SEVERITIES.slice().reverse().map((s) => (
            <SelectItem key={s} value={s}>
              {label(s)}
            </SelectItem>
          ))}
        </Select>
        <Select value={areaId ?? ""} onValueChange={(v) => setParams({ areaId: v || null })} className="h-8 text-xs" aria-label="Area">
          <SelectItem value="">All areas</SelectItem>
          {(areas.data ?? []).map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </Select>
      </div>
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          setParams({ q: search.trim() || null });
        }}
      >
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search number, camera, zone" className="h-8 text-xs" aria-label="Search candidates" />
        <Button type="submit" size="sm" variant="outline" className="h-8 px-2" aria-label="Search">
          <Search size={14} />
        </Button>
      </form>
      {status || ruleCode || cameraId || flag || age || range || q || only ? (
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
          {only ? (
            <Badge className="border-violet-200 bg-violet-50 text-violet-800">
              From a video · {only.size} finding{only.size === 1 ? "" : "s"}
            </Badge>
          ) : null}
          {cameraId ? (
            <Badge className="border-slate-200 bg-slate-100 text-slate-700">
              {filterCam.data?.name ?? items.find((c) => c.cameraId === cameraId)?.cameraName ?? "One camera"}
            </Badge>
          ) : null}
          {status ? <Badge className="border-slate-200 bg-slate-100 text-slate-700">{label(status)}</Badge> : null}
          {ruleCode ? <Badge className="border-slate-200 bg-slate-100 text-slate-700">{label(ruleCode)}</Badge> : null}
          {age ? <Badge className="border-slate-200 bg-slate-100 text-slate-700">Age {age}</Badge> : null}
          {range === "today" ? <Badge className="border-slate-200 bg-slate-100 text-slate-700">Today</Badge> : null}
          {flag ? <Badge className="border-slate-200 bg-slate-100 text-slate-700">{label(flag)}</Badge> : null}
          <Button size="sm" variant="link" className="h-auto p-0 text-[11px]" onClick={() => setParams({ status: null, ruleCode: null, cameraId: null, flag: null, age: null, range: null, q: null, severity: null, areaId: null, ids: null, select: null })}>
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );

  const listPane = (
    <Card className="flex min-h-0 flex-col overflow-hidden">
      <div className="space-y-2 border-b border-slate-100 p-3">
        {filters}
        <div className="flex items-center gap-2">
          <Checkbox
            checked={allChecked}
            indeterminate={!allChecked && selectable.some((c) => checked.has(c.id))}
            disabled={!canReview || selectable.length === 0}
            onCheckedChange={(v) => setChecked(v === true ? new Set(selectable.map((c) => c.id)) : new Set())}
            aria-label="Select all pending for bulk reject"
          />
          <span className="text-xs text-slate-500">
            {list.data ? `${items.length}${only ? ` of ${only.size}` : list.data.total != null ? ` of ${list.data.total}` : ""}` : "…"}
          </span>
          {canReview && checked.size ? (
            <Button size="sm" variant="destructive" className="ml-auto h-7 text-xs" onClick={() => setBulkOpen(true)}>
              Reject selected ({checked.size})
            </Button>
          ) : (
            <Button size="sm" variant="ghost" className="ml-auto h-7 px-2" onClick={list.reload} disabled={list.loading} aria-label="Refresh">
              <RefreshCw size={13} className={cn(list.loading && "animate-spin")} />
            </Button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.data ? (
          items.length === 0 ? (
            <EmptyState title={view === "suppressed" ? "Nothing suppressed" : "Queue is clear"} className="m-3 border-0">
              {view === "suppressed" ? "No candidate was rejected by context in this range." : "No camera finding is waiting for review with these filters."}
            </EmptyState>
          ) : (
            <>
              {items.map((c) => (
                <QueueRow
                  key={c.id}
                  c={c}
                  active={c.id === selected?.id}
                  checked={checked.has(c.id)}
                  selectable={canReview && bulkSelectable(c)}
                  onSelect={() => setSelectedId(c.id)}
                  onCheck={(v) =>
                    setChecked((s) => {
                      const n = new Set(s);
                      if (v) n.add(c.id);
                      else n.delete(c.id);
                      return n;
                    })
                  }
                />
              ))}
              {cursor ? (
                <div className="p-2">
                  <Button size="sm" variant="outline" className="w-full" onClick={loadMore}>
                    Load more
                  </Button>
                </div>
              ) : null}
            </>
          )
        ) : list.error ? null : (
          <Loading />
        )}
      </div>
    </Card>
  );

  // The detail is fresher than the list row (an escalation may have moved on).
  const escState = d?.escalation?.state ?? d?.escalationState ?? selected?.escalationState ?? "NONE";
  const mediaPane = selected ? (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <CandidateHeadline c={selected} />
        <div className="flex items-center gap-2">
          {reviewable ? <DecisionTimer ms={now - shownAt.current} /> : null}
          <Button asChild size="sm" variant="ghost" className="h-7 px-2">
            <Link href={`/vision/candidates/${selected.id}`} title="Full audit">
              <ExternalLink size={14} />
            </Link>
          </Button>
        </div>
      </div>
      {escState === "NOTIFIED" || escState === "ESCALATED" ? (
        <div className="space-y-2">
          <NoticeBox tone="bad" icon={<BellRing size={16} />}>
            <span className="mr-2">Real-time escalation {label(escState)} to the area&rsquo;s responsible people.</span>
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              disabled={busy}
              onClick={async () => {
                try {
                  await visionApi.ackEscalation(selected.id);
                  toast({ title: "Escalation acknowledged", variant: "success" });
                  list.reload();
                } catch (e: any) {
                  setFlash(e?.message ?? "Could not acknowledge");
                }
              }}
            >
              Acknowledge
            </Button>
          </NoticeBox>
          <SupplementNotice compact />
        </div>
      ) : selected.ruleCode === "SMOKE_FIRE" || selected.ruleCode === "PERSON_DOWN" ? (
        <SupplementNotice compact />
      ) : null}
      {detail.error && !d ? <ErrorBox error={detail.error} /> : null}
      <KeyframeViewer key={`kf-${selected.id}`} evidence={d?.evidence ?? []} primaryEvidenceId={selected.primaryEvidenceId ?? null} />
      {selected.source === "PATROL" && !ev.clip ? (
        <SnapshotOnlyNote />
      ) : (
        <>
          <ClipPlayer key={`clip-${selected.id}`} evidence={ev.clip} canDownload={caps.can("VISION_CLIP.DOWNLOAD")} />
          <EventTimeline events={d?.events ?? []} firstSeenAt={selected.firstSeenAt} lastSeenAt={selected.lastSeenAt} />
        </>
      )}
      <TrackSummary c={selected} />
    </div>
  ) : (
    <EmptyState title="Nothing selected">Pick a candidate from the list, or press J.</EmptyState>
  );

  const decisionPane = selected && edits ? (
    <div className="space-y-3">
      {flash ? <ErrorBox error={flash} className="mb-0" /> : null}
      {reviewable && canReview ? (
        ks.mode === "reject" ? (
          <RejectPanel
            reason={ks.rejectReason}
            note={ks.note}
            onReason={(r) => setKs((s) => setReason(s, r))}
            onNote={(n) => setKs((s) => setNote(s, n))}
            onSubmit={() => {
              if (!canSubmitReject(ks)) return setFlash(rejectBlockMessage(ks));
              const r = ks.rejectReason!;
              const n = ks.note.trim();
              setKs((s) => ({ ...s, mode: "browse", rejectReason: null, note: "" }));
              void reject(r, n);
            }}
            onCancel={() => setKs((s) => ({ ...s, mode: "browse", rejectReason: null, note: "" }))}
            canSubmit={canSubmitReject(ks)}
            busy={busy}
            blockedMessage={null}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="success" onClick={() => void accept()} disabled={busy}>
              <Check size={14} /> {spot ? "Confirm" : dirty ? "Accept edits" : "Accept"} <Kbd>A</Kbd>
            </Button>
            <Button variant="destructive" onClick={() => setKs((s) => ({ ...s, mode: "reject", rejectReason: null, note: "" }))} disabled={busy}>
              <X size={14} /> {spot ? "Overturn" : "Reject"} <Kbd>R</Kbd>
            </Button>
            {!spot ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    setKs((s) => ({ ...s, mode: "edit" }));
                    titleRef.current?.focus();
                  }}
                  disabled={busy}
                >
                  <PencilLine size={14} /> Edit <Kbd>E</Kbd>
                </Button>
                <Button variant="outline" onClick={() => setMergeOpen(true)} disabled={busy}>
                  <GitMerge size={14} /> Merge <Kbd>M</Kbd>
                </Button>
              </>
            ) : null}
          </div>
        )
      ) : !reviewable ? (
        <NoticeBox>
          {label(selected.status)}
          {selected.observationId ? (
            <>
              {" "}
              ·{" "}
              <Button asChild variant="link" size="bare" className="h-auto p-0 text-sm">
                <Link href={`/observations/${selected.observationId}`}>{selected.observationNumber ?? "open the observation"}</Link>
              </Button>
            </>
          ) : null}
        </NoticeBox>
      ) : (
        <NoticeBox tone="warn">You can view this queue but not decide (VISION.REVIEW at this plant).</NoticeBox>
      )}
      {spot ? (
        <NoticeBox>
          Auto-promoted sample. Confirm if the observation was right; overturn (with the reason) if it was not. Overturns count against the
          binding&rsquo;s spot-check precision.
        </NoticeBox>
      ) : null}
      <Section title={ks.mode === "edit" ? "Draft observation — editing" : "Draft observation"} className={cn("mb-0", ks.mode === "edit" && "ring-2 ring-primary-200")}>
        <div onFocusCapture={() => setKs((s) => (s.mode === "browse" && canReview && reviewable && !spot ? { ...s, mode: "edit" } : s))}>
        <DraftEditor
          value={edits}
          onChange={setEdits}
          plantId={plantId}
          originalSeverity={original?.severity ?? null}
          disabled={!canReview || !reviewable || spot || busy}
          titleRef={titleRef}
          issues={showIssues ? issues : undefined}
        />
        </div>
        {ks.mode === "edit" ? (
          <p className="mt-2 text-[11px] text-slate-500">
            <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> accepts with your edits · <Kbd>Esc</Kbd> stops editing
          </p>
        ) : null}
      </Section>
      <Section title="Context at the time" className="mb-0">
        <ContextPanel context={d?.context ?? d?.contextJson ?? null} flags={selected.contextFlags} suppressed={selected.suppressedByContext} suppressionReason={selected.suppressionReason} />
      </Section>
      <Section title="Additional findings" className="mb-0" description={d?.enrichmentStatus === "DISABLED" || selected.enrichmentStatus === "DISABLED" ? "Enrichment is off for this plant; only the triggering rule is reported." : undefined}>
        <SecondaryFindings findings={findings} selected={split} disabled={!canReview || !reviewable || spot} onToggle={(i, v) => setSplit((s) => (v ? [...s, i] : s.filter((x) => x !== i)))} />
      </Section>
    </div>
  ) : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <PlantPicker plants={plants} value={plantId} onChange={setPlant} />
        <div className="ml-auto hidden md:block">
          <KeyLegend />
        </div>
      </div>
      <ErrorBox error={list.error && list.data ? `${list.error}. Showing the last loaded list.` : list.error} />
      {raised ? (
        <NoticeBox tone="good" icon={<Check size={16} />} className="mb-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {raised.vc} accepted. Safety Observation <span className="font-semibold">{raised.number ?? ""}</span> raised
              {raised.more ? `, plus ${raised.more} more from its other findings` : ""}.
            </span>
            <Button asChild size="sm" className="h-7">
              <Link href={`/observations/${raised.id}`}>Open {raised.number ?? "the observation"}</Link>
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2" aria-label="Dismiss" onClick={() => setRaised(null)}>
              <X size={14} />
            </Button>
          </div>
        </NoticeBox>
      ) : null}

      {isMobile ? (
        <div className="space-y-3">
          {filters}
          {flash ? <ErrorBox error={flash} /> : null}
          {!list.data && !list.error ? (
            <Loading />
          ) : selected ? (
            <MobileTriageCard
              c={selected}
              draft={draft}
              position={index + 1}
              total={items.length}
              canReview={canReview}
              busy={busy}
              acceptBlocked={!spot && issues.length ? "This draft needs editing first; open it on a desktop." : null}
              onAccept={() => void accept()}
              onReject={() => setMobileReject(true)}
              onPrev={() => index > 0 && setSelectedId(items[index - 1].id)}
              onNext={() => index < items.length - 1 && setSelectedId(items[index + 1].id)}
            />
          ) : (
            <EmptyState title="Queue is clear">No camera finding is waiting for review.</EmptyState>
          )}
          <MobileRejectDialog open={mobileReject} onOpenChange={setMobileReject} spot={spot} onSubmit={(r, n) => reject(r, n)} />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)_24rem]">
          <div className="md:row-span-2 md:h-[calc(100vh-14rem)] xl:row-span-1">{listPane}</div>
          <div className="min-w-0">{mediaPane}</div>
          <div className="min-w-0 md:col-start-2 xl:col-start-3">{decisionPane}</div>
        </div>
      )}

      <MergeDialog
        open={mergeOpen}
        onOpenChange={(o) => {
          setMergeOpen(o);
          if (!o) setKs((s) => ({ ...s, mode: "browse" }));
        }}
        source={selected}
        targets={selected ? mergeTargets(selected, items) : []}
        onMerge={async (intoId) => {
          if (!selected) return;
          await visionApi.merge(selected.id, intoId);
          afterDecision(selected.id, `${selected.number} merged`);
        }}
      />
      <BulkRejectDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        ids={Array.from(checked)}
        onDone={() => {
          const ids = Array.from(checked);
          setDecided((s) => {
            const n = new Set(s);
            ids.forEach((i) => n.add(i));
            return n;
          });
          setChecked(new Set());
          setSelectedId(null);
          toast({ title: `${ids.length} candidate${ids.length === 1 ? "" : "s"} rejected`, variant: "success" });
          setTimeout(() => list.reload(), 400);
        }}
      />
    </div>
  );
}

