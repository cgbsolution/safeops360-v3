"use client";

// Closing a JSL paper permit from the closed paper.
//
// A permit digitised from paper is run on paper: nothing is approved in the tool. When the
// work is over and the closure on the paper is signed, the closed paper is photographed
// here (POST /api/ptw/{id}/form/closure-scan reads the front side). The person closing it
// checks every signature (declaration and closure) and closure tick against the photo, and the
// permit is closed (POST /form/close-from-paper). A signature or tick missing on the paper, or
// another paper number, is an alert in a pop-up after the read, never a block (client,
// 2026-12-16); the server keeps what was missing with the closure. The photos are kept on the
// permit as "Closed paper permit".

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, CheckCircle2, FileText, Loader2, Lock, RefreshCcw, ScanLine, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { uploadPermitPhoto } from "@/components/ptw/evidence-capture";
import { ACCEPT, JSL_SCAN_LADDER, MAX_FILES, PermitCameraDialog, encodeForScan } from "@/components/ptw/scan-permit-dialog";
import { readApiError } from "@/lib/client-errors";
import { AlertsDialog } from "./jsl-alerts";
import { FACE_BLUR_HEADERS } from "@/lib/privacy/face-blur";
import {
  CLOSURE_ITEMS_FALLBACK, CLOSURE_SIGNATURE_KEYS, DECLARATION_KEYS, closureMissing, plantTimeText, sameSerial,
  type ClosureItemDef, type ClosureScan, type ClosureScanResponse, type ClosureSig, type ClosureTick,
} from "@/lib/ptw/jsl-cwp";
import { cn } from "@/lib/utils";

type Picked = { file: File; url: string };
type Sig = ClosureSig;
type Tick = ClosureTick;

export function PaperClosurePanel({ permitId, permitNumber, serialNo, items }: {
  permitId: string;
  permitNumber: string;
  serialNo: string | null;
  items?: ClosureItemDef[];
}) {
  const router = useRouter();
  const closureItems = items?.length ? items : CLOSURE_ITEMS_FALLBACK;
  const [picked, setPicked] = useState<Picked[]>([]);
  const [stage, setStage] = useState<"pick" | "reading" | "review">("pick");
  const [scan, setScan] = useState<ClosureScan | null>(null);
  const [serial, setSerial] = useState("");
  const [sigs, setSigs] = useState<Record<string, Sig>>({});
  const [ticks, setTicks] = useState<Record<string, Tick>>({});
  const [pickError, setPickError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [closed, setClosed] = useState<{ failed: string[]; notes: string[] } | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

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
        msg = `Up to ${MAX_FILES} photos of the closed permit.`;
        next = next.slice(0, MAX_FILES);
      }
      return next;
    });
    setPickError(msg);
  }, []);

  async function read() {
    if (!picked.length) return;
    setStage("reading");
    setPickError(null);
    setError(null);
    try {
      const files = await encodeForScan(picked.map((p) => p.file), JSL_SCAN_LADDER);
      const res = await fetch(`/api/ptw/${permitId}/form/closure-scan`, {
        method: "POST", headers: { "Content-Type": "application/json", ...FACE_BLUR_HEADERS },
        body: JSON.stringify({ files }),
      });
      if (!res.ok) throw new Error(await readApiError(res, "The closed paper could not be read"));
      const j = (await res.json()) as ClosureScanResponse;
      if (!j.ok) throw new Error(j.message);
      const readTicks = Object.fromEntries(closureItems.map((c) => [c.code, j.closureItems[c.code] ?? null]));
      setScan(j);
      setSerial(j.paperSerialNo ?? "");
      setSigs(j.signatures);
      setTicks(readTicks);
      setStage("review");
      // Anything not ticked or not signed on the paper, or a note from the read (another paper
      // no., a number that could not be read, a corrected date): shown at once.
      setAlertsOpen(closureMissing(j.signatures, readTicks, closureItems, j.hasLoto).length > 0 || j.warnings.length > 0);
    } catch (e: any) {
      setPickError(e?.message ?? "The closed paper could not be read");
      setStage("pick");
    }
  }

  function restart() {
    setScan(null);
    setError(null);
    setAlertsOpen(false);
    setStage("pick");
  }

  const missing = useMemo(
    () => (scan ? closureMissing(sigs, ticks, closureItems, scan.hasLoto) : []),
    [scan, sigs, ticks, closureItems],
  );
  const serialOk = !serialNo || sameSerial(serial, serialNo);
  // Nothing on the paper stops the closure (client, 2026-12-16): the gaps are alerts.
  const canClose = !!scan && !busy;
  const alertCount = missing.length + (scan?.warnings.length ?? 0);
  const outcome = ticks.JOB_COMPLETED === "DONE" ? "Completed" : "Partly completed";

  // What the person changed from what was read, kept on the permit with the closure.
  function edited(): string[] {
    if (!scan) return [];
    const out: string[] = [];
    if ((scan.paperSerialNo ?? "") !== serial) out.push("paperSerialNo");
    for (const [k, s] of Object.entries(sigs)) {
      const r = scan.signatures[k];
      if (!r || r.signed !== s.signed || (r.at ?? null) !== (s.at ?? null) || (r.writtenName ?? null) !== (s.writtenName ?? null)) out.push(`signature.${k}`);
    }
    for (const c of closureItems) if ((scan.closureItems[c.code] ?? null) !== (ticks[c.code] ?? null)) out.push(`closure.${c.code}`);
    return out;
  }

  async function close() {
    if (!canClose) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/ptw/${permitId}/form/close-from-paper`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperSerialNo: serial || null,
          signatures: Object.fromEntries(Object.entries(sigs).filter(([, s]) => !s.fromPermit)
            .map(([k, s]) => [k, { signed: s.signed, at: s.at, writtenName: s.writtenName }])),
          closureItems: ticks,
          edited: edited(),
        }),
      });
      if (!res.ok) {
        setError(await readApiError(res, "The permit could not be closed"));
        return;
      }
      const j = await res.json().catch(() => ({}));
      const notes: string[] = Array.isArray(j?.warnings) ? j.warnings : [];
      const failed: string[] = [];
      for (const p of picked) {
        try { await uploadPermitPhoto(permitId, p.file, "CLOSURE_SCAN"); } catch { failed.push(p.file.name); }
      }
      setClosed({ failed, notes });
      router.refresh();
    } catch {
      setError("Could not reach the server. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (closed) {
    return (
      <Card className={closed.failed.length ? "border-amber-300" : "border-emerald-300"}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <CheckCircle2 size={18} className="text-emerald-600" /> Permit {permitNumber} closed from the paper
          </CardTitle>
          <CardDescription>
            {closed.failed.length
              ? `The closed paper was not attached: ${closed.failed.join(", ")} could not be uploaded. Add it under Attachments so the closed paper stays with the record.`
              : "The closed paper is kept with the permit."}
          </CardDescription>
        </CardHeader>
        {closed.notes.length > 0 && (
          <CardContent>
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <div className="font-medium">Recorded with the closure</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{closed.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          </CardContent>
        )}
      </Card>
    );
  }

  if (stage !== "review" || !scan) {
    return (
      <Card className="border-primary-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><ScanLine size={18} /> Close from the closed paper permit</CardTitle>
          <CardDescription>
            This permit is run on paper, so nothing is approved here. When the work is over and the closure on the paper is
            signed, photograph the front side of the closed paper (or upload a PDF). Every signature and closure tick is
            read; anything missing on the paper is shown as an alert, and you can still close the permit.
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
            <Input ref={fileRef} type="file" accept={ACCEPT} multiple className="hidden" aria-label="Closed paper permit files"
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
                    <Image src={p.url} alt={`Closed paper page ${i + 1}`} fill unoptimized className="object-cover" />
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
              <Loader2 size={16} className="animate-spin" /> Reading the signatures and closure ticks. This usually takes 15 to 30 seconds.
            </div>
          )}
          <div className="flex justify-end pt-1">
            <Button type="button" onClick={read} disabled={!picked.length || stage === "reading"}>
              {stage === "reading" ? <Loader2 size={14} className="animate-spin" /> : <ScanLine size={14} />} Read the closed paper
            </Button>
          </div>
        </CardContent>
        <PermitCameraDialog open={cameraOpen} onOpenChange={setCameraOpen}
          remaining={MAX_FILES - picked.filter((p) => p.file.type !== "application/pdf").length}
          onCapture={addFiles} />
      </Card>
    );
  }

  const setSig = (key: string, patch: Partial<Sig>) => setSigs((s) => ({ ...s, [key]: { ...s[key], ...patch } }));
  const sigRow = (part: "Declaration" | "Closure", key: string, label: string) => {
    const v = sigs[key] ?? { signed: false, at: null, writtenName: null, fromPermit: false };
    return (
      <TableRow key={key} className={cn(!v.signed && "bg-amber-50/60")}>
        <TableCell className="text-sm"><span className="text-slate-500">{part} · </span>{label}</TableCell>
        <TableCell className="text-center">
          {v.fromPermit ? (
            <Badge className="border-slate-300 bg-slate-50 font-normal text-slate-700"><Lock size={11} /> On the permit</Badge>
          ) : (
            <Checkbox checked={v.signed} aria-label={`${part} ${label} signed`} onChange={(e) => setSig(key, { signed: e.target.checked })} />
          )}
        </TableCell>
        <TableCell>
          {v.fromPermit ? <span className="text-sm text-slate-700">{v.writtenName || "—"}</span> : (
            <Input value={v.writtenName ?? ""} maxLength={120} aria-label={`${part} ${label} name written`}
              onChange={(e) => setSig(key, { writtenName: e.target.value || null })} />
          )}
        </TableCell>
        <TableCell>
          {v.fromPermit ? <span className="text-sm text-slate-700">{plantTimeText(v.at)}</span> : (
            <Input type="datetime-local" value={v.at ?? ""} aria-label={`${part} ${label} date and time`}
              onChange={(e) => setSig(key, { at: e.target.value || null })} />
          )}
        </TableCell>
      </TableRow>
    );
  };

  return (
    <div className={cn("grid gap-4", picked.length > 0 && "2xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]")}>
      {picked.length > 0 && (
        <div className="space-y-2 2xl:sticky 2xl:top-4 2xl:max-h-[calc(100vh-2rem)] 2xl:self-start 2xl:overflow-auto">
          {picked.map((p, i) => p.file.type === "application/pdf" ? (
            <iframe key={p.url} src={p.url} title="Closed paper permit PDF" className="h-[80vh] w-full rounded-lg border" />
          ) : (
            <div key={p.url} className="relative aspect-[3/4] w-full max-w-md overflow-hidden rounded-lg border bg-white 2xl:max-w-none">
              <Image src={p.url} alt={`Closed paper page ${i + 1}`} fill unoptimized className="object-contain" />
            </div>
          ))}
        </div>
      )}
      <Card className="border-primary-200">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base">Check the closed paper</CardTitle>
              <CardDescription>Compare every row with the photo. Correct anything that was misread.</CardDescription>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={restart} disabled={busy}><RefreshCcw size={14} /> Start again</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {scan.warnings.length > 0 && (
            <ul className="list-disc space-y-0.5 rounded-md border border-amber-200 bg-amber-50 py-2 pl-6 pr-3 text-xs text-amber-900">
              {scan.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="closure-paper-no">Paper permit no.</Label>
            <Input id="closure-paper-no" value={serial} maxLength={40} onChange={(e) => setSerial(e.target.value)}
              className={cn(!serialOk && "border-amber-400")} />
            {serialNo && (
              <p className={cn("text-xs", serialOk ? "text-slate-500" : "text-amber-800")}>
                {serialOk ? `Matches this permit's paper (no. ${serialNo}).` : serialAlert(serialNo)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-sm font-medium text-slate-800">Signatures</div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Signature box</TableHead>
                  <TableHead className="w-32 text-center">Signed</TableHead>
                  <TableHead>Name written</TableHead>
                  <TableHead className="w-52">Date &amp; time written</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {DECLARATION_KEYS.map((s) => sigRow("Declaration", s.key, s.label))}
                {CLOSURE_SIGNATURE_KEYS.map((s) => sigRow("Closure", s.key, s.label))}
              </TableBody>
            </Table>
          </div>

          <div className="space-y-1.5">
            <div className="text-sm font-medium text-slate-800">Permit closure ticks</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {closureItems.map((c) => {
                const v = ticks[c.code] ?? null;
                return (
                  <div key={c.code} className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm",
                    v ? "border-slate-200" : "border-amber-300 bg-amber-50/60")}>
                    <span>{c.text}</span>
                    <RadioGroup value={v ?? "NONE"} className="flex flex-wrap gap-3" aria-label={c.text}
                      onValueChange={(x) => setTicks((t) => ({ ...t, [c.code]: x === "NONE" ? null : (x as Tick) }))}>
                      <Label className="flex items-center gap-1 whitespace-nowrap text-xs font-normal"><RadioGroupItem value="DONE" /> Done</Label>
                      {c.naAllowed && <Label className="flex items-center gap-1 whitespace-nowrap text-xs font-normal"><RadioGroupItem value="NA" /> NA</Label>}
                      <Label className="flex items-center gap-1 whitespace-nowrap text-xs font-normal"><RadioGroupItem value="NONE" /> Not ticked</Label>
                    </RadioGroup>
                  </div>
                );
              })}
            </div>
          </div>

          {missing.length > 0 ? (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <div className="flex items-center gap-2 font-medium"><AlertTriangle size={15} /> Not complete on the paper</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-6 text-xs">
                {missing.map((m) => <li key={m}>{m}</li>)}
              </ul>
              <p className="mt-1 text-xs">You can still close the permit; what is missing is recorded with the closure. Outcome: {outcome}.</p>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              <CheckCircle2 size={15} /> Every signature and closure tick is there. Outcome: {outcome}.
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {alertCount > 0 ? (
              <Button type="button" variant="outline" className="border-amber-300 text-amber-900" aria-haspopup="dialog"
                onClick={() => setAlertsOpen(true)}>
                <AlertTriangle size={14} aria-hidden /> {alertCount} alert{alertCount === 1 ? "" : "s"}
              </Button>
            ) : <span />}
            <Button type="button" onClick={close} disabled={!canClose}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />} Close the permit
            </Button>
          </div>
        </CardContent>
      </Card>
      <AlertsDialog open={alertsOpen && alertCount > 0} onOpenChange={setAlertsOpen}
        title={`${alertCount} alert${alertCount === 1 ? "" : "s"} on the closed paper`}
        description="None of these stops the closure. Read them, close this and close the permit; correct anything that was misread first.">
        {missing.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <div className="font-medium">Not ticked or not signed on the paper ({missing.length})</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}
        {scan.warnings.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
            <div className="font-medium">Paper no. and dates</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{scan.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        )}
      </AlertsDialog>
    </div>
  );
}

function serialAlert(serialNo: string): string {
  return `This permit was digitised from paper no. ${serialNo}. Check that this is that paper, or correct the number if it was misread. It does not stop the closure.`;
}
