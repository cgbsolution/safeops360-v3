"use client";

// "Publish config" (brief §7.1 screen 5): build the gateway payload, show the
// diff against the latest published version, and publish only after an
// explicit confirmation (POST /config/publish {gatewayId, confirm: true}).
// The server bumps the version only when the payload hash changed; the edge
// agent picks it up on its next config poll.

import * as React from "react";
import { Loader2, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { visionApi } from "@/lib/vision/api";
import type { ConfigDiff, ConfigPreview, DiffBucket, DiffEntry } from "@/lib/vision/types";

function entryLabel(e: DiffEntry): string {
  if (typeof e === "string") return e;
  const base = e.label || e.name || e.code || e.id || "item";
  return e.fields && e.fields.length ? `${base} (${e.fields.join(", ")})` : base;
}

export function diffCount(d: ConfigDiff | null | undefined): number {
  if (!d) return 0;
  let n = 0;
  for (const b of [d.cameras, d.zones, d.rules]) n += (b?.added?.length ?? 0) + (b?.removed?.length ?? 0) + (b?.changed?.length ?? 0);
  return n;
}

function Bucket({ title, b }: { title: string; b: DiffBucket | undefined }) {
  const rows: { kind: string; cls: string; items: DiffEntry[] }[] = [
    { kind: "Added", cls: "border-emerald-200 bg-emerald-50 text-emerald-800", items: b?.added ?? [] },
    { kind: "Changed", cls: "border-amber-200 bg-amber-50 text-amber-800", items: b?.changed ?? [] },
    { kind: "Removed", cls: "border-rose-200 bg-rose-50 text-rose-800", items: b?.removed ?? [] },
  ].filter((r) => r.items.length);
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</div>
      {rows.length === 0 ? (
        <div className="text-xs text-slate-400">No change</div>
      ) : (
        <ul className="space-y-1">
          {rows.flatMap((r) =>
            r.items.map((it, i) => (
              <li key={`${r.kind}-${i}`} className="flex items-start gap-2 text-xs text-slate-700">
                <Badge className={r.cls}>{r.kind}</Badge>
                <span className="min-w-0 break-words">{entryLabel(it)}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/** The diff as returned by POST /config/preview. Pure. */
export function ConfigDiffView({ preview }: { preview: ConfigPreview }) {
  const d = preview.diff ?? {};
  const total = diffCount(d);
  const changed = preview.changed ?? total > 0;
  return (
    <div className="space-y-3">
      <div className="text-sm text-slate-700">
        {changed ? (
          <>
            Publishing creates <strong>version {preview.nextVersion ?? (preview.version ?? 0) + 1}</strong>
            {preview.version ? ` (currently v${preview.version})` : " (first publish)"} with {total} change{total === 1 ? "" : "s"}.
          </>
        ) : (
          <>No changes since v{preview.version ?? 0}. Publishing would not create a new version.</>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Bucket title="Cameras" b={d.cameras} />
        <Bucket title="Zones" b={d.zones} />
        <Bucket title="Rules" b={d.rules} />
      </div>
    </div>
  );
}

export function PublishConfigButton({
  gatewayId,
  onPublished,
  size = "sm",
}: {
  gatewayId: string;
  onPublished?: () => void;
  size?: "sm" | "default";
}) {
  const [open, setOpen] = React.useState(false);
  const [preview, setPreview] = React.useState<ConfigPreview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);

  const start = async () => {
    setOpen(true);
    setPreview(null);
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      setPreview(await visionApi.previewConfig(gatewayId));
    } catch (e: any) {
      setError(e?.message ?? "Could not build the preview");
    } finally {
      setBusy(false);
    }
  };
  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await visionApi.publishConfig(gatewayId);
      setDone(r?.changed === false ? "Nothing changed; the current version stays in force." : `Published v${r?.version ?? "?"}. The gateway applies it on its next config poll.`);
      onPublished?.();
    } catch (e: any) {
      setError(e?.message ?? "Could not publish");
    } finally {
      setBusy(false);
    }
  };
  const nothing = preview && (preview.changed === false || (preview.changed === undefined && diffCount(preview.diff) === 0));
  return (
    <>
      <Button size={size} onClick={start}>
        <Send size={14} /> Publish config
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Publish gateway config</DialogTitle>
            <DialogDescription>Review what changes on the gateway before it goes live. The publish is recorded in the audit trail.</DialogDescription>
          </DialogHeader>
          {busy && !preview && !error ? (
            <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
              <Loader2 size={14} className="animate-spin" /> Building the preview…
            </div>
          ) : null}
          {preview ? <ConfigDiffView preview={preview} /> : null}
          {error ? <p className="text-sm text-rose-700">{error}</p> : null}
          {done ? <p className="text-sm text-emerald-700">{done}</p> : null}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {done ? "Close" : "Cancel"}
            </Button>
            {!done ? (
              <Button onClick={publish} disabled={busy || !preview || !!nothing}>
                {busy && preview ? <Loader2 size={14} className="animate-spin" /> : null}
                Confirm and publish
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
