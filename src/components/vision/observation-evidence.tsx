"use client";

// Camera evidence on a Safety Observation raised by SafeOps Vision
// (sourceChannel = 'CCTV_AI'; brief §7.2): keyframe + clip through signed,
// logged URLs, a link back to the candidate, and the PTW / LOTO / HIRA context
// snapshot taken at the time. GET /api/vision/observations/{id}/vision.

import * as React from "react";
import Link from "next/link";
import { Cctv, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { VisionApiError, visionApi } from "@/lib/vision/api";
import { pickEvidence } from "@/lib/vision/evidence";
import { fmtDateTime, label } from "@/lib/vision/format";
import type { ObservationVision } from "@/lib/vision/types";
import { ClipPlayer, KeyframeViewer } from "./evidence";
import { ContextPanel } from "./review-parts";
import { Loading, SupplementNotice } from "./ui";

/** Pure body, rendered from the payload. */
export function ObservationVisionBody({ data, candidateId }: { data: ObservationVision; candidateId?: string | null }) {
  const c = data.candidate;
  const ev = pickEvidence(data.evidence ?? [], c?.primaryEvidenceId ?? null);
  const id = c?.id ?? candidateId ?? null;
  return (
    <div className="space-y-3">
      {c ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            {c.ruleName ?? label(c.ruleCode)} · {c.cameraName ?? "camera"}
            {c.zoneName ? ` · ${c.zoneName}` : ""} · first seen {fmtDateTime(c.firstSeenAt)}
            {c.distinctTrackCount > 1 ? ` · ${c.distinctTrackCount} people` : ""}
          </span>
          {id ? (
            <Button asChild size="sm" variant="outline" className="h-7">
              <Link href={`/vision/candidates/${id}`}>
                Camera finding {c.number} <ExternalLink size={12} />
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
      {c && (c.ruleCode === "SMOKE_FIRE" || c.ruleCode === "PERSON_DOWN") ? <SupplementNotice compact /> : null}
      <div className="grid gap-3 md:grid-cols-2">
        <KeyframeViewer evidence={data.evidence ?? []} primaryEvidenceId={c?.primaryEvidenceId ?? null} />
        <ClipPlayer evidence={ev.clip} />
      </div>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Context at the time</div>
        <ContextPanel context={data.context} flags={c?.contextFlags} suppressed={c?.suppressedByContext} />
      </div>
    </div>
  );
}

export function ObservationVisionPanel({ observationId, candidateId }: { observationId: string; candidateId?: string | null }) {
  const [data, setData] = React.useState<ObservationVision | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [denied, setDenied] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    setDenied(false);
    visionApi
      .observationVision(observationId)
      .then((d) => live && setData(d))
      .catch((e: unknown) => {
        if (!live) return;
        // 403 = no VISION.READ at this plant: say so quietly rather than show an error.
        setDenied(e instanceof VisionApiError && e.status === 403);
        setError((e as Error)?.message ?? "Could not load the camera evidence");
      });
    return () => {
      live = false;
    };
  }, [observationId]);
  const st = { data, error };
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Cctv size={16} className="text-slate-500" /> Camera evidence
          <span className="rounded bg-slate-100 px-1 text-[10px] font-normal text-slate-500">via Camera</span>
        </CardTitle>
        <p className="text-xs text-slate-500">Raised by SafeOps Vision. Faces were blurred on site; every view of the keyframe or clip is logged.</p>
      </CardHeader>
      <CardContent>
        {st.data ? (
          <ObservationVisionBody data={st.data} candidateId={candidateId} />
        ) : st.error ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>{denied ? "You need VISION.READ at this plant to see the camera evidence." : st.error}</p>
            {candidateId && !denied ? (
              <Button asChild size="sm" variant="outline">
                <Link href={`/vision/candidates/${candidateId}`}>Open the camera finding</Link>
              </Button>
            ) : null}
          </div>
        ) : (
          <Loading label="Loading camera evidence…" className="py-6" />
        )}
      </CardContent>
    </Card>
  );
}
