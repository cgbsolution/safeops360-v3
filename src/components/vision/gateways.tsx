"use client";

// Gateways (brief §7.1 screen 2): list + detail + "Register gateway". The
// enrolment code is shown ONCE (only its hash is stored); the agent exchanges
// it for a device token on first contact. Revoke / rotate sit behind confirm
// dialogs; the server checks VISION_GATEWAY.ADMIN on every call.

import * as React from "react";
import { Check, Copy, KeyRound, Plus, RefreshCw, RotateCw, ShieldOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { DOCKER_HINT, fmtAgo, fmtBytes, fmtDateTime, label } from "@/lib/vision/format";
import { installedClasses } from "@/lib/vision/rules";
import type { EnrolmentResult, Gateway, GatewayDetail, GatewayHeartbeat, PlantOption } from "@/lib/vision/types";
import { PlantPicker, ReasonDialog } from "./controls";
import { PublishConfigButton } from "./publish-config";
import { useAsync, usePlantParam, useUrlParams, useVisionCapabilities } from "./use-vision";
import { AccessNote, CameraStatusBadge, EmptyState, ErrorBox, Field, GatewayStatusBadge, Loading, NoticeBox, Section, TextLink, VisionTile } from "./ui";

const STATUSES = ["ONLINE", "DEGRADED", "OFFLINE", "PENDING_ENROLMENT", "REVOKED"];

function CopyButton({ text, label: l = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-7 shrink-0"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked — the text is selectable */
        }
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? "Copied" : l}
    </Button>
  );
}

/** The one-time enrolment code + docker command. */
export function EnrolmentResultCard({ result }: { result: EnrolmentResult }) {
  return (
    <div className="space-y-3">
      <NoticeBox tone="warn" icon={<KeyRound size={16} />}>
        <strong>Copy this code now — it is shown only once.</strong> It is single-use and expires {fmtDateTime(result.expiresAt)} (24 h).
        If it is lost or expires, issue a new one from the gateway page.
      </NoticeBox>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Enrolment code</div>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-lg tracking-widest text-slate-900">
            {result.enrolmentCode}
          </code>
          <CopyButton text={result.enrolmentCode} />
        </div>
      </div>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Install command (run on the gateway box)</div>
        <div className="flex items-start gap-2">
          <pre className="max-h-40 flex-1 overflow-auto whitespace-pre-wrap break-all rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800">
            {result.dockerCommand}
          </pre>
          <CopyButton text={result.dockerCommand} />
        </div>
        <p className="mt-1 text-[11px] text-slate-500">{DOCKER_HINT} The gateway needs outbound HTTPS only; no inbound port is opened.</p>
      </div>
    </div>
  );
}

function RegisterGatewayDialog({
  open,
  onOpenChange,
  plantId,
  plantName,
  onRegistered,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  plantId: string;
  plantName?: string | null;
  onRegistered: () => void;
}) {
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<EnrolmentResult | null>(null);
  React.useEffect(() => {
    if (open) {
      setName("");
      setError(null);
      setResult(null);
    }
  }, [open]);
  const submit = async () => {
    if (!name.trim()) {
      setError("Give the gateway a name (e.g. “Bay 4 edge box”).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await visionApi.registerGateway(plantId, name.trim());
      setResult(r);
      onRegistered();
    } catch (e: any) {
      setError(e?.message ?? "Could not register the gateway");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{result ? "Gateway registered" : "Register a gateway"}</DialogTitle>
          <DialogDescription>
            {result
              ? "Install the edge agent with the command below. The gateway appears online after its first heartbeat."
              : `A gateway is the on-site box that reads the cameras${plantName ? ` at ${plantName}` : ""}, blurs faces before anything leaves the plant, and sends findings here.`}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <EnrolmentResultCard result={result} />
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="gw-name">Name</Label>
            <Input id="gw-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Melt shop edge box 1" autoFocus />
          </div>
        )}
        {error ? <p className="text-sm text-rose-700">{error}</p> : null}
        <DialogFooter className="gap-2">
          {result ? (
            <Button onClick={() => onOpenChange(false)}>I have copied the code</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={submit} disabled={busy}>
                Register and get the code
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function GatewayTable({ gateways, plantId }: { gateways: Gateway[]; plantId: string | null }) {
  if (!gateways.length) return <EmptyState title="No gateways match">Register a gateway to start connecting cameras at this plant.</EmptyState>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Gateway</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Cameras</TableHead>
          <TableHead>Agent</TableHead>
          <TableHead>Config</TableHead>
          <TableHead>Licence</TableHead>
          <TableHead>Last heartbeat</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {gateways.map((g) => {
          const stale = g.latestConfigVersion != null && g.configVersionApplied != null && g.configVersionApplied < g.latestConfigVersion;
          return (
            <TableRow key={g.id}>
              <TableCell>
                <TextLink href={`/vision/gateways/${g.id}${plantId ? `?plant=${plantId}` : ""}`} className="font-medium">
                  {g.name}
                </TextLink>
                {g.rotationRequested ? <div className="text-[11px] text-amber-700">Token rotation pending</div> : null}
              </TableCell>
              <TableCell>
                <GatewayStatusBadge status={g.status} />
              </TableCell>
              <TableCell className="tabular-nums">
                {g.camerasOnline ?? "—"} / {g.cameraCount ?? "—"}
              </TableCell>
              <TableCell className="text-xs text-slate-600">{g.agentVersion ?? "—"}</TableCell>
              <TableCell className={cn("text-xs tabular-nums", stale ? "text-amber-700" : "text-slate-600")}>
                v{g.configVersionApplied ?? "—"}
                {g.latestConfigVersion != null ? ` / v${g.latestConfigVersion}` : ""}
                {stale ? " · not applied yet" : ""}
              </TableCell>
              <TableCell className="text-xs">{g.licenseState ? label(g.licenseState) : "—"}</TableCell>
              <TableCell className="text-xs text-slate-600">{fmtAgo(g.lastHeartbeatAt)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function GatewaysScreen({ plants, defaultPlantId }: { plants: PlantOption[]; defaultPlantId: string | null }) {
  const [plantId, setPlant] = usePlantParam(defaultPlantId);
  const [params, setParams] = useUrlParams();
  const status = params.get("status") ?? "";
  const caps = useVisionCapabilities(plantId);
  const list = useAsync<Gateway[]>(`gateways:${plantId ?? ""}`, () => visionApi.gateways(plantId), { pollMs: 60_000 });
  const [registerOpen, setRegisterOpen] = React.useState(false);
  const rows = (list.data ?? []).filter((g) => !status || g.status === status);
  const plantName = plants.find((p) => p.id === plantId)?.name ?? null;
  const counts = (list.data ?? []).reduce<Record<string, number>>((m, g) => ((m[g.status] = (m[g.status] ?? 0) + 1), m), {});

  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant to see its gateways.</AccessNote>;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PlantPicker plants={plants} value={plantId} onChange={setPlant} />
        <Select value={status} onValueChange={(v) => setParams({ status: v || null })} className="h-9 w-52" aria-label="Status">
          <SelectItem value="">All statuses</SelectItem>
          {STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {label(s)} {counts[s] ? `(${counts[s]})` : ""}
            </SelectItem>
          ))}
        </Select>
        <Button variant="outline" size="sm" onClick={list.reload} disabled={list.loading}>
          <RefreshCw size={14} className={cn("mr-1.5", list.loading && "animate-spin")} /> Refresh
        </Button>
        {caps.can("VISION_GATEWAY.ADMIN") && plantId ? (
          <Button size="sm" className="ml-auto" onClick={() => setRegisterOpen(true)}>
            <Plus size={14} /> Register gateway
          </Button>
        ) : null}
      </div>
      <ErrorBox error={list.error} />
      <Section title="Gateways" contentClassName="p-0">
        {list.data ? <GatewayTable gateways={rows} plantId={plantId} /> : !list.error ? <Loading /> : null}
      </Section>
      {plantId ? (
        <RegisterGatewayDialog open={registerOpen} onOpenChange={setRegisterOpen} plantId={plantId} plantName={plantName} onRegistered={list.reload} />
      ) : null}
    </div>
  );
}

function HeartbeatStrip({ beats }: { beats: GatewayHeartbeat[] }) {
  if (!beats.length) return <div className="text-xs text-slate-400">No heartbeat received yet.</div>;
  const ordered = beats.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const tone = (s: string) =>
    s === "ONLINE" ? "bg-emerald-500" : s === "DEGRADED" ? "bg-amber-400" : s === "OFFLINE" ? "bg-rose-500" : "bg-slate-300";
  return (
    <div>
      <div className="flex h-6 items-stretch gap-px overflow-hidden rounded" aria-label="Heartbeat timeline">
        {ordered.map((b) => (
          <div key={b.id} className={cn("min-w-[2px] flex-1", tone(b.status))} title={`${fmtDateTime(b.at)} · ${label(b.status)} · queue ${b.queueDepth ?? "—"}`} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>{fmtDateTime(ordered[0].at)}</span>
        <span>{ordered.length} heartbeats</span>
        <span>{fmtDateTime(ordered[ordered.length - 1].at)}</span>
      </div>
    </div>
  );
}

/** Pure detail view; actions arrive as callbacks (null = not permitted / not applicable). */
export function GatewayDetailView({
  gw,
  onReissue,
  onRotate,
  onRevoke,
  canPublish,
  onPublished,
}: {
  gw: GatewayDetail;
  onReissue?: (() => void) | null;
  onRotate?: (() => void) | null;
  onRevoke?: (() => void) | null;
  canPublish?: boolean;
  onPublished?: () => void;
}) {
  const health = gw.healthJson ?? {};
  const q = health.queueDepth ?? {};
  const sys = health.system ?? gw.heartbeats?.[0]?.systemJson ?? {};
  const hw = gw.hardwareJson ?? {};
  const models = gw.installedModels ?? [];
  const classes = installedClasses(models);
  const hasPpe = classes.has("no_helmet") || classes.has("helmet") || classes.has("no_vest");
  const revoked = gw.status === "REVOKED";
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold text-slate-900">{gw.name}</span>
        <GatewayStatusBadge status={gw.status} />
        {gw.plantName ? <span className="text-xs text-slate-500">{gw.plantName}</span> : null}
        {gw.rotationRequested ? <Badge className="border-amber-200 bg-amber-50 text-amber-800">Token rotation requested</Badge> : null}
        <div className="ml-auto flex flex-wrap gap-2">
          {canPublish && !revoked ? <PublishConfigButton gatewayId={gw.id} onPublished={onPublished} /> : null}
          {onReissue && !revoked ? (
            <Button size="sm" variant="outline" onClick={onReissue}>
              <KeyRound size={14} /> New enrolment code
            </Button>
          ) : null}
          {onRotate && !revoked ? (
            <Button size="sm" variant="outline" onClick={onRotate} disabled={gw.rotationRequested}>
              <RotateCw size={14} /> Rotate token
            </Button>
          ) : null}
          {onRevoke && !revoked ? (
            <Button size="sm" variant="destructive" onClick={onRevoke}>
              <ShieldOff size={14} /> Revoke
            </Button>
          ) : null}
        </div>
      </div>

      {revoked ? (
        <NoticeBox tone="bad" className="mb-4">
          Revoked {fmtDateTime(gw.revokedAt)}. Its device token no longer works; register a new gateway to bring the box back.
        </NoticeBox>
      ) : null}

      <Section title="Status" contentClassName="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <VisionTile title="Last heartbeat" value={fmtAgo(gw.lastHeartbeatAt)} sub={fmtDateTime(gw.lastHeartbeatAt)} tone={gw.status === "OFFLINE" ? "bad" : undefined} />
        <VisionTile title="Agent version" value={gw.agentVersion ?? "—"} />
        <VisionTile
          title="Config"
          value={`v${gw.configVersionApplied ?? "—"}`}
          sub={gw.latestConfigVersion != null ? `latest published v${gw.latestConfigVersion}` : "nothing published yet"}
          tone={gw.latestConfigVersion != null && (gw.configVersionApplied ?? 0) < gw.latestConfigVersion ? "warn" : undefined}
        />
        <VisionTile title="Licence" value={gw.licenseState ? label(gw.licenseState) : "—"} tone={gw.licenseState && gw.licenseState !== "ACTIVE" ? "warn" : undefined} sub="detection never stops on licence state" />
        <VisionTile title="Queue" value={(q.events ?? 0).toLocaleString("en-IN")} sub={`events · ${q.evidence ?? 0} evidence · ${fmtBytes(q.bytes ?? null)}`} tone={(q.events ?? 0) > 1000 ? "warn" : undefined} />
        <VisionTile title="Token" value={gw.tokenPrefix ? `${gw.tokenPrefix}…` : "not enrolled"} sub={gw.rotatedAt ? `rotated ${fmtAgo(gw.rotatedAt)}` : gw.enrolledAt ? `enrolled ${fmtAgo(gw.enrolledAt)}` : gw.enrolmentExpiresAt ? `code expires ${fmtDateTime(gw.enrolmentExpiresAt)}` : undefined} />
      </Section>

      <Section title="Heartbeat timeline" description="Last 100 heartbeats (60 s apart when healthy).">
        <HeartbeatStrip beats={gw.heartbeats ?? []} />
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Hardware & load">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Field label="CPU">{String(hw.cpu ?? "—")}</Field>
            <Field label="RAM">{hw.ramGb ? `${hw.ramGb} GB` : "—"}</Field>
            <Field label="GPUs">{Array.isArray(hw.gpus) && hw.gpus.length ? `${hw.gpus.length}` : "None (CPU inference)"}</Field>
            <Field label="Load">
              CPU {sys?.cpuPct ?? "—"}% · RAM {sys?.ramPct ?? "—"}% · disk {sys?.diskPct ?? "—"}%
            </Field>
          </div>
        </Section>
        <Section title="Installed detection" description="What the gateway can detect, by detector role and version. Model identities stay in the gateway's health log.">
          {models.length === 0 ? (
            <div className="text-xs text-slate-500">No detector reported yet. Rules that need one show as unavailable until the agent reports it.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Detector</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead>Detects</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {models.map((m, i) => (
                  <TableRow key={`${m.role ?? "detector"}-${i}`}>
                    <TableCell className="text-xs font-medium text-slate-900">{m.role ? `${label(m.role)} detector` : "Detector"}</TableCell>
                    <TableCell className="text-xs tabular-nums text-slate-600">{m.version ?? "—"}</TableCell>
                    <TableCell className="text-xs text-slate-600">{(m.classes ?? []).join(", ") || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {!hasPpe ? (
            <p className="mt-2 text-[11px] text-amber-700">No PPE model installed: helmet / vest / harness rules are unavailable on this gateway and will not fire.</p>
          ) : null}
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Cameras on this gateway" contentClassName="p-0">
          {(gw.cameras ?? []).length === 0 ? (
            <div className="px-5 pb-5 text-xs text-slate-500">No cameras yet. Add one from the Cameras tab.</div>
          ) : (
            <Table>
              <TableBody>
                {(gw.cameras ?? []).map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <TextLink href={`/vision/cameras/${c.id}`}>{c.name}</TextLink>
                      <div className="text-[11px] text-slate-500">{c.areaName ?? ""}</div>
                    </TableCell>
                    <TableCell>
                      <CameraStatusBadge status={c.status} />
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-slate-600">
                      {c.achievedFps != null ? c.achievedFps.toFixed(1) : "—"} / {c.sampleFps} fps
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
        <Section title="Published config versions" contentClassName="p-0">
          {(gw.configVersions ?? []).length === 0 ? (
            <div className="px-5 pb-5 text-xs text-slate-500">Nothing published yet.</div>
          ) : (
            <Table>
              <TableBody>
                {(gw.configVersions ?? []).slice(0, 10).map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono text-xs">v{v.version}</TableCell>
                    <TableCell className="text-xs text-slate-600">{fmtDateTime(v.publishedAt)}</TableCell>
                    <TableCell className="text-xs text-slate-600">{v.publishedByName ?? ""}</TableCell>
                    <TableCell className="text-right text-xs">
                      {v.version === gw.configVersionApplied ? <Badge className="border-emerald-200 bg-emerald-50 text-emerald-800">Applied</Badge> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
      </div>
    </div>
  );
}

export function GatewayDetailScreen({ gatewayId }: { gatewayId: string }) {
  const gw = useAsync<GatewayDetail>(`gateway:${gatewayId}`, () => visionApi.gateway(gatewayId), { pollMs: 60_000 });
  const caps = useVisionCapabilities(gw.data?.plantId ?? null);
  const versions = useAsync(`versions:${gatewayId}`, () => visionApi.configVersions(gatewayId).catch(() => []));
  const [dialog, setDialog] = React.useState<null | "reissue" | "rotate" | "revoke">(null);
  const [enrol, setEnrol] = React.useState<EnrolmentResult | null>(null);
  const admin = caps.can("VISION_GATEWAY.ADMIN");

  if (gw.error && !gw.data) return <ErrorBox error={gw.error} />;
  if (!gw.data) return <Loading label="Loading the gateway…" />;
  const data: GatewayDetail = { ...gw.data, configVersions: gw.data.configVersions ?? versions.data ?? [] };
  return (
    <div>
      <ErrorBox error={gw.error ? `${gw.error}. Showing the last loaded data.` : null} />
      <GatewayDetailView
        gw={data}
        canPublish={caps.can("VISION.CONFIGURE")}
        onPublished={() => {
          gw.reload();
          versions.reload();
        }}
        onReissue={admin ? () => setDialog("reissue") : null}
        onRotate={admin ? () => setDialog("rotate") : null}
        onRevoke={admin ? () => setDialog("revoke") : null}
      />
      <ReasonDialog
        open={dialog === "reissue"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Issue a new enrolment code?"
        description="Use this to re-enrol the box (new hardware, reinstall). The current device token keeps working until the agent enrols again with the new code."
        confirmLabel="Issue code"
        onConfirm={async () => {
          const r = await visionApi.reissueEnrolmentCode(gatewayId);
          setEnrol(r);
          gw.reload();
        }}
      />
      <ReasonDialog
        open={dialog === "rotate"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Rotate the device token?"
        description="The gateway is told to rotate on its next heartbeat; the old token stops working the moment it does. No one sees the new token."
        confirmLabel="Request rotation"
        onConfirm={async () => {
          await visionApi.rotateGatewayToken(gatewayId);
          gw.reload();
        }}
      />
      <ReasonDialog
        open={dialog === "revoke"}
        onOpenChange={(o) => !o && setDialog(null)}
        destructive
        title={`Revoke ${data.name}?`}
        description="Its device token stops working on the next request: no more detections, heartbeats or evidence from this box. This cannot be undone; a new gateway must be registered to bring it back."
        confirmLabel="Revoke gateway"
        onConfirm={async () => {
          await visionApi.revokeGateway(gatewayId);
          gw.reload();
        }}
      />
      <Dialog open={!!enrol} onOpenChange={(o) => !o && setEnrol(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>New enrolment code</DialogTitle>
            <DialogDescription>Re-run the install command on the gateway box.</DialogDescription>
          </DialogHeader>
          {enrol ? <EnrolmentResultCard result={enrol} /> : null}
          <DialogFooter>
            <Button onClick={() => setEnrol(null)}>I have copied the code</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
