"use client";

// The JSL Hisar Common Work Permit, on screen, in the paper's order:
//   front  — header, type of work, work description (with department and
//            contractor / agency on the final form), safety checks 1–13,
//            LOTO / isolation, gas test log, persons on the job, declaration,
//            "Very Important" notes
//   back   — precautions checklist: block A always + one block per type ticked
// The wording comes from the definition the server sends (the final form for a
// new permit), so this file holds no check or checklist text of its own.
//
// Two modes, one form:
//   digital  the receiver fills it in and signs the declaration; the issuer
//            and area in-charge then approve in the tool.
//   paper    a scanned paper permit, read by the scan and checked here before
//            it becomes a digital permit. Adds the receiver picker, the
//            signatures as they appear on the paper, the closure ticks and the
//            handover rows; fields the reader was unsure of are highlighted.
//
// Controlled: the parent owns the draft, asks the server for the issue list
// (POST /api/ptw/formats/jsl/check) and submits.

import { Fragment, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Plus, Star, Trash2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectGroup, SelectItem, SelectLabel } from "@/components/ui/select";
import { groupAreas } from "@/lib/ptw/ops";
import { SignatureField } from "@/components/ui/signature-pad";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { UserPicker } from "@/components/ui/user-picker";
import { SimilarNames } from "@/components/ptw/similar-names";
import { cn } from "@/lib/utils";
import {
  CHECKLIST_SIGNATURE_KEYS,
  LOW_CONFIDENCE,
  SECTION_LABEL,
  SIGNATURE_KEYS,
  STAGE_LABEL,
  applicableBlocks,
  safetyChecksHint,
  shiftLabel,
  gasApplies,
  hoursBetween,
  issuesBySection,
  num,
  paperStage,
  toLocalInput,
  type BackAnswer,
  type CheckAnswer,
  type CheckResult,
  type GasRow,
  type HandoverRow,
  type Issue,
  type JslDefinition,
  type JslRecord,
  type LotoRow,
  type PaperSignature,
  type ReviewField,
  type ReviewPerson,
  type ScanReview,
  type SignatoryKey,
  writtenName,
} from "@/lib/ptw/jsl-cwp";

export type JslDraft = {
  record: JslRecord;
  validFrom: string; // plant-local "YYYY-MM-DDTHH:MM"
  validTo: string;
  location: string;
  workDescription: string;
  areaId: string | null;
  /** Final form: the department / contractor company picked (or linked from the written name). */
  departmentId: string | null;
  contractorCompanyId: string | null;
  issuerId: string | null;
  areaInchargeId: string | null;
  // digital
  declarationAccepted: boolean;
  signature: string | null;
  // paper
  receiverId: string | null;
  paperSerialNo: string;
  signatures: Record<string, PaperSignature>;
  closureItems: Record<string, BackAnswer | null>;
  handover: HandoverRow[];
};

type Option = { id: string; name: string };
type Patch = Partial<JslDraft>;

const TOXIC_GASES = ["CO", "H2S", "SO2", "NH3", "CL2"];

export function JslPermitForm({
  def, mode, plantId, areas, departments = [], contractors = [], draft, onChange, check, review, receiverName,
}: {
  def: JslDefinition;
  mode: "digital" | "paper";
  plantId: string;
  areas: Option[];
  /** The plant's departments and the registered contractor companies (final form's lines). */
  departments?: Option[];
  contractors?: Option[];
  draft: JslDraft;
  onChange: (patch: Patch) => void;
  check: CheckResult | null;
  /** Paper mode: what the scan read, for highlighting. Null when typed in by hand. */
  review?: ScanReview | null;
  /** Digital mode: the signed-in user, who is the receiver. */
  receiverName?: string;
}) {
  // A field the user has touched is no longer "as read", so its flag goes.
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const touch = (k: string) => setTouched((s) => (s.has(k) ? s : new Set(s).add(k)));
  const rec = draft.record;
  const setRec = (key: string, patch: Partial<JslRecord>) => {
    touch(key);
    onChange({ record: { ...rec, ...patch } });
  };
  const set = (key: string, patch: Patch) => {
    touch(key);
    onChange(patch);
  };
  const flag = (key: string): ReviewField | undefined => (review && !touched.has(key) ? review.fields[key] : undefined);
  const areaGroups = groupAreas(areas); // "HRM / Steckel Mill" under HRM
  const lowConf = (key: string, c: number | undefined) => !!review && !touched.has(key) && c !== undefined && c < LOW_CONFIDENCE;

  const blocks = useMemo(
    () => (check?.applicableBlocks ?? applicableBlocks(def, rec.workTypes))
      .map((c) => def.blocks.find((b) => b.code === c)!)
      .filter(Boolean),
    [check, def, rec.workTypes]
  );
  const gas = gasApplies(def, rec.workTypes);
  const hours = hoursBetween(draft.validFrom, draft.validTo);
  const bySection = issuesBySection(check?.issues ?? []);

  return (
    <div className="space-y-4">
      {/* ── header, as printed ── */}
      <Card>
        <CardContent className="space-y-3 pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                {[def.header.organisation, def.header.plantLine].filter(Boolean).join(" · ")}
              </div>
              <div className="text-lg font-semibold text-slate-900">{def.header.title}</div>
              <div className="text-xs text-slate-500">{def.header.copies}</div>
            </div>
            {/* HRD / CRD are Jindal Hisar's units; other plants have none to tick. */}
            {def.units.length > 0 && <div className="space-y-1">
              <Label className="text-xs">Unit</Label>
              <Flagged f={flag("unit")}>
                <RadioGroup
                  value={rec.unit ?? ""} onValueChange={(v) => setRec("unit", { unit: v })}
                  className="flex gap-4" aria-label="Unit"
                >
                  {def.units.map((u) => (
                    <Label key={u} htmlFor={`unit-${u}`} className="flex items-center gap-1.5 text-sm font-normal">
                      <RadioGroupItem id={`unit-${u}`} value={u} /> {u}
                    </Label>
                  ))}
                </RadioGroup>
              </Flagged>
            </div>}
          </div>
          {mode === "paper" && (
            <div className="max-w-xs">
              <Flagged f={flag("serialNo")} label="PTW serial no. on the paper">
                <Input value={draft.paperSerialNo} maxLength={60} onChange={(e) => set("serialNo", { paperSerialNo: e.target.value })} />
              </Flagged>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── type of work ── */}
      <Section title="Type of work" hint="Tick every type that applies. The back side shows a checklist block for each." issues={bySection.workType}>
        <Flagged f={flag("workTypes")}>
          <div className="grid gap-2 sm:grid-cols-3">
            {def.workTypes.map((w) => {
              const on = rec.workTypes.includes(w.code);
              return (
                <Label key={w.code} className={cn("flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-normal",
                  on ? "border-primary-400 bg-primary-50" : "border-slate-200 bg-white")}>
                  <Checkbox
                    checked={on}
                    onChange={(e) => setRec("workTypes", {
                      workTypes: def.workTypes.map((t) => t.code)
                        .filter((c) => (c === w.code ? e.target.checked : rec.workTypes.includes(c))),
                    })}
                  />
                  {w.label}
                  {w.block && <span className="ml-auto text-[11px] text-slate-400">({w.block})</span>}
                </Label>
              );
            })}
          </div>
        </Flagged>
        {rec.workTypes.includes("OTHER") && (
          <div className="mt-2 max-w-md">
            <Flagged f={flag("otherWorkType")} label="Other: what work?">
              <Input value={rec.otherWorkType ?? ""} maxLength={120} onChange={(e) => setRec("otherWorkType", { otherWorkType: e.target.value || null })} />
            </Flagged>
          </div>
        )}
      </Section>

      {/* ── work description ── */}
      <Section title="Work description" issues={bySection.workDescription}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Flagged f={flag("validFrom")} label="From (date & time)">
            <Input type="datetime-local" value={draft.validFrom} onChange={(e) => set("validFrom", { validFrom: e.target.value })} />
          </Flagged>
          <Flagged f={flag("validTo")} label="To (date & time)">
            <Input type="datetime-local" value={draft.validTo} onChange={(e) => set("validTo", { validTo: e.target.value })} />
          </Flagged>
          <div className="px-2 text-xs text-slate-500 sm:col-span-2">
            A permit runs for at most {def.maxHours} hrs{hours !== null && hours > 0 ? `; this one is ${hours.toFixed(1)} hrs` : ""}.
            Times are plant local time.
          </div>
          <Flagged f={flag("shift")} label="Shift">
            <RadioGroup value={rec.shift ?? ""} onValueChange={(v) => setRec("shift", { shift: v })} className="flex h-10 items-center gap-4" aria-label="Shift">
              {def.shifts.map((s) => (
                <Label key={s} htmlFor={`shift-${s}`} className="flex items-center gap-1.5 text-sm font-normal">
                  <RadioGroupItem id={`shift-${s}`} value={s} /> {shiftLabel(def, s)}
                </Label>
              ))}
            </RadioGroup>
          </Flagged>
          <Flagged f={flag("area")} label="Area of the plant">
            {/* A scanned paper whose location matches no area is filed under "Location not
                specified" (no area); a permit raised here must name its area. */}
            <Select value={draft.areaId ?? ""} onValueChange={(v) => set("area", { areaId: v || null })} aria-label="Area">
              <SelectItem value="" disabled={mode !== "paper"}>{mode === "paper" ? "Location not specified" : "Pick the area"}</SelectItem>
              {(areaGroups ?? []).map((g) => (
                <SelectGroup key={g.label}>
                  <SelectLabel>{g.label}</SelectLabel>
                  {g.items.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                </SelectGroup>
              ))}
              {!areaGroups && areas.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
            </Select>
          </Flagged>
          <div className="sm:col-span-2">
            <Flagged f={flag("location")} label="Location (as written on the permit)">
              <Input value={draft.location} maxLength={300} onChange={(e) => set("location", { location: e.target.value })} />
            </Flagged>
          </div>
          {def.hasDepartment && (
            <DepartmentField mode={mode} f={flag("department")} departments={departments}
              text={rec.department ?? ""} linkedId={draft.departmentId}
              onChange={(text, id) => {
                touch("department");
                onChange({ departmentId: id, record: { ...rec, department: text || null } });
              }} />
          )}
          {def.hasContractor && (
            <ContractorField f={flag("contractor")} contractors={contractors}
              text={rec.contractorAgency ?? ""} linkedId={draft.contractorCompanyId}
              onChange={(text, id) => {
                touch("contractor");
                onChange({ contractorCompanyId: id, record: { ...rec, contractorAgency: text || null } });
              }} />
          )}
          <div className="sm:col-span-2">
            <Flagged f={flag("workDescription")} label="Work description">
              <Textarea rows={3} value={draft.workDescription} maxLength={2000}
                onChange={(e) => set("workDescription", { workDescription: e.target.value })} />
            </Flagged>
          </div>
        </div>
      </Section>

      {/* ── safety checks ── */}
      <Section title="Safety checks" hint={safetyChecksHint(def)} issues={bySection.safetyChecks}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              <TableHead>Check</TableHead>
              <TableHead className="w-48 text-center">Yes · No · NA</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {def.safetyChecks.map((c) => {
              const a = rec.safetyChecks[c.code] ?? { answer: null, detail: null };
              const key = `check.${c.code}`;
              const low = lowConf(key, review?.checkConfidence[c.code]);
              const needDetail = !!c.detail && a.answer === c.detailWhen;
              const setCheck = (patch: Partial<typeof a>) =>
                setRec(key, { safetyChecks: { ...rec.safetyChecks, [c.code]: { ...a, ...patch } } });
              return (
                <TableRow key={c.code} className={cn(low && "bg-amber-50")}>
                  <TableCell className="align-top text-slate-500">{c.no}</TableCell>
                  <TableCell className="align-top">
                    <div className="text-sm text-slate-800">{c.text}</div>
                    {(needDetail || (c.detail && a.detail)) && (
                      <Input
                        className="mt-1.5 h-8 text-sm" placeholder={c.detail} value={a.detail ?? ""} maxLength={300}
                        onChange={(e) => setCheck({ detail: e.target.value || null })}
                      />
                    )}
                    {low && <div className="mt-1 text-[11px] text-amber-800">Check this tick against the paper.</div>}
                    {/* Handwritten reference numbers (HIRA/JSA no.) are where a read most often slips a digit. */}
                    {review && !touched.has(key) && c.detail && a.detail && !low && (
                      <div className="mt-1 text-[11px] text-slate-500">Read from handwriting: check it against the paper.</div>
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    <RadioGroup
                      value={a.answer ?? ""} onValueChange={(v) => setCheck({ answer: v as CheckAnswer })}
                      className="flex justify-center gap-4" aria-label={`Check ${c.no}`}
                    >
                      {(["YES", "NO", "NA"] as const).map((v) => (
                        <RadioGroupItem
                          key={v} value={v} aria-label={v} disabled={v === "NA" && c.naAllowed === false}
                          className={cn(v === "NO" && a.answer === "NO" && !c.noAllowed && "border-rose-500 text-rose-600")}
                        />
                      ))}
                    </RadioGroup>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>

      {/* ── LOTO ── */}
      <LotoSection def={def} loto={rec.loto} issues={bySection.loto}
        required={rec.workTypes.some((w) => def.lotoRowsRequired.includes(w))}
        review={review} touched={touched}
        onChange={(loto) => setRec("loto", { loto })} />

      {/* ── gas test log ── */}
      <GasSection def={def} rows={rec.gasLog} applies={gas} hot={rec.workTypes.includes("HOT_WORK")}
        verdicts={check?.gasRows ?? []} issues={bySection.gasTest} review={review} touched={touched}
        defaultDay={draft.validFrom.slice(0, 10)}
        onChange={(gasLog) => setRec("gasLog", { gasLog })} />

      {/* ── persons on the job ── */}
      <PersonsSection def={def} plantId={plantId} persons={rec.persons} paper={mode === "paper"}
        heightPass={rec.workTypes.some((w) => def.heightPassRequired.includes(w))}
        issues={bySection.persons} review={review} touched={touched}
        onChange={(persons) => setRec("persons", { persons })} />

      {/* ── declaration / signatures ── */}
      {mode === "digital" ? (
        <Section title="Declaration" issues={bySection.declaration}>
          <p className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">{def.declaration}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs">Permit Receiver (Executor)</Label>
              <div className="flex h-10 items-center rounded-md border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{receiverName ?? "You"}</div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Permit Issuer <span className="text-rose-600">*</span></Label>
              <UserPicker value={draft.issuerId} onChange={(id) => set("issuer", { issuerId: id })}
                filter={{ plantId, permission: "PTW.APPROVE", excludeSelf: true }} placeholder="Pick the issuer" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Area In-charge <span className="text-rose-600">*</span></Label>
              <UserPicker value={draft.areaInchargeId} onChange={(id) => set("areaIncharge", { areaInchargeId: id })}
                filter={{ plantId, permission: "PTW.APPROVE", excludeSelf: true }} placeholder="Pick the area in-charge" />
            </div>
          </div>
          <p className="text-xs text-slate-500">
            After you sign, the permit goes to the Issuer, then the Area In-charge. You accept it at site once both have signed.
            {def.signatoryDepartments ? " Each signer's department is recorded from their user account." : ""}
          </p>
          <Label className="flex items-start gap-2 text-sm font-normal">
            <Checkbox checked={draft.declarationAccepted} onChange={(e) => set("declaration", { declarationAccepted: e.target.checked })} className="mt-0.5" />
            I have read the declaration above and accept it.
          </Label>
          <SignatureField value={draft.signature} onChange={(v) => set("signature", { signature: v })} label="Permit Receiver signature" required />
        </Section>
      ) : (
        <PaperSignatures def={def} draft={draft} review={review} set={set} />
      )}

      {/* ── back side ── */}
      <Section
        title="Back side: precautions checklist"
        hint={def.backNote}
        issues={bySection.backSide}
      >
        {rec.workTypes.length === 0 && (
          <div className="text-sm text-slate-500">Tick the type of work first. Block A applies to every job.</div>
        )}
        <div className="space-y-4">
          {blocks.map((b) => (
            <BackBlock key={b.code} block={b} answers={rec.backSide[b.code] ?? {}}
              low={lowConf(`block.${b.code}`, review?.blockConfidence[b.code])}
              onChange={(answers) => setRec(`block.${b.code}`, { backSide: { ...rec.backSide, [b.code]: answers } })} />
          ))}
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{def.otherPrecautionsHeading ?? "Other precautions / remarks"}</Label>
          <Textarea rows={2} value={rec.otherPrecautions ?? ""} maxLength={2000}
            onChange={(e) => setRec("otherPrecautions", { otherPrecautions: e.target.value || null })} />
        </div>
        {mode === "paper" && (
          <Label className="flex items-center gap-2 text-sm font-normal">
            <Checkbox checked={!!rec.allBlocksCompleted} aria-label={def.checklistCompletedLabel ?? "All applicable blocks completed"}
              onChange={(e) => setRec("allBlocksCompleted", { allBlocksCompleted: e.target.checked })} />
            {def.checklistCompletedLabel ?? "All applicable blocks completed"} (ticked on the paper)
          </Label>
        )}
      </Section>

      {mode === "paper" && <PaperClosure def={def} draft={draft} set={set} />}

      <ImportantNotes def={def} />
      <EmergencyNote def={def} />
    </div>
  );
}

// ── building blocks ──────────────────────────────────────────────────────────
export function Section({ title, hint, issues, children }: { title: string; hint?: string; issues?: Issue[]; children: React.ReactNode }) {
  const errs = (issues ?? []).filter((i) => i.severity === "error").length;
  return (
    <Card className={cn(errs > 0 && "border-amber-300")}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          {title}
          {issues && issues.length === 0 ? null : errs > 0 ? (
            <Badge className="border-amber-200 bg-amber-100 text-[10px] text-amber-800">{errs} to fix</Badge>
          ) : null}
        </CardTitle>
        {hint && <CardDescription className="text-xs">{hint}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

/** A field as read from the paper: amber when the reader was unsure, rose when it
 *  could not read or match it. Nothing in digital mode. */
function Flagged({ f, label, children }: { f?: ReviewField; label?: string; children: React.ReactNode }) {
  const status = f?.status;
  const tone = status === "unreadable" || status === "unresolved" ? "border-rose-300 bg-rose-50"
    : status === "low" ? "border-amber-300 bg-amber-50" : "border-transparent";
  const hint = status === "unreadable" ? "Written on the paper but could not be read"
    : status === "unresolved" ? f?.note ?? "Could not be matched"
      : status === "low" ? f?.note ?? `Check this: read with ${Math.round((f?.confidence ?? 0) * 100)}% confidence`
        : status === "ok" && f?.note ? f.note : null;
  return (
    <div className={cn("min-w-0 space-y-1 rounded-lg border p-2", tone)}>
      {label && <Label className="text-xs">{label}</Label>}
      {children}
      {f?.text != null && f.text !== "" && status !== "ok" && (
        <div className="text-[11px] text-slate-500">On the paper: &ldquo;{String(f.text)}&rdquo;</div>
      )}
      {hint && <div className={cn("text-[11px]", status === "low" ? "text-amber-800" : status === "ok" ? "text-slate-500" : "text-rose-700")}>{hint}</div>}
    </div>
  );
}

function LotoSection({ def, loto, required, issues, review, touched, onChange }: {
  def: JslDefinition; loto: JslRecord["loto"]; required: boolean; issues?: Issue[];
  review?: ScanReview | null; touched: Set<string>; onChange: (l: JslRecord["loto"]) => void;
}) {
  const rows = loto.rows;
  const setRow = (i: number, patch: Partial<LotoRow>) => onChange({ ...loto, rows: rows.map((r, n) => (n === i ? { ...r, ...patch } : r)) });
  const readConf = review?.record.loto.rows;
  return (
    <Section
      title={def.lotoHeading ?? "LOTO / isolation"}
      hint={(required ? "List every isolation: energy source / equipment, lock number, tagged." : "List the isolations if the job needs any.")
        + (def.lotoSourceHint ? ` ${def.lotoSourceHint}.` : "")}
      issues={issues}
    >
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="text-slate-700">LOTO sheet attached?</span>
        <RadioGroup value={loto.sheetAttached ?? ""} onValueChange={(v) => onChange({ ...loto, sheetAttached: v as "YES" | "NO" })}
          className="flex gap-4" aria-label="LOTO sheet attached">
          {(["YES", "NO"] as const).map((v) => (
            <Label key={v} htmlFor={`loto-sheet-${v}`} className="flex items-center gap-1.5 font-normal">
              <RadioGroupItem id={`loto-sheet-${v}`} value={v} /> {v === "YES" ? "Yes" : "No"}
            </Label>
          ))}
        </RadioGroup>
      </div>
      {rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((r, i) => {
            const c = readConf?.[i]?.confidence;
            const low = !!review && !touched.has("loto") && c !== undefined && c < LOW_CONFIDENCE;
            return (
              <div key={i} className={cn("space-y-2 rounded-lg border p-3", low ? "border-amber-300 bg-amber-50" : "border-slate-200")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    Isolation {i + 1}{low && <span className="ml-2 font-normal text-amber-800">Check this row against the paper.</span>}
                  </span>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remove isolation ${i + 1}`}
                    onClick={() => onChange({ ...loto, rows: rows.filter((_, n) => n !== i) })}>
                    <Trash2 size={14} />
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
                  <div className="min-w-0 space-y-1">
                    <Label className="text-xs">Type</Label>
                    <Select value={r.controlType ?? ""} onValueChange={(v) => setRow(i, { controlType: v || null })} aria-label="Isolation type">
                      <SelectItem value="" disabled>Type</SelectItem>
                      {def.lotoControlTypes.map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <Label className="text-xs">Energy source / service / equipment</Label>
                    <Input value={r.control ?? ""} maxLength={200} aria-label="Energy source / service / equipment"
                      onChange={(e) => setRow(i, { control: e.target.value || null })} />
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_minmax(0,2fr)]">
                  <div className="min-w-0 space-y-1">
                    <Label className="text-xs">Lock no.</Label>
                    <Input value={r.lockNo ?? ""} maxLength={60} aria-label="Lock no." onChange={(e) => setRow(i, { lockNo: e.target.value || null })} />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <Label className="text-xs">Tagged</Label>
                    <Select value={r.tagged ?? ""} onValueChange={(v) => setRow(i, { tagged: (v || null) as LotoRow["tagged"] })} aria-label="Tagged">
                      <SelectItem value="" disabled>—</SelectItem>
                      <SelectItem value="Y">Y</SelectItem>
                      <SelectItem value="N">N</SelectItem>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <Label className="text-xs">Remarks</Label>
                    <Input value={r.remarks ?? ""} maxLength={300} aria-label="Remarks" onChange={(e) => setRow(i, { remarks: e.target.value || null })} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <Button type="button" size="sm" variant="outline"
        onClick={() => onChange({ ...loto, rows: [...rows, { controlType: null, control: null, lockNo: null, tagged: "Y", remarks: null }] })}>
        <Plus size={14} /> Add isolation
      </Button>
      <p className="text-xs text-slate-500">{def.lotoConfirmation}</p>
    </Section>
  );
}

function GasSection({ def, rows, applies, hot, verdicts, issues, review, touched, defaultDay, onChange }: {
  def: JslDefinition; rows: GasRow[]; applies: "required" | "prompted" | null; hot: boolean;
  verdicts: { ok: boolean; problems: string[] }[]; issues?: Issue[]; review?: ScanReview | null; touched: Set<string>;
  defaultDay: string; onChange: (rows: GasRow[]) => void;
}) {
  const setRow = (i: number, patch: Partial<GasRow>) => onChange(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const lim = def.gasLimits;
  const addRow = () => {
    const now = toLocalInput(new Date()); // plant clock, "YYYY-MM-DDTHH:MM"
    onChange([...rows, {
      at: defaultDay ? `${defaultDay}T${now.slice(11)}` : now, o2: null, lel: null, toxicGas: null, toxicPpm: null,
      toxicTlv: null, testerName: null, phase: rows.length ? "RETEST" : "BEFORE_ISSUE",
    }]);
  };
  return (
    <Section
      title={def.gasHeading ?? "Gas test / atmosphere log"}
      hint={applies === "required" ? `Required for ${hot ? "hot work" : "confined space entry"}: record the test taken before issue.`
        : applies === "prompted" ? "Excavation: record a gas test if gas is possible (a deep trench is a confined space)."
          : "Not required for the work ticked. Record readings if any were taken."}
      issues={issues}
    >
      <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Limits: O2 {lim.o2Min}–{lim.o2Max} % · LEL {hot ? `${lim.lelHotWorkMax} % (hot work)` : `≤ ${lim.lelOtherMax} %`} · toxic gas below its TLV.
        <div className="mt-0.5 text-slate-500">{def.gasLimitsNote}</div>
      </div>
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Time</TableHead>
              <TableHead className="w-20">O2 %</TableHead>
              <TableHead className="w-20">LEL %</TableHead>
              <TableHead className="w-28">Toxic gas</TableHead>
              <TableHead className="w-20">ppm</TableHead>
              <TableHead className="w-20">TLV</TableHead>
              <TableHead>Gas tester</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => {
              const v = verdicts[i];
              const c = review?.record.gasLog[i]?.confidence;
              const low = !!review && !touched.has("gasLog") && c !== undefined && c < LOW_CONFIDENCE;
              return (
                <Fragment key={i}>
                  <TableRow className={cn(low && "bg-amber-50", v && !v.ok && "bg-rose-50")}>
                    <TableCell>
                      <Input type="time" value={(r.at ?? "").slice(11, 16)}
                        onChange={(e) => setRow(i, { at: `${(r.at ?? "").slice(0, 10) || defaultDay}T${e.target.value}` })} />
                    </TableCell>
                    <TableCell><Input inputMode="decimal" value={r.o2 ?? ""} onChange={(e) => setRow(i, { o2: num(e.target.value) })} /></TableCell>
                    <TableCell><Input inputMode="decimal" value={r.lel ?? ""} onChange={(e) => setRow(i, { lel: num(e.target.value) })} /></TableCell>
                    <TableCell>
                      <Select value={r.toxicGas ?? ""} aria-label="Toxic gas"
                        onValueChange={(g) => setRow(i, { toxicGas: g || null, toxicTlv: g ? def.toxicGasDefaultTlvPpm[g] ?? null : null })}>
                        <SelectItem value="">None</SelectItem>
                        {TOXIC_GASES.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                      </Select>
                    </TableCell>
                    <TableCell><Input inputMode="decimal" value={r.toxicPpm ?? ""} disabled={!r.toxicGas} onChange={(e) => setRow(i, { toxicPpm: num(e.target.value) })} /></TableCell>
                    <TableCell><Input inputMode="decimal" value={r.toxicTlv ?? ""} disabled={!r.toxicGas} onChange={(e) => setRow(i, { toxicTlv: num(e.target.value) })} /></TableCell>
                    <TableCell><Input value={r.testerName ?? ""} maxLength={120} onChange={(e) => setRow(i, { testerName: e.target.value || null })} /></TableCell>
                    <TableCell>
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove reading" onClick={() => onChange(rows.filter((_, n) => n !== i))}>
                        <Trash2 size={14} />
                      </Button>
                    </TableCell>
                  </TableRow>
                  {v && (
                    <TableRow className="border-0">
                      <TableCell colSpan={8} className="py-1 text-xs">
                        {v.ok ? (
                          <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 size={12} /> Within limits</span>
                        ) : (
                          <span className="flex items-center gap-1 text-rose-700"><XCircle size={12} /> {v.problems.join("; ")}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Button type="button" size="sm" variant="outline" onClick={addRow}><Plus size={14} /> Add gas reading</Button>
    </Section>
  );
}

function PersonsSection({ def, plantId, persons, paper, heightPass, issues, review, touched, onChange }: {
  def: JslDefinition; plantId: string; persons: JslRecord["persons"]; paper: boolean; heightPass: boolean; issues?: Issue[];
  review?: ScanReview | null; touched: Set<string>; onChange: (p: JslRecord["persons"]) => void;
}) {
  const fit = def.heightFitLabel ?? "Ht fit";
  const setRow = (i: number, patch: Partial<JslRecord["persons"][number]>) => onChange(persons.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  const full = persons.length >= def.maxPersons;
  return (
    <Section title={def.personsHeading} hint={`${def.personsNote}.${heightPass ? " Required for every person on work at height." : ""} Up to ${def.maxPersons} persons.`} issues={issues}>
      {persons.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">#</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="w-40">User account</TableHead>
              {paper && <TableHead className="w-20 text-center">Signed</TableHead>}
              <TableHead className="w-24 text-center">{fit}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {persons.map((p, i) => {
              const read = review?.persons[i];
              const low = !!review && !touched.has("persons") && read !== undefined && read.confidence < LOW_CONFIDENCE;
              return (
                <TableRow key={i} className={cn(low && "bg-amber-50")}>
                  <TableCell className="text-slate-500">{i + 1}</TableCell>
                  <TableCell><Input value={p.name} maxLength={120} onChange={(e) => setRow(i, { name: e.target.value })} /></TableCell>
                  <TableCell className="text-xs text-slate-600">
                    {p.userId ? (
                      <span className="flex items-center gap-1"><CheckCircle2 size={12} className="text-emerald-600" /> Linked</span>
                    ) : (
                      <div className="space-y-1">
                        <div>Contract worker / no account</div>
                        {(review?.persons.find((r) => r.name === p.name)?.candidates ?? []).map((c) => (
                          <Button key={c.id} type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]"
                            title="A user with a similar name. Link only if it is the same person."
                            onClick={() => setRow(i, { userId: c.id })}>
                            Link to {c.name}?
                          </Button>
                        ))}
                      </div>
                    )}
                  </TableCell>
                  {paper && (
                    <TableCell className="text-center">
                      <Checkbox checked={!!p.signed} aria-label={`Signed: ${p.name}`} onChange={(e) => setRow(i, { signed: e.target.checked })} />
                    </TableCell>
                  )}
                  <TableCell className="text-center">
                    <Checkbox checked={p.htFit} aria-label={`${fit}: ${p.name}`} onChange={(e) => setRow(i, { htFit: e.target.checked })} />
                  </TableCell>
                  <TableCell>
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove person" onClick={() => onChange(persons.filter((_, n) => n !== i))}>
                      <Trash2 size={14} />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-64">
          <UserPicker
            value={null} disabled={full} filter={{ plantId }} placeholder="Add a person with an account"
            onChange={(id, u) => {
              if (!id || !u || persons.some((p) => p.userId === id)) return;
              onChange([...persons, { name: u.name, userId: id, htFit: false }]);
            }}
          />
        </div>
        <Button type="button" size="sm" variant="outline" disabled={full}
          onClick={() => onChange([...persons, paper ? { name: "", userId: null, htFit: false, signed: false } : { name: "", userId: null, htFit: false }])}>
          <Plus size={14} /> Add by name
        </Button>
      </div>
    </Section>
  );
}

function BackBlock({ block, answers, low, onChange }: {
  block: JslDefinition["blocks"][number];
  answers: JslRecord["backSide"][string];
  low: boolean;
  onChange: (a: JslRecord["backSide"][string]) => void;
}) {
  const done = block.items.filter((i) => answers[i.code]?.answer).length;
  return (
    <div className={cn("rounded-lg border", low ? "border-amber-300 bg-amber-50/50" : "border-slate-200")}>
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <div className="text-sm font-semibold text-slate-800">({block.code}) {block.title}</div>
        <div className="text-xs text-slate-500">{done} of {block.items.length} ticked{low ? " · check these ticks against the paper" : ""}</div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12">Item</TableHead>
            <TableHead>Precaution</TableHead>
            <TableHead className="w-28 text-center">Done · NA</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {block.items.map((it) => {
            const a = answers[it.code] ?? { answer: null, remark: null };
            const setA = (patch: Partial<typeof a>) => onChange({ ...answers, [it.code]: { ...a, ...patch } });
            const needRemark = it.critical && a.answer === "NA";
            return (
              <TableRow key={it.code}>
                <TableCell className="align-top text-xs text-slate-500">{it.code}</TableCell>
                <TableCell className="align-top">
                  <div className="flex items-start gap-1 text-sm text-slate-800">
                    {it.critical && <Star size={12} className="mt-1 shrink-0 fill-amber-500 text-amber-500" aria-label="Critical" />}
                    <span>{it.text}</span>
                    {it.validate && <span className="ml-1 text-[10px] text-slate-400">[V]</span>}
                  </div>
                  {(needRemark || a.remark) && (
                    <Input className="mt-1.5 h-8 text-sm" maxLength={300} value={a.remark ?? ""}
                      placeholder={needRemark ? "Critical item: why does it not apply?" : "Remark"}
                      onChange={(e) => setA({ remark: e.target.value || null })} />
                  )}
                </TableCell>
                <TableCell className="align-top">
                  <RadioGroup value={a.answer ?? ""} onValueChange={(v) => setA({ answer: v as BackAnswer })}
                    className="flex justify-center gap-5" aria-label={`${it.code} answer`}>
                    <RadioGroupItem value="DONE" aria-label="Done" />
                    <RadioGroupItem value="NA" aria-label="NA" />
                  </RadioGroup>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** The signatories' names are taken as written on the paper, whoever they are. One who also has a
 *  user account can be linked to it (the scan does so when the name is the same); nobody has to be. */
const PERSON_LINK: Record<SignatoryKey, (id: string | null) => Patch> = {
  receiver: (id) => ({ receiverId: id }),
  issuer: (id) => ({ issuerId: id }),
  areaIncharge: (id) => ({ areaInchargeId: id }),
};

function PersonAccount({ userId, read, name, onLink }: {
  userId: string | null; read?: ReviewPerson; name: string | null; onLink: (id: string | null) => void;
}) {
  if (userId) {
    const account = read?.userId === userId ? read?.name : read?.candidates.find((c) => c.id === userId)?.name;
    return (
      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-600">
        <span>Linked to the user account{account ? ` of ${account}` : ""}.</span>
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-[11px]" onClick={() => onLink(null)}>Not this person</Button>
      </div>
    );
  }
  if (!name) return <div className="text-[11px] text-amber-800">No name was read. Type it as written on the paper.</div>;
  return (
    <div className="space-y-1">
      <div className="text-[11px] text-slate-500">Saved as written. No user account is needed.</div>
      <SimilarNames items={read?.candidates} onPick={onLink} />
    </div>
  );
}

function PaperSignatures({ def, draft, review, set }: {
  def: JslDefinition; draft: JslDraft; review?: ScanReview | null;
  set: (key: string, patch: Patch) => void;
}) {
  const linkedId: Record<SignatoryKey, string | null> = {
    receiver: draft.receiverId, issuer: draft.issuerId, areaIncharge: draft.areaInchargeId,
  };
  const stage = paperStage(draft.signatures);
  const deptCol = !!def.signatoryDepartments;
  const setSig = (k: string, patch: Partial<PaperSignature>) =>
    set(`sig.${k}`, {
      signatures: { ...draft.signatures, [k]: { ...(draft.signatures[k] ?? { signed: false, at: null, writtenName: null }), ...patch } },
      // Another name is another person: a link made for the name read before does not carry over.
      ...("writtenName" in patch && k in PERSON_LINK ? PERSON_LINK[k as SignatoryKey](null) : {}),
    });
  // The signature boxes, in the paper's order. The LOTO box shows when there are isolations;
  // the checklist boxes (under the back side) have a name and signature but no time.
  type SigRow = { key: string; label: string; aria: string; dept: boolean; time: boolean };
  const sigGroups: { title: string; rows: SigRow[] }[] = [
    { title: "Declaration", rows: SIGNATURE_KEYS.filter((k) => k.part !== "closure").map((k) => ({ key: k.key, label: k.label, aria: k.label, dept: true, time: true })) },
    { title: "Permit closure", rows: SIGNATURE_KEYS.filter((k) => k.part === "closure").map((k) => ({ key: k.key, label: k.label, aria: `Closure ${k.label}`, dept: true, time: true })) },
    ...((draft.record.loto.rows.length > 0 || draft.signatures.lotoConfirm?.signed)
      ? [{ title: "LOTO", rows: [{ key: "lotoConfirm", label: "Isolations confirmed", aria: "LOTO confirmation", dept: false, time: true }] }]
      : []),
    { title: "Checklist verified by (back side)", rows: CHECKLIST_SIGNATURE_KEYS.map((k) => ({ key: k.key, label: k.label, aria: `Checklist verified by ${k.label}`, dept: false, time: false })) },
  ];
  return (
    <Section title="Declaration and signatures on the paper"
      hint="Check each name as written on the paper and tick each signature that is there. The people do not need a user account in the tool.">
      <p className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">{def.declaration}</p>
      {/* One row per signature box on the paper, grouped as on the paper. Each row: the box and
          whether it is signed, then what is written in it. Fits a narrow column (scan beside it). */}
      <div className="overflow-hidden rounded-lg border border-slate-200">
        {sigGroups.map((g) => (
          <div key={g.title}>
            <div className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{g.title}</div>
            <div className="divide-y divide-slate-100">
              {g.rows.map((row) => {
                const v = draft.signatures[row.key] ?? { signed: false, at: null, writtenName: null };
                const person = row.key in PERSON_LINK ? (row.key as SignatoryKey) : null;
                const name = person ? writtenName(draft.signatures, person) : null;
                if (!row.dept && !row.time) { // a name and a signature only: one line
                  return (
                    <div key={row.key} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-2">
                      <Label className="flex items-center gap-2 font-normal">
                        <Checkbox checked={v.signed} aria-label={`${row.aria} signed`} onChange={(e) => setSig(row.key, { signed: e.target.checked })} />
                        <span className="text-sm font-medium text-slate-800">{row.label}</span>
                        <span className="text-xs text-slate-500">{v.signed ? "signed" : "not signed"}</span>
                      </Label>
                      <Input value={v.writtenName ?? ""} maxLength={120} aria-label={`${row.aria} name written`} placeholder="Name written"
                        onChange={(e) => setSig(row.key, { writtenName: e.target.value || null })} />
                    </div>
                  );
                }
                return (
                  <div key={row.key} className="space-y-2 px-3 py-2.5">
                    <Label className="flex items-center gap-2 font-normal">
                      <Checkbox checked={v.signed} aria-label={`${row.aria} signed`} onChange={(e) => setSig(row.key, { signed: e.target.checked })} />
                      <span className="text-sm font-medium text-slate-800">{row.label}</span>
                      <span className="text-xs text-slate-500">{v.signed ? "signed on the paper" : "not signed"}</span>
                    </Label>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_13rem]">
                      <div className="min-w-0 space-y-1">
                        <Label className="text-[11px] text-slate-500">Name written</Label>
                        <Input value={v.writtenName ?? ""} maxLength={120} aria-label={`${row.aria} name written`}
                          className={cn(person && !name && "border-amber-400 bg-amber-50")}
                          placeholder={person && name && !v.writtenName ? `${name} (from another box)` : undefined}
                          onChange={(e) => setSig(row.key, { writtenName: e.target.value || null })} />
                      </div>
                      {deptCol && row.dept ? (
                        <div className="min-w-0 space-y-1">
                          <Label className="text-[11px] text-slate-500">Department written</Label>
                          <Input value={v.department ?? ""} maxLength={120} aria-label={`${row.aria} department written`}
                            onChange={(e) => setSig(row.key, { department: e.target.value || null })} />
                        </div>
                      ) : <div className="hidden sm:block" />}
                      {row.time ? (
                        <div className="min-w-0 space-y-1">
                          <Label className="text-[11px] text-slate-500">Date & time written</Label>
                          <Input type="datetime-local" value={v.at ?? ""} aria-label={`${row.aria} date and time`}
                            onChange={(e) => setSig(row.key, { at: e.target.value || null })} />
                        </div>
                      ) : null}
                    </div>
                    {person && (
                      <PersonAccount userId={linkedId[person]} read={review?.people[person]} name={name}
                        onLink={(id) => set(`person.${person}`, PERSON_LINK[person](id))} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {/* A closed paper is recorded directly as closed, tagged Late submitted: no error here. */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary-200 bg-primary-50 px-3 py-2 text-sm text-primary-900">
        <span className="font-medium">The digital permit will start as:</span> {STAGE_LABEL[stage]}
      </div>
    </Section>
  );
}

function PaperClosure({ def, draft, set }: { def: JslDefinition; draft: JslDraft; set: (key: string, patch: Patch) => void }) {
  const items = draft.closureItems;
  const rows = draft.handover;
  const setRow = (i: number, patch: Partial<HandoverRow>) => set("handover", { handover: rows.map((r, n) => (n === i ? { ...r, ...patch } : r)) });
  return (
    <>
      <Section title={def.closureHeading} hint="As ticked on the paper. Leave blank if the permit is not closed on paper.">
        <div className="grid gap-2 sm:grid-cols-2">
          {def.closureItems.map((c) => (
            <div key={c.code} className="flex items-center justify-between gap-3 rounded-md border border-slate-200 px-3 py-2 text-sm">
              <span>{c.text}</span>
              <RadioGroup value={items[c.code] ?? ""} className="flex gap-3" aria-label={c.text}
                onValueChange={(v) => set("closure", { closureItems: { ...items, [c.code]: v as BackAnswer } })}>
                <Label className="flex items-center gap-1 text-xs font-normal"><RadioGroupItem value="DONE" /> Done</Label>
                {c.naAllowed && <Label className="flex items-center gap-1 text-xs font-normal"><RadioGroupItem value="NA" /> NA</Label>}
              </RadioGroup>
            </div>
          ))}
        </div>
      </Section>
      <Section title={def.handoverHeading} hint="Rows written on the paper. Extensions made in the tool are added on the permit page.">
        <HandoverRules def={def} />
        {rows.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Receiver</TableHead>
                <TableHead className="w-16 text-center">Signed</TableHead>
                <TableHead>Issuer</TableHead>
                <TableHead className="w-16 text-center">Signed</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  <TableCell><Input value={r.date ?? ""} maxLength={20} placeholder="DD/MM/YYYY" onChange={(e) => setRow(i, { date: e.target.value || null })} /></TableCell>
                  <TableCell><Input type="time" value={r.timeFrom ?? ""} onChange={(e) => setRow(i, { timeFrom: e.target.value || null })} /></TableCell>
                  <TableCell><Input type="time" value={r.timeTo ?? ""} onChange={(e) => setRow(i, { timeTo: e.target.value || null })} /></TableCell>
                  <TableCell><Input value={r.receiverName ?? ""} maxLength={120} onChange={(e) => setRow(i, { receiverName: e.target.value || null })} /></TableCell>
                  <TableCell className="text-center">
                    <Checkbox checked={!!r.receiverSigned} aria-label="Receiver signed" onChange={(e) => setRow(i, { receiverSigned: e.target.checked })} />
                  </TableCell>
                  <TableCell><Input value={r.issuerName ?? ""} maxLength={120} onChange={(e) => setRow(i, { issuerName: e.target.value || null })} /></TableCell>
                  <TableCell className="text-center">
                    <Checkbox checked={!!r.issuerSigned} aria-label="Issuer signed" onChange={(e) => setRow(i, { issuerSigned: e.target.checked })} />
                  </TableCell>
                  <TableCell>
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove row" onClick={() => set("handover", { handover: rows.filter((_, n) => n !== i) })}>
                      <Trash2 size={14} />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Button type="button" size="sm" variant="outline"
          onClick={() => set("handover", { handover: [...rows, { date: null, timeFrom: null, timeTo: null, receiverName: null, issuerName: null, receiverSigned: false, issuerSigned: false }] })}>
          <Plus size={14} /> Add row
        </Button>
      </Section>
    </>
  );
}

/** The six extension rules printed under PERMIT HANDOVER / EXTENSION (final form). */
export function HandoverRules({ def }: { def: JslDefinition }) {
  if (!def.handoverRules?.length) return null;
  return (
    <ol className="list-decimal space-y-0.5 rounded-md border border-slate-200 bg-slate-50 py-2 pl-7 pr-3 text-xs text-slate-600">
      {def.handoverRules.map((r) => <li key={r}>{r}</li>)}
    </ol>
  );
}

/** "Very Important:" at the foot of the front (final form). */
export function ImportantNotes({ def }: { def: JslDefinition }) {
  if (!def.importantNotes?.length) return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="font-medium">Very important</div>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs">
        {def.importantNotes.map((n) => <li key={n}>{n}</li>)}
      </ol>
    </div>
  );
}

/** "Department:-": picked from the plant's departments in the tool; on a paper permit, as
 *  written (and linked to a department when the name matches one). */
function DepartmentField({ mode, f, departments, text, linkedId, onChange }: {
  mode: "digital" | "paper"; f?: ReviewField; departments: Option[]; text: string; linkedId: string | null;
  onChange: (text: string, id: string | null) => void;
}) {
  const pick = (id: string) => {
    const d = departments.find((x) => x.id === id);
    onChange(d ? d.name : mode === "paper" ? text : "", d ? d.id : null);
  };
  if (mode === "digital" && departments.length > 0) {
    return (
      <div className="sm:col-span-2 sm:max-w-sm">
        <Flagged f={f} label="Department">
          <Select value={linkedId ?? ""} onValueChange={pick} aria-label="Department">
            <SelectItem value="" disabled>Pick the department</SelectItem>
            {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
          </Select>
        </Flagged>
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
      <Flagged f={f} label={mode === "paper" ? "Department (as written on the permit)" : "Department"}>
        <Input value={text} maxLength={120} aria-label="Department"
          onChange={(e) => onChange(e.target.value, linkedId)} />
      </Flagged>
      {departments.length > 0 && (
        <div className="min-w-0 space-y-1 rounded-lg border border-transparent p-2">
          <Label className="text-xs">Linked department of the plant</Label>
          <Select value={linkedId ?? ""} onValueChange={pick} aria-label="Linked department">
            <SelectItem value="">Not linked</SelectItem>
            {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
          </Select>
        </div>
      )}
    </div>
  );
}

const OTHER_CONTRACTOR = "__other";

/** "Contractor / Agency (if any):-": a registered contractor company, or any agency typed in. */
function ContractorField({ f, contractors, text, linkedId, onChange }: {
  f?: ReviewField; contractors: Option[]; text: string; linkedId: string | null;
  onChange: (text: string, id: string | null) => void;
}) {
  const [typing, setTyping] = useState(false);
  const value = linkedId ?? (text || typing ? OTHER_CONTRACTOR : "");
  return (
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
      <Flagged f={f} label="Contractor / Agency (if any)">
        <Select value={value} aria-label="Contractor / Agency"
          onValueChange={(v) => {
            if (v === OTHER_CONTRACTOR) { setTyping(true); onChange(linkedId ? "" : text, null); return; }
            setTyping(false);
            const c = contractors.find((x) => x.id === v);
            onChange(c ? c.name : "", c ? c.id : null);
          }}>
          <SelectItem value="">None (own employees)</SelectItem>
          {contractors.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          <SelectItem value={OTHER_CONTRACTOR}>Not in the list: type the name</SelectItem>
        </Select>
      </Flagged>
      {value === OTHER_CONTRACTOR && (
        <div className="min-w-0 space-y-1 rounded-lg border border-transparent p-2">
          <Label className="text-xs">Contractor / agency name</Label>
          <Input value={text} maxLength={160} aria-label="Contractor / agency name" onChange={(e) => onChange(e.target.value, null)} />
        </div>
      )}
    </div>
  );
}

export function EmergencyNote({ def }: { def: JslDefinition }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <div>
        <div>{def.emergencyNote}</div>
        {def.emergencyContacts.length > 0 && (
          <div className="mt-0.5 text-xs">
            {def.emergencyContacts.map((c) => `${c.unit}: ${c.numbers.join(" / ")}`).join(" · ")}
          </div>
        )}
      </div>
    </div>
  );
}

/** The server's issue list, grouped by section. */
export function IssueList({ issues, checking, verified = true }: {
  issues: Issue[];
  checking?: boolean;
  /** False until the server has checked the draft at least once. */
  verified?: boolean;
}) {
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warning");
  if (!issues.length && (!verified || checking)) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
        {checking ? "Checking the form…" : "The form could not be checked just now. It is checked again when you submit."}
      </div>
    );
  }
  if (!issues.length) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
        <CheckCircle2 size={16} /> The form is complete.
        {checking && <span className="text-xs font-normal text-emerald-700">Checking the form again…</span>}
      </div>
    );
  }
  const grouped = issuesBySection([...errs, ...warns]);
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <div className="font-medium">
        {errs.length ? `${errs.length} thing${errs.length === 1 ? "" : "s"} to complete` : "Points for the issuer to note"}
        {warns.length && errs.length ? ` · ${warns.length} to note` : ""}
        {/* The list below is the last answer; say so while the latest change is being checked. */}
        {checking && <span className="ml-2 text-xs font-normal text-amber-700">Checking the form again…</span>}
      </div>
      {Object.entries(grouped).map(([section, list]) => (
        <div key={section}>
          <div className="text-xs font-semibold uppercase tracking-wide text-amber-800">{SECTION_LABEL[section] ?? section}</div>
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {list.map((i, n) => (
              <li key={n} className={cn(i.severity === "warning" && "text-slate-700")}>{i.message}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
