"use client";

// Privacy & Settings (brief §7.1 screen 10, §9). Three gated sections:
//   • this plant (VISION.CONFIGURE): enable Vision here, enrichment / patrol
//     overrides, retention overrides, the auto-promote service user,
//     escalation roles;
//   • detection defaults (VISION.CONFIGURE): spot-check %, merge window,
//     escalation ack window, timezone, enrichment / patrol defaults;
//   • privacy & retention (VISION_PRIVACY.ADMIN): retention days, clip
//     download, person attribution (warning modal), dataset export, the DPDP
//     notice text, and the evidence access log.
// Every change is audited server-side; the server re-checks each permission.

import * as React from "react";
import { Download, Loader2, Save, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserPicker } from "@/components/ui/user-picker";
import { visionApi, qs } from "@/lib/vision/api";
import { effectivePlant } from "@/lib/vision/settings";
import type { AccessLogEntry, PlantOption, PlantSettings, VisionSettings } from "@/lib/vision/types";
import { AccessLogTable } from "./candidate-detail";
import { MultiCombobox, PlantPicker } from "./controls";
import { useAsync, usePlantParam, useVisionCapabilities } from "./use-vision";
import { AccessNote, ErrorBox, Loading, NoticeBox, Section } from "./ui";
import { plantToday } from "@/lib/utils";

const ESCALATION_ROLES = [
  { value: "SUPERVISOR", label: "Supervisor" },
  { value: "SAFETY_OFFICER", label: "Safety Officer" },
  { value: "PLANT_HSE_HEAD", label: "Plant HSE Head" },
  { value: "HSE_MANAGER", label: "HSE Manager" },
  { value: "PLANT_HEAD", label: "Plant Head" },
  { value: "FACTORY_MANAGER", label: "Factory Manager" },
];

const triState = (v: boolean | null | undefined) => (v === true ? "on" : v === false ? "off" : "");
const fromTri = (v: string): boolean | null => (v === "on" ? true : v === "off" ? false : null);
const optInt = (s: string): number | null => (s.trim() === "" ? null : Math.round(Number(s)));

function SaveRow({ busy, onSave, saved, disabled }: { busy: boolean; onSave: () => void; saved: string | null; disabled?: boolean }) {
  return (
    <div className="mt-4 flex items-center gap-3">
      <Button onClick={onSave} disabled={busy || disabled}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
      </Button>
      {saved ? <span className="text-xs text-emerald-700">{saved}</span> : null}
    </div>
  );
}

export function PlantSettingsForm({
  plantId,
  plantName,
  row,
  settings,
  canEdit,
  onSaved,
}: {
  plantId: string;
  plantName?: string | null;
  row: PlantSettings | null;
  settings: VisionSettings | null;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [f, setF] = React.useState(() => ({
    enabled: row?.enabled ?? false,
    enrichment: triState(row?.enrichmentEnabled),
    patrol: triState(row?.patrolEnabled),
    accepted: row?.retentionDaysAccepted != null ? String(row.retentionDaysAccepted) : "",
    rejected: row?.retentionDaysRejected != null ? String(row.retentionDaysRejected) : "",
    serviceUserId: row?.serviceUserId ?? null,
    roles: row?.escalationRoles ?? [],
  }));
  React.useEffect(() => {
    setF({
      enabled: row?.enabled ?? false,
      enrichment: triState(row?.enrichmentEnabled),
      patrol: triState(row?.patrolEnabled),
      accepted: row?.retentionDaysAccepted != null ? String(row.retentionDaysAccepted) : "",
      rejected: row?.retentionDaysRejected != null ? String(row.retentionDaysRejected) : "",
      serviceUserId: row?.serviceUserId ?? null,
      roles: row?.escalationRoles ?? [],
    });
  }, [row, plantId]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const eff = effectivePlant(row, settings);
  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      // Retention needs VISION_PRIVACY.ADMIN, and null clears the override: send it only when it changed.
      const accepted = optInt(f.accepted);
      const rejected = optInt(f.rejected);
      await visionApi.putPlantSettings(plantId, {
        enabled: f.enabled,
        enrichmentEnabled: fromTri(f.enrichment),
        patrolEnabled: fromTri(f.patrol),
        ...(accepted !== (row?.retentionDaysAccepted ?? null) ? { retentionDaysAccepted: accepted } : {}),
        ...(rejected !== (row?.retentionDaysRejected ?? null) ? { retentionDaysRejected: rejected } : {}),
        serviceUserId: f.serviceUserId,
        escalationRoles: f.roles.length ? f.roles : null,
      });
      setSaved("Saved and audited.");
      onSaved();
    } catch (e: any) {
      setError(e?.message ?? "Could not save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      {eff.airgapped ? (
        <NoticeBox className="mb-3">This deployment is air-gapped: enrichment and patrol stay off whatever is set here.</NoticeBox>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex items-start gap-2 md:col-span-2">
          <Checkbox id="ps-enabled" checked={f.enabled} disabled={!canEdit} onCheckedChange={(v) => setF({ ...f, enabled: v === true })} />
          <div>
            <Label htmlFor="ps-enabled">SafeOps Vision is on for {plantName ?? "this plant"}</Label>
            <p className="mt-0.5 text-xs text-slate-500">Off by default. While off, detections from this plant&rsquo;s gateways are rejected and nothing is stored.</p>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Enrichment</Label>
          <Select value={f.enrichment} disabled={!canEdit} onValueChange={(v) => setF({ ...f, enrichment: v })} aria-label="Enrichment">
            <SelectItem value="">Use the default ({settings?.enrichmentEnabled ? "on" : "off"})</SelectItem>
            <SelectItem value="on">On for this plant</SelectItem>
            <SelectItem value="off">Off for this plant</SelectItem>
          </Select>
          <p className="text-[11px] text-slate-500">Optional description / extra-hazard pass on the blurred keyframe. Detection works without it.</p>
        </div>
        <div className="space-y-1.5">
          <Label>Virtual safety walk</Label>
          <Select value={f.patrol} disabled={!canEdit} onValueChange={(v) => setF({ ...f, patrol: v })} aria-label="Patrol">
            <SelectItem value="">Use the default ({settings?.patrolEnabled ? "on" : "off"})</SelectItem>
            <SelectItem value="on">On for this plant</SelectItem>
            <SelectItem value="off">Off for this plant</SelectItem>
          </Select>
          <p className="text-[11px] text-slate-500">Needs enrichment.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ps-acc">Keep accepted evidence (days)</Label>
          <Input id="ps-acc" type="number" min={1} max={3650} disabled={!canEdit} value={f.accepted} onChange={(e) => setF({ ...f, accepted: e.target.value })} placeholder={`default ${settings?.retentionDaysAccepted ?? 365}`} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ps-rej">Keep rejected evidence (days)</Label>
          <Input id="ps-rej" type="number" min={1} max={3650} disabled={!canEdit} value={f.rejected} onChange={(e) => setF({ ...f, rejected: e.target.value })} placeholder={`default ${settings?.retentionDaysRejected ?? 30}`} />
        </div>
        <div className="space-y-1.5">
          <Label>Auto-promote service user</Label>
          <UserPicker
            value={f.serviceUserId}
            onChange={(id) => setF({ ...f, serviceUserId: id })}
            filter={{ plantId, permission: "OBSERVATION.CREATE" }}
            placeholder="User that files auto-promoted observations"
            disabled={!canEdit}
          />
          <p className="text-[11px] text-slate-500">Must hold OBSERVATION.CREATE here, and must not be the plant&rsquo;s only supervisor (it becomes the workflow initiator).</p>
        </div>
        <div className="space-y-1.5">
          <Label>Escalation roles (in order)</Label>
          <MultiCombobox
            options={ESCALATION_ROLES}
            values={f.roles}
            onChange={(v) => setF({ ...f, roles: v })}
            placeholder="Default: Supervisor → Safety Officer → HSE Manager → Plant Head"
            disabled={!canEdit}
          />
          <p className="text-[11px] text-slate-500">Used when the area has no owner. Recipients are only ever people at this plant.</p>
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-rose-700">{error}</p> : null}
      {canEdit ? <SaveRow busy={busy} onSave={save} saved={saved} /> : null}
    </div>
  );
}

export function DetectionDefaultsForm({ settings, canEdit, onSaved }: { settings: VisionSettings; canEdit: boolean; onSaved: () => void }) {
  const init = () => ({
    enrichmentEnabled: settings.enrichmentEnabled,
    patrolEnabled: settings.patrolEnabled,
    spotCheckPct: String(settings.spotCheckPct),
    mergeWindowSec: String(settings.mergeWindowSec),
    escalationAckSec: String(settings.escalationAckSec),
    timezone: settings.timezone,
  });
  const [f, setF] = React.useState(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => setF(init()), [settings]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const save = async () => {
    const spot = Number(f.spotCheckPct);
    const merge = Number(f.mergeWindowSec);
    const ack = Number(f.escalationAckSec);
    if (!(spot >= 0 && spot <= 100)) return setError("Spot-check must be 0–100%.");
    if (!(merge >= 30 && merge <= 86400)) return setError("Merge window must be 30 s to 24 h.");
    if (!(ack >= 30 && ack <= 3600)) return setError("Escalation acknowledgement window must be 30 s to 1 h.");
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await visionApi.patchSettings({
        enrichmentEnabled: f.enrichmentEnabled,
        patrolEnabled: f.patrolEnabled,
        spotCheckPct: Math.round(spot),
        mergeWindowSec: Math.round(merge),
        escalationAckSec: Math.round(ack),
        timezone: f.timezone.trim() || "Asia/Kolkata",
      });
      setSaved("Saved and audited.");
      onSaved();
    } catch (e: any) {
      setError(e?.message ?? "Could not save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="flex items-center gap-2">
          <Checkbox id="dd-enrich" checked={f.enrichmentEnabled} disabled={!canEdit} onCheckedChange={(v) => setF({ ...f, enrichmentEnabled: v === true })} />
          <Label htmlFor="dd-enrich">Enrichment on by default</Label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="dd-patrol" checked={f.patrolEnabled} disabled={!canEdit} onCheckedChange={(v) => setF({ ...f, patrolEnabled: v === true })} />
          <Label htmlFor="dd-patrol">Safety walk on by default</Label>
        </div>
        <div />
        <div className="space-y-1.5">
          <Label htmlFor="dd-spot">Spot-check sample (%)</Label>
          <Input id="dd-spot" type="number" min={0} max={100} disabled={!canEdit} value={f.spotCheckPct} onChange={(e) => setF({ ...f, spotCheckPct: e.target.value })} />
          <p className="text-[11px] text-slate-500">Share of auto-promoted findings sent back to a reviewer.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dd-merge">Merge window (seconds)</Label>
          <Input id="dd-merge" type="number" min={30} max={86400} disabled={!canEdit} value={f.mergeWindowSec} onChange={(e) => setF({ ...f, mergeWindowSec: e.target.value })} />
          <p className="text-[11px] text-slate-500">Same camera + zone + rule within this window is one candidate.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dd-ack">Escalation acknowledgement (seconds)</Label>
          <Input id="dd-ack" type="number" min={30} max={3600} disabled={!canEdit} value={f.escalationAckSec} onChange={(e) => setF({ ...f, escalationAckSec: e.target.value })} />
          <p className="text-[11px] text-slate-500">Unacknowledged after this, it goes up one level (checked every minute).</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dd-tz">Timezone</Label>
          <Input id="dd-tz" disabled={!canEdit} value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })} />
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-rose-700">{error}</p> : null}
      {canEdit ? <SaveRow busy={busy} onSave={save} saved={saved} /> : null}
    </div>
  );
}

function AttributionDialog({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; onConfirm: () => void }) {
  const [ack, setAck] = React.useState(false);
  React.useEffect(() => {
    if (open) setAck(false);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert size={18} className="text-amber-600" /> Turn on person attribution?
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-2 text-sm text-slate-700">
              <p>
                This lets a reviewer tag a <strong>known person</strong> on an <strong>accepted</strong> camera observation, by hand. That is processing of
                personal data under the DPDP Act and must be covered by the site&rsquo;s privacy notice and lawful basis.
              </p>
              <p>
                It never enables face recognition, biometric identification or matching people across cameras: SafeOps Vision does none of these, and faces are
                blurred on site before any frame leaves the plant.
              </p>
              <p>The change is recorded in the audit trail with your name.</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-2">
          <Checkbox id="attr-ack" checked={ack} onCheckedChange={(v) => setAck(v === true)} />
          <Label htmlFor="attr-ack" className="text-sm font-normal">
            The site&rsquo;s legal / data-protection owner has approved this, and the workforce notice says so.
          </Label>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!ack}
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            Turn on
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PrivacyForm({ settings, canEdit, onSaved }: { settings: VisionSettings; canEdit: boolean; onSaved: () => void }) {
  const init = () => ({
    retentionDaysAccepted: String(settings.retentionDaysAccepted),
    retentionDaysRejected: String(settings.retentionDaysRejected),
    retentionDaysRawEvents: String(settings.retentionDaysRawEvents),
    clipDownloadAllowed: settings.clipDownloadAllowed,
    personAttributionEnabled: settings.personAttributionEnabled,
    datasetExportEnabled: settings.datasetExportEnabled,
    privacyNoticeText: settings.privacyNoticeText ?? "",
  });
  const [f, setF] = React.useState(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => setF(init()), [settings]);
  const [attrOpen, setAttrOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState<string | null>(null);
  const days = (s: string) => Number(s) >= 1 && Number(s) <= 3650;
  const save = async () => {
    if (![f.retentionDaysAccepted, f.retentionDaysRejected, f.retentionDaysRawEvents].every(days)) return setError("Retention must be 1–3650 days.");
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await visionApi.patchSettings({
        retentionDaysAccepted: Math.round(Number(f.retentionDaysAccepted)),
        retentionDaysRejected: Math.round(Number(f.retentionDaysRejected)),
        retentionDaysRawEvents: Math.round(Number(f.retentionDaysRawEvents)),
        clipDownloadAllowed: f.clipDownloadAllowed,
        personAttributionEnabled: f.personAttributionEnabled,
        datasetExportEnabled: f.datasetExportEnabled,
        privacyNoticeText: f.privacyNoticeText.trim() ? f.privacyNoticeText : null,
      });
      setSaved("Saved and audited.");
      onSaved();
    } catch (e: any) {
      setError(e?.message ?? "Could not save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="pv-acc">Accepted evidence (days)</Label>
          <Input id="pv-acc" type="number" min={1} max={3650} disabled={!canEdit} value={f.retentionDaysAccepted} onChange={(e) => setF({ ...f, retentionDaysAccepted: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pv-rej">Rejected evidence (days)</Label>
          <Input id="pv-rej" type="number" min={1} max={3650} disabled={!canEdit} value={f.retentionDaysRejected} onChange={(e) => setF({ ...f, retentionDaysRejected: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pv-raw">Raw detection events (days)</Label>
          <Input id="pv-raw" type="number" min={1} max={3650} disabled={!canEdit} value={f.retentionDaysRawEvents} onChange={(e) => setF({ ...f, retentionDaysRawEvents: e.target.value })} />
        </div>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        Deleted daily; the record is kept with the deletion date. Evidence behind an open CAPA or incident investigation is held until it closes.
      </p>
      <div className="mt-4 space-y-3">
        <div className="flex items-start gap-2">
          <Checkbox id="pv-dl" checked={f.clipDownloadAllowed} disabled={!canEdit} onCheckedChange={(v) => setF({ ...f, clipDownloadAllowed: v === true })} />
          <div>
            <Label htmlFor="pv-dl">Allow clip downloads</Label>
            <p className="text-[11px] text-slate-500">Off by default. Also needs VISION_CLIP.DOWNLOAD; every download is logged.</p>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <Checkbox
            id="pv-attr"
            checked={f.personAttributionEnabled}
            disabled={!canEdit}
            onCheckedChange={(v) => {
              if (v === true) setAttrOpen(true);
              else setF({ ...f, personAttributionEnabled: false });
            }}
          />
          <div>
            <Label htmlFor="pv-attr">Person attribution (manual tagging on accepted observations)</Label>
            <p className="text-[11px] text-slate-500">Never face recognition. Turning it on asks for confirmation.</p>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <Checkbox id="pv-ds" checked={f.datasetExportEnabled} disabled={!canEdit} onCheckedChange={(v) => setF({ ...f, datasetExportEnabled: v === true })} />
          <div>
            <Label htmlFor="pv-ds">Dataset export</Label>
            <p className="text-[11px] text-slate-500">Lets privacy admins export accepted / rejected blurred keyframes with labels (COCO JSON) for model tuning. Off by default.</p>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pv-notice">Workforce privacy notice (DPDP)</Label>
          <Textarea
            id="pv-notice"
            rows={8}
            disabled={!canEdit}
            value={f.privacyNoticeText}
            onChange={(e) => setF({ ...f, privacyNoticeText: e.target.value })}
            placeholder="Start from docs/vision/PRIVACY_NOTICE_TEMPLATE.md. It is a template: the client's legal team must review it before use."
          />
          <p className="text-[11px] text-slate-500">A template, not legal advice. Have it reviewed by the site&rsquo;s legal team before it is published to the workforce.</p>
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-rose-700">{error}</p> : null}
      {canEdit ? <SaveRow busy={busy} onSave={save} saved={saved} /> : null}
      <AttributionDialog open={attrOpen} onOpenChange={setAttrOpen} onConfirm={() => setF((p) => ({ ...p, personAttributionEnabled: true }))} />
    </div>
  );
}

function AccessLogViewer({ plantId, datasetEnabled }: { plantId: string | null; datasetEnabled: boolean }) {
  const [filters, setFilters] = React.useState({ evidenceId: "", userId: "", from: "", to: "" });
  const [applied, setApplied] = React.useState(filters);
  const log = useAsync<AccessLogEntry[]>(`access:${JSON.stringify(applied)}`, () =>
    visionApi.accessLog({ evidenceId: applied.evidenceId || null, userId: applied.userId || null, from: applied.from || null, to: applied.to || null })
  );
  const [exportMsg, setExportMsg] = React.useState<string | null>(null);
  const exportDataset = async () => {
    setExportMsg(null);
    try {
      const res = await fetch(`/api/vision/dataset/export${qs({ plantId, from: applied.from || null, to: applied.to || null })}`, { cache: "no-store" });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j && (j.detail || j.error)) || `Export failed (HTTP ${res.status})`);
      }
      const blob = new Blob([await res.text()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vision-dataset-${plantToday()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setExportMsg("Exported. The keyframe links inside expire within 5 minutes and each was logged.");
    } catch (e: any) {
      setExportMsg(e?.message ?? "Export failed");
    }
  };
  return (
    <div>
      <form
        className="mb-3 grid gap-2 md:grid-cols-5"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(filters);
        }}
      >
        <Input placeholder="Evidence id" value={filters.evidenceId} onChange={(e) => setFilters({ ...filters, evidenceId: e.target.value })} aria-label="Evidence id" />
        <UserPicker value={filters.userId || null} onChange={(id) => setFilters({ ...filters, userId: id ?? "" })} placeholder="Any user" />
        <Input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} aria-label="From" />
        <Input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} aria-label="To" />
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>
      <ErrorBox error={log.error} />
      {log.data ? <AccessLogTable rows={log.data} /> : !log.error ? <Loading /> : null}
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
        <Button variant="outline" size="sm" disabled={!datasetEnabled} onClick={exportDataset} title={datasetEnabled ? undefined : "Turn on dataset export first"}>
          <Download size={14} /> Export labelled dataset (COCO JSON)
        </Button>
        {exportMsg ? <span className="text-xs text-slate-600">{exportMsg}</span> : null}
      </div>
    </div>
  );
}

export function SettingsScreen({ plants, defaultPlantId }: { plants: PlantOption[]; defaultPlantId: string | null }) {
  const [plantId, setPlant] = usePlantParam(defaultPlantId);
  const caps = useVisionCapabilities(plantId);
  const settings = useAsync<VisionSettings>("settings", () => visionApi.settings());
  const ps = useAsync<PlantSettings[]>("plant-settings", () => visionApi.plantSettings());
  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ to see Vision settings.</AccessNote>;
  const row = (ps.data ?? []).find((p) => p.plantId === plantId) ?? null;
  const plantName = plants.find((p) => p.id === plantId)?.name ?? row?.plantName ?? null;
  const configure = caps.can("VISION.CONFIGURE");
  const privacy = caps.can("VISION_PRIVACY.ADMIN");
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PlantPicker plants={plants} value={plantId} onChange={setPlant} />
      </div>
      {caps.loaded && !configure && !privacy ? (
        <NoticeBox tone="warn" className="mb-4">
          Read-only: changing these needs VISION.CONFIGURE (plant and detection settings) or VISION_PRIVACY.ADMIN (privacy &amp; retention).
        </NoticeBox>
      ) : null}
      <ErrorBox error={settings.error || ps.error} />
      {!settings.data ? (
        !settings.error ? <Loading /> : null
      ) : (
        <>
          {plantId ? (
            <Section title={`This plant${plantName ? ` · ${plantName}` : ""}`} description="Per-plant switch and overrides.">
              <PlantSettingsForm plantId={plantId} plantName={plantName} row={row} settings={settings.data} canEdit={configure} onSaved={ps.reload} />
            </Section>
          ) : null}
          <Section title="Detection defaults" description="Deployment-wide; a plant can override enrichment, patrol and retention.">
            <DetectionDefaultsForm settings={settings.data} canEdit={configure} onSaved={settings.reload} />
          </Section>
          {privacy ? (
            <>
              <Section title="Privacy & retention" description="Privacy admins only. Faces are always blurred on site; signed links expire within 5 minutes.">
                <PrivacyForm settings={settings.data} canEdit={privacy} onSaved={settings.reload} />
              </Section>
              <Section title="Evidence access log" description="Every keyframe / clip URL issued, by whom and when (append-only).">
                <AccessLogViewer plantId={plantId} datasetEnabled={settings.data.datasetExportEnabled} />
              </Section>
            </>
          ) : (
            <Section title="Privacy & retention">
              <div className="grid gap-2 text-sm text-slate-700 md:grid-cols-2">
                <div>Accepted evidence kept {settings.data.retentionDaysAccepted} days; rejected {settings.data.retentionDaysRejected} days.</div>
                <div>Clip downloads {settings.data.clipDownloadAllowed ? "allowed (logged)" : "off"} · person attribution {settings.data.personAttributionEnabled ? "on" : "off"}.</div>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">Changing these and viewing the access log needs VISION_PRIVACY.ADMIN.</p>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
