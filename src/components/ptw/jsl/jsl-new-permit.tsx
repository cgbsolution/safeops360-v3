"use client";

// New permit for a plant on the JSL Common Work Permit (JSL Hisar). Two ways in:
//   • Fill in the tool — the receiver completes the form and signs; it goes to
//     the Issuer, then the Area In-charge (POST /api/ptw/formats/jsl/permits).
//   • Digitise a paper permit — photograph the filled-in paper permit, have it
//     read, check it beside the photos, and create the same digital permit
//     (POST /api/ptw/formats/jsl/scan → /import). A paper permit is run on paper:
//     it starts Active (issued on paper) and is closed later by scanning the closed
//     paper on the permit page. A paper whose closure is already signed or dated is
//     recorded directly as closed, tagged Late submitted (client, 2026-12-11).
//     The people's names are taken as written: no user account is needed (2026-12-12).
//     Nothing on the form stops a paper permit (client, 2026-12-16): once the scan is
//     read and checked, a pop-up lists every alert and what is still to fill in; it is
//     closed and the permit created all the same. The server notes the gaps on the permit.
//     What the scan read is sent with what was submitted, for the OCR Accuracy tab.
//     The photos are attached as the original.
// Without the AI reading service the paper can still be typed in by hand.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, FileCheck2, FileText, Keyboard, Loader2, RefreshCcw, ScanLine, Send, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { uploadPermitPhoto } from "@/components/ptw/evidence-capture";
import { ACCEPT, JSL_SCAN_LADDER, MAX_FILES, PermitCameraDialog, encodeForScan } from "@/components/ptw/scan-permit-dialog";
import { readApiError } from "@/lib/client-errors";
import { takeScanFiles } from "@/lib/ptw/scan-handoff";
import { cn } from "@/lib/utils";
import {
  DECLARATION_KEYS,
  STAGE_LABEL,
  closedPaperNotice,
  emptyRecord,
  paperDatesIssue,
  headerDateIssue,
  paperStage,
  toLocalInput,
  writtenName,
  type CheckResult,
  type Issue,
  type JslDefinition,
  type Readiness,
  type ScanResponse,
  type ScanReview,
} from "@/lib/ptw/jsl-cwp";
import { FormAlerts } from "./jsl-alerts";
import { JslPermitForm, type JslDraft } from "./jsl-permit-form";
import { FACE_BLUR_HEADERS } from "@/lib/privacy/face-blur";

type Option = { id: string; name: string };
type Picked = { file: File; url: string };
/** Opened from a HIRA hazard row's Create-PTW prompt. */
export type JslHiraPrefill = {
  hiraEntryId: string; hiraEntryHazardId: string; studyNumber: string | null;
  areaId: string | null; location: string | null; scopeOfWork: string | null;
};

function blankDraft(): JslDraft {
  const from = new Date();
  from.setSeconds(0, 0);
  from.setMinutes(Math.ceil(from.getMinutes() / 15) * 15);
  const to = new Date(from.getTime() + 8 * 3_600_000);
  return {
    record: emptyRecord(), validFrom: toLocalInput(from), validTo: toLocalInput(to), location: "", workDescription: "",
    areaId: null, departmentId: null, contractorCompanyId: null,
    issuerId: null, areaInchargeId: null, declarationAccepted: false, signature: null,
    receiverId: null, paperSerialNo: "", datesChecked: false, signatures: {}, closureItems: {}, handover: [],
  };
}

function draftFromReview(r: ScanReview): JslDraft {
  return {
    ...blankDraft(),
    record: { ...emptyRecord(), ...r.record },
    validFrom: r.validFrom ?? "", validTo: r.validTo ?? "",
    location: r.location ?? "", workDescription: r.workDescription ?? "", areaId: r.areaId,
    departmentId: r.departmentId ?? null, contractorCompanyId: r.contractorCompanyId ?? null,
    receiverId: r.people.receiver.userId, issuerId: r.people.issuer.userId, areaInchargeId: r.people.areaIncharge.userId,
    paperSerialNo: r.paperSerialNo ?? "", signatures: r.signatures,
    closureItems: Object.fromEntries(Object.entries(r.closure.items).map(([k, v]) => [k, v])),
    handover: r.handover,
  };
}

/** The form as it is sent. Also used for what the scan read (`asRead`), so the server compares like
 *  with like to tell how much was entered by hand. */
function paperBody(d: JslDraft) {
  return {
    record: d.record, validFrom: d.validFrom, validTo: d.validTo,
    location: d.location, workDescription: d.workDescription, areaId: d.areaId,
    departmentId: d.departmentId, contractorCompanyId: d.contractorCompanyId,
    receiverId: d.receiverId, issuerId: d.issuerId, areaInchargeId: d.areaInchargeId,
    paperSerialNo: d.paperSerialNo || null, signatures: d.signatures,
    closure: { items: d.closureItems }, handover: d.handover, datesChecked: d.datesChecked,
  };
}

/** The server's verdict on the draft, refreshed shortly after each change.
 *  `stage` is where the permit will start (DIGITAL or the paper stage), so the
 *  server can tell whether its validity has already run out. */
function useJslCheck(draft: JslDraft | null, stage: string | null, plantId: string) {
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(true);
  // Counts finished checks (answered or not), so the page can wait for the first one after a scan.
  const [settled, setSettled] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current; // also when the draft is dropped: a check still under way is ignored
    if (!draft) return;
    setChecking(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/ptw/formats/jsl/check", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            record: draft.record, validFrom: draft.validFrom || null, validTo: draft.validTo || null,
            location: draft.location, workDescription: draft.workDescription, stage,
            // A paper permit: the server also says if this paper is already digitised.
            ...(stage && stage !== "DIGITAL" ? { plantId, paperSerialNo: draft.paperSerialNo || null } : {}),
          }),
        });
        if (res.ok && n === seq.current) setCheck(await res.json());
      } catch {
        /* the next change re-checks; submit is checked by the server anyway */
      } finally {
        if (n === seq.current) {
          setChecking(false);
          setSettled((x) => x + 1);
        }
      }
    }, 450);
    return () => clearTimeout(t);
  }, [draft, stage, plantId]);
  return { check, checking, settled };
}

/** Issues the form can't know about: people and the declaration (digital mode). */
function digitalExtraIssues(d: JslDraft, userId: string): Issue[] {
  const out: Issue[] = [];
  if (!d.areaId) out.push({ section: "workDescription", message: "Pick the area of the plant the work is in.", severity: "error" });
  if (!d.issuerId || !d.areaInchargeId) out.push({ section: "declaration", message: "Name the Permit Issuer and the Area In-charge.", severity: "error" });
  else if (new Set([userId, d.issuerId, d.areaInchargeId]).size < 3)
    out.push({ section: "declaration", message: "Receiver, Issuer and Area In-charge must be three different people.", severity: "error" });
  if (!d.declarationAccepted) out.push({ section: "declaration", message: "Read and accept the declaration.", severity: "error" });
  if (!d.signature) out.push({ section: "declaration", message: "Sign the declaration.", severity: "error" });
  return out;
}

async function issuesFrom422(res: Response, fallback: string): Promise<{ message: string; issues: Issue[] }> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text);
    if (j?.detail && typeof j.detail === "object" && !Array.isArray(j.detail)) {
      return { message: j.detail.message ?? fallback, issues: Array.isArray(j.detail.issues) ? j.detail.issues : [] };
    }
    if (typeof j?.detail === "string") return { message: j.detail, issues: [] };
  } catch {
    /* fall through */
  }
  return { message: fallback, issues: [] };
}

export function JslNewPermit({
  def, readiness, plant, plants, areas, departments = [], contractors = [], currentUser, initialMode, hira = null,
}: {
  def: JslDefinition;
  readiness: Readiness;
  plant: Option;
  plants: Option[];
  areas: Option[];
  /** The plant's departments and the active contractor companies, for the final form's lines. */
  departments?: Option[];
  contractors?: Option[];
  currentUser: { id: string; name: string };
  initialMode: "digital" | "paper";
  hira?: JslHiraPrefill | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"digital" | "paper">(initialMode);

  return (
    <div className="space-y-4">
      {!readiness.ready && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{readiness.message ?? "The JSL permit format is not set up on this server yet."} Permits cannot be created until it is.</span>
        </div>
      )}
      {plants.length > 1 && (
        <div className="flex max-w-md items-center gap-2 text-sm">
          <span className="shrink-0 text-slate-600">Plant</span>
          <Select value={plant.id} aria-label="Plant" onValueChange={(v) => v && v !== plant.id && router.push(`/ptw/new?plantId=${encodeURIComponent(v)}`)}>
            {plants.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
          </Select>
        </div>
      )}
      <Tabs value={mode} onValueChange={(v) => setMode(v as "digital" | "paper")}>
        <TabsList>
          <TabsTrigger value="digital"><Keyboard size={14} className="mr-1.5" /> Fill in the tool</TabsTrigger>
          <TabsTrigger value="paper"><ScanLine size={14} className="mr-1.5" /> Digitise a paper permit</TabsTrigger>
        </TabsList>
        <TabsContent value="digital" className="mt-4">
          <DigitalPermit def={def} ready={readiness.ready} plant={plant} areas={areas} departments={departments}
            contractors={contractors} currentUser={currentUser} hira={hira} />
        </TabsContent>
        <TabsContent value="paper" className="mt-4">
          <PaperPermit def={def} ready={readiness.ready} plant={plant} areas={areas} departments={departments} contractors={contractors} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ── fill in the tool ─────────────────────────────────────────────────────────
function DigitalPermit({ def, ready, plant, areas, departments, contractors, currentUser, hira }: {
  def: JslDefinition; ready: boolean; plant: Option; areas: Option[]; departments: Option[]; contractors: Option[];
  currentUser: { id: string; name: string }; hira: JslHiraPrefill | null;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<JslDraft>(() => {
    const d = blankDraft();
    if (!hira) return d;
    // Safety check 1 is "HIRA/JSA carried out & attached": the study it came from.
    return {
      ...d,
      areaId: hira.areaId && areas.some((a) => a.id === hira.areaId) ? hira.areaId : null,
      location: hira.location ?? "", workDescription: hira.scopeOfWork ?? "",
      record: { ...d.record, safetyChecks: { S1: { answer: "YES", detail: hira.studyNumber } } },
    };
  });
  const { check, checking } = useJslCheck(draft, "DIGITAL", plant.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const issues = useMemo(() => [...(check?.issues ?? []), ...digitalExtraIssues(draft, currentUser.id)], [check, draft, currentUser.id]);
  const blocking = issues.some((i) => i.severity === "error");

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ptw/formats/jsl/permits", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plantId: plant.id, record: draft.record, validFrom: draft.validFrom, validTo: draft.validTo,
          location: draft.location, workDescription: draft.workDescription, areaId: draft.areaId,
          departmentId: draft.departmentId, contractorCompanyId: draft.contractorCompanyId,
          issuerId: draft.issuerId, areaInchargeId: draft.areaInchargeId,
          declaration: { accepted: draft.declarationAccepted, signatureImageBase64: draft.signature },
          hiraEntryId: hira?.hiraEntryId ?? null, hiraEntryHazardId: hira?.hiraEntryHazardId ?? null,
        }),
      });
      if (res.ok) {
        const j = await res.json();
        router.push(`/ptw/${j.id}`);
        return;
      }
      if (res.status === 422) setError((await issuesFrom422(res, "The permit is not complete")).message);
      else setError(await readApiError(res, "The permit could not be created"));
    } catch {
      setError("Could not reach the server. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <JslPermitForm def={def} mode="digital" plantId={plant.id} areas={areas} departments={departments} contractors={contractors} draft={draft}
        onChange={(p) => setDraft((d) => ({ ...d, ...p }))} check={check} receiverName={currentUser.name} />
      <SubmitBar def={def} issues={issues} checking={checking} verified={check !== null} error={error}>
        <Button type="button" onClick={submit} disabled={!ready || busy || blocking}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Sign and send to the Issuer
        </Button>
      </SubmitBar>
    </div>
  );
}

function SubmitBar({ def, issues, checking, verified, error, children, alerts }: {
  def: JslDefinition; issues: Issue[]; checking: boolean; verified: boolean; error: string | null; children: React.ReactNode;
  /** The alerts pop-up, opened by the page (paper: after the scan). */
  alerts?: { open: boolean; onOpenChange: (open: boolean) => void; issuesTitle?: string; note?: React.ReactNode };
}) {
  return (
    <div className="sticky bottom-0 z-10 space-y-2 border-t border-slate-200 bg-white/95 py-3 backdrop-blur">
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span className="whitespace-pre-wrap">{error}</span>
        </div>
      )}
      <FormAlerts def={def} issues={issues} check={{ checking, verified }} {...alerts}>{children}</FormAlerts>
    </div>
  );
}

// ── digitise a paper permit ──────────────────────────────────────────────────
function PaperPermit({ def, ready, plant, areas, departments, contractors }: {
  def: JslDefinition; ready: boolean; plant: Option; areas: Option[]; departments: Option[]; contractors: Option[];
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [stage, setStage] = useState<"pick" | "reading" | "review">("pick");
  const [review, setReview] = useState<ScanReview | null>(null);
  const [draft, setDraft] = useState<JslDraft | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; failed: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const { check, checking, settled } = useJslCheck(draft, draft ? paperStage(draft.signatures) : null, plant.id);
  // The alerts pop-up opens by itself once a scan has been read and its first check is back.
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertAfter = useRef<number | null>(null);
  useEffect(() => {
    if (alertAfter.current !== null && settled > alertAfter.current) {
      alertAfter.current = null;
      setAlertsOpen(true);
    }
  }, [settled]);

  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const addFiles = useCallback((files: File[]) => {
    const ok = files.filter((f) => ACCEPT.split(",").includes(f.type));
    let msg: string | null = ok.length < files.length ? "Only JPEG, PNG, WebP photos or a PDF can be read." : null;
    setPicked((prev) => {
      let next = [...prev, ...ok.map((f) => {
        const url = URL.createObjectURL(f);
        urls.current.push(url);
        return { file: f, url };
      })];
      const pdfs = next.filter((p) => p.file.type === "application/pdf");
      if (pdfs.length && next.length > 1) {
        msg = "Send one PDF on its own, or up to four photos. Kept the PDF.";
        next = pdfs.slice(-1);
      }
      if (next.length > MAX_FILES) {
        msg = `Up to ${MAX_FILES} photos of one permit (front and back).`;
        next = next.slice(0, MAX_FILES);
      }
      return next;
    });
    setPickError(msg);
  }, []);

  // Photos handed over by the standard wizard's scan (a JSL paper scanned while raising at
  // another plant): show them and read them at once, without asking for them again.
  // Taken once into a ref and added on a timer, so React's development double-mount
  // (which runs the unmount cleanup that revokes preview URLs) neither loses nor breaks them.
  const [autoRead, setAutoRead] = useState(false);
  const handed = useRef<File[] | null | undefined>(undefined);
  useEffect(() => {
    if (handed.current === undefined) handed.current = takeScanFiles(plant.id);
    const files = handed.current;
    if (!files?.length) return;
    const t = setTimeout(() => {
      handed.current = null;
      addFiles(files);
      setAutoRead(true);
    }, 0);
    return () => clearTimeout(t);
  }, [plant.id, addFiles]);
  useEffect(() => {
    if (autoRead && picked.length && stage === "pick") {
      setAutoRead(false);
      void read();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRead, picked, stage]);

  async function read() {
    if (!picked.length) return;
    setStage("reading");
    setPickError(null);
    try {
      const files = await encodeForScan(picked.map((p) => p.file), JSL_SCAN_LADDER);
      const res = await fetch("/api/ptw/formats/jsl/scan", {
        method: "POST", headers: { "Content-Type": "application/json", ...FACE_BLUR_HEADERS },
        body: JSON.stringify({ plantId: plant.id, files }),
      });
      if (!res.ok) throw new Error(await readApiError(res, "The permit could not be read"));
      const j = (await res.json()) as ScanResponse;
      if (!j.ok) throw new Error(j.message);
      setReview(j);
      setDraft(draftFromReview(j));
      setStage("review");
      alertAfter.current = settled;
    } catch (e: any) {
      setPickError(e?.message ?? "The permit could not be read");
      setStage("pick");
    }
  }

  function byHand() {
    setReview(null);
    setDraft({ ...blankDraft(), validFrom: "", validTo: "" });
    setStage("review");
  }

  function restart() {
    setReview(null);
    setDraft(null);
    setError(null);
    setAlertsOpen(false);
    alertAfter.current = null;
    setStage("pick");
  }

  async function create() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ptw/formats/jsl/import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plantId: plant.id, ...paperBody(draft),
          asRead: review ? paperBody(draftFromReview(review)) : null,
          scanMeta: review
            ? { read: true, flagged: review.flagged, warnings: review.warnings.slice(0, 20), source: review.source }
            : { read: false, files: picked.length },
        }),
      });
      if (!res.ok) {
        setError(res.status === 422 ? (await issuesFrom422(res, "The permit is not complete")).message
          : await readApiError(res, "The permit could not be created"));
        return;
      }
      const j = await res.json();
      const failed: string[] = [];
      for (const p of picked) {
        try { await uploadPermitPhoto(j.id, p.file, "SOURCE_SCAN"); } catch { failed.push(p.file.name); }
      }
      if (failed.length) setCreated({ id: j.id, failed });
      else router.push(`/ptw/${j.id}`);
    } catch {
      setError("Could not reach the server. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <Card className="border-amber-300">
        <CardHeader>
          <CardTitle className="text-base">Permit created, but the scan was not attached</CardTitle>
          <CardDescription>
            These files could not be uploaded: {created.failed.join(", ")}. Attach them from the permit page so the original stays with the record.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" onClick={() => router.push(`/ptw/${created.id}`)}>Open the permit</Button>
        </CardContent>
      </Card>
    );
  }

  if (stage !== "review" || !draft) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><ScanLine size={18} /> Scan the filled-in paper permit</CardTitle>
          <CardDescription>
            Photograph the front and the back side (up to {MAX_FILES} photos) or upload a PDF. You check everything that was read
            before the digital permit is created. It is run on paper, so nothing is approved in the tool: you close it later by scanning the closed paper.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {pickError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span>{pickError}</span>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={stage === "reading"}>
              <Upload size={14} /> Upload photos or PDF
            </Button>
            <Button type="button" variant="outline" onClick={() => setCameraOpen(true)} disabled={stage === "reading"}>
              <Camera size={14} /> Use camera
            </Button>
            <Input ref={fileRef} type="file" accept={ACCEPT} multiple className="hidden"
              onChange={(e) => {
                const files = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = "";
                if (files.length) addFiles(files);
              }} />
          </div>
          {picked.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {picked.map((p, i) => (
                <div key={p.url} className="relative aspect-[3/4] overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                  {p.file.type === "application/pdf" ? (
                    <div className="flex h-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-slate-600">
                      <FileText size={28} /> <span className="line-clamp-2 break-all">{p.file.name}</span>
                    </div>
                  ) : (
                    <Image src={p.url} alt={`Page ${i + 1}`} fill unoptimized className="object-cover" />
                  )}
                  <Button type="button" size="icon" variant="outline" className="absolute right-1 top-1 h-7 w-7"
                    aria-label="Remove" disabled={stage === "reading"}
                    onClick={() => setPicked((prev) => prev.filter((x) => x !== p))}>
                    <Trash2 size={12} />
                  </Button>
                </div>
              ))}
            </div>
          )}
          {stage === "reading" && (
            <div className="flex items-center gap-2 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2 text-sm text-primary-900">
              <Loader2 size={16} className="animate-spin" /> Reading both sides of the permit. This usually takes 15 to 30 seconds.
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button type="button" variant="link" className="px-0" onClick={byHand} disabled={stage === "reading"}>
              <Keyboard size={14} /> Type it in from the paper instead
            </Button>
            <Button type="button" onClick={read} disabled={!picked.length || stage === "reading"}>
              {stage === "reading" ? <Loader2 size={14} className="animate-spin" /> : <ScanLine size={14} />} Read the permit
            </Button>
          </div>
        </CardContent>
        <PermitCameraDialog open={cameraOpen} onOpenChange={setCameraOpen}
          remaining={MAX_FILES - picked.filter((p) => p.file.type !== "application/pdf").length}
          onCapture={addFiles} />
      </Card>
    );
  }

  const stageNow = paperStage(draft.signatures);
  // Names as written on the paper; a user account is optional.
  const unnamed = DECLARATION_KEYS.filter((k) => !writtenName(draft.signatures, k.key)
    && !(k.key === "receiver" ? draft.receiverId : k.key === "issuer" ? draft.issuerId : draft.areaInchargeId));
  const linked = [draft.receiverId, draft.issuerId, draft.areaInchargeId].filter(Boolean);
  // Nothing is approved in the tool for a paper permit and nothing stops it (client, 2026-12-16):
  // every point below is an alert, and what the paper says is recorded as it is.
  const issues: Issue[] = [...(check?.issues ?? [])];
  // Closure already signed or dated on the paper: submitted late, so it is recorded directly as
  // Closed (never opened) and tagged Late submitted. A notice, not an error; live from the boxes.
  const closedNotice = closedPaperNotice(draft.signatures);
  if (unnamed.length) issues.unshift({ section: "declaration", message: `Enter the name of the ${unnamed.map((k) => k.label).join(" and the ")} as written on the paper.`, severity: "error" });
  if (new Set(linked).size < linked.length) issues.unshift({ section: "declaration", message: "Receiver, Issuer and Area In-charge should be three different people: two of them are linked to the same user account. If it is kept, the second is recorded by the name written only.", severity: "error" });
  // Dates that cannot both be right (closed before it starts): a misread digit on the paper.
  const datesIssue = paperDatesIssue(draft.validFrom, draft.signatures);
  if (datesIssue) issues.unshift(datesIssue);
  // The Date at the top of the paper on another day than From: one of them misread (paper 12546).
  const headerIssue = headerDateIssue(draft.validFrom, draft.record.docDate, draft.datesChecked);
  if (headerIssue) issues.unshift(headerIssue);
  // No area: the paper is filed under "Location not specified" on the Control Center map.
  if (!draft.areaId) issues.unshift({ section: "workDescription", message: "No area picked: the permit is filed under Location not specified. Pick an area if you know it.", severity: "warning" });
  // The serial no. is what stops the same paper being registered twice (the server refuses a blank one too).
  if (!draft.paperSerialNo.trim()) issues.unshift({ section: "workType", message: "Enter the PTW serial no. printed on the paper. Without it the system cannot tell if the same paper permit is registered twice.", severity: "error" });
  const alerts: Issue[] = issues.map((i) => ({ ...i, severity: "warning" as const, blocking: false }));

  return (
    <div className={cn("grid gap-4", picked.length > 0 && "xl:grid-cols-[minmax(17rem,1fr)_minmax(0,2fr)]")}>
      {picked.length > 0 && (
        <div className="space-y-2 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-auto">
          {picked.map((p, i) => p.file.type === "application/pdf" ? (
            <iframe key={p.url} src={p.url} title="Scanned permit PDF" className="h-[80vh] w-full rounded-lg border" />
          ) : (
            <div key={p.url} className="relative aspect-[3/4] w-full overflow-hidden rounded-lg border bg-white">
              <Image src={p.url} alt={`Scanned page ${i + 1}`} fill unoptimized className="object-contain" />
            </div>
          ))}
        </div>
      )}
      <div className="space-y-4">
        <ReviewSummary review={review} stageLabel={STAGE_LABEL[stageNow]} closedNotice={closedNotice}
          duplicate={check?.duplicate ?? null} onRestart={restart} />
        <JslPermitForm def={def} mode="paper" plantId={plant.id} areas={areas} departments={departments} contractors={contractors} draft={draft}
          onChange={(p) => setDraft((d) => (d ? { ...d, ...p } : d))} check={check} review={review} />
        <SubmitBar def={def} issues={alerts} checking={checking} verified={check !== null} error={error}
          alerts={{
            open: alertsOpen, onOpenChange: setAlertsOpen, issuesTitle: "Pending on the form: check or fill in",
            note: <>
              {review?.flagged ? `${review.flagged} item${review.flagged === 1 ? " was" : "s were"} read unclearly and ${review.flagged === 1 ? "is" : "are"} marked on the form: check ${review.flagged === 1 ? "it" : "them"} against the paper. ` : ""}
              None of these stops the permit. Read them, close this and create the permit; what is not filled in is recorded as it is on the paper.
            </>,
          }}>
          <Button type="button" onClick={create} disabled={!ready || busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : closedNotice ? <FileCheck2 size={14} /> : <Send size={14} />}
            {closedNotice ? " Record as closed (late submitted)" : " Create the digital permit"}
          </Button>
        </SubmitBar>
      </div>
    </div>
  );
}

function ReviewSummary({ review, stageLabel, closedNotice, duplicate, onRestart }: {
  review: ScanReview | null; stageLabel: string; closedNotice: string | null;
  duplicate: NonNullable<CheckResult["duplicate"]> | null; onRestart: () => void;
}) {
  return (
    <Card>
      <CardContent className="space-y-2 pt-5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-medium text-slate-800">
            {review ? (review.flagged ? `${review.flagged} item${review.flagged === 1 ? "" : "s"} to check against the paper` : "Everything was read clearly. Still compare it with the paper.")
              : "Typing in a paper permit"}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRestart}><RefreshCcw size={14} /> Start again</Button>
        </div>
        {duplicate ? (
          // This paper is already in the system: said here at the top, not only by the button.
          <div className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
              <div>
                <div className="font-medium">This paper is already in the system as {duplicate.number} ({duplicate.status.replace(/_/g, " ").toLowerCase()}).</div>
                <div className="text-xs">{duplicate.message}</div>
              </div>
            </div>
            <Button asChild size="sm" variant="outline"><Link href={`/ptw/${duplicate.id}`}>Open {duplicate.number}</Link></Button>
          </div>
        ) : closedNotice ? (
          <div className="flex items-start gap-2 rounded-md border border-primary-200 bg-primary-50 px-3 py-2 text-primary-900">
            <FileCheck2 size={16} className="mt-0.5 shrink-0" aria-hidden />
            <div>
              <div className="font-medium">You are uploading a closed permit. It goes directly to Closed, tagged Late submitted.</div>
              <div className="text-xs">{closedNotice}</div>
            </div>
          </div>
        ) : (
          <div className="text-slate-600">Starts as: <span className="font-medium text-slate-800">{stageLabel}</span></div>
        )}
        {review?.source.textOnly && (
          <div className="text-xs text-amber-800">The PDF was read from its text layer only, so ticks and handwriting may be missing.</div>
        )}
        {review && review.warnings.length > 0 && (
          <ul className="list-disc space-y-0.5 rounded-md border border-slate-200 bg-slate-50 py-2 pl-6 pr-3 text-xs text-slate-700">
            {review.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        )}
        {review?.notes && <div className="text-xs text-slate-500">Reader&apos;s note: {review.notes}</div>}
      </CardContent>
    </Card>
  );
}
