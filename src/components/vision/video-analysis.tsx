"use client";

// "Analyse a video": a short recorded video (phone or CCTV export) is checked like a live camera's
// safety-walk frame. This browser takes clear snapshots from the clip and blurs every face in them before
// anything is sent; only the blurred snapshots go to SafeOps360, where each is read by the safety-walk
// model. Findings land in the Review Queue with the snapshot as evidence. The video never leaves the PC.

import * as React from "react";
import Link from "next/link";
import { Film, ImagePlus, Loader2, ShieldCheck, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { visionApi } from "@/lib/vision/api";
import { DEFAULT_FRAMES, MAX_FRAMES, MIN_SECONDS, clipTime, toLocalInput } from "@/lib/vision/video-blur";
import {
  BLUR_MODEL_VERSION,
  blurFaces,
  closeVideo,
  frameAt,
  openVideo,
  pickMoments,
  prepareFaceBlur,
  toJpeg,
  type OpenVideo,
} from "@/lib/vision/video-browser";
import type { Camera, PatrolRunDetail } from "@/lib/vision/types";
import { ErrorBox, NoticeBox, SeverityBadge, TextLink } from "./ui";

type Shot = { key: string; at: number; blob: Blob; url: string; faces: number };
type Phase = "choose" | "preparing" | "review" | "sending" | "reading";
const FINAL = new Set(["DONE", "FAILED", "SKIPPED"]);
const POLL_MS = 5_000;
const POLL_FOR_MS = 8 * 60_000;
// The portal's API proxy refuses request bodies over 4.5 MB: five snapshots of at most 800 KB stay under it.
const MAX_SHOT_BYTES = 800_000;

async function blurredShot(v: OpenVideo, at: number, frame?: HTMLCanvasElement): Promise<Shot> {
  const c = frame ?? (await frameAt(v, at));
  const faces = await blurFaces(c); // throws when the face model cannot run: nothing is sent
  let blob = await toJpeg(c);
  for (const q of [0.75, 0.65, 0.55]) if (blob.size > MAX_SHOT_BYTES) blob = await toJpeg(c, q);
  return { key: `${at}-${Math.random().toString(36).slice(2, 7)}`, at, blob, url: URL.createObjectURL(blob), faces };
}

function runText(r: PatrolRunDetail | undefined): { text: string; tone: string } {
  if (!r) return { text: "Sending…", tone: "text-slate-500" };
  if (r.status === "DONE") {
    const n = r.candidates?.length ?? r.findingsCount;
    return n ? { text: `${n} issue${n === 1 ? "" : "s"} found`, tone: "text-rose-700" } : { text: "Nothing unsafe found", tone: "text-emerald-700" };
  }
  if (r.status === "FAILED" || r.status === "SKIPPED") return { text: r.error || "Could not be checked", tone: "text-rose-700" };
  if (r.status === "ENRICHING") return { text: "Being checked…", tone: "text-amber-700" };
  return { text: "Waiting for the safety check…", tone: "text-amber-700" };
}

export function AnalyseVideoDialog({
  open,
  onOpenChange,
  cameras,
  defaultCameraId,
  onSent,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  cameras: Camera[];
  defaultCameraId?: string | null;
  onSent?: () => void;
}) {
  const usable = React.useMemo(() => cameras.filter((c) => c.active !== false), [cameras]);
  const [phase, setPhase] = React.useState<Phase>("choose");
  const [cameraId, setCameraId] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [recordedAt, setRecordedAt] = React.useState("");
  const [shots, setShots] = React.useState<Shot[]>([]);
  const [progress, setProgress] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [runs, setRuns] = React.useState<PatrolRunDetail[]>([]);
  const [sentShots, setSentShots] = React.useState<Shot[]>([]);
  const [adding, setAdding] = React.useState(false);
  const video = React.useRef<OpenVideo | null>(null);
  const player = React.useRef<HTMLVideoElement | null>(null);
  const fileInput = React.useRef<HTMLInputElement | null>(null);
  const alive = React.useRef(false);

  const cleanup = React.useCallback(() => {
    closeVideo(video.current);
    video.current = null;
    setShots((s) => {
      s.forEach((x) => URL.revokeObjectURL(x.url));
      return [];
    });
    setSentShots((s) => {
      s.forEach((x) => URL.revokeObjectURL(x.url));
      return [];
    });
  }, []);

  React.useEffect(() => {
    alive.current = open;
    if (!open) {
      cleanup();
      return;
    }
    setPhase("choose");
    setCameraId(defaultCameraId && usable.some((c) => c.id === defaultCameraId) ? defaultCameraId : usable[0]?.id ?? "");
    setFile(null);
    setRecordedAt("");
    setProgress("");
    setError(null);
    setRuns([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // poll the runs until every snapshot has been checked
  React.useEffect(() => {
    if (phase !== "reading" || !runs.length || runs.every((r) => FINAL.has(r.status))) return;
    const started = Date.now();
    let stop = false;
    const tick = async () => {
      if (stop || !alive.current) return;
      const next = await Promise.all(
        runs.map((r) => (FINAL.has(r.status) ? Promise.resolve(r) : visionApi.patrolRun(r.id).catch(() => r)))
      );
      if (stop || !alive.current) return;
      setRuns(next);
      if (next.some((r) => !FINAL.has(r.status)) && Date.now() - started < POLL_FOR_MS) timer = window.setTimeout(tick, POLL_MS);
    };
    let timer = window.setTimeout(tick, POLL_MS);
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
    // re-arm only when a run changes state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, runs.map((r) => r.status).join(",")]);

  const prepare = async (f: File) => {
    setError(null);
    setFile(f);
    setPhase("preparing");
    closeVideo(video.current);
    video.current = null;
    shots.forEach((x) => URL.revokeObjectURL(x.url));
    setShots([]);
    try {
      setProgress("Loading the face-blur model…");
      await prepareFaceBlur();
      setProgress("Opening the video…");
      const v = await openVideo(f);
      if (!alive.current) return closeVideo(v);
      video.current = v;
      if (v.duration < MIN_SECONDS) throw new Error(`The video is only ${v.duration.toFixed(1)} s long. Use a clip of 10–20 seconds.`);
      const count = v.duration >= 6 ? DEFAULT_FRAMES : v.duration >= 4 ? 2 : 1;
      const picked = await pickMoments(v, count, (d, t) => setProgress(`Choosing the clearest moments… ${d} of ${t}`));
      const out: Shot[] = [];
      for (let i = 0; i < picked.length; i++) {
        setProgress(`Blurring faces in snapshot ${i + 1} of ${picked.length}…`);
        out.push(await blurredShot(v, picked[i].at, picked[i].frame));
      }
      if (!alive.current) return;
      setShots(out);
      const taken = new Date(Math.min(f.lastModified || Date.now(), Date.now()));
      setRecordedAt(toLocalInput(taken));
      setPhase("review");
    } catch (e: any) {
      if (!alive.current) return;
      const msg = String(e?.message ?? e);
      setError(
        /face|onnx|wasm|model|session|fetch|import/i.test(msg) && !/video/i.test(msg)
          ? `Faces could not be blurred on this computer, so nothing was sent. (${msg.slice(0, 160)})`
          : msg
      );
      setPhase("choose");
    }
  };

  const addMoment = async () => {
    const v = video.current;
    const p = player.current;
    if (!v || !p || shots.length >= MAX_FRAMES) return;
    p.pause();
    setAdding(true);
    setError(null);
    try {
      const s = await blurredShot(v, Math.round(p.currentTime * 10) / 10);
      setShots((cur) => [...cur, s].sort((a, b) => a.at - b.at));
    } catch (e: any) {
      setError(`That moment could not be added: ${e?.message ?? e}`);
    } finally {
      setAdding(false);
    }
  };

  const remove = (key: string) =>
    setShots((cur) => {
      cur.filter((x) => x.key === key).forEach((x) => URL.revokeObjectURL(x.url));
      return cur.filter((x) => x.key !== key);
    });

  const send = async () => {
    if (!file || !cameraId || !shots.length) return;
    setPhase("sending");
    setError(null);
    try {
      const when = recordedAt ? new Date(recordedAt) : null;
      const res = await visionApi.analyseVideo(
        cameraId,
        shots.map((s) => ({ jpeg: s.blob, at: s.at })),
        { clipName: file.name, blurModelVersion: BLUR_MODEL_VERSION, recordedAt: when && !isNaN(when.getTime()) ? when.toISOString() : null }
      );
      setSentShots(shots);
      setShots([]);
      setRuns(res.runs.map((r) => ({ ...r, candidates: [] })));
      setPhase("reading");
      onSent?.();
    } catch (e: any) {
      setError(e?.message ?? "Could not send the snapshots");
      setPhase("review");
    }
  };

  const busy = phase === "preparing" || phase === "sending" || adding;
  const doneAll = phase === "reading" && runs.length > 0 && runs.every((r) => FINAL.has(r.status));
  const found = runs.reduce((n, r) => n + (r.candidates?.length ?? 0), 0);
  const failed = runs.filter((r) => r.status === "FAILED" || r.status === "SKIPPED");
  const notChecked = failed.length
    ? ` ${failed.length} snapshot${failed.length === 1 ? "" : "s"} could not be checked (${failed[0].error || "the safety check was unavailable"}); try again later.`
    : "";
  const cam = usable.find((c) => c.id === cameraId);
  // The Review Queue opened on exactly this video's findings (and on `select`, when given).
  const foundIds = runs.flatMap((r) => (r.candidates ?? []).map((c) => c.id));
  const queueHref = (select?: string) => {
    const q = new URLSearchParams({ tab: "register" });
    if (cam?.plantId) q.set("plant", cam.plantId);
    if (cameraId) q.set("cameraId", cameraId);
    if (foundIds.length) q.set("ids", foundIds.join(","));
    if (select) q.set("select", select);
    return `/vision?${q.toString()}`;
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Analyse a video</DialogTitle>
          <DialogDescription>
            Choose a short recording (10–20 seconds). This computer takes clear snapshots from it and blurs every face. Only the blurred
            snapshots are sent for the safety check; findings appear in the Review Queue.
          </DialogDescription>
        </DialogHeader>

        <ErrorBox error={error} className="mb-0" />

        {phase === "choose" || phase === "preparing" ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Camera / area</Label>
              {usable.length ? (
                <Select value={cameraId} onValueChange={setCameraId} aria-label="Camera" placeholder="Pick a camera" disabled={busy}>
                  {usable.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} {c.areaName ? `· ${c.areaName}` : ""}
                    </SelectItem>
                  ))}
                </Select>
              ) : (
                <p className="text-sm text-slate-600">This plant has no camera yet. Add one under Cameras first.</p>
              )}
              <p className="text-xs text-slate-500">Findings are filed under this camera and its area.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="va-file">Video file</Label>
              <Input
                id="va-file"
                ref={fileInput}
                type="file"
                accept="video/*"
                disabled={busy || !cameraId}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void prepare(f);
                  e.target.value = "";
                }}
              />
              <p className="text-xs text-slate-500">MP4 from a phone or a CCTV export works best. The video stays on this computer.</p>
            </div>
            {phase === "preparing" ? (
              <NoticeBox icon={<Loader2 size={16} className="animate-spin" />}>
                <span className="font-medium">{file?.name}</span>
                <span className="block text-xs">{progress}</span>
              </NoticeBox>
            ) : null}
          </div>
        ) : null}

        {phase === "review" || phase === "sending" ? (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
              <div>
                {/* the player only lets the user pick a moment; it is muted and never uploaded */}
                <video ref={player} src={video.current?.url} controls muted playsInline className="max-h-72 w-full rounded-lg border border-slate-200 bg-slate-900" />
                <Button type="button" size="sm" variant="outline" className="mt-2" onClick={addMoment} disabled={busy || shots.length >= MAX_FRAMES}>
                  {adding ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} Add this moment
                </Button>
                <span className="ml-2 text-xs text-slate-500">
                  {shots.length >= MAX_FRAMES ? `At most ${MAX_FRAMES} snapshots.` : "Pause on a moment that shows the issue, then add it."}
                </span>
              </div>
              <div className="space-y-3 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Video</div>
                  <div className="flex items-center gap-1.5 font-medium text-slate-900">
                    <Film size={14} className="shrink-0" /> <span className="truncate">{file?.name}</span>
                  </div>
                  <div className="text-xs text-slate-500">{video.current ? `${video.current.duration.toFixed(1)} s` : ""}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Camera / area</div>
                  <div className="font-medium text-slate-900">{cam?.name}</div>
                  <div className="text-xs text-slate-500">{cam?.areaName}</div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="va-when" className="text-xs font-normal text-slate-500">
                    Recorded at
                  </Label>
                  <Input id="va-when" type="datetime-local" value={recordedAt} max={toLocalInput(new Date())} onChange={(e) => setRecordedAt(e.target.value)} disabled={busy} />
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-sm font-medium text-slate-900">
                Snapshots to check ({shots.length}) <span className="font-normal text-slate-500">· faces already blurred</span>
              </div>
              {shots.length === 0 ? (
                <p className="text-sm text-slate-600">No snapshot. Add at least one moment from the video.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {shots.map((s) => (
                    <figure key={s.key} className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.url} alt={`Blurred snapshot at ${clipTime(s.at)}`} className="aspect-video w-full bg-slate-100 object-contain" />
                      <figcaption className="px-2 py-1 text-[11px] text-slate-600">
                        {clipTime(s.at)} · {s.faces ? `${s.faces} face${s.faces === 1 ? "" : "s"} blurred` : "no face found"}
                      </figcaption>
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        className="absolute right-1 top-1 h-6 w-6 bg-white/90"
                        onClick={() => remove(s.key)}
                        disabled={busy}
                        aria-label={`Remove the snapshot at ${clipTime(s.at)}`}
                      >
                        <X size={12} />
                      </Button>
                    </figure>
                  ))}
                </div>
              )}
            </div>
            <NoticeBox icon={<ShieldCheck size={16} />}>
              Check that every face is blurred. Remove any snapshot you don&apos;t want sent. Each snapshot is checked separately (about a
              minute each).
            </NoticeBox>
          </div>
        ) : null}

        {phase === "reading" ? (
          <div className="space-y-3">
            <NoticeBox
              tone={!doneAll ? "info" : failed.length === runs.length ? "bad" : found || failed.length ? "warn" : "good"}
              icon={doneAll ? undefined : <Loader2 size={16} className="animate-spin" />}
            >
              {doneAll ? (
                found ? (
                  <>
                    <b>
                      {found} issue{found === 1 ? "" : "s"} found.
                    </b>{" "}
                    They are waiting in the Review Queue: accept the real ones to raise Safety Observations, reject the rest.
                    {notChecked}
                  </>
                ) : failed.length === runs.length ? (
                  `The snapshots could not be checked (${failed[0].error || "the safety check was unavailable"}). Nothing was raised; try again later.`
                ) : (
                  `Checked. Nothing unsafe was found in the snapshots.${notChecked}`
                )
              ) : (
                "Sent. Each snapshot is being checked; this usually takes 1–2 minutes. You can close this window: the findings still arrive in the Review Queue."
              )}
            </NoticeBox>
            <ul className="space-y-2">
              {runs.map((r, i) => {
                const s = sentShots[i];
                const st = runText(r);
                return (
                  <li key={r.id} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 rounded-lg border border-slate-200 p-2">
                    {s ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.url} alt={`Blurred snapshot at ${clipTime(s.at)}`} className="aspect-video w-full rounded bg-slate-100 object-contain" />
                    ) : (
                      <div />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">At {clipTime(r.videoAt ?? s?.at ?? 0)}</div>
                      <div className={`text-sm font-medium ${st.tone}`}>{st.text}</div>
                      {(r.candidates ?? []).map((c) => (
                        <div key={c.id} className="mt-1 flex items-center gap-2 text-sm">
                          <SeverityBadge severity={c.severity} className="px-1.5 py-0 text-[10px]" />
                          <span className="min-w-0 flex-1 truncate text-slate-900">{c.draftTitle ?? c.ruleName ?? "Finding"}</span>
                          <TextLink href={queueHref(c.id)} className="text-xs">
                            {c.number}
                          </TextLink>
                        </div>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          {phase === "reading" ? (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              {found ? (
                <Button asChild>
                  <Link href={queueHref(foundIds[0])}>Open the Review Queue</Link>
                </Button>
              ) : null}
            </>
          ) : phase === "review" || phase === "sending" ? (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  cleanup();
                  setFile(null);
                  setPhase("choose");
                }}
              >
                Choose another video
              </Button>
              <Button onClick={send} disabled={busy || !shots.length}>
                {phase === "sending" ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Check {shots.length} snapshot
                {shots.length === 1 ? "" : "s"}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
