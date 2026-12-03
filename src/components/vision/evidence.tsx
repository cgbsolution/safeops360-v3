"use client";

// Camera evidence viewers. Every keyframe / clip is opened through
// GET /api/vision/evidence/{id}/url — a signed URL that expires in ≤300 s and
// writes a VisionClipAccessLog row on the server. Images use next/image with
// `unoptimized`: the optimiser would fetch and cache the signed object on the
// web server, outliving the expiry and bypassing the access log.

import * as React from "react";
import Image from "next/image";
import { Camera, Download, ImageOff, Loader2, ShieldAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { VisionApiError, visionApi } from "@/lib/vision/api";
import { pickEvidence } from "@/lib/vision/evidence";
import type { EvidenceRef } from "@/lib/vision/types";
import { NoticeBox } from "./ui";

type UrlState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ok"; url: string; expiresAt: string }
  | { kind: "gone" }
  | { kind: "denied"; message: string }
  | { kind: "error"; message: string };

/** Fetch a signed view URL for `evidenceId` (re-signs when the id changes). */
export function useEvidenceUrl(evidenceId: string | null | undefined, enabled = true): UrlState {
  const [st, setSt] = React.useState<UrlState>({ kind: "idle" });
  React.useEffect(() => {
    if (!evidenceId || !enabled) {
      setSt({ kind: "idle" });
      return;
    }
    let live = true;
    setSt({ kind: "loading" });
    visionApi
      .evidenceUrl(evidenceId, "view")
      .then((r) => live && setSt(r?.url ? { kind: "ok", url: r.url, expiresAt: r.expiresAt } : { kind: "error", message: "No URL returned" }))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof VisionApiError && e.status === 410) setSt({ kind: "gone" });
        else if (e instanceof VisionApiError && e.status === 403) setSt({ kind: "denied", message: e.message });
        else setSt({ kind: "error", message: (e as Error)?.message ?? "Could not open the evidence" });
      });
    return () => {
      live = false;
    };
  }, [evidenceId, enabled]);
  return st;
}

function Frame({ children, className, aspect }: { children: React.ReactNode; className?: string; aspect?: number | null }) {
  return (
    <div
      className={cn("relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100", className)}
      style={{ aspectRatio: aspect && aspect > 0 ? String(aspect) : "16 / 9" }}
    >
      {children}
    </div>
  );
}

function Placeholder({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-3 text-center text-xs text-slate-500">
      {icon}
      <span>{text}</span>
    </div>
  );
}

/** One signed, blurred image. */
export function EvidenceImage({
  evidenceId,
  alt,
  className,
  aspect,
  deleted,
  emptyText = "No keyframe for this finding",
}: {
  evidenceId: string | null | undefined;
  alt: string;
  className?: string;
  aspect?: number | null;
  deleted?: boolean;
  emptyText?: string;
}) {
  const st = useEvidenceUrl(evidenceId, !deleted);
  return (
    <Frame className={className} aspect={aspect}>
      {deleted ? (
        <Placeholder icon={<Trash2 size={18} />} text="Deleted under the retention policy. The record is kept." />
      ) : !evidenceId ? (
        <Placeholder icon={<ImageOff size={18} />} text={emptyText} />
      ) : st.kind === "ok" ? (
        <Image src={st.url} alt={alt} fill unoptimized sizes="(max-width: 768px) 100vw, 50vw" className="object-contain" />
      ) : st.kind === "gone" ? (
        <Placeholder icon={<Trash2 size={18} />} text="Deleted under the retention policy. The record is kept." />
      ) : st.kind === "denied" ? (
        <Placeholder icon={<ShieldAlert size={18} />} text={st.message || "You need VISION_CLIP.VIEW to open camera evidence."} />
      ) : st.kind === "error" ? (
        <Placeholder icon={<ImageOff size={18} />} text={st.message} />
      ) : (
        <Placeholder icon={<Loader2 size={18} className="animate-spin" />} text="Opening blurred keyframe…" />
      )}
    </Frame>
  );
}

/** Keyframe with the annotated / clean toggle (bbox + zone overlay drawn on a copy at the edge). */
export function KeyframeViewer({
  evidence,
  primaryEvidenceId,
  aspect,
  className,
  defaultAnnotated = true,
}: {
  evidence: EvidenceRef[] | null | undefined;
  primaryEvidenceId?: string | null;
  aspect?: number | null;
  className?: string;
  defaultAnnotated?: boolean;
}) {
  const set = pickEvidence(evidence, primaryEvidenceId);
  const hasBoth = !!set.annotated && !!set.keyframe;
  const [annotated, setAnnotated] = React.useState(defaultAnnotated);
  const shown = (annotated ? set.annotated ?? set.keyframe : set.keyframe ?? set.annotated) ?? null;
  return (
    <div className={className}>
      <EvidenceImage
        evidenceId={shown?.id ?? (evidence?.length ? null : primaryEvidenceId ?? null)}
        deleted={!!shown?.deletedAt}
        alt={annotated ? "Annotated keyframe (faces blurred)" : "Clean keyframe (faces blurred)"}
        aspect={aspect ?? (shown?.width && shown?.height ? shown.width / shown.height : null)}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Keyframe version">
          <Button
            type="button"
            size="sm"
            variant={annotated ? "default" : "ghost"}
            className="h-7"
            aria-pressed={annotated}
            disabled={!set.annotated}
            onClick={() => setAnnotated(true)}
          >
            Annotated
          </Button>
          <Button
            type="button"
            size="sm"
            variant={!annotated ? "default" : "ghost"}
            className="h-7"
            aria-pressed={!annotated}
            disabled={!set.keyframe}
            onClick={() => setAnnotated(false)}
          >
            Clean
          </Button>
        </div>
        {!hasBoth && (set.keyframe || set.annotated) ? (
          <span className="text-[11px] text-slate-500">Only one version was uploaded for this finding.</span>
        ) : null}
        <span className="ml-auto text-[11px] text-slate-500">Faces blurred on site · every view is logged</span>
      </div>
    </div>
  );
}

/** Safety-walk findings (live camera or a recorded video) are read from one still snapshot: there is no clip to play. */
export function SnapshotOnlyNote({ className }: { className?: string }) {
  return (
    <NoticeBox icon={<Camera size={16} />} className={className}>
      Safety-walk finding: the AI read the one snapshot shown above, so there is no video clip. Video clips come only from the live
      camera detectors.
    </NoticeBox>
  );
}

const RATES = [0.5, 1, 2] as const;

/** Clip player: autoplay muted, loop, 0.5× / 1× / 2×. Optional logged download. */
export function ClipPlayer({
  evidence,
  className,
  canDownload,
}: {
  evidence: EvidenceRef | null | undefined;
  className?: string;
  /** VISION_CLIP.DOWNLOAD and the clipDownloadAllowed setting; the server re-checks both. */
  canDownload?: boolean;
}) {
  const st = useEvidenceUrl(evidence?.id ?? null, !evidence?.deletedAt);
  const ref = React.useRef<HTMLVideoElement | null>(null);
  const [rate, setRate] = React.useState<number>(1);
  const [dlError, setDlError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate, st.kind]);

  const download = async () => {
    if (!evidence) return;
    setDlError(null);
    try {
      const r = await visionApi.evidenceUrl(evidence.id, "download");
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      setDlError(e?.message ?? "Download failed");
    }
  };

  return (
    <div className={className}>
      <Frame aspect={evidence?.width && evidence?.height ? evidence.width / evidence.height : null}>
        {!evidence ? (
          <Placeholder icon={<ImageOff size={18} />} text="No clip for this finding" />
        ) : evidence.deletedAt || st.kind === "gone" ? (
          <Placeholder icon={<Trash2 size={18} />} text="Clip deleted under the retention policy." />
        ) : st.kind === "ok" ? (
          <video
            ref={ref}
            key={st.url}
            src={st.url}
            className="absolute inset-0 h-full w-full bg-black object-contain"
            autoPlay
            muted
            loop
            playsInline
            controls
            controlsList="nodownload"
            onLoadedMetadata={(e) => (e.currentTarget.playbackRate = rate)}
          />
        ) : st.kind === "denied" ? (
          <Placeholder icon={<ShieldAlert size={18} />} text={st.message || "You need VISION_CLIP.VIEW to play camera clips."} />
        ) : st.kind === "error" ? (
          <Placeholder icon={<ImageOff size={18} />} text={st.message} />
        ) : (
          <Placeholder icon={<Loader2 size={18} className="animate-spin" />} text="Opening clip…" />
        )}
      </Frame>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Playback speed">
          {RATES.map((r) => (
            <Button
              key={r}
              type="button"
              size="sm"
              variant={rate === r ? "default" : "ghost"}
              className="h-7 px-2.5"
              aria-pressed={rate === r}
              disabled={!evidence || st.kind !== "ok"}
              onClick={() => setRate(r)}
            >
              {r}×
            </Button>
          ))}
        </div>
        {canDownload && evidence && !evidence.deletedAt ? (
          <Button type="button" size="sm" variant="outline" className="h-7" onClick={download}>
            <Download size={14} /> Download (logged)
          </Button>
        ) : null}
        {dlError ? <span className="text-[11px] text-rose-700">{dlError}</span> : null}
      </div>
    </div>
  );
}
