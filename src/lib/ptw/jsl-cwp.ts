// JSL Hisar "Common Work Permit" (IS 17893:2023): the shapes the backend
// serves (app/services/ptw_formats/jsl_cwp.py) and a few pure helpers for the
// form. The RULES live on the server only: the form asks POST
// /api/ptw/formats/jsl/check for the issue list, so the page can never call a
// draft "complete" that the API will refuse.

import { APP_TIME_ZONE } from "../utils";

export type WorkTypeDef = { code: string; label: string; block: string | null; permitType: string; hazard: string };
export type SafetyCheckDef = {
  code: string; no: number; text: string;
  detail?: string; detailWhen?: "YES" | "NO"; noAllowed?: boolean; naAllowed?: boolean;
  /** What the rules use the line for (GAS, BACK_SIDE, LOTO, HEIGHT, HIRA, PPE, LEGAL). */
  role?: string;
};
export type BlockItemDef = { code: string; text: string; critical: boolean; validate: boolean };
export type BlockDef = { code: string; title: string; workTypes: "ALL" | string[]; items: BlockItemDef[] };
export type ClosureItemDef = { code: string; text: string; naAllowed?: boolean };

/** The paper as the server serves it: version 2 is the client's final form (2026-12-09), version 1
 *  the draft. A stored permit comes with the definition of the paper it was made on. Fields marked
 *  optional are absent from servers older than version 2. */
export type JslDefinition = {
  code: string;
  version: number;
  header: Record<string, string>;
  units: string[];
  shifts: string[];
  shiftLabels?: Record<string, string>;
  /** Final form: "Department:-" and "Contractor / Agency (if any):-" lines, and a department per signatory. */
  hasDepartment?: boolean;
  hasContractor?: boolean;
  signatoryDepartments?: boolean;
  typeOfWorkHeading?: string;
  workDescriptionHeading?: string;
  lotoHeading?: string;
  lotoSourceHint?: string;
  gasHeading?: string;
  heightFitLabel?: string;
  declarationHeading?: string;
  handoverRules?: string[];
  /** "Very Important:" at the foot of the front. */
  importantNotes?: string[];
  checklistCompletedLabel?: string;
  otherPrecautionsHeading?: string;
  maxHours: number;
  extensionMaxHours: number;
  maxPersons: number;
  workTypes: WorkTypeDef[];
  gasTestRequired: string[];
  gasTestPrompted: string[];
  heightPassRequired: string[];
  lotoRowsRequired: string[];
  safetyChecks: SafetyCheckDef[];
  lotoControlTypes: { code: string; label: string }[];
  lotoConfirmation: string;
  gasLimits: { o2Min: number; o2Max: number; lelHotWorkMax: number; lelOtherMax: number };
  gasLimitsNote: string;
  toxicGasDefaultTlvPpm: Record<string, number>;
  personsHeading: string;
  personsNote: string;
  declaration: string;
  signatories: { code: string; label: string }[];
  closureHeading: string;
  closureItems: ClosureItemDef[];
  handoverHeading: string;
  emergencyNote: string;
  emergencyContacts: { unit: string; numbers: string[] }[];
  backNote: string;
  blocks: BlockDef[];
  checklistVerifiers: string[];
};

export type Readiness = { ready: boolean; table: boolean; workflow: boolean; message: string | null };
export type FormatForPlant =
  | { format: null }
  | { format: string; definition: JslDefinition; readiness: Readiness };

export type CheckAnswer = "YES" | "NO" | "NA";
export type BackAnswer = "DONE" | "NA";
export type GasPhase = "BEFORE_ISSUE" | "EXTENSION" | "RETEST";

export type LotoRow = { controlType: string | null; control: string | null; lockNo: string | null; tagged: "Y" | "N" | null; remarks: string | null };
export type GasRow = {
  at: string | null; o2: number | null; lel: number | null;
  toxicGas: string | null; toxicPpm: number | null; toxicTlv: number | null;
  testerName: string | null; testerUserId?: string | null; phase: GasPhase;
};
/** signed: the person's Sign box on the paper (paper permits only). */
export type Person = { name: string; userId: string | null; htFit: boolean; signed?: boolean };

export type JslRecord = {
  workTypes: string[];
  otherWorkType: string | null;
  unit: string | null;
  shift: string | null;
  safetyChecks: Record<string, { answer: CheckAnswer | null; detail: string | null }>;
  loto: { sheetAttached: "YES" | "NO" | null; rows: LotoRow[] };
  gasLog: GasRow[];
  persons: Person[];
  backSide: Record<string, Record<string, { answer: BackAnswer | null; remark: string | null }>>;
  otherPrecautions: string | null;
  /** Final form: as written / picked ("Department:-", "Contractor / Agency (if any):-"). */
  department?: string | null;
  contractorAgency?: string | null;
  /** The "All applicable blocks completed" tick under the back side (paper). */
  allBlocksCompleted?: boolean | null;
  /** Paper only: the "Date:-" written at the top right of the paper (YYYY-MM-DD). */
  docDate?: string | null;
};

// blocking: stays an error even on a paper permit signed past the issuer (whose
// other form issues are only shown as warnings).
export type Issue = { section: string; message: string; severity: "error" | "warning"; blocking?: boolean;
  /** HEADER_DATE: answered by the "I checked the dates against the paper" tick. */
  code?: string };
export type GasVerdict = { ok: boolean; problems: string[] };
export type CheckResult = {
  issues: Issue[]; applicableBlocks: string[]; gasTestApplies: boolean; gasRows: GasVerdict[];
  /** Paper only: the permit already made from this paper (same serial), shown at the top. */
  duplicate?: { id: string; number: string; status: string; message: string } | null;
};

/** One signatory as recorded: on paper (source PAPER) or in the tool (DIGITAL). */
export type SignatureRec = {
  name?: string | null; userId?: string | null; at?: string | null;
  source?: "PAPER" | "DIGITAL"; writtenName?: string | null; hasImage?: boolean;
  /** As written on the paper, or the department on the signer's account (signed in the tool). */
  department?: string | null;
};

export type HandoverRow = {
  date: string | null; timeFrom: string | null; timeTo: string | null;
  receiverName: string | null; issuerName: string | null;
  /** Paper rows: a mark in the Receiver Sign / Issuer Sign box. */
  receiverSigned?: boolean; issuerSigned?: boolean;
  status?: string; reason?: string | null; source?: "PAPER" | "DIGITAL";
};

/** GET /api/ptw/{id}/form */
export type PermitFormView =
  | { format: null }
  | {
      format: string;
      version: number;
      source: "DIGITAL" | "PAPER_SCAN";
      paperSerialNo: string | null;
      unit: string | null;
      people: Record<"receiver" | "issuer" | "areaIncharge", { id: string | null; name: string | null }>;
      digitisedBy: string | null;
      record: JslRecord & { closure?: { receiverItems?: Record<string, BackAnswer> }; originalValidTo?: string | null };
      signatures: Record<string, SignatureRec>;
      handover: HandoverRow[];
      issues: Issue[];
      gasVerdicts: GasVerdict[];
      applicableBlocks: string[];
      scanWarnings: string[] | null;
      /** A paper permit closed by scanning the closed paper: who closed it, when. */
      closedFromPaper?: { by: string; byName: string; at: string; paperSerialNo: string | null; edited: string[]; notes?: string[] } | null;
      /** Submitted after it was closed on paper: recorded directly as closed. */
      lateSubmitted?: { by: string; byName: string; at: string } | null;
      /** A paper permit that is still open: it is closed by scanning the closed paper. */
      paperClosable?: boolean;
      /** How much of the scan was typed or corrected by hand; null when it was not tracked yet. */
      manualEntry?: ManualEntry | null;
      createdAt: string | null;
      definition: JslDefinition | null;
    };

// ── what was entered by hand on a scanned permit (GET /api/ptw/formats/jsl/ocr-accuracy) ──
export type ManualField = {
  section: string; label: string;
  /** filled: the scan left it blank. corrected: read as something else. removed: not on the paper. */
  kind: "filled" | "corrected" | "removed";
  read: string | null; entered: string | null;
};
export type ManualEntry = {
  /** typed: entered from the paper with no scan read. */
  mode: "scan" | "typed";
  total: number; byHand: number; filled: number; corrected: number; removed: number; pct: number;
  fields: ManualField[];
};
export type OcrPermitRow = {
  id: string; number: string; paperSerialNo: string | null; status: string; digitisedBy: string | null; createdAt: string;
  /** null: digitised before this was tracked. */
  mode: "scan" | "typed" | null;
  total: number | null; byHand: number | null; filled: number | null; corrected: number | null; removed: number | null;
  pct: number | null; fields: ManualField[];
};
export type OcrAccuracy = {
  days: number; truncated: boolean;
  summary: {
    permits: number; scanned: number; typed: number; notTracked: number; untouched: number;
    fields: number; byHand: number; filled: number; corrected: number; removed: number; pct: number | null;
  };
  trend: { week: string; permits: number; pct: number }[];
  topFields: { section: string; label: string; count: number; filled: number; corrected: number; removed: number; permits: number }[];
  permits: OcrPermitRow[];
  generatedAt: string;
};

// ── close a paper permit from the closed paper (POST /api/ptw/{id}/form/closure-scan) ──
export type ClosureCheckRow = { key: string; label: string; ok: boolean; kind: "signature" | "item"; answer?: string | null };
export type ClosureScan = {
  ok: true;
  paperSerialNo: string | null;
  permitSerialNo: string | null;
  signatures: Record<string, PaperSignature & { fromPermit: boolean }>;
  closureItems: Record<string, "DONE" | "NA" | null>;
  check: { rows: ClosureCheckRow[]; missing: string[]; outcome: "COMPLETED" | "PARTIALLY_COMPLETED"; complete: boolean };
  hasLoto: boolean;
  warnings: string[];
  source: { kind: "pdf" | "images"; files: number };
};
export type ClosureScanResponse = ClosureScan | { ok: false; reason: string; message: string };
export type ClosureSig = { signed: boolean; at: string | null; writtenName: string | null; fromPermit: boolean };
export type ClosureTick = "DONE" | "NA" | null;

export const DECLARATION_KEYS = [
  { key: "receiver", label: "Permit Receiver (Executor)" },
  { key: "issuer", label: "Permit Issuer" },
  { key: "areaIncharge", label: "Area In-charge" },
] as const;
export const CLOSURE_SIGNATURE_KEYS = [
  { key: "closureReceiver", label: "Permit Receiver (Executor)" },
  { key: "closureIssuer", label: "Permit Issuer" },
  { key: "closureAreaIncharge", label: "Area In-charge" },
] as const;

// Same items as jsl_cwp.CLOSURE_ITEMS on the server (final form), for when the permit's definition is not loaded.
export const CLOSURE_ITEMS_FALLBACK: ClosureItemDef[] = [
  { code: "JOB_COMPLETED", text: "Job completed" },
  { code: "TOOLS_REMOVED", text: "Tools & material removed" },
  { code: "HOUSEKEEPING", text: "Housekeeping done" },
  { code: "PERSONS_WITHDRAWN", text: "Persons withdrawn" },
  { code: "GUARDS_REINSTATED", text: "Guards reinstated", naAllowed: true },
  { code: "LOTO_REMOVED", text: "LOTO removed", naAllowed: true },
  { code: "FINAL_INSPECTION", text: "Final inspection done" },
];

export type SignatoryKey = (typeof DECLARATION_KEYS)[number]["key"];
const NAME_BOXES: Record<SignatoryKey, string[]> = {
  receiver: ["receiver", "closureReceiver", "checklistReceiver"],
  issuer: ["issuer", "closureIssuer", "checklistIssuer"],
  areaIncharge: ["areaIncharge", "closureAreaIncharge", "checklistAreaIncharge"],
};
/** The signatory's name as written on the paper: their declaration box, else their closure or
 *  back-side box. Same rule as service.written_signatories on the server. */
export function writtenName(sig: Record<string, { writtenName?: string | null } | undefined>, key: SignatoryKey): string | null {
  for (const box of NAME_BOXES[key]) {
    const n = (sig[box]?.writtenName ?? "").trim();
    if (n) return n;
  }
  return null;
}

/** "CHECKLIST VERIFIED BY" under the back side (paper permits). */
export const CHECKLIST_SIGNATURE_KEYS = [
  { key: "checklistReceiver", label: "Permit Receiver (Executor)" },
  { key: "checklistIssuer", label: "Permit Issuer" },
  { key: "checklistAreaIncharge", label: "Area In-charge" },
  { key: "checklistGasTester", label: "Gas Tester (if required)" },
] as const;

/** A shift code as the paper prints it ("GENERAL" → "General"). */
export function shiftLabel(def: Pick<JslDefinition, "shiftLabels">, s: string | null | undefined): string {
  if (!s) return "—";
  return def.shiftLabels?.[s] ?? (s === "GENERAL" ? "General" : s);
}

/** The safety-check hint: a No stops the permit, except lines the paper lets be No with a note. */
export function safetyChecksHint(def: Pick<JslDefinition, "safetyChecks">): string {
  const except = def.safetyChecks.filter((c) => c.noAllowed).map((c) => c.no);
  return "Yes / No / NA for every line. A No means the control is not in place, so the permit cannot be raised"
    + (except.length ? ` (line ${except.join(", ")} excepted, with the requirement written).` : ".");
}

/** The paper numbers match, ignoring case, outer spaces and leading zeros: '0458' = '458'.
 *  Same rule as service._serial_key on the server. */
export function sameSerial(a: string | null | undefined, b: string | null | undefined): boolean {
  const key = (v: string | null | undefined) => {
    const t = String(v ?? "").trim().toLowerCase();
    return t ? t.replace(/^0+/, "") || "0" : null;
  };
  const ka = key(a);
  return ka !== null && ka === key(b);
}

/** What is still missing on the closed paper. Mirrors jsl_cwp.paper_closure_check on the
 *  server. Alerts only since 2026-12-16: the permit closes all the same, with these noted. */
export function closureMissing(sigs: Record<string, { signed?: boolean } | undefined>, ticks: Record<string, ClosureTick | undefined>, items: ClosureItemDef[], hasLoto: boolean): string[] {
  const missing: string[] = [];
  for (const s of DECLARATION_KEYS) if (!sigs[s.key]?.signed) missing.push(`Declaration: ${s.label} signature`);
  for (const s of CLOSURE_SIGNATURE_KEYS) if (!sigs[s.key]?.signed) missing.push(`Closure: ${s.label} signature`);
  for (const c of items) {
    const a = ticks[c.code] ?? null;
    if (a === "DONE") continue;
    if (a === "NA" && c.naAllowed && (c.code !== "LOTO_REMOVED" || !hasLoto)) continue;
    missing.push(a === "NA" ? `${c.text} (cannot be NA${c.code === "LOTO_REMOVED" ? " when the permit has isolations" : ""})` : `${c.text} not ticked`);
  }
  return missing;
}

// ── scan review (POST /api/ptw/formats/jsl/scan) ─────────────────────────────
export type ReviewStatus = "ok" | "low" | "unreadable" | "unresolved" | "blank";
export type ReviewField = {
  value: unknown; text: unknown; confidence: number; status: ReviewStatus; note: string | null;
  candidates?: { id: string; name: string }[];
  /** Department / contractor: the master row the written name was linked to, if any. */
  linkedId?: string | null;
};
export type ReviewPerson = {
  text: string | null; userId: string | null; name: string | null; score: number;
  status: "ok" | "blank" | "unresolved"; reason: string | null; candidates: { id: string; name: string }[];
};
export type PaperSignature = { signed: boolean; at: string | null; writtenName: string | null; department?: string | null };
export type PaperStage = "ISSUER" | "AREA_INCHARGE" | "ACTIVE" | "WORK_COMPLETED" | "HANDBACK" | "CLOSED";

export type ScanReview = {
  ok: true;
  record: JslRecord & { gasLog: (GasRow & { confidence?: number })[]; loto: { sheetAttached: "YES" | "NO" | null; rows: (LotoRow & { confidence?: number })[] } };
  validFrom: string | null;
  validTo: string | null;
  location: string | null;
  workDescription: string | null;
  areaId: string | null;
  paperSerialNo: string | null;
  /** The department / contractor company the written names were linked to (final form). */
  departmentId?: string | null;
  contractorCompanyId?: string | null;
  fields: Record<string, ReviewField>;
  checkConfidence: Record<string, number>;
  blockConfidence: Record<string, number>;
  backUnreadable: string[];
  people: Record<"receiver" | "issuer" | "areaIncharge", ReviewPerson>;
  persons: { name: string; userId: string | null; matchedName: string | null; htFit: boolean; signed?: boolean; confidence: number;
    /** No user has this name; users with a similar one, offered (never linked for the user). */
    candidates?: { id: string; name: string }[] }[];
  signatures: Record<string, PaperSignature>;
  closure: { items: Record<string, "DONE" | null> };
  handover: HandoverRow[];
  stage: PaperStage;
  stageLabel: string;
  unreadable: string[];
  flagged: number;
  warnings: string[];
  notes: string | null;
  source: { kind: "pdf" | "images"; files: number; textOnly: boolean; backRead: boolean };
};
export type ScanResponse = ScanReview | { ok: false; reason: string; message: string };

/** "12% filled by hand (9 of 74 fields)" for one permit. */
export function manualEntryText(m: Pick<ManualEntry, "mode" | "pct" | "byHand" | "total">): string {
  if (m.mode === "typed") return "typed in by hand, no scan read";
  return m.byHand === 0 ? `nothing filled by hand (${m.total} fields read from the scan)`
    : `${m.pct}% filled by hand (${m.byHand} of ${m.total} fields)`;
}

// ── pure helpers ─────────────────────────────────────────────────────────────
export const LOW_CONFIDENCE = 0.7;

export const SIGNATURE_KEYS = [
  { key: "receiver", label: "Permit Receiver (Executor)", part: "declaration" },
  { key: "issuer", label: "Permit Issuer", part: "declaration" },
  { key: "areaIncharge", label: "Area In-charge", part: "declaration" },
  { key: "closureReceiver", label: "Permit Receiver (Executor)", part: "closure" },
  { key: "closureIssuer", label: "Permit Issuer", part: "closure" },
  { key: "closureAreaIncharge", label: "Area In-charge", part: "closure" },
] as const;

export const STAGE_LABEL: Record<PaperStage, string> = {
  ISSUER: "Waiting for the Issuer to approve in the tool",
  AREA_INCHARGE: "Waiting for the Area In-charge to approve in the tool",
  ACTIVE: "Active (issued on paper). Close it later by scanning the closed paper",
  WORK_COMPLETED: "Work completed (closure signed by the receiver on paper)",
  HANDBACK: "Handed back (closure signed by receiver and issuer on paper)",
  CLOSED: "Closed on paper: recorded directly as closed (not opened) and tagged Late submitted",
};

const CLOSURE_BOXES = [
  ["closureReceiver", "Permit Receiver"], ["closureIssuer", "Permit Issuer"], ["closureAreaIncharge", "Area In-charge"],
] as const;
type SigLike = Record<string, { signed?: boolean; at?: string | null } | undefined>;

/** Same rule as jsl_cwp.closure_on_paper on the server: the closure boxes signed or dated on
 *  the paper, as "Permit Issuer (2026-12-08 12:50)". Any one means the job is finished on
 *  paper: the paper was submitted late and is recorded directly as closed (client, 2026-12-11). */
export function closureOnPaper(sig: SigLike): string[] {
  const out: string[] = [];
  for (const [key, label] of CLOSURE_BOXES) {
    const s = sig[key];
    if (!s || typeof s !== "object") continue;
    const at = String(s.at ?? "").trim();
    if (s.signed || at) out.push(label + (at ? ` (${at.replace("T", " ").slice(0, 16)})` : ""));
  }
  return out;
}

/** What the scan screen tells someone uploading a closed paper (null when it is still open):
 *  not an error, a notice that it goes straight to Closed, tagged Late submitted. */
export function closedPaperNotice(sig: SigLike): string | null {
  const found = closureOnPaper(sig);
  if (!found.length) return null;
  return "The closure is signed on this paper (" + found.join(", ") + "). The permit will not be opened: "
    + "it is recorded directly as Closed with all the details on the paper, and tagged Late submitted. "
    + "If the closure boxes were read wrongly, correct them under \u201cDeclaration and signatures on the paper\u201d.";
}

/** Same rule as jsl_cwp.paper_dates_issue on the server: a paper closed on a day before it starts
 *  has a misread date, so it is not recorded until that is corrected; signed more than a day away
 *  from the start is only pointed out. Both values are plant-local text ("2026-12-11T12:30"). */
export function paperDatesIssue(validFrom: string, sig: SigLike): Issue | null {
  const start = (validFrom || "").slice(0, 10);
  if (!start) return null;
  const days = (keys: string[]) => keys.map((k) => String(sig[k]?.at ?? "").slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const dmy = (d: string) => d.split("-").reverse().join("/");
  const closed = days(CLOSURE_BOXES.map(([k]) => k)).sort().pop();
  if (closed && closed < start) {
    return { section: "workDescription", severity: "error", blocking: true,
      message: `The permit starts on ${dmy(start)} but is signed as closed on ${dmy(closed)}. One of these dates was read wrongly: correct it from the paper.` };
  }
  const signed = days(["receiver", "issuer", "areaIncharge"]).sort();
  const usual = signed.length ? signed.reduce((a, b) => (signed.filter((d) => d === b).length > signed.filter((d) => d === a).length ? b : a)) : null;
  if (usual && Math.abs(Date.parse(start) - Date.parse(usual)) > 86_400_000) {
    return { section: "workDescription", severity: "warning",
      message: `The permit starts on ${dmy(start)} but is signed on ${dmy(usual)}. Check both dates against the paper.` };
  }
  return null;
}

/** Same rule as jsl_cwp.header_date_issue on the server: the Date at the top of the paper and the
 *  permit's start are the same day (a night shift may start the next one). Apart, one of them was
 *  misread (paper 12546: 14/12 read as 04/12 everywhere but the header), so it is not recorded until
 *  the date is corrected or the person ticks that they checked the dates (`checked`). */
export function headerDateIssue(validFrom: string, docDate: string | null | undefined, checked: boolean): Issue | null {
  const start = (validFrom || "").slice(0, 10);
  const doc = (docDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(doc)) return null;
  if (Math.abs(Date.parse(start) - Date.parse(doc)) <= 86_400_000) return null;
  const dmy = (d: string) => d.split("-").reverse().join("/");
  if (checked) {
    return { section: "workDescription", severity: "warning", code: "HEADER_DATE",
      message: `The Date at the top of the paper is ${dmy(doc)} but the permit starts on ${dmy(start)}; recorded as checked against the paper.` };
  }
  return { section: "workDescription", severity: "error", blocking: true, code: "HEADER_DATE",
    message: `The Date at the top of the paper is ${dmy(doc)} but the permit starts on ${dmy(start)}. One of them was read wrongly: correct it from the paper, or tick that you have checked the dates against the paper.` };
}

/** Same rule as jsl_cwp.paper_stage on the server (which decides; this only previews). A paper
 *  permit is run on paper and never goes through the approval steps in the tool: it starts
 *  Active (issued on paper). CLOSED = the closure is already signed or dated on the paper: it
 *  is recorded directly as closed, tagged Late submitted. */
export function paperStage(sig: SigLike): PaperStage {
  return closureOnPaper(sig).length ? "CLOSED" : "ACTIVE";
}

export function emptyRecord(): JslRecord {
  return {
    workTypes: [], otherWorkType: null, unit: null, shift: null, safetyChecks: {},
    loto: { sheetAttached: null, rows: [] }, gasLog: [], persons: [], backSide: {}, otherPrecautions: null,
    department: null, contractorAgency: null, allBlocksCompleted: null, docDate: null,
  };
}

/** Block A always, then the block of every ticked type, in paper order. Display only. */
export function applicableBlocks(def: Pick<JslDefinition, "workTypes" | "blocks">, workTypes: string[]): string[] {
  const wanted = new Set<string>(["A"]);
  for (const w of workTypes) {
    const b = def.workTypes.find((t) => t.code === w)?.block;
    if (b) wanted.add(b);
  }
  return def.blocks.map((b) => b.code).filter((c) => wanted.has(c));
}

export function gasApplies(def: Pick<JslDefinition, "gasTestRequired" | "gasTestPrompted">, workTypes: string[]): "required" | "prompted" | null {
  if (workTypes.some((w) => def.gasTestRequired.includes(w))) return "required";
  if (workTypes.some((w) => def.gasTestPrompted.includes(w))) return "prompted";
  return null;
}

/** "2026-12-03T09:00" (local, as the datetime-local input gives it) for a Date. */
/** "YYYY-MM-DDTHH:MM" on the plant's clock: what the datetime-local inputs hold and the
 *  server reads (a time with no zone is plant time). The same on the server render
 *  (UTC on Vercel) as in any browser, so the form hydrates cleanly. */
export function toLocalInput(d: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** A stored time on the plant's clock. A time with no zone ("2026-12-06T04:14", as written
 *  on the paper or typed in the form) is already plant time and is shown as written; parsing
 *  it with `new Date()` would read it in the runtime's zone (UTC on the server). */
export function plantTimeText(s: string | null | undefined): string {
  if (!s) return "—";
  const opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" };
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(s.trim());
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).toLocaleString("en-IN", { ...opts, timeZone: "UTC" });
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString("en-IN", { ...opts, timeZone: APP_TIME_ZONE });
}

/** Hours between two datetime-local strings; null when either is missing or unreadable. */
export function hoursBetween(from: string | null | undefined, to: string | null | undefined): number | null {
  if (!from || !to) return null;
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return (b - a) / 3_600_000;
}

/** Parse a number typed into a reading box; "" → null. */
export function num(v: string): number | null {
  const t = v.replace(/[%ppm\s]/gi, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Group issues by form section for the side list. */
export function issuesBySection(issues: Issue[]): Record<string, Issue[]> {
  const out: Record<string, Issue[]> = {};
  for (const i of issues) (out[i.section] ??= []).push(i);
  return out;
}

export const SECTION_LABEL: Record<string, string> = {
  workType: "Type of work",
  workDescription: "Work description",
  safetyChecks: "Safety checks",
  loto: "LOTO / isolation",
  gasTest: "Gas test log",
  persons: "Persons on the job",
  declaration: "Declaration",
  backSide: "Back side checklist",
};
