"use client";

// Candidate Detail (brief §7.1 screen 7): the full audit of one camera
// finding — evidence, events, every review (human and system), the context
// snapshot, enrichment output (never its model / tokens / cost / latency),
// escalation, and the evidence access log for privacy admins only.

import * as React from "react";
import Link from "next/link";
import { BellRing, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { visionApi } from "@/lib/vision/api";
import { pickEvidence } from "@/lib/vision/evidence";
import {
  DECISION_LABEL,
  EVIDENCE_KIND_LABEL,
  fmtBytes,
  fmtConfidence,
  fmtDateTime,
  fmtTime,
  fmtTimer,
  label,
  reasonLabel,
  stripAiMeta,
} from "@/lib/vision/format";
import { isActionable } from "@/lib/vision/queue";
import type { AccessLogEntry, CandidateDetail } from "@/lib/vision/types";
import { ClipPlayer, KeyframeViewer, SnapshotOnlyNote } from "./evidence";
import { CandidateHeadline, ContextPanel, EventTimeline, SecondaryFindings, TrackSummary } from "./review-parts";
import { secondaryOf } from "./review-queue";
import { useAsync, useVisionCapabilities } from "./use-vision";
import { AccessNote, EmptyState, ErrorBox, Field, Loading, NoticeBox, Section, SeverityBadge, SupplementNotice, TextLink } from "./ui";

export function AccessLogTable({ rows }: { rows: AccessLogEntry[] }) {
  if (!rows.length) return <div className="px-5 pb-5 text-xs text-slate-500">No one has opened this evidence yet.</div>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Who</TableHead>
          <TableHead>Action</TableHead>
          <TableHead>Evidence</TableHead>
          <TableHead>From</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="whitespace-nowrap text-xs">{fmtDateTime(r.at)}</TableCell>
            <TableCell className="text-xs">{r.userName ?? r.userId}</TableCell>
            <TableCell>
              <Badge className={r.action === "DOWNLOAD" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-100 text-slate-700"}>{label(r.action)}</Badge>
            </TableCell>
            <TableCell className="text-xs text-slate-600">
              {r.evidenceKind ? EVIDENCE_KIND_LABEL[r.evidenceKind] : "Evidence"} <span className="font-mono text-[10px] text-slate-400">{r.evidenceId.slice(0, 8)}</span>
              {r.candidateNumber ? <span className="ml-1 font-mono text-[10px]">· {r.candidateNumber}</span> : null}
            </TableCell>
            <TableCell className="max-w-[14rem] truncate text-[11px] text-slate-500" title={r.userAgent ?? undefined}>
              {r.ip ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Pure view of the full audit. */
export function CandidateDetailView({
  d,
  isPrivacyAdmin,
  canDownload,
  onAck,
}: {
  d: CandidateDetail;
  isPrivacyAdmin: boolean;
  canDownload?: boolean;
  onAck?: (() => void) | null;
}) {
  const draft = d.draft ?? d.draftObservationJson ?? null;
  const context = d.context ?? d.contextJson ?? null;
  const enrichment = stripAiMeta(d.enrichment ?? d.enrichmentJson ?? null);
  const ev = pickEvidence(d.evidence ?? [], d.primaryEvidenceId ?? null);
  const findings = secondaryOf(d);
  const reviews = (d.reviews ?? []).slice().sort((a, b) => Date.parse(a.decidedAt) - Date.parse(b.decidedAt));
  const events = (d.events ?? []).slice().sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const esc = d.escalation ?? (d.escalationState && d.escalationState !== "NONE" ? { state: d.escalationState } : null);
  const escActive = esc?.state === "NOTIFIED" || esc?.state === "ESCALATED";
  const obs = d.observation ?? (d.observationId ? { id: d.observationId, number: d.observationNumber ?? null } : null);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <CandidateHeadline c={d} />
        <div className="flex flex-wrap gap-2">
          {obs ? (
            <Button asChild size="sm">
              <Link href={`/observations/${obs.id}`}>
                Observation {obs.number ?? ""} <ExternalLink size={13} />
              </Link>
            </Button>
          ) : null}
          {isActionable(d) ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/vision?tab=register&plant=${d.plantId}&q=${encodeURIComponent(d.number)}`}>Review in the queue</Link>
            </Button>
          ) : null}
        </div>
      </div>
      {d.mergedIntoId ? (
        <NoticeBox className="mb-4">
          Merged into <TextLink href={`/vision/candidates/${d.mergedIntoId}`}>{d.mergedIntoNumber ?? "another candidate"}</TextLink>; its events moved there.
        </NoticeBox>
      ) : null}
      {d.suppressedByContext ? (
        <NoticeBox className="mb-4">
          Rejected by the system as <strong>{label(d.suppressionReason ?? "AUTHORISED_ACTIVITY")}</strong> from the permit / isolation context. Kept for audit.
        </NoticeBox>
      ) : null}
      {esc ? (
        <div className="mb-4 space-y-2">
          <NoticeBox tone={escActive ? "bad" : "info"} icon={<BellRing size={16} />}>
            Escalation {label(esc.state ?? "NONE")}
            {esc.level ? ` · level ${esc.level}` : ""}
            {esc.notifiedAt ? ` · notified ${fmtDateTime(esc.notifiedAt)}` : ""}
            {esc.ackAt ? ` · acknowledged ${fmtDateTime(esc.ackAt)}${esc.ackByName ? ` by ${esc.ackByName}` : ""}` : ""}
            {escActive && onAck ? (
              <Button size="sm" variant="outline" className="ml-2 h-7" onClick={onAck}>
                Acknowledge
              </Button>
            ) : null}
          </NoticeBox>
          <SupplementNotice compact />
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Evidence">
          <KeyframeViewer evidence={d.evidence ?? []} primaryEvidenceId={d.primaryEvidenceId ?? null} />
          <div className="mt-3">
            {d.source === "PATROL" && !ev.clip ? <SnapshotOnlyNote /> : <ClipPlayer evidence={ev.clip} canDownload={canDownload} />}
          </div>
          {(d.evidence ?? []).length ? (
            <Table className="mt-3">
              <TableBody>
                {(d.evidence ?? []).map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="text-xs">{EVIDENCE_KIND_LABEL[e.kind] ?? e.kind}</TableCell>
                    <TableCell className="text-xs text-slate-600">{fmtDateTime(e.capturedAt)}</TableCell>
                    <TableCell className="text-xs text-slate-600">{fmtBytes(e.bytes)}</TableCell>
                    <TableCell className="text-xs text-slate-500">
                      {e.deletedAt ? `deleted ${fmtDateTime(e.deletedAt)}` : e.retentionUntil ? `kept until ${fmtDateTime(e.retentionUntil)}` : "retention set on decision"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </Section>
        <div>
          <Section title="Summary">
            <TrackSummary c={d} />
            {d.source === "PATROL" && !events.length ? null : (
              <div className="mt-3">
                <EventTimeline events={events} firstSeenAt={d.firstSeenAt} lastSeenAt={d.lastSeenAt} />
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="Source">{label(d.source ?? "EDGE_DETECTOR")}</Field>
              <Field label="Enrichment">{label(d.enrichmentStatus ?? "NOT_REQUESTED")}</Field>
              <Field label="Spot-check">{d.spotCheck ? (d.spotCheckResult ? label(d.spotCheckResult) : "Sampled, not yet checked") : "No"}</Field>
              <Field label="Reviewed">{d.reviewedAt ? fmtDateTime(d.reviewedAt) : "—"}</Field>
            </div>
          </Section>
          <Section title="Draft observation">
            {draft ? (
              <div className="space-y-1.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={draft.severity} />
                  <span className="font-semibold text-slate-900">{draft.title}</span>
                </div>
                <p className="whitespace-pre-wrap text-slate-700">{draft.description}</p>
                <div className="text-xs text-slate-500">
                  {label(draft.observationType)} · {label(draft.categoryCode)} / {label(draft.subCategoryCode)}
                  {draft.areaName ? ` · ${draft.areaName}` : ""}
                  {draft.source ? ` · from ${draft.source === "ENRICHMENT" ? "enrichment" : "the rule template"}` : ""}
                </div>
                {draft.severityOverrideReason ? <div className="text-xs text-slate-500">Severity reason: {draft.severityOverrideReason}</div> : null}
              </div>
            ) : (
              <div className="text-xs text-slate-500">No draft recorded.</div>
            )}
            {findings.length ? (
              <div className="mt-3">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Additional findings</div>
                <SecondaryFindings findings={findings} selected={[]} onToggle={() => {}} disabled />
                {(d.splitObservationIds ?? []).length ? (
                  <div className="mt-1 text-xs text-slate-600">Split into {(d.splitObservationIds ?? []).length} separate observation(s) on acceptance.</div>
                ) : null}
              </div>
            ) : null}
          </Section>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Context snapshot" description={context?.builtAt ? `Built ${fmtDateTime(context.builtAt as string)} from PTW, LOTO and HIRA` : "PTW, LOTO and HIRA at the time of the finding"}>
          <ContextPanel context={context} flags={d.contextFlags} suppressed={d.suppressedByContext} suppressionReason={d.suppressionReason} />
        </Section>
        <Section title="Enrichment output" description="Optional per plant; never runs when the deployment is air-gapped.">
          {enrichment && Object.keys(enrichment).length ? (
            <pre className="max-h-72 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700">{JSON.stringify(enrichment, null, 2)}</pre>
          ) : (
            <div className="text-xs text-slate-500">
              {d.enrichmentStatus === "DISABLED" ? "Enrichment is off for this plant." : d.enrichmentStatus === "FAILED" ? "Enrichment failed; the rule template was used." : "No enrichment output."}
            </div>
          )}
        </Section>
      </div>

      <Section title="Reviews" description="Append-only: every human and system decision." contentClassName="p-0">
        {reviews.length === 0 ? (
          <div className="px-5 pb-5 text-xs text-slate-500">Not reviewed yet.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Decision</TableHead>
                <TableHead>By</TableHead>
                <TableHead>Reason / note</TableHead>
                <TableHead className="text-right">Time to decide</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reviews.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-xs">{fmtDateTime(r.decidedAt)}</TableCell>
                  <TableCell className="text-xs font-medium">{DECISION_LABEL[r.decision] ?? label(r.decision)}</TableCell>
                  <TableCell className="text-xs">{r.isSystem ? "System" : r.reviewerName ?? r.reviewerId ?? "—"}</TableCell>
                  <TableCell className="text-xs text-slate-600">
                    {r.rejectReason ? reasonLabel(r.rejectReason) : ""}
                    {r.note ? `${r.rejectReason ? " · " : ""}${r.note}` : ""}
                    {r.observationId ? (
                      <>
                        {" "}
                        <TextLink href={`/observations/${r.observationId}`} className="text-xs">
                          observation
                        </TextLink>
                      </>
                    ) : null}
                    {r.editedFieldsJson && Object.keys(r.editedFieldsJson).length ? ` · edited: ${Object.keys(r.editedFieldsJson).join(", ")}` : ""}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{r.timeToDecisionMs != null ? fmtTimer(r.timeToDecisionMs) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title="Detection events" contentClassName="p-0">
        {events.length === 0 ? (
          <div className="px-5 pb-5 text-xs text-slate-500">No events attached (patrol findings have none).</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Start</TableHead>
                <TableHead>End</TableHead>
                <TableHead>Track</TableHead>
                <TableHead className="text-right">Peak confidence</TableHead>
                <TableHead className="text-right">Frames</TableHead>
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="text-xs">{fmtTime(e.startedAt)}</TableCell>
                  <TableCell className="text-xs">{fmtTime(e.endedAt)}</TableCell>
                  <TableCell className="text-xs">{e.trackId ?? "—"}{e.trackCount > 1 ? ` (+${e.trackCount - 1})` : ""}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{fmtConfidence(e.peakConfidence)}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{e.framesCount ?? "—"}</TableCell>
                  <TableCell className="text-xs">{label(e.source ?? "EDGE_DETECTOR")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      {isPrivacyAdmin ? (
        <Section title="Evidence access log" description="Every signed URL issued for this finding's evidence (privacy admins only)." contentClassName="p-0">
          <AccessLogTable rows={d.accessLog ?? []} />
        </Section>
      ) : null}
    </div>
  );
}

export function CandidateDetailScreen({ candidateId }: { candidateId: string }) {
  const st = useAsync<CandidateDetail>(`cand:${candidateId}`, () => visionApi.candidate(candidateId));
  const caps = useVisionCapabilities(st.data?.plantId ?? null);
  const [err, setErr] = React.useState<string | null>(null);
  if (st.error && !st.data) return <ErrorBox error={st.error} />;
  if (!st.data) return <Loading label="Loading the candidate…" />;
  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant.</AccessNote>;
  return (
    <div>
      <ErrorBox error={err} />
      {!st.data.id ? <EmptyState title="Candidate not found" /> : null}
      <CandidateDetailView
        d={st.data}
        isPrivacyAdmin={caps.can("VISION_PRIVACY.ADMIN")}
        canDownload={caps.can("VISION_CLIP.DOWNLOAD")}
        onAck={
          caps.can("VISION.READ")
            ? async () => {
                setErr(null);
                try {
                  await visionApi.ackEscalation(candidateId);
                  st.reload();
                } catch (e: any) {
                  setErr(e?.message ?? "Could not acknowledge");
                }
              }
            : null
        }
      />
    </div>
  );
}
