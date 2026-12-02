"use client";

// Virtual Safety Walk (brief §7.1 screen 9; §5.8): scheduled blurred frames
// from each camera, run through enrichment, each finding a PATROL candidate
// (housekeeping, spills, unsafe stacking, loose cables, blocked access).
// Without enrichment patrol is disabled and the screen says why.

import * as React from "react";
import { Film, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { fmtAgo, fmtDateTime, label } from "@/lib/vision/format";
import { effectivePlant, patrolBlocker } from "@/lib/vision/settings";
import type { Camera, PatrolRun, PatrolRunDetail, PatrolSchedule, PlantOption, PlantSettings, VisionSettings } from "@/lib/vision/types";
import { EvidenceImage } from "./evidence";
import { PlantPicker, ReasonDialog } from "./controls";
import { useAsync, usePlantParam, useVisionCapabilities } from "./use-vision";
import { AnalyseVideoDialog } from "./video-analysis";
import { AccessNote, CandidateStatusBadge, EmptyState, ErrorBox, Loading, NoticeBox, Section, SeverityBadge, TextLink } from "./ui";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const RUN_TONE: Record<string, string> = {
  DONE: "border-emerald-200 bg-emerald-50 text-emerald-800",
  FAILED: "border-rose-200 bg-rose-50 text-rose-800",
  SKIPPED: "border-slate-200 bg-slate-100 text-slate-600",
};

export function RequiresEnrichment({ reason }: { reason: string }) {
  return (
    <EmptyState title="The virtual safety walk requires enrichment" className="mb-4">
      {reason}
    </EmptyState>
  );
}

function ScheduleDialog({
  open,
  onOpenChange,
  cameras,
  initial,
  plantId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  cameras: Camera[];
  initial: PatrolSchedule | null;
  plantId: string | null;
  onSaved: () => void;
}) {
  const [name, setName] = React.useState("");
  const [cameraId, setCameraId] = React.useState("");
  const [times, setTimes] = React.useState<string[]>(["09:00"]);
  const [enabled, setEnabled] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setCameraId(initial?.cameraId ?? cameras[0]?.id ?? "");
    setTimes(initial?.timesOfDay?.length ? initial.timesOfDay : ["09:00", "15:00"]);
    setEnabled(initial?.enabled ?? true);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial?.id]);
  const submit = async () => {
    const t = times.map((x) => x.trim()).filter(Boolean);
    if (!name.trim()) return setError("Name the walk (e.g. “Morning housekeeping round”).");
    if (!cameraId) return setError("Pick a camera.");
    if (!t.length || t.some((x) => !HHMM.test(x))) return setError("Times must be HH:MM (plant-local).");
    setBusy(true);
    setError(null);
    try {
      const body = { name: name.trim(), cameraId, timesOfDay: Array.from(new Set(t)).sort(), enabled, ...(plantId ? { plantId } : {}) };
      if (initial) await visionApi.updatePatrolSchedule(initial.id, body);
      else await visionApi.createPatrolSchedule(body);
      onSaved();
      onOpenChange(false);
    } catch (e: any) {
      setError(e?.message ?? "Could not save the schedule");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit schedule" : "New safety-walk schedule"}</DialogTitle>
          <DialogDescription>At each time the gateway sends one blurred frame from the camera for enrichment.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ps-name">Name</Label>
            <Input id="ps-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Camera</Label>
            <Select value={cameraId} onValueChange={setCameraId} aria-label="Camera" placeholder="Pick a camera">
              <SelectItem value="" disabled>
                Pick a camera
              </SelectItem>
              {cameras.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} {c.areaName ? `· ${c.areaName}` : ""}
                </SelectItem>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Times (plant-local)</Label>
            {times.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input type="time" className="w-36" value={t} onChange={(e) => setTimes(times.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Time ${i + 1}`} />
                <Button type="button" size="sm" variant="ghost" onClick={() => setTimes(times.filter((_, j) => j !== i))} disabled={times.length <= 1} aria-label="Remove time">
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => setTimes([...times, "12:00"])}>
              <Plus size={14} /> Add a time
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ps-enabled" checked={enabled} onCheckedChange={(v) => setEnabled(v === true)} />
            <Label htmlFor="ps-enabled">Enabled</Label>
          </div>
          {error ? <p className="text-sm text-rose-700">{error}</p> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            Save schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Findings gallery for one run. Pure. */
export function PatrolRunGallery({ run }: { run: PatrolRunDetail }) {
  const findings = run.candidates ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Frame</div>
        <EvidenceImage evidenceId={run.frameEvidenceId} alt="Blurred patrol frame" emptyText={run.status === "REQUESTED" ? "Waiting for the gateway to send the frame" : "No frame received"} />
        <div className="mt-1 text-[11px] text-slate-500">
          {run.cameraName ?? "Camera"} · {runSource(run)} · requested {fmtDateTime(run.requestedAt)}
          {run.error ? <span className="text-rose-700"> · {run.error}</span> : null}
        </div>
      </div>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Findings ({findings.length || run.findingsCount})
        </div>
        {findings.length === 0 ? (
          <div className="text-xs text-slate-500">{run.status === "DONE" ? "Nothing unsafe found in this frame." : "Findings appear when the run completes."}</div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {findings.map((c) => (
              <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <SeverityBadge severity={c.severity} className="px-1.5 py-0 text-[10px]" />
                  <CandidateStatusBadge status={c.status} className="px-1.5 py-0 text-[10px]" />
                </div>
                <div className="mt-1 text-sm font-medium text-slate-900">{c.draftTitle ?? c.ruleName ?? label(c.ruleCode)}</div>
                <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-mono">{c.number}</span>
                  <TextLink href={`/vision/candidates/${c.id}`} className="text-[11px]">
                    Open
                  </TextLink>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** "Video · site.mp4 at 0:04.2" for a frame from an uploaded video, else Scheduled / Manual. */
export function runSource(r: PatrolRun): string {
  if (!r.videoName) return label(r.trigger);
  const at = r.videoAt != null ? ` at ${Math.floor(r.videoAt / 60)}:${(r.videoAt % 60).toFixed(1).padStart(4, "0")}` : "";
  return `Video · ${r.videoName}${at}`;
}

export function PatrolScreen({ plants, defaultPlantId }: { plants: PlantOption[]; defaultPlantId: string | null }) {
  const [plantId, setPlant] = usePlantParam(defaultPlantId);
  const caps = useVisionCapabilities(plantId);
  const settings = useAsync<{ s: VisionSettings | null }>("settings", () =>
    visionApi
      .settings()
      .then((s) => ({ s }))
      .catch(() => ({ s: null }))
  );
  const ps = useAsync<PlantSettings[]>("plant-settings", () => visionApi.plantSettings().catch(() => []));
  const cams = useAsync<Camera[]>(`cameras:${plantId}`, () => visionApi.cameras({ plantId }));
  const schedules = useAsync<PatrolSchedule[]>(`patrol-s:${plantId}`, () => visionApi.patrolSchedules(plantId));
  const runs = useAsync<PatrolRun[]>(`patrol-r:${plantId}`, () => visionApi.patrolRuns({ plantId }), { pollMs: 30_000 });
  const [runId, setRunId] = React.useState<string | null>(null);
  const run = useAsync<PatrolRunDetail>(runId ? `patrol-run:${runId}` : null, () => visionApi.patrolRun(runId!));
  const [dialog, setDialog] = React.useState<{ initial: PatrolSchedule | null } | null>(null);
  const [deleting, setDeleting] = React.useState<PatrolSchedule | null>(null);
  const [runCam, setRunCam] = React.useState("");
  const [msg, setMsg] = React.useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [videoOpen, setVideoOpen] = React.useState(false);

  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant.</AccessNote>;
  const eff = effectivePlant((ps.data ?? []).find((p) => p.plantId === plantId) ?? null, settings.data?.s ?? null);
  // Only once both lookups have answered — a half-loaded page must not flash "requires enrichment".
  const blocker = ps.data !== null && settings.data !== null ? patrolBlocker(eff) : null;
  const manage = caps.can("VISION_PATROL.MANAGE");
  const video = (manage || caps.can("VISION.REVIEW")) && !blocker;
  const camName = new Map((cams.data ?? []).map((c) => [c.id, c.name]));
  const runNow = async (cameraId: string) => {
    setMsg(null);
    try {
      const r = await visionApi.patrolRunNow(cameraId);
      setMsg({ tone: "good", text: "Run requested. The gateway sends the frame on its next heartbeat." });
      runs.reload();
      if (r?.id) setRunId(r.id);
    } catch (e: any) {
      setMsg({ tone: "bad", text: e?.message ?? "Could not start a run" });
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PlantPicker plants={plants} value={plantId} onChange={setPlant} />
        <Button variant="outline" size="sm" onClick={runs.reload} disabled={runs.loading}>
          <RefreshCw size={14} className={cn("mr-1.5", runs.loading && "animate-spin")} /> Refresh
        </Button>
        {video || (manage && !blocker) ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {video ? (
              <Button size="sm" variant="outline" onClick={() => setVideoOpen(true)} disabled={!(cams.data ?? []).length}>
                <Film size={14} /> Analyse a video
              </Button>
            ) : null}
            {manage ? (
            <>
            <Select value={runCam} onValueChange={setRunCam} className="h-9 w-56" aria-label="Camera to walk now" placeholder="Camera">
              <SelectItem value="" disabled>
                Camera
              </SelectItem>
              {(cams.data ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </Select>
            <Button size="sm" variant="outline" disabled={!runCam} onClick={() => runNow(runCam)}>
              <Play size={14} /> Run now
            </Button>
            <Button size="sm" onClick={() => setDialog({ initial: null })} disabled={!(cams.data ?? []).length}>
              <Plus size={14} /> New schedule
            </Button>
            </>
            ) : null}
          </div>
        ) : null}
      </div>
      {blocker ? <RequiresEnrichment reason={blocker} /> : null}
      {msg ? (
        <NoticeBox tone={msg.tone === "good" ? "good" : "bad"} className="mb-4">
          {msg.text}
        </NoticeBox>
      ) : null}
      <ErrorBox error={schedules.error || runs.error} />

      <Section title="Schedules" contentClassName="p-0">
        {!schedules.data ? (
          !schedules.error ? <Loading /> : null
        ) : schedules.data.length === 0 ? (
          <div className="px-5 pb-5 text-xs text-slate-500">No safety-walk schedule yet.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Walk</TableHead>
                <TableHead>Camera</TableHead>
                <TableHead>Times</TableHead>
                <TableHead>Last run</TableHead>
                <TableHead>Next run</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {schedules.data.map((s) => (
                <TableRow key={s.id} className={!s.enabled ? "opacity-60" : undefined}>
                  <TableCell className="text-sm font-medium">
                    {s.name} {!s.enabled ? <Badge className="ml-1 border-slate-200 bg-slate-100 text-slate-600">Paused</Badge> : null}
                  </TableCell>
                  <TableCell className="text-xs">{s.cameraName ?? camName.get(s.cameraId) ?? "—"}</TableCell>
                  <TableCell className="text-xs tabular-nums">{(s.timesOfDay ?? []).join(", ") || "—"}</TableCell>
                  <TableCell className="text-xs text-slate-600">{fmtAgo(s.lastRunAt)}</TableCell>
                  <TableCell className="text-xs text-slate-600">{s.nextRunAt ? fmtDateTime(s.nextRunAt) : "—"}</TableCell>
                  <TableCell className="text-right">
                    {manage ? (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" className="h-7" onClick={() => runNow(s.cameraId)} disabled={!!blocker}>
                          <Play size={13} />
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7" onClick={() => setDialog({ initial: s })}>
                          Edit
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7" onClick={() => setDeleting(s)} aria-label="Delete schedule">
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <div className="grid gap-4 xl:grid-cols-[24rem_minmax(0,1fr)]">
        <Section title="Run history" contentClassName="p-0">
          {!runs.data ? (
            !runs.error ? <Loading /> : null
          ) : runs.data.length === 0 ? (
            <div className="px-5 pb-5 text-xs text-slate-500">No run yet.</div>
          ) : (
            <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-y-auto">
              {runs.data.map((r) => (
                <li key={r.id}>
                  <Button
                    type="button"
                    variant="bare"
                    size="bare"
                    onClick={() => setRunId(r.id)}
                    className={cn("flex w-full items-center gap-2 px-4 py-2 text-left", runId === r.id ? "bg-primary-50" : "hover:bg-slate-50")}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-900">{r.cameraName ?? camName.get(r.cameraId) ?? "Camera"}</span>
                      <span className="block text-[11px] text-slate-500">
                        {fmtDateTime(r.requestedAt)} · {runSource(r)}
                      </span>
                    </span>
                    <Badge className={RUN_TONE[r.status] ?? "border-amber-200 bg-amber-50 text-amber-800"}>{label(r.status)}</Badge>
                    <span className="w-8 text-right text-xs tabular-nums text-slate-700">{r.findingsCount}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Findings gallery">
          {!runId ? (
            <div className="text-xs text-slate-500">Pick a run to see its frame and findings.</div>
          ) : run.data && run.data.id === runId ? (
            <PatrolRunGallery run={run.data} />
          ) : run.error ? (
            <ErrorBox error={run.error} />
          ) : (
            <Loading />
          )}
        </Section>
      </div>

      <AnalyseVideoDialog
        open={videoOpen}
        onOpenChange={setVideoOpen}
        cameras={cams.data ?? []}
        onSent={() => {
          setMsg({ tone: "good", text: "Video snapshots sent. Their findings appear here and in the Review Queue in 1–2 minutes." });
          runs.reload();
        }}
      />
      <ScheduleDialog
        open={!!dialog}
        onOpenChange={(o) => !o && setDialog(null)}
        cameras={cams.data ?? []}
        initial={dialog?.initial ?? null}
        plantId={plantId}
        onSaved={schedules.reload}
      />
      <ReasonDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={`Delete “${deleting?.name ?? ""}”?`}
        description="Past runs and their findings are kept."
        confirmLabel="Delete schedule"
        onConfirm={async () => {
          if (!deleting) return;
          await visionApi.deletePatrolSchedule(deleting.id);
          setDeleting(null);
          schedules.reload();
        }}
      />
    </div>
  );
}
