"use client";

// Zone Editor (brief §7.1 screen 4). Draw zones over the blurred snapshot:
// click to add points, drag vertices, click the first point (or near it) to
// close, delete a point; choose the zone type, sub-location and — for
// MACHINE_GUARD — the guarded equipment. "Foot point" previews the edge
// agent's rule (a person is in a zone when the bottom-centre of their box is
// inside it). "Calibrate" sets a two-point reference distance for the
// proximity rules. Validation mirrors the server (lib/vision/polygon.ts).
//
// Vertices are shadcn Buttons (variant=bare) laid over the SVG, so they are
// keyboard-focusable and the house "no raw controls" rule holds.

import * as React from "react";
import Image from "next/image";
import { Crosshair, Footprints, ImageOff, MousePointer2, PenLine, Plus, Ruler, Save, Trash2, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { visionApi } from "@/lib/vision/api";
import {
  footPoint,
  moveVertex,
  pointInPolygon,
  previewBox,
  removeVertex,
  roundPt,
  shouldSnapClose,
  svgPoints,
  validateCalibration,
  validatePolygon,
  validateZoneDraft,
} from "@/lib/vision/polygon";
import { ZONE_TYPE_LABEL, zoneTone, zoneTypeLabel } from "@/lib/vision/rules";
import { ZONE_TYPES, type CameraDetail, type EquipmentOption, type Pt, type XY, type Zone, type ZoneType } from "@/lib/vision/types";
import { Combobox, ReasonDialog } from "./controls";
import { PublishConfigButton } from "./publish-config";
import { useAsync, useVisionCapabilities } from "./use-vision";
import { AccessNote, ErrorBox, Loading, NoticeBox, Section } from "./ui";

export type CanvasMode = "draw" | "edit" | "foot" | "calibrate";

export interface ZoneDraft {
  id: string | null;
  name: string;
  zoneType: ZoneType | "";
  subLocation: string;
  equipmentId: string | null;
  points: Pt[];
  closed: boolean;
}

export const emptyDraft = (): ZoneDraft => ({ id: null, name: "", zoneType: "", subLocation: "", equipmentId: null, points: [], closed: false });

export function draftFromZone(z: Zone): ZoneDraft {
  return {
    id: z.id,
    name: z.name,
    zoneType: z.zoneType,
    subLocation: z.subLocation ?? "",
    equipmentId: z.equipmentId,
    points: (z.polygon ?? []).map((p) => [Number(p[0]), Number(p[1])] as Pt),
    closed: true,
  };
}

const W = 1000;

/** The drawing surface. Pure + controlled: every change goes out through callbacks. */
export function ZoneCanvas({
  imageUrl,
  aspect,
  otherZones,
  draft,
  mode,
  selectedVertex,
  foot,
  calibration,
  readOnly,
  onAddPoint,
  onClose,
  onMoveVertex,
  onSelectVertex,
  onFoot,
  onCalibrationPoint,
}: {
  imageUrl: string | null | undefined;
  aspect: number;
  otherZones: Zone[];
  draft: ZoneDraft;
  mode: CanvasMode;
  selectedVertex: number | null;
  foot: Pt | null;
  calibration: { p1: XY | null; p2: XY | null };
  readOnly?: boolean;
  onAddPoint: (p: Pt) => void;
  onClose: () => void;
  onMoveVertex: (i: number, p: Pt) => void;
  onSelectVertex: (i: number | null) => void;
  onFoot: (p: Pt) => void;
  onCalibrationPoint: (p: XY) => void;
}) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = React.useState<number | null>(null);
  const toNorm = (clientX: number, clientY: number): Pt | null => {
    const el = ref.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return roundPt([(clientX - r.left) / r.width, (clientY - r.top) / r.height]);
  };
  const size = () => {
    const r = ref.current?.getBoundingClientRect();
    return { w: r?.width || 1000, h: r?.height || 562 };
  };
  const onSurfaceClick = (e: React.MouseEvent) => {
    if (readOnly || drag !== null) return;
    const p = toNorm(e.clientX, e.clientY);
    if (!p) return;
    if (mode === "draw" && !draft.closed) {
      const { w, h } = size();
      if (shouldSnapClose(draft.points, p, w, h)) onClose();
      else onAddPoint(p);
    } else if (mode === "foot") onFoot(p);
    else if (mode === "calibrate") onCalibrationPoint({ x: p[0], y: p[1] });
    else onSelectVertex(null);
  };
  const tone = zoneTone(draft.zoneType || null);
  const draftInside = foot && draft.closed && draft.points.length >= 3 ? pointInPolygon(foot, draft.points) : null;
  const box = foot ? previewBox(foot) : null;
  const canDrag = !readOnly && (mode === "edit" || mode === "draw");

  return (
    <div
      ref={ref}
      className={cn(
        "relative w-full select-none overflow-hidden rounded-lg border border-slate-300 bg-slate-100",
        !readOnly && (mode === "draw" || mode === "foot" || mode === "calibrate") && "cursor-crosshair"
      )}
      style={{ aspectRatio: String(aspect > 0 ? aspect : 16 / 9), touchAction: "none" }}
      onClick={onSurfaceClick}
      onPointerMove={(e) => {
        if (drag === null) return;
        const p = toNorm(e.clientX, e.clientY);
        if (p) onMoveVertex(drag, p);
      }}
      onPointerUp={() => {
        if (drag !== null) setTimeout(() => setDrag(null), 0);
      }}
      onPointerLeave={() => setDrag(null)}
      role="application"
      aria-label="Zone drawing surface"
    >
      {imageUrl ? (
        <Image src={imageUrl} alt="Blurred camera snapshot" fill unoptimized sizes="(max-width: 1024px) 100vw, 60vw" className="pointer-events-none object-fill" />
      ) : (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-slate-500">
          <ImageOff size={18} />
          No snapshot yet: you can still draw, but request a snapshot to see the scene.
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${W}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        {otherZones
          .filter((z) => z.id !== draft.id && z.active !== false && (z.polygon ?? []).length >= 3)
          .map((z) => {
            const t = zoneTone(z.zoneType);
            const inside = foot ? pointInPolygon(foot, z.polygon) : false;
            return (
              <polygon
                key={z.id}
                points={svgPoints(z.polygon, W)}
                fill={inside ? t.fill.replace(/0\.\d+\)$/, "0.35)") : "rgba(148,163,184,0.12)"}
                stroke={t.stroke}
                strokeOpacity={0.6}
                strokeDasharray="6 4"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        {draft.points.length >= 2 ? (
          draft.closed ? (
            <polygon points={svgPoints(draft.points, W)} fill={tone.fill} stroke={tone.stroke} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          ) : (
            <polyline points={svgPoints(draft.points, W)} fill="none" stroke={tone.stroke} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          )
        ) : null}
        {box ? (
          <>
            <rect
              x={box[0] * W}
              y={box[1] * W}
              width={(box[2] - box[0]) * W}
              height={(box[3] - box[1]) * W}
              fill="none"
              stroke={draftInside ? "#059669" : "#475569"}
              strokeWidth={2}
              strokeDasharray="5 3"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={footPoint(box)[0] * W} cy={footPoint(box)[1] * W} r={7} fill={draftInside ? "#059669" : "#e11d48"} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </>
        ) : null}
        {calibration.p1 && calibration.p2 ? (
          <line
            x1={calibration.p1.x * W}
            y1={calibration.p1.y * W}
            x2={calibration.p2.x * W}
            y2={calibration.p2.y * W}
            stroke="#1d4ed8"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {[calibration.p1, calibration.p2].filter(Boolean).map((p, i) => (
          <circle key={i} cx={p!.x * W} cy={p!.y * W} r={6} fill="#1d4ed8" stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {draft.points.map((p, i) => {
        const first = i === 0 && !draft.closed && draft.points.length >= 3 && mode === "draw";
        return (
          <Button
            key={i}
            type="button"
            variant="bare"
            size="bare"
            aria-label={first ? "First point — click to close the outline" : `Point ${i + 1}`}
            title={first ? "Click to close the outline" : `Point ${i + 1}${canDrag ? " — drag to move" : ""}`}
            className={cn(
              "absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow",
              selectedVertex === i ? "bg-primary-700 ring-2 ring-primary-300" : first ? "bg-emerald-600 ring-2 ring-emerald-200" : "bg-slate-800",
              canDrag ? "cursor-grab active:cursor-grabbing" : "pointer-events-none"
            )}
            style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }}
            onPointerDown={(e) => {
              if (!canDrag || first) return; // `first` closes the outline: let its click through
              e.stopPropagation();
              (e.currentTarget.parentElement as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
              setDrag(i);
              onSelectVertex(i);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (first) onClose();
              else onSelectVertex(i);
            }}
          />
        );
      })}
    </div>
  );
}

export function ZoneEditorScreen({ cameraId, equipment }: { cameraId: string; equipment: EquipmentOption[] }) {
  const cam = useAsync<CameraDetail>(`camera:${cameraId}`, () => visionApi.camera(cameraId));
  const zonesSt = useAsync<Zone[]>(`zones:${cameraId}`, () => visionApi.zones(cameraId));
  const caps = useVisionCapabilities(cam.data?.plantId ?? null);
  const canEdit = caps.can("VISION.CONFIGURE");
  const [draft, setDraft] = React.useState<ZoneDraft>(emptyDraft());
  const [history, setHistory] = React.useState<Pt[][]>([]);
  const [mode, setMode] = React.useState<CanvasMode>("draw");
  const [vertex, setVertex] = React.useState<number | null>(null);
  const [foot, setFoot] = React.useState<Pt | null>(null);
  const [cal, setCal] = React.useState<{ p1: XY | null; p2: XY | null; distanceM: number | null }>({ p1: null, p2: null, distanceM: null });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const [showIssues, setShowIssues] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);

  const zones = zonesSt.data ?? cam.data?.zones ?? [];
  React.useEffect(() => {
    const c = cam.data?.calibrationJson;
    if (c) setCal({ p1: c.p1, p2: c.p2, distanceM: c.distanceM });
  }, [cam.data?.calibrationJson]);

  const setPoints = (fn: (p: Pt[]) => Pt[]) =>
    setDraft((d) => {
      setHistory((h) => [...h.slice(-30), d.points]);
      return { ...d, points: fn(d.points) };
    });

  const del = React.useCallback(() => {
    if (vertex === null) return;
    setDraft((d) => {
      const pts = removeVertex(d.points, vertex);
      return { ...d, points: pts, closed: d.closed && pts.length >= 3 };
    });
    setVertex(null);
  }, [vertex]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if ((e.key === "Delete" || e.key === "Backspace") && vertex !== null) {
        e.preventDefault();
        del();
      }
      if (e.key === "Escape") setVertex(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [vertex, del]);

  if (cam.error && !cam.data) return <ErrorBox error={cam.error} />;
  if (!cam.data) return <Loading label="Loading the camera…" />;
  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant.</AccessNote>;

  const c = cam.data;
  const aspect = c.snapshotWidth && c.snapshotHeight ? c.snapshotWidth / c.snapshotHeight : 16 / 9;
  const imgW = c.snapshotWidth || 1280;
  const imgH = c.snapshotHeight || 720;
  const check = validateZoneDraft({ name: draft.name, zoneType: draft.zoneType, polygon: draft.points, equipmentId: draft.equipmentId, closed: draft.closed });
  const poly = validatePolygon(draft.points);
  const calCheck = validateCalibration(cal, imgW, imgH);
  const plantEquipment = equipment.filter((e) => e.plantId === c.plantId);
  const footInside = foot ? zones.filter((z) => z.active !== false && pointInPolygon(foot, z.polygon)) : [];
  const draftFootInside = foot && draft.closed && draft.points.length >= 3 ? pointInPolygon(foot, draft.points) : null;

  const startNew = () => {
    setDraft(emptyDraft());
    setHistory([]);
    setVertex(null);
    setMode("draw");
    setSaved(null);
    setShowIssues(false);
  };
  const select = (z: Zone) => {
    setDraft(draftFromZone(z));
    setHistory([]);
    setVertex(null);
    setMode("edit");
    setSaved(null);
    setShowIssues(false);
  };
  const save = async () => {
    setShowIssues(true);
    if (!check.ok || !draft.zoneType) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        cameraId,
        name: draft.name.trim(),
        zoneType: draft.zoneType,
        polygon: draft.points.map(roundPt),
        subLocation: draft.subLocation.trim() || null,
        equipmentId: draft.equipmentId || null,
      };
      const z = draft.id ? await visionApi.updateZone(draft.id, body) : await visionApi.createZone(body);
      setDraft(z && z.id ? draftFromZone(z) : { ...draft });
      setSaved(`Saved “${body.name}”. Publish the gateway config to send it to the camera.`);
      setMode("edit");
      zonesSt.reload();
    } catch (e: any) {
      setError(e?.message ?? "Could not save the zone");
    } finally {
      setBusy(false);
    }
  };
  const saveCalibration = async () => {
    if (!calCheck.ok || !cal.p1 || !cal.p2 || !cal.distanceM) return;
    setBusy(true);
    setError(null);
    try {
      await visionApi.updateCamera(cameraId, { calibrationJson: { p1: cal.p1, p2: cal.p2, distanceM: cal.distanceM } });
      setSaved("Calibration saved. Publish the gateway config to apply it.");
      cam.reload();
    } catch (e: any) {
      setError(e?.message ?? "Could not save the calibration");
    } finally {
      setBusy(false);
    }
  };

  const modeBtn = (m: CanvasMode, icon: React.ReactNode, text: string) => (
    <Button type="button" size="sm" variant={mode === m ? "default" : "outline"} onClick={() => setMode(m)} aria-pressed={mode === m} disabled={!canEdit && m !== "foot"}>
      {icon} {text}
    </Button>
  );

  return (
    <div>
      {!canEdit && caps.loaded ? (
        <NoticeBox tone="warn" className="mb-4">
          Read-only: changing zones needs VISION.CONFIGURE at this plant. The foot-point preview still works.
        </NoticeBox>
      ) : null}
      <ErrorBox error={error} />
      {saved ? (
        <NoticeBox tone="good" className="mb-4">
          <span className="mr-2">{saved}</span>
          {canEdit ? <PublishConfigButton gatewayId={c.gatewayId} /> : null}
        </NoticeBox>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[16rem_1fr_20rem]">
        <Section
          title="Zones"
          className="mb-0"
          action={
            canEdit ? (
              <Button size="sm" variant="outline" onClick={startNew}>
                <Plus size={14} /> New
              </Button>
            ) : null
          }
        >
          {zones.length === 0 ? (
            <div className="text-xs text-slate-500">No zones yet. Click on the image to start the first outline.</div>
          ) : (
            <ul className="space-y-1">
              {zones.map((z) => (
                <li key={z.id}>
                  <Button
                    type="button"
                    variant="bare"
                    size="bare"
                    onClick={() => select(z)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm",
                      draft.id === z.id ? "border-primary-400 bg-primary-50" : "border-transparent hover:bg-slate-50"
                    )}
                  >
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: zoneTone(z.zoneType).stroke }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-900">{z.name}</span>
                      <span className="block truncate text-[11px] text-slate-500">
                        {zoneTypeLabel(z.zoneType)}
                        {z.subLocation ? ` · ${z.subLocation}` : ""}
                      </span>
                    </span>
                    {z.active === false ? <Badge className="border-slate-200 bg-slate-100 text-slate-500">Off</Badge> : null}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {modeBtn("draw", <PenLine size={14} />, "Draw")}
            {modeBtn("edit", <MousePointer2 size={14} />, "Move points")}
            {modeBtn("foot", <Footprints size={14} />, "Foot point")}
            {modeBtn("calibrate", <Ruler size={14} />, "Calibrate")}
            <div className="ml-auto flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canEdit || history.length === 0}
                onClick={() => {
                  const prev = history[history.length - 1];
                  setHistory((h) => h.slice(0, -1));
                  setDraft((d) => ({ ...d, points: prev ?? [], closed: d.closed && (prev ?? []).length >= 3 }));
                }}
              >
                <Undo2 size={14} /> Undo
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={!canEdit || vertex === null} onClick={del}>
                <Trash2 size={14} /> Delete point
              </Button>
            </div>
          </div>
          <ZoneCanvas
            imageUrl={c.snapshotUrl}
            aspect={aspect}
            otherZones={zones}
            draft={draft}
            mode={mode}
            selectedVertex={vertex}
            foot={foot}
            calibration={cal}
            readOnly={!canEdit && mode !== "foot"}
            onAddPoint={(p) => setPoints((pts) => [...pts, p])}
            onClose={() => {
              setDraft((d) => ({ ...d, closed: true }));
              setMode("edit");
            }}
            onMoveVertex={(i, p) => setDraft((d) => ({ ...d, points: moveVertex(d.points, i, p) }))}
            onSelectVertex={setVertex}
            onFoot={setFoot}
            onCalibrationPoint={(p) =>
              setCal((cc) => (!cc.p1 || (cc.p1 && cc.p2) ? { ...cc, p1: p, p2: null } : { ...cc, p2: p }))
            }
          />
          <p className="mt-1.5 text-[11px] text-slate-500">
            {mode === "draw"
              ? draft.closed
                ? "Outline closed. Switch to Move points to adjust it."
                : draft.points.length >= 3
                  ? "Click the first (green) point to close the outline."
                  : "Click on the image to add points (at least 3)."
              : mode === "edit"
                ? "Drag a point to move it. Select a point and press Delete to remove it."
                : mode === "foot"
                  ? "Click where a person's feet would be. The edge agent tests the bottom-centre of the person box against each zone."
                  : "Click two points a known distance apart on the ground (e.g. lane markings), then enter the distance."}
          </p>
          {mode === "foot" && foot ? (
            <NoticeBox tone={footInside.length || draftFootInside ? "good" : "info"} className="mt-2" icon={<Crosshair size={16} />}>
              Foot point at ({foot[0].toFixed(2)}, {foot[1].toFixed(2)}):{" "}
              {draftFootInside !== null ? (draftFootInside ? "inside the zone being edited. " : "outside the zone being edited. ") : null}
              {footInside.length ? `In ${footInside.map((z) => z.name).join(", ")}.` : "Not in any saved zone."}
            </NoticeBox>
          ) : null}
        </div>

        <div className="space-y-4">
          <Section title={draft.id ? "Edit zone" : "New zone"} className="mb-0">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="zone-name">Name</Label>
                <Input id="zone-name" value={draft.name} disabled={!canEdit} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="e.g. Bay 4 helmet zone" />
              </div>
              <div className="space-y-1.5">
                <Label>Zone type</Label>
                <Select
                  value={draft.zoneType}
                  disabled={!canEdit}
                  onValueChange={(v) => setDraft((d) => ({ ...d, zoneType: v as ZoneType }))}
                  aria-label="Zone type"
                  placeholder="Choose a type"
                >
                  <SelectItem value="" disabled>
                    Choose a type
                  </SelectItem>
                  {ZONE_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {ZONE_TYPE_LABEL[t]}
                    </SelectItem>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="zone-sub">Sub-location</Label>
                <Input
                  id="zone-sub"
                  value={draft.subLocation}
                  disabled={!canEdit}
                  onChange={(e) => setDraft((d) => ({ ...d, subLocation: e.target.value }))}
                  placeholder="e.g. Bay 4, north walkway (used in the observation text)"
                />
              </div>
              <div className="space-y-1.5">
                <Label>
                  Equipment{draft.zoneType === "MACHINE_GUARD" ? <span className="text-rose-600"> *</span> : " (optional)"}
                </Label>
                <Combobox
                  options={plantEquipment.map((e) => ({ value: e.id, label: e.name, hint: [e.code, e.location].filter(Boolean).join(" · ") }))}
                  value={draft.equipmentId}
                  onChange={(v) => setDraft((d) => ({ ...d, equipmentId: v }))}
                  placeholder={plantEquipment.length ? "Guarded equipment" : "No equipment registered at this plant"}
                  searchPlaceholder="Search equipment"
                  disabled={!canEdit || plantEquipment.length === 0}
                  allowClear
                />
                {draft.zoneType === "MACHINE_GUARD" ? (
                  <p className="text-[11px] text-slate-500">Guard-zone entry is checked against active LOTO isolations on this equipment.</p>
                ) : null}
              </div>
              <div className="rounded-md bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600">
                {draft.points.length} point{draft.points.length === 1 ? "" : "s"} · {draft.closed ? "closed" : "open"} · area {(poly.area * 100).toFixed(2)}% of image
              </div>
              {showIssues && !check.ok ? (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-rose-700">
                  {check.issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              ) : null}
              {canEdit ? (
                <div className="flex gap-2">
                  <Button onClick={save} disabled={busy} className="flex-1">
                    <Save size={14} /> {draft.id ? "Save zone" : "Create zone"}
                  </Button>
                  {draft.id ? (
                    <Button variant="destructive" onClick={() => setDeleteOpen(true)} disabled={busy} aria-label="Delete zone">
                      <Trash2 size={14} />
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Section>

          <Section title="Distance calibration" className="mb-0" description="Used by vehicle–person proximity. Two points on the ground plane a known distance apart.">
            <div className="space-y-2">
              <div className="text-xs text-slate-600">
                {cal.p1 ? `P1 (${cal.p1.x.toFixed(2)}, ${cal.p1.y.toFixed(2)})` : "P1 not set"} · {cal.p2 ? `P2 (${cal.p2.x.toFixed(2)}, ${cal.p2.y.toFixed(2)})` : "P2 not set"}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cal-m">Real distance (metres)</Label>
                <Input
                  id="cal-m"
                  type="number"
                  min={0.1}
                  step={0.1}
                  disabled={!canEdit}
                  value={cal.distanceM ?? ""}
                  onChange={(e) => setCal((cc) => ({ ...cc, distanceM: e.target.value === "" ? null : Number(e.target.value) }))}
                />
              </div>
              {calCheck.metresPerPixel ? <div className="text-[11px] text-slate-500">≈ {(calCheck.metresPerPixel * 100).toFixed(2)} cm per pixel on the reference line</div> : null}
              {mode === "calibrate" && !calCheck.ok ? (
                <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-slate-600">
                  {calCheck.issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              ) : null}
              {canEdit ? (
                <Button size="sm" variant="outline" className="w-full" disabled={!calCheck.ok || busy} onClick={saveCalibration}>
                  <Ruler size={14} /> Save calibration
                </Button>
              ) : null}
            </div>
          </Section>
        </div>
      </div>
      <ReasonDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        destructive
        title={`Delete “${draft.name}”?`}
        description="Rule bindings on this zone are removed with it. Past findings keep their zone name. Publish the config afterwards."
        confirmLabel="Delete zone"
        onConfirm={async () => {
          if (!draft.id) return;
          await visionApi.deleteZone(draft.id);
          startNew();
          zonesSt.reload();
        }}
      />
    </div>
  );
}
