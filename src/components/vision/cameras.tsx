"use client";

// Cameras (brief §7.1 screen 3): list with status + plant / area / gateway
// filters, the add / edit form, and the camera detail (blurred snapshot, area
// mapping, linked equipment, status history, recent candidates).

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Camera as CameraIcon, Film, ImageOff, PencilLine, Plus, RefreshCw, Shapes, SlidersHorizontal, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import { validateCameraInput } from "@/lib/vision/camera";
import { fmtAgo, fmtDateTime, label } from "@/lib/vision/format";
import { svgPoints } from "@/lib/vision/polygon";
import { zoneTone, zoneTypeLabel } from "@/lib/vision/rules";
import type { AreaOption, Camera, CameraDetail, CameraInput, EquipmentOption, Gateway, PlantOption, Zone } from "@/lib/vision/types";
import { Combobox, MultiCombobox, PlantPicker, ReasonDialog } from "./controls";
import { useAsync, usePlantParam, useUrlParams, useVisionCapabilities } from "./use-vision";
import { AnalyseVideoDialog } from "./video-analysis";
import {
  AccessNote,
  CameraStatusBadge,
  CandidateStatusBadge,
  EmptyState,
  ErrorBox,
  Field,
  Loading,
  NoticeBox,
  Section,
  SeverityBadge,
  TextLink,
} from "./ui";

const CAMERA_STATUSES = ["ONLINE", "OFFLINE", "ERROR", "PENDING", "DISABLED"];

export function CameraTable({ cameras, gatewaysById }: { cameras: Camera[]; gatewaysById?: Map<string, Gateway> }) {
  if (!cameras.length) return <EmptyState title="No cameras match">Add a camera to a registered gateway to start.</EmptyState>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Camera</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Area</TableHead>
          <TableHead>Gateway</TableHead>
          <TableHead className="text-right">Frame rate</TableHead>
          <TableHead>Last frame</TableHead>
          <TableHead className="text-right">Zones · rules</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {cameras.map((c) => (
          <TableRow key={c.id} className={c.active === false ? "opacity-60" : undefined}>
            <TableCell>
              <TextLink href={`/vision/cameras/${c.id}`} className="font-medium">
                {c.name}
              </TextLink>
              <div className="text-[11px] text-slate-500">{[c.vendor, c.model].filter(Boolean).join(" · ")}</div>
            </TableCell>
            <TableCell>
              <CameraStatusBadge status={c.active === false ? "DISABLED" : c.status} />
            </TableCell>
            <TableCell className="text-sm">{c.areaName ?? "—"}</TableCell>
            <TableCell className="text-xs text-slate-600">{c.gatewayName ?? gatewaysById?.get(c.gatewayId)?.name ?? "—"}</TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              <span className={cn(c.achievedFps != null && c.achievedFps < c.sampleFps * 0.8 ? "text-amber-700" : "text-slate-700")}>
                {c.achievedFps != null ? c.achievedFps.toFixed(1) : "—"}
              </span>{" "}
              / {c.sampleFps} fps
            </TableCell>
            <TableCell className="text-xs text-slate-600">{fmtAgo(c.lastFrameAt)}</TableCell>
            <TableCell className="text-right text-xs tabular-nums text-slate-600">
              {c.zoneCount ?? "—"} · {c.bindingCount ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function CameraFormDialog({
  open,
  onOpenChange,
  plantId,
  gateways,
  equipment,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  plantId: string;
  gateways: Gateway[];
  equipment: EquipmentOption[];
  initial?: Camera | null;
  onSaved: (c: Camera) => void;
}) {
  const blank: CameraInput = { gatewayId: "", areaId: "", name: "", streamUriRef: "", sampleFps: 3, vendor: "", model: "", fieldOfViewNote: "", equipmentIds: [] };
  const [f, setF] = React.useState<CameraInput>(blank);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<string[]>([]);
  const areas = useAsync<AreaOption[]>(open ? `areas:${plantId}` : null, () => visionApi.areas(plantId));
  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setIssues([]);
    setF(
      initial
        ? {
            gatewayId: initial.gatewayId,
            areaId: initial.areaId,
            name: initial.name,
            streamUriRef: initial.streamUriRef,
            sampleFps: initial.sampleFps,
            vendor: initial.vendor ?? "",
            model: initial.model ?? "",
            fieldOfViewNote: initial.fieldOfViewNote ?? "",
            equipmentIds: initial.equipmentIds ?? [],
          }
        : { ...blank, gatewayId: gateways.filter((g) => g.status !== "REVOKED")[0]?.id ?? "" }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial?.id]);
  const set = <K extends keyof CameraInput>(k: K, v: CameraInput[K]) => setF((p) => ({ ...p, [k]: v }));
  const plantEquipment = equipment.filter((e) => e.plantId === plantId);
  const submit = async () => {
    const v = validateCameraInput(f);
    setIssues(v);
    if (v.length) return;
    setBusy(true);
    setError(null);
    const body: CameraInput = {
      ...f,
      name: f.name.trim(),
      streamUriRef: f.streamUriRef.trim(),
      sampleFps: Number(f.sampleFps),
      vendor: f.vendor?.trim() || null,
      model: f.model?.trim() || null,
      fieldOfViewNote: f.fieldOfViewNote?.trim() || null,
    };
    try {
      const saved = initial ? await visionApi.updateCamera(initial.id, body) : await visionApi.createCamera(body);
      onSaved(saved);
      onOpenChange(false);
    } catch (e: any) {
      setError(e?.message ?? "Could not save the camera");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? `Edit ${initial.name}` : "Add a camera"}</DialogTitle>
          <DialogDescription>
            Camera logins stay on the gateway. Here you enter only the stream&rsquo;s reference name from the gateway&rsquo;s local stream table.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="cam-name">Name</Label>
            <Input id="cam-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Bay 4 North" />
          </div>
          <div className="space-y-1.5">
            <Label>Gateway</Label>
            <Select value={f.gatewayId} onValueChange={(v) => set("gatewayId", v)} aria-label="Gateway" placeholder="Choose a gateway">
              <SelectItem value="" disabled>
                Choose a gateway
              </SelectItem>
              {gateways
                .filter((g) => g.status !== "REVOKED")
                .map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {g.name} ({label(g.status)})
                  </SelectItem>
                ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Area</Label>
            <Combobox
              options={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
              value={f.areaId || null}
              onChange={(v) => set("areaId", v ?? "")}
              placeholder="Choose the area it covers"
              searchPlaceholder="Search areas"
              loading={areas.loading && !areas.data}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cam-ref">Stream reference</Label>
            <Input id="cam-ref" value={f.streamUriRef} onChange={(e) => set("streamUriRef", e.target.value)} placeholder="e.g. bay4-north" />
            <p className="text-[11px] text-slate-500">Resolved on the gateway. Never paste an rtsp:// URL with a login.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cam-fps">Sample rate (frames per second)</Label>
            <Input id="cam-fps" type="number" min={1} max={10} step={1} value={f.sampleFps} onChange={(e) => set("sampleFps", Number(e.target.value))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cam-vendor">Vendor</Label>
            <Input id="cam-vendor" value={f.vendor ?? ""} onChange={(e) => set("vendor", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cam-model">Model</Label>
            <Input id="cam-model" value={f.model ?? ""} onChange={(e) => set("model", e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Linked equipment</Label>
            <MultiCombobox
              options={plantEquipment.map((e) => ({ value: e.id, label: e.name, hint: [e.code, e.location].filter(Boolean).join(" · ") }))}
              values={f.equipmentIds ?? []}
              onChange={(v) => set("equipmentIds", v)}
              placeholder={plantEquipment.length ? "Equipment in view (optional)" : "No equipment registered at this plant"}
              searchPlaceholder="Search equipment"
              disabled={!plantEquipment.length}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="cam-fov">Field of view note</Label>
            <Textarea id="cam-fov" rows={2} value={f.fieldOfViewNote ?? ""} onChange={(e) => set("fieldOfViewNote", e.target.value)} placeholder="What the camera sees, mounting height, blind spots" />
          </div>
        </div>
        {issues.length ? (
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-rose-700">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        ) : null}
        {error ? <p className="text-sm text-rose-700">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {initial ? "Save camera" : "Add camera"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CamerasScreen({ plants, defaultPlantId, equipment }: { plants: PlantOption[]; defaultPlantId: string | null; equipment: EquipmentOption[] }) {
  const [plantId, setPlant] = usePlantParam(defaultPlantId);
  const [params, setParams] = useUrlParams();
  const areaId = params.get("areaId") ?? params.get("area") ?? "";
  const gatewayId = params.get("gatewayId") ?? "";
  const status = params.get("status") ?? "";
  const caps = useVisionCapabilities(plantId);
  const cams = useAsync<Camera[]>(`cameras:${plantId}:${areaId}:${gatewayId}`, () => visionApi.cameras({ plantId, areaId: areaId || null, gatewayId: gatewayId || null }), {
    pollMs: 60_000,
  });
  const gws = useAsync<Gateway[]>(`gateways:${plantId ?? ""}`, () => visionApi.gateways(plantId));
  const areas = useAsync<AreaOption[]>(plantId ? `areas:${plantId}` : null, () => visionApi.areas(plantId!));
  const [formOpen, setFormOpen] = React.useState(false);
  const gwById = new Map((gws.data ?? []).map((g) => [g.id, g]));
  const rows = (cams.data ?? []).filter((c) => !status || (status === "DISABLED" ? c.active === false : c.status === status && c.active !== false));

  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant to see its cameras.</AccessNote>;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PlantPicker plants={plants} value={plantId} onChange={setPlant} />
        <Select value={areaId} onValueChange={(v) => setParams({ areaId: v || null, area: null })} className="h-9 w-52" aria-label="Area">
          <SelectItem value="">All areas</SelectItem>
          {(areas.data ?? []).map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </Select>
        <Select value={gatewayId} onValueChange={(v) => setParams({ gatewayId: v || null })} className="h-9 w-48" aria-label="Gateway">
          <SelectItem value="">All gateways</SelectItem>
          {(gws.data ?? []).map((g) => (
            <SelectItem key={g.id} value={g.id}>
              {g.name}
            </SelectItem>
          ))}
        </Select>
        <Select value={status} onValueChange={(v) => setParams({ status: v || null })} className="h-9 w-40" aria-label="Status">
          <SelectItem value="">All statuses</SelectItem>
          {CAMERA_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {label(s)}
            </SelectItem>
          ))}
        </Select>
        <Button variant="outline" size="sm" onClick={cams.reload} disabled={cams.loading}>
          <RefreshCw size={14} className={cn("mr-1.5", cams.loading && "animate-spin")} /> Refresh
        </Button>
        {caps.can("VISION.CONFIGURE") && plantId ? (
          <Button size="sm" className="ml-auto" onClick={() => setFormOpen(true)} disabled={!gws.data?.some((g) => g.status !== "REVOKED")}>
            <Plus size={14} /> Add camera
          </Button>
        ) : null}
      </div>
      {gws.data && gws.data.length === 0 ? (
        <NoticeBox className="mb-4">
          No gateway at this plant yet. <TextLink href={`/vision/gateways${plantId ? `?plant=${plantId}` : ""}`}>Register a gateway</TextLink> first; cameras are read through it.
        </NoticeBox>
      ) : null}
      <ErrorBox error={cams.error} />
      <Section title="Cameras" contentClassName="p-0">
        {cams.data ? <CameraTable cameras={rows} gatewaysById={gwById} /> : !cams.error ? <Loading /> : null}
      </Section>
      {plantId ? (
        <CameraFormDialog open={formOpen} onOpenChange={setFormOpen} plantId={plantId} gateways={gws.data ?? []} equipment={equipment} onSaved={() => cams.reload()} />
      ) : null}
    </div>
  );
}

/** Blurred snapshot with the zones drawn over it. Pure. */
export function SnapshotWithZones({
  url,
  width,
  height,
  zones,
  className,
}: {
  url: string | null | undefined;
  width?: number | null;
  height?: number | null;
  zones?: Zone[] | null;
  className?: string;
}) {
  const aspect = width && height ? width / height : 16 / 9;
  return (
    <div className={cn("relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100", className)} style={{ aspectRatio: String(aspect) }}>
      {url ? (
        <Image src={url} alt="Blurred camera snapshot" fill unoptimized sizes="(max-width: 1024px) 100vw, 60vw" className="object-cover" />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-slate-500">
          <ImageOff size={18} />
          No snapshot yet. Request one; the gateway sends it blurred.
        </div>
      )}
      {(zones ?? []).length ? (
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
          {(zones ?? [])
            .filter((z) => z.active !== false && Array.isArray(z.polygon) && z.polygon.length >= 3)
            .map((z) => {
              const t = zoneTone(z.zoneType);
              return <polygon key={z.id} points={svgPoints(z.polygon)} fill={t.fill} stroke={t.stroke} strokeWidth={3} vectorEffect="non-scaling-stroke" />;
            })}
        </svg>
      ) : null}
    </div>
  );
}

/** Pure camera detail. Actions arrive as callbacks (null = not permitted). */
export function CameraDetailView({
  cam,
  equipment,
  onEdit,
  onSnapshot,
  onRemove,
  snapshotNote,
  onVideo,
}: {
  cam: CameraDetail;
  equipment: EquipmentOption[];
  onEdit?: (() => void) | null;
  onSnapshot?: (() => void) | null;
  onRemove?: (() => void) | null;
  snapshotNote?: string | null;
  onVideo?: (() => void) | null;
}) {
  const eqNames = new Map(equipment.map((e) => [e.id, e]));
  for (const e of cam.equipment ?? []) if (!eqNames.has(e.id)) eqNames.set(e.id, { id: e.id, code: e.code ?? "", name: e.name, plantId: cam.plantId });
  const zones = cam.zones ?? [];
  const bindings = cam.bindings ?? [];
  const log = cam.statusLog ?? [];
  const recent = cam.recentCandidates ?? [];
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold text-slate-900">{cam.name}</span>
        <CameraStatusBadge status={cam.active === false ? "DISABLED" : cam.status} />
        <span className="text-xs text-slate-500">
          {cam.achievedFps != null ? `${cam.achievedFps.toFixed(1)} fps achieved` : "no frames yet"} · target {cam.sampleFps} fps · last frame {fmtAgo(cam.lastFrameAt)}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href={`/vision/cameras/${cam.id}/zones`}>
              <Shapes size={14} /> Zone editor
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/vision/cameras/${cam.id}/rules`}>
              <SlidersHorizontal size={14} /> Rule bindings
            </Link>
          </Button>
          {onSnapshot ? (
            <Button size="sm" variant="outline" onClick={onSnapshot}>
              <CameraIcon size={14} /> Request snapshot
            </Button>
          ) : null}
          {onVideo ? (
            <Button size="sm" variant="outline" onClick={onVideo}>
              <Film size={14} /> Analyse a video
            </Button>
          ) : null}
          {onEdit ? (
            <Button size="sm" variant="outline" onClick={onEdit}>
              <PencilLine size={14} /> Edit
            </Button>
          ) : null}
          {onRemove && cam.active !== false ? (
            <Button size="sm" variant="destructive" onClick={onRemove}>
              <Trash2 size={14} /> Disable
            </Button>
          ) : null}
        </div>
      </div>
      {snapshotNote ? <NoticeBox tone="good" className="mb-4">{snapshotNote}</NoticeBox> : null}

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Section title="Blurred snapshot" description={cam.snapshotAt ? `Taken ${fmtDateTime(cam.snapshotAt)}. Faces are blurred on the gateway before upload; opening it is logged.` : undefined}>
            <SnapshotWithZones url={cam.snapshotUrl} width={cam.snapshotWidth} height={cam.snapshotHeight} zones={zones} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {zones.length === 0 ? (
                <span className="text-xs text-slate-500">No zones drawn yet.</span>
              ) : (
                zones.map((z) => (
                  <Badge key={z.id} className="border-slate-200 bg-white text-slate-700" style={{ borderColor: zoneTone(z.zoneType).stroke }}>
                    {z.name} · {zoneTypeLabel(z.zoneType)}
                  </Badge>
                ))
              )}
            </div>
          </Section>
        </div>
        <div className="space-y-4 lg:col-span-2">
          <Section title="Mapping">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Area">{cam.areaName ?? "—"}</Field>
              <Field label="Gateway">
                <TextLink href={`/vision/gateways/${cam.gatewayId}`}>{cam.gatewayName ?? "Open gateway"}</TextLink>
              </Field>
              <Field label="Stream reference">
                <code className="text-xs">{cam.streamUriRef}</code>
              </Field>
              <Field label="Vendor / model">{[cam.vendor, cam.model].filter(Boolean).join(" · ") || "—"}</Field>
              <Field label="Distance calibration" className="col-span-2">
                {cam.calibrationJson ? `${cam.calibrationJson.distanceM} m reference line` : "Not calibrated (proximity rules use pixel distance)"}
              </Field>
              <Field label="Linked equipment" className="col-span-2">
                {(cam.equipmentIds ?? []).length === 0
                  ? "None"
                  : (cam.equipmentIds ?? []).map((id) => eqNames.get(id)?.name ?? id).join(", ")}
              </Field>
              {cam.fieldOfViewNote ? (
                <Field label="Field of view" className="col-span-2">
                  {cam.fieldOfViewNote}
                </Field>
              ) : null}
            </div>
          </Section>
          <Section title="Rule bindings" action={<TextLink href={`/vision/cameras/${cam.id}/rules`} className="text-xs">Manage</TextLink>}>
            {bindings.length === 0 ? (
              <div className="text-xs text-slate-500">No rule is enabled on this camera.</div>
            ) : (
              <ul className="space-y-1 text-xs text-slate-700">
                {bindings.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      {label(b.ruleCode)}
                      {b.zoneId ? ` · ${zones.find((z) => z.id === b.zoneId)?.name ?? "zone"}` : " · camera-wide"}
                    </span>
                    <Badge className={b.enabled ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-100 text-slate-600"}>
                      {b.enabled ? "On" : "Off"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Recent candidates" contentClassName="p-0">
          {recent.length === 0 ? (
            <div className="px-5 pb-5 text-xs text-slate-500">No findings from this camera yet.</div>
          ) : (
            <Table>
              <TableBody>
                {recent.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <TextLink href={`/vision/candidates/${c.id}`} className="font-mono text-xs">
                        {c.number}
                      </TextLink>
                      <div className="text-[11px] text-slate-500">{c.ruleName ?? label(c.ruleCode)}</div>
                    </TableCell>
                    <TableCell>
                      <SeverityBadge severity={c.severity} />
                    </TableCell>
                    <TableCell>
                      <CandidateStatusBadge status={c.status} />
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">{fmtAgo(c.firstSeenAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
        <Section title="Status history" contentClassName="p-0">
          {log.length === 0 ? (
            <div className="px-5 pb-5 text-xs text-slate-500">No status change recorded yet.</div>
          ) : (
            <Table>
              <TableBody>
                {log.slice(0, 20).map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="text-xs text-slate-600">{fmtDateTime(l.at)}</TableCell>
                    <TableCell>
                      <CameraStatusBadge status={l.status} />
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">{l.achievedFps != null ? `${l.achievedFps.toFixed(1)} fps` : ""}</TableCell>
                    <TableCell className="text-xs text-slate-500">{l.note ?? ""}</TableCell>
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

export function CameraDetailScreen({ cameraId, equipment }: { cameraId: string; equipment: EquipmentOption[] }) {
  const cam = useAsync<CameraDetail>(`camera:${cameraId}`, () => visionApi.camera(cameraId));
  const caps = useVisionCapabilities(cam.data?.plantId ?? null);
  const gws = useAsync<Gateway[]>(cam.data ? `gateways:${cam.data.plantId}` : null, () => visionApi.gateways(cam.data!.plantId));
  const [editOpen, setEditOpen] = React.useState(false);
  const [removeOpen, setRemoveOpen] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [videoOpen, setVideoOpen] = React.useState(false);
  const configure = caps.can("VISION.CONFIGURE");
  const video = caps.can("VISION.REVIEW") || caps.can("VISION_PATROL.MANAGE");

  if (cam.error && !cam.data) return <ErrorBox error={cam.error} />;
  if (!cam.data) return <Loading label="Loading the camera…" />;
  const c = cam.data;
  return (
    <div>
      <ErrorBox error={actionError} />
      <CameraDetailView
        cam={c}
        equipment={equipment}
        snapshotNote={note}
        onEdit={configure ? () => setEditOpen(true) : null}
        onRemove={configure ? () => setRemoveOpen(true) : null}
        onVideo={video && c.active !== false ? () => setVideoOpen(true) : null}
        onSnapshot={
          configure
            ? async () => {
                setActionError(null);
                try {
                  await visionApi.requestSnapshot(cameraId);
                  setNote("Snapshot requested. The gateway sends it (blurred) with its next heartbeat; refresh in a minute.");
                } catch (e: any) {
                  setActionError(e?.message ?? "Could not request a snapshot");
                }
              }
            : null
        }
      />
      <AnalyseVideoDialog open={videoOpen} onOpenChange={setVideoOpen} cameras={[c]} defaultCameraId={c.id} onSent={() => cam.reload()} />
      <CameraFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        plantId={c.plantId}
        gateways={gws.data ?? []}
        equipment={equipment}
        initial={c}
        onSaved={() => cam.reload()}
      />
      <ReasonDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        destructive
        title={`Disable ${c.name}?`}
        description="The camera stops being sent to its gateway on the next config publish. Its zones, rules and past findings are kept."
        confirmLabel="Disable camera"
        onConfirm={async () => {
          await visionApi.deleteCamera(cameraId);
          cam.reload();
        }}
      />
    </div>
  );
}
