"use client";

// Review Queue leaves (brief §7.1 screen 6). Controlled and side-effect free
// except the STOP taxonomy / area lookups, so each renders from a payload.

import * as React from "react";
import Link from "next/link";
import { Clock, FileCheck, Lock, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { REJECT_REASON_LABEL, fmtAgo, fmtConfidence, fmtDateTime, fmtSpan, fmtTime, fmtTimer, hiraPpeNote, label } from "@/lib/vision/format";
import { isActionable, needsSpotCheck } from "@/lib/vision/queue";
import { KEY_LEGEND } from "@/lib/vision/review-keys";
import { zoneTypeLabel } from "@/lib/vision/rules";
import {
  REJECT_REASONS,
  SEVERITIES,
  type AreaOption,
  type CandidateContext,
  type CandidateListItem,
  type DetectionEvent,
  type ObservationType,
  type RejectReason,
  type ReviewEdits,
  type SecondaryFinding,
  type Severity,
  type StopCategory,
  type StopSubCategory,
} from "@/lib/vision/types";
import { Combobox } from "./controls";
import { useAsync } from "./use-vision";
import { CandidateStatusBadge, FlagChips, Kbd, SeverityBadge } from "./ui";

// ── list ──

export function QueueRow({
  c,
  active,
  checked,
  selectable,
  onSelect,
  onCheck,
}: {
  c: CandidateListItem;
  active: boolean;
  checked: boolean;
  selectable: boolean;
  onSelect: () => void;
  onCheck: (v: boolean) => void;
}) {
  return (
    <div className={cn("flex items-start gap-2 border-b border-slate-100 px-2 py-2", active ? "bg-primary-50" : "hover:bg-slate-50")}>
      <div className="pt-0.5">
        <Checkbox
          checked={checked}
          disabled={!selectable}
          onCheckedChange={(v) => onCheck(v === true)}
          aria-label={`Select ${c.number} for bulk reject`}
        />
      </div>
      <Button type="button" variant="bare" size="bare" onClick={onSelect} className="min-w-0 flex-1 rounded text-left" aria-current={active ? "true" : undefined}>
        <div className="flex items-center gap-1.5">
          <SeverityBadge severity={c.severity} className="px-1.5 py-0.5 text-[10px]" />
          <span className="truncate text-sm font-medium text-slate-900">{c.ruleName || label(c.ruleCode)}</span>
        </div>
        <div className="mt-0.5 truncate text-[11px] text-slate-500">
          {c.areaName ?? "Area"}
          {c.zoneName ? ` · ${c.zoneName}` : ""} · {c.cameraName ?? "camera"}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
          <span className="font-mono">{c.number}</span>
          <span>· {fmtAgo(c.firstSeenAt)}</span>
          {c.distinctTrackCount > 1 ? <span>· {c.distinctTrackCount} people</span> : null}
          {needsSpotCheck(c) ? <Badge className="border-primary-200 bg-primary-50 px-1.5 py-0 text-[10px] text-primary-800">Spot-check</Badge> : null}
          {!isActionable(c) ? <CandidateStatusBadge status={c.status} className="px-1.5 py-0 text-[10px]" /> : null}
          {c.escalationState === "NOTIFIED" || c.escalationState === "ESCALATED" ? (
            <Badge className="border-rose-200 bg-rose-50 px-1.5 py-0 text-[10px] text-rose-800">Escalated</Badge>
          ) : null}
        </div>
        {(c.contextFlags ?? []).length || c.suppressedByContext ? (
          <div className="mt-1">
            <FlagChips flags={c.contextFlags} suppressed={c.suppressedByContext} />
          </div>
        ) : null}
      </Button>
    </div>
  );
}

// ── centre pane ──

export function EventTimeline({ events, firstSeenAt, lastSeenAt }: { events: DetectionEvent[]; firstSeenAt: string; lastSeenAt: string }) {
  const start = Date.parse(firstSeenAt);
  const end = Math.max(Date.parse(lastSeenAt), start + 1000);
  const span = end - start;
  const sorted = events.slice().sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return (
    <div>
      <div className="relative h-6 rounded bg-slate-100" aria-label="Event timeline">
        {sorted.map((e) => {
          const s = Math.max(0, (Date.parse(e.startedAt) - start) / span);
          const en = Math.min(1, ((e.endedAt ? Date.parse(e.endedAt) : Date.parse(e.startedAt) + 1000) - start) / span);
          return (
            <div
              key={e.id}
              className="absolute top-1 h-4 rounded-sm bg-rose-400"
              style={{ left: `${s * 100}%`, width: `${Math.max(1, (en - s) * 100)}%` }}
              title={`${fmtTime(e.startedAt)}–${fmtTime(e.endedAt)} · track ${e.trackId ?? "—"} · ${fmtConfidence(e.peakConfidence)}`}
            />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>{fmtTime(firstSeenAt)}</span>
        <span>
          {sorted.length} event{sorted.length === 1 ? "" : "s"} over {fmtSpan(firstSeenAt, lastSeenAt)}
        </span>
        <span>{fmtTime(lastSeenAt)}</span>
      </div>
    </div>
  );
}

export function TrackSummary({ c }: { c: CandidateListItem }) {
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">People / tracks</div>
        <div className="text-lg font-bold tabular-nums text-slate-900">{c.distinctTrackCount}</div>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Events</div>
        <div className="text-lg font-bold tabular-nums text-slate-900">{c.eventCount}</div>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Peak confidence</div>
        <div className="text-lg font-bold tabular-nums text-slate-900">{fmtConfidence(c.peakConfidence)}</div>
      </div>
    </div>
  );
}

// ── right pane: context ──

export function ContextPanel({ context, flags, suppressed, suppressionReason }: { context: CandidateContext | null | undefined; flags?: string[] | null; suppressed?: boolean; suppressionReason?: string | null }) {
  const permits = context?.permits ?? [];
  const isolations = context?.isolations ?? [];
  const requiredPpe = context?.requiredPpe ?? [];
  return (
    <div className="space-y-3 text-xs">
      {(flags ?? []).length || suppressed ? (
        <div>
          <FlagChips flags={flags} suppressed={suppressed} />
          {suppressed && suppressionReason ? <div className="mt-1 text-slate-600">{label(suppressionReason)}: kept for audit, not raised.</div> : null}
        </div>
      ) : null}
      <div>
        <div className="mb-1 flex items-center gap-1 font-semibold text-slate-700">
          <FileCheck size={13} /> Active permits in this area
        </div>
        {permits.length === 0 ? (
          <div className="text-slate-500">No permit covered this area at the time.</div>
        ) : (
          <ul className="space-y-1">
            {permits.map((p) => (
              <li key={p.id} className="rounded border border-slate-200 px-2 py-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button asChild variant="link" size="bare" className="h-auto p-0 font-mono text-xs">
                    <Link href={`/ptw/${p.id}`}>{p.number ?? "Permit"}</Link>
                  </Button>
                  <span className="text-slate-700">{p.typeLabel ?? label(p.type)}</span>
                  {p.status ? <Badge className="border-slate-200 bg-slate-100 px-1.5 py-0 text-[10px] text-slate-700">{label(p.status)}</Badge> : null}
                  {p.live ? <Badge className="border-emerald-200 bg-emerald-50 px-1.5 py-0 text-[10px] text-emerald-800">Live</Badge> : null}
                  {p.hotWork ? (
                    <Badge className={cn("px-1.5 py-0 text-[10px]", p.fireWatchAssigned ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800")}>
                      Fire watch {p.fireWatchAssigned ? "assigned" : "not confirmed"}
                    </Badge>
                  ) : null}
                </div>
                {p.validFrom || p.validTo ? (
                  <div className="mt-0.5 text-slate-500">
                    {fmtDateTime(p.validFrom)} → {fmtDateTime(p.validTo)}
                  </div>
                ) : null}
                {(p.requiredPpe ?? p.ppeChecklist ?? []).length ? <div className="mt-0.5 text-slate-500">PPE: {(p.requiredPpe ?? p.ppeChecklist ?? []).join(", ")}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <div className="mb-1 flex items-center gap-1 font-semibold text-slate-700">
          <Lock size={13} /> Isolations (LOTO)
        </div>
        {isolations.length === 0 ? (
          <div className="text-slate-500">No active isolation on the zone&rsquo;s equipment.</div>
        ) : (
          <ul className="space-y-1">
            {isolations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-1.5 rounded border border-slate-200 px-2 py-1">
                <Button asChild variant="link" size="bare" className="h-auto p-0 font-mono text-xs">
                  <Link href={`/loto/executions/${i.id}`}>{i.number ?? "Lockout"}</Link>
                </Button>
                <span className="text-slate-700">{i.equipmentName ?? i.procedureName ?? ""}</span>
                {i.status ? <Badge className="border-slate-200 bg-slate-100 px-1.5 py-0 text-[10px] text-slate-700">{label(i.status)}</Badge> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <div className="mb-1 flex items-center gap-1 font-semibold text-slate-700">
          <Users size={13} /> PPE
        </div>
        {requiredPpe.length ? <div className="text-slate-700">Required here: {requiredPpe.join(", ")}</div> : null}
        <div className="text-slate-500">{hiraPpeNote(context)}</div>
        {context?.zoneGuidance ? <div className="mt-1 text-slate-500">Zone guidance: {context.zoneGuidance}</div> : null}
      </div>
    </div>
  );
}

// ── right pane: secondary findings ──

export function SecondaryFindings({
  findings,
  selected,
  onToggle,
  disabled,
}: {
  findings: SecondaryFinding[];
  selected: number[];
  onToggle: (i: number, v: boolean) => void;
  disabled?: boolean;
}) {
  if (!findings.length) return <div className="text-xs text-slate-500">No additional findings.</div>;
  return (
    <ul className="space-y-2">
      {findings.map((f, i) => (
        <li key={i} className="rounded border border-slate-200 p-2 text-xs">
          <div className="flex items-start gap-2">
            <Checkbox id={`split-${i}`} checked={selected.includes(i)} disabled={disabled} onCheckedChange={(v) => onToggle(i, v === true)} />
            <div className="min-w-0 flex-1">
              <Label htmlFor={`split-${i}`} className="text-xs font-medium text-slate-900">
                {f.title}
              </Label>
              {f.description ? <p className="mt-0.5 text-slate-600">{f.description}</p> : null}
              <div className="mt-0.5 flex flex-wrap gap-1 text-slate-500">
                {f.severity ? <SeverityBadge severity={f.severity} className="px-1.5 py-0 text-[10px]" /> : null}
                {f.categoryCode ? <span>{label(f.categoryCode)}</span> : null}
                {f.subCategoryCode ? <span>· {label(f.subCategoryCode)}</span> : null}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Split into a separate observation</div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

// ── right pane: draft editor ──

const OBS_TYPES: { value: ObservationType; label: string }[] = [
  { value: "UNSAFE_ACT", label: "Unsafe act" },
  { value: "UNSAFE_CONDITION", label: "Unsafe condition" },
  { value: "SAFE_ACT", label: "Safe act" },
  { value: "SAFE_CONDITION", label: "Safe condition" },
];

const axisOf = (t: ObservationType): "ACT" | "CONDITION" => (t === "UNSAFE_CONDITION" || t === "SAFE_CONDITION" ? "CONDITION" : "ACT");

/** STOP category / sub-category comboboxes over GET /api/observation-taxonomy. */
export function StopFields({
  observationType,
  categoryCode,
  subCategoryCode,
  onChange,
  disabled,
}: {
  observationType: ObservationType;
  categoryCode: string | null;
  subCategoryCode: string | null;
  onChange: (v: { categoryCode: string | null; subCategoryCode: string | null }) => void;
  disabled?: boolean;
}) {
  const axis = axisOf(observationType);
  const cats = useAsync<StopCategory[]>(`stop:${axis}`, () => visionApi.stopCategories(axis));
  const subs = useAsync<StopSubCategory[]>(categoryCode ? `stop:${axis}:${categoryCode}` : null, () => visionApi.stopSubCategories(axis, categoryCode!));
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="space-y-1">
        <Label className="text-xs">STOP category</Label>
        <Combobox
          options={(cats.data ?? []).map((c) => ({ value: c.categoryCode, label: c.categoryLabel, hint: c.stopReferenceCode ?? null }))}
          value={categoryCode}
          onChange={(v) => onChange({ categoryCode: v, subCategoryCode: null })}
          placeholder="Category"
          searchPlaceholder="Search categories"
          loading={cats.loading && !cats.data}
          disabled={disabled}
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Sub-category</Label>
        <Combobox
          options={(subs.data ?? []).map((s) => ({ value: s.subCategoryCode, label: s.subCategoryLabel, hint: s.stopReferenceCode ?? null }))}
          value={subCategoryCode}
          onChange={(v) => onChange({ categoryCode, subCategoryCode: v })}
          placeholder={categoryCode ? "Sub-category" : "Pick a category first"}
          searchPlaceholder="Search sub-categories"
          loading={subs.loading && !subs.data}
          disabled={disabled || !categoryCode}
        />
      </div>
      {cats.error ? <p className="text-[11px] text-rose-700 sm:col-span-2">{cats.error}</p> : null}
    </div>
  );
}

export const MIN_UNSAFE_DESCRIPTION = 50;

export function draftIssues(e: ReviewEdits, originalSeverity: Severity | null): string[] {
  const out: string[] = [];
  if (!e.title.trim()) out.push("Title is required.");
  const unsafe = e.observationType === "UNSAFE_ACT" || e.observationType === "UNSAFE_CONDITION";
  if (unsafe && e.description.trim().length < MIN_UNSAFE_DESCRIPTION)
    out.push(`Describe the unsafe ${e.observationType === "UNSAFE_ACT" ? "act" : "condition"} in at least ${MIN_UNSAFE_DESCRIPTION} characters.`);
  if (unsafe && (!e.categoryCode || !e.subCategoryCode)) out.push("Pick the STOP category and sub-category.");
  if (!e.areaId) out.push("Choose the area.");
  if (originalSeverity && e.severity !== originalSeverity && (e.severityOverrideReason ?? "").trim().length < 10)
    out.push("Changing the severity needs a reason (at least 10 characters).");
  return out;
}

export function DraftEditor({
  value,
  onChange,
  plantId,
  originalSeverity,
  disabled,
  titleRef,
  issues,
}: {
  value: ReviewEdits;
  onChange: (v: ReviewEdits) => void;
  plantId: string | null;
  originalSeverity: Severity | null;
  disabled?: boolean;
  titleRef?: React.Ref<HTMLInputElement>;
  issues?: string[];
}) {
  const areas = useAsync<AreaOption[]>(plantId ? `areas:${plantId}` : null, () => visionApi.areas(plantId!));
  const set = <K extends keyof ReviewEdits>(k: K, v: ReviewEdits[K]) => onChange({ ...value, [k]: v });
  const unsafe = value.observationType === "UNSAFE_ACT" || value.observationType === "UNSAFE_CONDITION";
  const len = value.description.trim().length;
  return (
    <div className="space-y-2.5">
      <div className="space-y-1">
        <Label htmlFor="draft-title" className="text-xs">
          Title
        </Label>
        <Input id="draft-title" ref={titleRef} value={value.title} disabled={disabled} onChange={(e) => set("title", e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="draft-desc" className="text-xs">
          Description
        </Label>
        <Textarea id="draft-desc" rows={5} value={value.description} disabled={disabled} onChange={(e) => set("description", e.target.value)} />
        {unsafe ? (
          <div className={cn("text-[11px]", len < MIN_UNSAFE_DESCRIPTION ? "text-amber-700" : "text-slate-500")}>
            {len} / {MIN_UNSAFE_DESCRIPTION} characters minimum for an unsafe observation
          </div>
        ) : null}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs">Type</Label>
          <Select
            value={value.observationType}
            disabled={disabled}
            onValueChange={(v) => onChange({ ...value, observationType: v as ObservationType, ...(axisOf(v as ObservationType) !== axisOf(value.observationType) ? { categoryCode: null, subCategoryCode: null } : {}) })}
            aria-label="Observation type"
          >
            {OBS_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Severity</Label>
          <Select value={value.severity} disabled={disabled} onValueChange={(v) => set("severity", v as Severity)} aria-label="Severity">
            {SEVERITIES.map((s) => (
              <SelectItem key={s} value={s}>
                {label(s)}
              </SelectItem>
            ))}
          </Select>
        </div>
      </div>
      {originalSeverity && value.severity !== originalSeverity ? (
        <div className="space-y-1">
          <Label htmlFor="draft-sev-reason" className="text-xs">
            Why change the severity from {label(originalSeverity)}?
          </Label>
          <Input id="draft-sev-reason" value={value.severityOverrideReason ?? ""} disabled={disabled} onChange={(e) => set("severityOverrideReason", e.target.value)} placeholder="Recorded with the observation" />
        </div>
      ) : null}
      {unsafe ? (
        <StopFields
          observationType={value.observationType}
          categoryCode={value.categoryCode}
          subCategoryCode={value.subCategoryCode}
          disabled={disabled}
          onChange={(v) => onChange({ ...value, ...v })}
        />
      ) : null}
      <div className="space-y-1">
        <Label className="text-xs">Area</Label>
        <Combobox
          options={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
          value={value.areaId}
          onChange={(v) => set("areaId", v)}
          placeholder="Area"
          searchPlaceholder="Search areas"
          loading={areas.loading && !areas.data}
          disabled={disabled}
        />
      </div>
      {issues && issues.length ? (
        <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-rose-700">
          {issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ── reject panel ──

export function RejectPanel({
  reason,
  note,
  onReason,
  onNote,
  onSubmit,
  onCancel,
  canSubmit,
  busy,
  blockedMessage,
}: {
  reason: RejectReason | null;
  note: string;
  onReason: (r: RejectReason) => void;
  onNote: (n: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  canSubmit: boolean;
  busy?: boolean;
  blockedMessage?: string | null;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/40 p-3">
      <div className="text-xs font-semibold text-slate-800">Reject: pick a reason (1–8)</div>
      <div className="grid gap-1" role="radiogroup" aria-label="Reject reason">
        {REJECT_REASONS.map((r, i) => (
          <Button
            key={r}
            type="button"
            variant="bare"
            size="bare"
            role="radio"
            aria-checked={reason === r}
            onClick={() => onReason(r)}
            className={cn(
              "flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs",
              reason === r ? "border-rose-400 bg-white font-semibold text-rose-800" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
            )}
          >
            <Kbd>{i + 1}</Kbd> {REJECT_REASON_LABEL[r]}
          </Button>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor="reject-note" className="text-xs">
          Note{reason === "OTHER" ? <span className="text-rose-600"> (required)</span> : " (optional)"}
        </Label>
        <Textarea id="reject-note" rows={2} value={note} onChange={(e) => onNote(e.target.value)} />
      </div>
      {blockedMessage ? <div className="text-[11px] text-rose-700">{blockedMessage}</div> : null}
      <div className="flex gap-2">
        <Button type="button" variant="destructive" size="sm" onClick={onSubmit} disabled={!canSubmit || busy} className="flex-1">
          Reject <Kbd>Enter</Kbd>
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>
          Cancel <Kbd>Esc</Kbd>
        </Button>
      </div>
    </div>
  );
}

export function DecisionTimer({ ms }: { ms: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs tabular-nums text-slate-600" title="Time on this candidate; sent with your decision">
      <Clock size={12} /> {fmtTimer(ms)}
    </span>
  );
}

export function KeyLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
      {KEY_LEGEND.map((k) => (
        <span key={k.keys} className="inline-flex items-center gap-1">
          <Kbd>{k.keys}</Kbd> {k.label}
        </span>
      ))}
    </div>
  );
}

export function CandidateHeadline({ c }: { c: CandidateListItem }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={c.severity} />
        <span className="text-base font-semibold text-slate-900">{c.ruleName || label(c.ruleCode)}</span>
        <CandidateStatusBadge status={c.status} />
      </div>
      <div className="mt-0.5 text-xs text-slate-500">
        <span className="font-mono">{c.number}</span> · {c.areaName ?? "Area"}
        {c.zoneName ? ` · ${c.zoneName}` : ""}
        {c.zoneType ? ` (${zoneTypeLabel(c.zoneType)})` : ""} · {c.cameraName ?? "camera"} · first seen {fmtDateTime(c.firstSeenAt)}
      </div>
    </div>
  );
}
