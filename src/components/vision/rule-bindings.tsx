"use client";

// Rule Bindings (brief §7.1 screen 5): the rule catalogue for one camera, with
// maturity badges; rules whose model classes are not installed on the gateway
// are shown DISABLED with the reason (never hidden, never faked); thresholds,
// schedule, severity and required PPE per binding; auto-promote eligibility
// and current precision; "Publish config" with the diff + confirmation.

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, PencilLine, Plus, Shapes, Siren, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { PPE_CATALOG } from "@/lib/ptw/wizard-config";
import { visionApi } from "@/lib/vision/api";
import { fmtPct, label } from "@/lib/vision/format";
import {
  WEEKDAYS,
  allowsCameraWide,
  autoPromoteSummary,
  bindableZones,
  effectiveThresholds,
  enableBlocker,
  ruleAvailability,
  scheduleSummary,
  validateBindingInput,
  zoneTypeLabel,
  type Availability,
} from "@/lib/vision/rules";
import {
  SEVERITIES,
  type ActiveSchedule,
  type BindingInput,
  type CameraDetail,
  type EquipmentOption,
  type GatewayDetail,
  type PerformanceReport,
  type RuleBinding,
  type RuleDef,
  type Severity,
  type Zone,
} from "@/lib/vision/types";
import { MultiCombobox, ReasonDialog } from "./controls";
import { PublishConfigButton } from "./publish-config";
import { useAsync, useVisionCapabilities } from "./use-vision";
import { AccessNote, AutoPromoteBadge, EmptyState, ErrorBox, Loading, MaturityBadge, NoticeBox, SupplementNotice } from "./ui";

const PPE_RULES = new Set(["PPE_HELMET_MISSING", "PPE_VEST_MISSING", "WORK_AT_HEIGHT_NO_HARNESS"]);
const ppeLabel = (code: string) => PPE_CATALOG.find((p) => p.code === code)?.label ?? code;

type Precision = { precision: number | null; reviewed: number; insufficient: boolean };

function precisionFor(perf: PerformanceReport | null, ruleCode: string, b?: RuleBinding | null): Precision | null {
  if (b && (b.rolling30Precision !== undefined || b.rolling30Reviewed !== undefined)) {
    const n = b.rolling30Reviewed ?? 0;
    return { precision: b.rolling30Precision ?? null, reviewed: n, insufficient: n < 20 };
  }
  const cell = perf?.cells?.find((c) => c.ruleCode === ruleCode);
  return cell ? { precision: cell.precision, reviewed: cell.reviewed, insufficient: cell.insufficient } : null;
}

interface FormState {
  zoneId: string;
  enabled: boolean;
  minConfidence: string;
  dwellSec: string;
  cooldownSec: string;
  minTrackFrames: string;
  mergeWindowSec: string;
  severityOverride: Severity | "";
  always: boolean;
  days: number[];
  windows: { start: string; end: string }[];
  requiredPpe: string[];
  autoPromoteThreshold: string;
  autoPromoteMinReviews: string;
}

const CAMERA_WIDE = "__camera__";
const toNum = (s: string): number | null => (s.trim() === "" ? null : Number(s));

function formFrom(b: RuleBinding | null, zoneId: string): FormState {
  const s = b?.activeScheduleJson ?? null;
  return {
    zoneId: b ? b.zoneId ?? CAMERA_WIDE : zoneId,
    enabled: b ? b.enabled : true,
    minConfidence: b?.minConfidence != null ? String(b.minConfidence) : "",
    dwellSec: b?.dwellSec != null ? String(b.dwellSec) : "",
    cooldownSec: b?.cooldownSec != null ? String(b.cooldownSec) : "",
    minTrackFrames: b?.minTrackFrames != null ? String(b.minTrackFrames) : "",
    mergeWindowSec: b?.mergeWindowSec != null ? String(b.mergeWindowSec) : "",
    severityOverride: b?.severityOverride ?? "",
    always: !s,
    days: s?.days ?? [1, 2, 3, 4, 5, 6, 7],
    windows: s?.windows?.length ? s.windows : [{ start: "06:00", end: "22:00" }],
    requiredPpe: b?.requiredPpe ?? [],
    autoPromoteThreshold: String(b?.autoPromoteThreshold ?? 0.9),
    autoPromoteMinReviews: String(b?.autoPromoteMinReviews ?? 50),
  };
}

function BindingDialog({
  open,
  onOpenChange,
  rule,
  zones,
  cameraId,
  existing,
  takenTargets,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  rule: RuleDef;
  zones: Zone[];
  cameraId: string;
  existing: RuleBinding | null;
  takenTargets: Set<string>;
  onSaved: () => void;
}) {
  const targets = [
    ...(allowsCameraWide(rule) ? [{ value: CAMERA_WIDE, label: "Whole camera" }] : []),
    ...bindableZones(rule, zones).map((z) => ({ value: z.id, label: `${z.name} · ${zoneTypeLabel(z.zoneType)}` })),
  ];
  const firstFree = targets.find((t) => !takenTargets.has(t.value))?.value ?? targets[0]?.value ?? CAMERA_WIDE;
  const [f, setF] = React.useState<FormState>(formFrom(existing, firstFree));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (open) {
      setF(formFrom(existing, firstFree));
      setError(null);
      setIssues([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existing?.id]);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((p) => ({ ...p, [k]: v }));
  const defaults = effectiveThresholds(rule, null);

  const submit = async () => {
    const schedule: ActiveSchedule | null = f.always ? null : { days: f.days.slice().sort(), windows: f.windows };
    const body: BindingInput = {
      cameraId,
      ruleCode: rule.code,
      zoneId: f.zoneId === CAMERA_WIDE ? null : f.zoneId,
      enabled: f.enabled,
      minConfidence: toNum(f.minConfidence),
      dwellSec: toNum(f.dwellSec),
      cooldownSec: toNum(f.cooldownSec),
      minTrackFrames: toNum(f.minTrackFrames),
      mergeWindowSec: toNum(f.mergeWindowSec),
      severityOverride: (f.severityOverride || null) as Severity | null,
      activeScheduleJson: schedule,
      requiredPpe: PPE_RULES.has(rule.code) ? f.requiredPpe : null,
      ...(rule.autoPromoteEligible
        ? { autoPromoteThreshold: toNum(f.autoPromoteThreshold) ?? 0.9, autoPromoteMinReviews: toNum(f.autoPromoteMinReviews) ?? 50 }
        : {}),
    };
    const v = validateBindingInput(body);
    if (!existing && takenTargets.has(f.zoneId)) v.push("This rule is already enabled on that target; edit the existing binding instead.");
    setIssues(v);
    if (v.length) return;
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        const { cameraId: _c, ruleCode: _r, zoneId: _z, ...patch } = body;
        await visionApi.updateBinding(existing.id, patch);
      } else await visionApi.createBinding(body);
      onSaved();
      onOpenChange(false);
    } catch (e: any) {
      setError(e?.message ?? "Could not save the binding");
    } finally {
      setBusy(false);
    }
  };

  const num = (k: "minConfidence" | "dwellSec" | "cooldownSec" | "minTrackFrames" | "mergeWindowSec", l: string, placeholder: string, step = "1") => (
    <div className="space-y-1.5">
      <Label htmlFor={`b-${k}`}>{l}</Label>
      <Input id={`b-${k}`} type="number" step={step} value={f[k]} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {existing ? "Edit" : "Enable"} · {rule.name}
          </DialogTitle>
          <DialogDescription>Leave a threshold blank to use the rule default. Changes reach the gateway when the config is published.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Applies to</Label>
            <Select value={f.zoneId} onValueChange={(v) => set("zoneId", v)} disabled={!!existing} aria-label="Target">
              {targets.map((t) => (
                <SelectItem key={t.value} value={t.value} disabled={!existing && takenTargets.has(t.value)}>
                  {t.label}
                  {!existing && takenTargets.has(t.value) ? " (already enabled)" : ""}
                </SelectItem>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Checkbox id="b-enabled" checked={f.enabled} onCheckedChange={(v) => set("enabled", v === true)} />
            <Label htmlFor="b-enabled">Enabled</Label>
          </div>
          {num("minConfidence", "Minimum confidence (0–1)", `default ${defaults.minConfidence}`, "0.05")}
          {num("dwellSec", "Dwell (seconds)", `default ${defaults.dwellSec}`, "0.5")}
          {num("cooldownSec", "Cooldown (seconds)", `default ${defaults.cooldownSec}`)}
          {num("minTrackFrames", "Minimum track frames", `default ${defaults.minTrackFrames}`)}
          {num("mergeWindowSec", "Merge window (seconds)", "default from settings (600)")}
          <div className="space-y-1.5">
            <Label>Severity</Label>
            <Select value={f.severityOverride} onValueChange={(v) => set("severityOverride", v as Severity | "")} aria-label="Severity">
              <SelectItem value="">Rule default ({label(rule.defaultSeverity)})</SelectItem>
              {SEVERITIES.map((s) => (
                <SelectItem key={s} value={s}>
                  {label(s)}
                </SelectItem>
              ))}
            </Select>
          </div>
          <div className="space-y-2 rounded-md border border-slate-200 p-3 sm:col-span-2">
            <div className="flex items-center gap-2">
              <Checkbox id="b-always" checked={f.always} onCheckedChange={(v) => set("always", v === true)} />
              <Label htmlFor="b-always">Always active</Label>
            </div>
            {!f.always ? (
              <>
                <div className="flex flex-wrap gap-3">
                  {WEEKDAYS.map((d) => (
                    <div key={d.n} className="flex items-center gap-1.5">
                      <Checkbox
                        id={`b-day-${d.n}`}
                        checked={f.days.includes(d.n)}
                        onCheckedChange={(v) => set("days", v === true ? [...f.days, d.n] : f.days.filter((x) => x !== d.n))}
                      />
                      <Label htmlFor={`b-day-${d.n}`} className="text-xs">
                        {d.short}
                      </Label>
                    </div>
                  ))}
                </div>
                {f.windows.map((w, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input type="time" className="w-32" value={w.start} aria-label="Window start" onChange={(e) => set("windows", f.windows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
                    <span className="text-xs text-slate-500">to</span>
                    <Input type="time" className="w-32" value={w.end} aria-label="Window end" onChange={(e) => set("windows", f.windows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
                    <Button type="button" size="sm" variant="ghost" onClick={() => set("windows", f.windows.filter((_, j) => j !== i))} disabled={f.windows.length <= 1} aria-label="Remove window">
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ))}
                <Button type="button" size="sm" variant="outline" onClick={() => set("windows", [...f.windows, { start: "22:00", end: "06:00" }])}>
                  <Plus size={14} /> Add a time window
                </Button>
                <p className="text-[11px] text-slate-500">Times are plant-local. A window that ends before it starts runs past midnight (night shift).</p>
              </>
            ) : null}
          </div>
          {PPE_RULES.has(rule.code) ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Required PPE</Label>
              <MultiCombobox
                options={PPE_CATALOG.map((p) => ({ value: p.code, label: p.label }))}
                values={f.requiredPpe}
                onChange={(v) => set("requiredPpe", v)}
                placeholder="PPE this zone requires (PTW wizard codes)"
                searchPlaceholder="Search PPE"
              />
              <p className="text-[11px] text-slate-500">An active permit in the area can make this stricter. HIRA PPE is unstructured at this site, so it is not used.</p>
            </div>
          ) : null}
          {rule.autoPromoteEligible ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="b-apt">Auto-promote precision threshold</Label>
                <Input id="b-apt" type="number" step="0.01" min={0.5} max={1} value={f.autoPromoteThreshold} onChange={(e) => set("autoPromoteThreshold", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="b-apn">Minimum reviews before auto-promote</Label>
                <Input id="b-apn" type="number" step="1" min={1} value={f.autoPromoteMinReviews} onChange={(e) => set("autoPromoteMinReviews", e.target.value)} />
              </div>
              <p className="text-[11px] text-slate-500 sm:col-span-2">Switching auto-promote on, off or resuming it is done in Rule Performance (VISION_PERFORMANCE.ADMIN, with an audited reason).</p>
            </>
          ) : null}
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
          <Button onClick={submit} disabled={busy || targets.length === 0}>
            {existing ? "Save binding" : "Enable rule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One catalogue row. Pure. */
export function RuleCard({
  rule,
  availability,
  bindings,
  zones,
  blocker,
  perf,
  canConfigure,
  onEnable,
  onEdit,
  onRemove,
}: {
  rule: RuleDef;
  availability: Availability;
  bindings: RuleBinding[];
  zones: Zone[];
  blocker: string | null;
  perf: PerformanceReport | null;
  canConfigure: boolean;
  onEnable?: () => void;
  onEdit?: (b: RuleBinding) => void;
  onRemove?: (b: RuleBinding) => void;
}) {
  const unavailable = !availability.available;
  const zoneName = (id: string | null) => (id ? zones.find((z) => z.id === id)?.name ?? "Zone" : "Whole camera");
  return (
    <Card className={cn("mb-3", unavailable && "bg-slate-50")}>
      <CardContent className="p-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className={cn("min-w-0 flex-1", unavailable && "opacity-70")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">{rule.name}</span>
              <MaturityBadge maturity={rule.maturity} />
              <Badge className="border-slate-200 bg-white text-slate-600">{label(rule.scope)} scope</Badge>
              {rule.escalate ? (
                <Badge className="border-rose-200 bg-rose-50 text-rose-800">
                  <Siren size={11} /> Escalates
                </Badge>
              ) : null}
              {unavailable ? <Badge className="border-amber-300 bg-amber-50 text-amber-900">Unavailable</Badge> : null}
            </div>
            <p className="mt-1 text-xs text-slate-600">{rule.description}</p>
            <div className="mt-1 text-[11px] text-slate-500">
              {rule.zoneTypes.length ? `Zone types: ${rule.zoneTypes.map(zoneTypeLabel).join(", ")} · ` : ""}
              Needs: {rule.requiredModelClasses.length ? rule.requiredModelClasses.join(", ") : "no detection model"} · default severity {label(rule.defaultSeverity)}
            </div>
          </div>
          {canConfigure ? (
            <Button size="sm" variant="outline" onClick={onEnable} disabled={!!blocker} title={blocker ?? undefined}>
              <Plus size={14} /> Enable
            </Button>
          ) : null}
        </div>
        {unavailable ? (
          <div className="mt-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>{availability.reason}</span>
          </div>
        ) : blocker && canConfigure && bindings.length === 0 ? (
          <div className="mt-2 text-[11px] text-slate-500">{blocker}</div>
        ) : null}
        {rule.code === "SMOKE_FIRE" || rule.code === "PERSON_DOWN" ? <SupplementNotice compact className="mt-2" /> : null}
        {bindings.length ? (
          <ul className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-200">
            {bindings.map((b) => {
              const t = effectiveThresholds(rule, b);
              const p = precisionFor(perf, rule.code, b);
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">{zoneName(b.zoneId)}</span>
                      <Badge className={b.enabled ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-100 text-slate-600"}>
                        {b.enabled ? "On" : "Off"}
                      </Badge>
                      {rule.autoPromoteEligible ? <AutoPromoteBadge state={b.autoPromoteState} /> : null}
                    </div>
                    <div className="mt-0.5 text-slate-600">
                      conf ≥ {t.minConfidence} · dwell {t.dwellSec}s · cooldown {t.cooldownSec}s · ≥{t.minTrackFrames} frames · {label(t.severity)} ·{" "}
                      {scheduleSummary(b.activeScheduleJson)}
                      {b.requiredPpe?.length ? ` · PPE: ${b.requiredPpe.map(ppeLabel).join(", ")}` : ""}
                    </div>
                    <div className="mt-0.5 text-slate-500">
                      {p
                        ? p.insufficient
                          ? `Precision: insufficient data (n = ${p.reviewed}, needs 20)`
                          : `Precision ${fmtPct(p.precision)} over ${p.reviewed} reviews (30 days)`
                        : "Precision: no reviews yet"}
                      {" · "}
                      {autoPromoteSummary(rule, b)}
                    </div>
                  </div>
                  {canConfigure ? (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => onEdit?.(b)} aria-label="Edit binding">
                        <PencilLine size={14} />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => onRemove?.(b)} aria-label="Remove binding">
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function RuleBindingsScreen({ cameraId, equipment }: { cameraId: string; equipment: EquipmentOption[] | null }) {
  const cam = useAsync<CameraDetail>(`camera:${cameraId}`, () => visionApi.camera(cameraId));
  const gatewayId = cam.data?.gatewayId ?? null;
  const gw = useAsync<GatewayDetail>(gatewayId ? `gateway:${gatewayId}` : null, () => visionApi.gateway(gatewayId!));
  const cat = useAsync<RuleDef[]>(gatewayId ? `catalogue:${gatewayId}` : null, () => visionApi.catalogue(gatewayId));
  const bindings = useAsync<RuleBinding[]>(`bindings:${cameraId}`, () => visionApi.bindings(cameraId));
  const zones = useAsync<Zone[]>(`zones:${cameraId}`, () => visionApi.zones(cameraId));
  const perf = useAsync<PerformanceReport | null>(`perf:${cameraId}`, () => visionApi.performance({ cameraId }).catch(() => null));
  const caps = useVisionCapabilities(cam.data?.plantId ?? null);
  const [dialog, setDialog] = React.useState<{ rule: RuleDef; existing: RuleBinding | null } | null>(null);
  const [removing, setRemoving] = React.useState<RuleBinding | null>(null);

  if (cam.error && !cam.data) return <ErrorBox error={cam.error} />;
  if (!cam.data) return <Loading label="Loading the camera…" />;
  if (caps.loaded && !caps.can("VISION.READ")) return <AccessNote>You need VISION.READ at this plant.</AccessNote>;
  const canConfigure = caps.can("VISION.CONFIGURE");
  // null = the equipment list could not be read: never block on an unknown.
  const equipmentCount = equipment ? equipment.filter((e) => e.plantId === cam.data!.plantId).length : null;
  const zs = zones.data ?? cam.data.zones ?? [];
  const bs = bindings.data ?? cam.data.bindings ?? [];
  const models = gw.data?.installedModels ?? null;
  const rules = (cat.data ?? []).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const reload = () => {
    bindings.reload();
    perf.reload();
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href={`/vision/cameras/${cameraId}/zones`}>
            <Shapes size={14} /> Zone editor
          </Link>
        </Button>
        <span className="text-xs text-slate-500">
          {zs.length} zone{zs.length === 1 ? "" : "s"} · {bs.length} binding{bs.length === 1 ? "" : "s"} · gateway {gw.data?.name ?? "…"}
        </span>
        {canConfigure && gatewayId ? (
          <div className="ml-auto">
            <PublishConfigButton gatewayId={gatewayId} onPublished={() => gw.reload()} />
          </div>
        ) : null}
      </div>
      {!canConfigure && caps.loaded ? (
        <NoticeBox tone="warn" className="mb-4">
          Read-only: enabling rules and publishing need VISION.CONFIGURE at this plant.
        </NoticeBox>
      ) : null}
      <ErrorBox error={cat.error || bindings.error} />
      {!cat.data && !cat.error ? (
        <Loading label="Loading the rule catalogue…" />
      ) : rules.length === 0 && cat.data ? (
        <EmptyState title="The rule catalogue is empty">The rule definitions are seeded by the Vision DDL script; ask the platform team to run it.</EmptyState>
      ) : (
        rules.map((r) => {
          const availability = ruleAvailability(r, models, { gatewaySelected: !!gatewayId });
          const mine = bs.filter((b) => b.ruleCode === r.code);
          const blocker = enableBlocker(r, zs, availability, { canConfigure, equipmentCount: equipmentCount ?? undefined });
          return (
            <RuleCard
              key={r.code}
              rule={r}
              availability={availability}
              bindings={mine}
              zones={zs}
              blocker={blocker}
              perf={perf.data ?? null}
              canConfigure={canConfigure}
              onEnable={() => setDialog({ rule: r, existing: null })}
              onEdit={(b) => setDialog({ rule: r, existing: b })}
              onRemove={(b) => setRemoving(b)}
            />
          );
        })
      )}
      {dialog ? (
        <BindingDialog
          open={!!dialog}
          onOpenChange={(o) => !o && setDialog(null)}
          rule={dialog.rule}
          zones={zs}
          cameraId={cameraId}
          existing={dialog.existing}
          takenTargets={new Set(bs.filter((b) => b.ruleCode === dialog.rule.code).map((b) => b.zoneId ?? CAMERA_WIDE))}
          onSaved={reload}
        />
      ) : null}
      <ReasonDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title="Remove this rule binding?"
        description="The rule stops on this target after the next config publish. Its past findings and reviews are kept."
        confirmLabel="Remove binding"
        onConfirm={async () => {
          if (!removing) return;
          await visionApi.deleteBinding(removing.id);
          setRemoving(null);
          reload();
        }}
      />
    </div>
  );
}
