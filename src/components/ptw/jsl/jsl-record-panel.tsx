"use client";

// The JSL Common Work Permit as recorded on one permit (GET /api/ptw/{id}/form):
// a read-only copy of the paper, in its order, plus the one section that stays
// live while the permit runs — the gas test log (POST /api/ptw/{id}/form/gas-tests,
// which also feeds the platform's own gas readings and auto-suspends on a bad
// reading). Signatures say whether they were given on paper or in the tool.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, Loader2, Plus, Star, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { readApiError } from "@/lib/client-errors";
import { cn } from "@/lib/utils";
import {
  CHECKLIST_SIGNATURE_KEYS, SIGNATURE_KEYS, SECTION_LABEL, issuesBySection, num, plantTimeText, shiftLabel,
  type JslDefinition, type PermitFormView,
} from "@/lib/ptw/jsl-cwp";
import { FormAlerts } from "./jsl-alerts";
import { HandoverRules } from "./jsl-permit-form";

type View = Extract<PermitFormView, { format: string }>;

const TERMINAL = ["CLOSED", "CANCELLED", "REJECTED"];

type ScanFile = { id: string; fileName: string; mimeType: string };

/** The scanned paper the permit was digitised from (attachments of category SOURCE_SCAN), and
 *  the closed paper it was closed from (CLOSURE_SCAN). */
function PaperOriginal({ permitId, closed }: { permitId: string; closed: boolean }) {
  const [files, setFiles] = useState<ScanFile[] | null>(null);
  const [closure, setClosure] = useState<ScanFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    fetch(`/api/ptw/${permitId}/attachments`)
      .then(async (r) => {
        if (!r.ok) throw new Error(await readApiError(r, "The scanned paper could not be listed"));
        const j = await r.json();
        const all = (j.items ?? []) as (ScanFile & { category: string })[];
        if (off) return;
        // listed newest first; pages were uploaded in order
        setFiles(all.filter((a) => a.category === "SOURCE_SCAN").reverse());
        setClosure(all.filter((a) => a.category === "CLOSURE_SCAN").reverse());
      })
      .catch((e: Error) => { if (!off) setError(e.message); });
    return () => { off = true; };
    // Listed again once the permit is closed from the paper, so the closed paper shows.
  }, [permitId, closed]);

  async function openFile(id: string) {
    // Open the tab now (inside the click) so a popup blocker lets it through.
    const tab = window.open("", "_blank");
    setOpening(id);
    setError(null);
    try {
      const r = await fetch(`/api/ptw/${permitId}/attachments/${id}/download?inline=1`);
      if (!r.ok) throw new Error(await readApiError(r, "The scan could not be opened"));
      const { url } = await r.json();
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e: any) {
      tab?.close();
      setError(e?.message ?? "The scan could not be opened");
    } finally {
      setOpening(null);
    }
  }

  if (files === null && !error) return null;
  const row = (label: string, list: ScanFile[], none: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-slate-600">{label}:</span>
      {list.length === 0 && <span className="text-xs text-slate-500">{none}</span>}
      {list.map((f, i) => (
        <Button key={f.id} type="button" size="sm" variant="outline" className="h-7" disabled={opening === f.id}
          onClick={() => openFile(f.id)} title={f.fileName}>
          {opening === f.id ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
          {f.mimeType === "application/pdf" ? "PDF" : list.length === 1 ? "Scan" : `Page ${i + 1}`}
        </Button>
      ))}
    </div>
  );
  return (
    <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
      {files && row("Original paper permit", files, "no scan is attached to this permit.")}
      {(closed || closure.length > 0) && row("Closed paper permit", closure, "no scan of the closed paper is attached.")}
      {error && <span className="text-xs text-amber-800">{error}</span>}
    </div>
  );
}

const when = plantTimeText;

export function JslRecordPanel({ permitId, status, view, canAddGasTest }: {
  permitId: string;
  status: string;
  view: View;
  canAddGasTest: boolean;
}) {
  const def = view.definition;
  if (!def) return null;
  const r = view.record;
  const typeLabels = r.workTypes.map((c) => def.workTypes.find((w) => w.code === c)?.label ?? c);
  const errs = view.issues.filter((i) => i.severity === "error");

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <FileText size={16} className="text-slate-500" /> {def.header.title}
          <Badge className="border-slate-200 bg-slate-100 text-[10px] text-slate-700">
            {view.source === "PAPER_SCAN" ? "Digitised from paper" : "Raised in the tool"}
          </Badge>
          {view.paperSerialNo && <Badge className="border-slate-200 bg-white text-[10px] text-slate-700">Paper no. {view.paperSerialNo}</Badge>}
          {view.lateSubmitted && <Badge className="border-amber-300 bg-amber-50 text-[10px] text-amber-800">Late submitted</Badge>}
        </CardTitle>
        <CardDescription className="text-xs">
          {def.header.organisation}{r.docDate ? ` · Dated ${r.docDate.split("-").reverse().join("/")} on the paper` : ""}
          {def.units.length > 0 ? ` · Unit ${r.unit ?? "—"}` : ""} · Shift {shiftLabel(def, r.shift)}
          {def.hasDepartment ? ` · Department ${r.department ?? "—"}` : ""}
          {def.hasContractor ? ` · Contractor / agency ${r.contractorAgency ?? "none"}` : ""}
          {view.digitisedBy ? ` · digitised by ${view.digitisedBy}` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {view.source === "PAPER_SCAN" && <PaperOriginal permitId={permitId} closed={!!view.closedFromPaper} />}
        <div>
          <div className="text-xs font-medium text-slate-500">Type of work</div>
          <div className="text-slate-800">
            {typeLabels.join(", ") || "—"}{r.otherWorkType ? ` (${r.otherWorkType})` : ""}
          </div>
        </div>

        {(errs.length > 0 || (view.scanWarnings?.length ?? 0) > 0) && (
          <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {errs.length > 0 && (
              <>
                <div className="flex items-center gap-1.5 font-medium"><AlertTriangle size={13} /> Open points on the form</div>
                {Object.entries(issuesBySection(errs)).map(([sec, list]) => (
                  <div key={sec}><span className="font-medium">{SECTION_LABEL[sec] ?? sec}:</span> {list.map((i) => i.message).join(" ")}</div>
                ))}
              </>
            )}
            {view.scanWarnings && view.scanWarnings.length > 0 && (
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs text-amber-900">
                    Notes from digitising the paper ({view.scanWarnings.length}) <ChevronDown size={12} />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="list-disc pl-5">{view.scanWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                </CollapsibleContent>
              </Collapsible>
            )}
          </div>
        )}

        <SubSection title="Safety checks">
          <Table>
            <TableBody>
              {def.safetyChecks.map((c) => {
                const a = r.safetyChecks[c.code];
                return (
                  <TableRow key={c.code}>
                    <TableCell className="w-8 py-1.5 text-slate-500">{c.no}</TableCell>
                    <TableCell className="py-1.5">
                      {c.text}
                      {a?.detail && <div className="text-xs text-slate-500">{c.detail}: {a.detail}</div>}
                    </TableCell>
                    <TableCell className="w-16 py-1.5 text-right"><Answer v={a?.answer ?? null} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </SubSection>

        {(r.loto.rows.length > 0 || r.loto.sheetAttached) && (
          <SubSection title={`${def.lotoHeading ?? "LOTO / isolation"}${r.loto.sheetAttached ? ` · sheet attached: ${r.loto.sheetAttached === "YES" ? "Yes" : "No"}` : ""}`}>
            {r.loto.rows.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow><TableHead>{def.lotoHeading ? "Energy source / equipment" : "Control"}</TableHead><TableHead>Lock no.</TableHead><TableHead>Tagged</TableHead><TableHead>Remarks</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {r.loto.rows.map((x, i) => (
                    <TableRow key={i}>
                      <TableCell>{x.control}{x.controlType ? <span className="text-xs text-slate-500"> · {def.lotoControlTypes.find((t) => t.code === x.controlType)?.label ?? x.controlType}</span> : null}</TableCell>
                      <TableCell>{x.lockNo ?? "—"}</TableCell>
                      <TableCell>{x.tagged ?? "—"}</TableCell>
                      <TableCell className="text-xs text-slate-600">{x.remarks ?? ""}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SubSection>
        )}

        <GasLog permitId={permitId} def={def} view={view} canAdd={canAddGasTest && !TERMINAL.includes(status)} />

        <SubSection title={`Persons on the job (${r.persons.length})`}>
          {r.persons.length === 0 ? <div className="text-slate-500">None listed.</div> : (
            <div className="flex flex-wrap gap-1.5">
              {r.persons.map((p, i) => (
                <Badge key={i} className="border-slate-200 bg-white font-normal text-slate-700">
                  {p.name}{p.htFit ? ` · ${def.heightFitLabel ?? "Ht fit"}` : ""}
                  {p.signed === true ? " · signed" : p.signed === false ? " · not signed" : ""}
                </Badge>
              ))}
            </div>
          )}
        </SubSection>

        <SubSection title="Signatures">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Signatory</TableHead><TableHead>Name</TableHead>
                {def.signatoryDepartments && <TableHead>Department</TableHead>}
                <TableHead>When</TableHead><TableHead>How</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                ...SIGNATURE_KEYS.map((s) => ({ key: s.key, label: s.label, prefix: s.part === "closure" ? "Closure · " : "" })),
                // "Checklist verified by" under the back side: shown once the paper had them signed.
                ...CHECKLIST_SIGNATURE_KEYS.filter((s) => view.signatures[s.key])
                  .map((s) => ({ key: s.key, label: s.label, prefix: "Checklist verified by · " })),
              ].map((s) => {
                const sig = view.signatures[s.key];
                return (
                  <TableRow key={s.key}>
                    <TableCell className="py-1.5"><span className="text-xs text-slate-500">{s.prefix}</span>{s.label}</TableCell>
                    <TableCell className="py-1.5">{sig ? sig.name ?? sig.writtenName ?? "—" : <span className="text-slate-400">Not yet</span>}</TableCell>
                    {def.signatoryDepartments && <TableCell className="py-1.5 text-xs">{sig?.department ?? ""}</TableCell>}
                    <TableCell className="py-1.5 text-xs">{sig ? when(sig.at) : ""}</TableCell>
                    <TableCell className="py-1.5 text-xs text-slate-600">
                      {sig ? (sig.source === "PAPER" ? "Signed on paper" : sig.hasImage ? "Signed in the tool" : "Approved in the tool") : ""}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </SubSection>

        <BackSide def={def} view={view} />

        {view.record.closure?.receiverItems && Object.keys(view.record.closure.receiverItems).length > 0 && (
          <SubSection title={def.closureHeading}>
            <div className="grid gap-1 sm:grid-cols-2">
              {def.closureItems.map((c) => (
                <div key={c.code} className="flex items-center justify-between gap-2 text-sm">
                  <span>{c.text}</span><Answer v={view.record.closure?.receiverItems?.[c.code] ?? null} />
                </div>
              ))}
            </div>
          </SubSection>
        )}

        {view.handover.length > 0 && (
          <SubSection title={def.handoverHeading}>
            <HandoverRules def={def} />
            <Table>
              <TableHeader>
                <TableRow><TableHead>Date</TableHead><TableHead>From</TableHead><TableHead>To</TableHead><TableHead>Receiver</TableHead><TableHead>Issuer</TableHead><TableHead /></TableRow>
              </TableHeader>
              <TableBody>
                {view.handover.map((h, i) => (
                  <TableRow key={i}>
                    <TableCell>{h.date ?? "—"}</TableCell>
                    <TableCell>{h.timeFrom ?? "—"}</TableCell>
                    <TableCell>{h.timeTo ?? "—"}</TableCell>
                    <TableCell>{h.receiverName ?? "—"}{h.source === "PAPER" && h.receiverSigned === false ? <span className="text-xs text-amber-700"> · not signed</span> : null}</TableCell>
                    <TableCell>{h.issuerName ?? "—"}{h.source === "PAPER" && h.issuerSigned === false ? <span className="text-xs text-amber-700"> · not signed</span> : null}</TableCell>
                    <TableCell className="text-xs text-slate-500">{h.source === "PAPER" ? "On paper" : h.status ? h.status.toLowerCase() : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </SubSection>
        )}

        <FormAlerts def={def} />
      </CardContent>
    </Card>
  );
}

function SubSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      {children}
    </div>
  );
}

function Answer({ v }: { v: string | null }) {
  if (!v) return <span className="text-xs text-slate-400">—</span>;
  const tone = v === "YES" || v === "DONE" ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : v === "NO" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-slate-200 bg-slate-50 text-slate-700";
  const label = v === "YES" ? "Yes" : v === "NO" ? "No" : v === "DONE" ? "Done" : "NA";
  return <Badge className={cn("text-[10px]", tone)}>{label}</Badge>;
}

function BackSide({ def, view }: { def: JslDefinition; view: View }) {
  const blocks = view.applicableBlocks.map((c) => def.blocks.find((b) => b.code === c)).filter(Boolean) as JslDefinition["blocks"];
  return (
    <SubSection title="Back side: precautions checklist">
      <div className="space-y-1.5">
        {blocks.map((b) => {
          const ans = view.record.backSide[b.code] ?? {};
          const done = b.items.filter((i) => ans[i.code]?.answer).length;
          return (
            <Collapsible key={b.code} className="rounded-md border border-slate-200">
              <CollapsibleTrigger asChild>
                <Button type="button" variant="bare" size="bare"
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50">
                  <span className="font-medium text-slate-800">({b.code}) {b.title}</span>
                  <span className={cn("flex items-center gap-1 text-xs", done === b.items.length ? "text-emerald-700" : "text-amber-700")}>
                    {done} of {b.items.length} ticked <ChevronDown size={12} />
                  </span>
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <Table>
                  <TableBody>
                    {b.items.map((it) => (
                      <TableRow key={it.code}>
                        <TableCell className="w-10 py-1.5 text-xs text-slate-500">{it.code}</TableCell>
                        <TableCell className="py-1.5">
                          <span className="inline-flex items-start gap-1">
                            {it.critical && <Star size={11} className="mt-1 shrink-0 fill-amber-500 text-amber-500" aria-label="Critical" />}
                            {it.text}
                          </span>
                          {ans[it.code]?.remark && <div className="text-xs text-slate-500">{ans[it.code]?.remark}</div>}
                        </TableCell>
                        <TableCell className="w-16 py-1.5 text-right"><Answer v={ans[it.code]?.answer ?? null} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
        {view.record.otherPrecautions && (
          <div className="text-xs text-slate-600"><span className="font-medium">{def.otherPrecautionsHeading ?? "Other precautions"}:</span> {view.record.otherPrecautions}</div>
        )}
        {view.source === "PAPER_SCAN" && typeof view.record.allBlocksCompleted === "boolean" && (
          <div className="text-xs text-slate-600">
            <span className="font-medium">{def.checklistCompletedLabel ?? "All applicable blocks completed"}:</span>{" "}
            {view.record.allBlocksCompleted ? "ticked on the paper" : "not ticked on the paper"}
          </div>
        )}
      </div>
    </SubSection>
  );
}

const TOXIC = ["CO", "H2S", "SO2", "NH3", "CL2"];

function GasLog({ permitId, def, view, canAdd }: { permitId: string; def: JslDefinition; view: View; canAdd: boolean }) {
  const router = useRouter();
  const rows = view.record.gasLog;
  const [open, setOpen] = useState(false);
  const [o2, setO2] = useState("");
  const [lel, setLel] = useState("");
  const [gas, setGas] = useState("");
  const [ppm, setPpm] = useState("");
  const [tlv, setTlv] = useState("");
  const [tester, setTester] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/ptw/${permitId}/form/gas-tests`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          o2: num(o2), lel: num(lel), toxicGas: gas || null, toxicPpm: gas ? num(ppm) : null,
          toxicTlv: gas ? num(tlv) : null, testerName: tester.trim(),
        }),
      });
      if (!res.ok) {
        setMsg({ tone: "bad", text: await readApiError(res, "The reading could not be saved") });
        return;
      }
      const j = await res.json();
      setMsg(j.ok
        ? { tone: "ok", text: "Recorded. Within limits." }
        : { tone: "bad", text: `Recorded, outside limits: ${j.problems.join("; ")}.${j.autoSuspended ? " The permit has been suspended." : ""}` });
      setO2(""); setLel(""); setGas(""); setPpm(""); setTlv("");
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <SubSection title={def.gasHeading ?? "Gas test / atmosphere log"}>
      {rows.length === 0 ? <div className="text-slate-500">No readings recorded.</div> : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead><TableHead>O2 %</TableHead><TableHead>LEL %</TableHead><TableHead>Toxic</TableHead>
              <TableHead>Tester</TableHead><TableHead>Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((g, i) => {
              const v = view.gasVerdicts[i];
              return (
                <TableRow key={i} className={cn(v && !v.ok && "bg-rose-50")}>
                  <TableCell className="text-xs">{when(g.at)}<div className="text-slate-500">{g.phase === "BEFORE_ISSUE" ? "Before issue" : g.phase === "EXTENSION" ? "Extension" : "Re-test"}</div></TableCell>
                  <TableCell>{g.o2 ?? "—"}</TableCell>
                  <TableCell>{g.lel ?? "—"}</TableCell>
                  <TableCell className="text-xs">{g.toxicGas ? `${g.toxicGas} ${g.toxicPpm ?? "—"} ppm (TLV ${g.toxicTlv ?? "?"})` : "—"}</TableCell>
                  <TableCell className="text-xs">{g.testerName ?? "—"}</TableCell>
                  <TableCell className="text-xs">
                    {v ? (v.ok ? <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 size={12} /> OK</span>
                      : <span className="flex items-start gap-1 text-rose-700"><XCircle size={12} className="mt-0.5 shrink-0" /> {v.problems.join("; ")}</span>) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {msg && <div className={cn("text-xs", msg.tone === "ok" ? "text-emerald-700" : "text-rose-700")}>{msg.text}</div>}
      {canAdd && !open && (
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}><Plus size={14} /> Add gas reading</Button>
      )}
      {canAdd && open && (
        <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs text-slate-600">
            O2 {def.gasLimits.o2Min}–{def.gasLimits.o2Max} % · LEL {view.record.workTypes.includes("HOT_WORK") ? `${def.gasLimits.lelHotWorkMax} % (hot work)` : `≤ ${def.gasLimits.lelOtherMax} %`} · toxic gas below TLV. A reading outside the limits suspends an active permit.
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <div><Label className="text-[11px]">O2 %</Label><Input inputMode="decimal" value={o2} onChange={(e) => setO2(e.target.value)} /></div>
            <div><Label className="text-[11px]">LEL %</Label><Input inputMode="decimal" value={lel} onChange={(e) => setLel(e.target.value)} /></div>
            <div><Label className="text-[11px]">Gas tester</Label><Input value={tester} maxLength={120} onChange={(e) => setTester(e.target.value)} /></div>
            <div>
              <Label className="text-[11px]">Toxic gas</Label>
              <Select value={gas} aria-label="Toxic gas" onValueChange={(g) => { setGas(g); setTlv(g ? String(def.toxicGasDefaultTlvPpm[g] ?? "") : ""); }}>
                <SelectItem value="">None</SelectItem>
                {TOXIC.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
              </Select>
            </div>
            <div><Label className="text-[11px]">ppm</Label><Input inputMode="decimal" value={ppm} disabled={!gas} onChange={(e) => setPpm(e.target.value)} /></div>
            <div><Label className="text-[11px]">TLV ppm</Label><Input inputMode="decimal" value={tlv} disabled={!gas} onChange={(e) => setTlv(e.target.value)} /></div>
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={save} disabled={busy || !tester.trim() || num(o2) === null || num(lel) === null}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Record reading
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}
    </SubSection>
  );
}
