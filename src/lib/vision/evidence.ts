// Evidence selection for a candidate. Pure.
//
// The primary evidence is the highest-confidence keyframe across the attached
// events (brief §5.3). Its annotated copy and clip come from the same event
// where one exists, else the first of that kind.

import type { EvidenceKind, EvidenceRef } from "./types";

export interface EvidenceSet {
  keyframe: EvidenceRef | null;
  annotated: EvidenceRef | null;
  clip: EvidenceRef | null;
  thumb: EvidenceRef | null;
  snapshot: EvidenceRef | null;
}

export function pickEvidence(evidence: EvidenceRef[] | null | undefined, primaryId?: string | null): EvidenceSet {
  const all = (evidence ?? []).filter(Boolean);
  const ofKind = (k: EvidenceKind) => all.filter((e) => e.kind === k);
  const keyframes = ofKind("KEYFRAME");
  const keyframe =
    (primaryId ? all.find((e) => e.id === primaryId && (e.kind === "KEYFRAME" || e.kind === "KEYFRAME_ANNOTATED")) : null) ??
    keyframes.slice().sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))[0] ??
    null;
  const sameEvent = (k: EvidenceKind) => {
    const list = ofKind(k);
    if (keyframe?.eventId) {
      const hit = list.find((e) => e.eventId === keyframe.eventId);
      if (hit) return hit;
    }
    return list[0] ?? null;
  };
  const clean = keyframe?.kind === "KEYFRAME_ANNOTATED" ? sameEvent("KEYFRAME") : keyframe;
  const annotated = keyframe?.kind === "KEYFRAME_ANNOTATED" ? keyframe : sameEvent("KEYFRAME_ANNOTATED");
  return {
    keyframe: clean ?? null,
    annotated: annotated ?? null,
    clip: sameEvent("CLIP"),
    thumb: sameEvent("THUMB"),
    snapshot: ofKind("SNAPSHOT")[0] ?? null,
  };
}

export function isDeleted(e: EvidenceRef | null | undefined): boolean {
  return !!e?.deletedAt;
}
