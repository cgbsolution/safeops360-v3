"use client";

// Archive / restore, and the narrow permanent delete. Archive is the normal
// way to retire a plant: every record stays, the plant just leaves the
// pickers. Delete is for a plant added by mistake — it is refused while any
// record or person still points at the plant, and lists exactly what.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Loader2, SearchCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { plantApi, type PlantDetail, type PlantUsage } from "@/lib/plants/plant-admin";

export function PlantRemoveTab({ plant }: { plant: PlantDetail }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [usage, setUsage] = useState<PlantUsage | null>(null);
  const [checking, setChecking] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const canRemove = plant.caps.canRemove;

  async function archive() {
    setBusy(true);
    setError(null);
    try {
      await plantApi(`/${plant.id}/archive`, { method: "POST", json: { reason: reason.trim() || null } });
      toast({ title: `${plant.code} archived`, variant: "success" });
      setArchiveOpen(false);
      setReason("");
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not archive");
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    setBusy(true);
    setError(null);
    try {
      await plantApi(`/${plant.id}/restore`, { method: "POST" });
      toast({ title: `${plant.code} restored`, variant: "success" });
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not restore");
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    setChecking(true);
    setError(null);
    try {
      setUsage(await plantApi<PlantUsage>(`/${plant.id}/usage`));
    } catch (e: any) {
      setError(e?.message ?? "Could not check what is linked");
    } finally {
      setChecking(false);
    }
  }

  async function destroy() {
    setBusy(true);
    setError(null);
    try {
      await plantApi(`/${plant.id}?confirm=${encodeURIComponent(typed.trim())}`, { method: "DELETE" });
      toast({ title: `${plant.code} deleted`, variant: "success" });
      setDeleteOpen(false);
      router.push("/facilities/plants");
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not delete");
      setDeleteOpen(false);
      await check();
    } finally {
      setBusy(false);
    }
  }

  if (!canRemove) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-slate-500">
          Archiving or deleting a plant needs the Facility delete right (System Admin, Admin or Facilities Manager).
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 lg:col-span-2">{error}</div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-base">
            <Archive size={16} className="text-slate-500" /> {plant.archived ? "Restore plant" : "Archive plant"}
          </CardTitle>
          <CardDescription>
            {plant.archived
              ? "Bring the plant back into plant pickers, the plant switcher and the Consolidated Dashboard."
              : "The safe way to retire a plant. Every record stays and can still be opened, but the plant disappears from plant pickers, the plant switcher and the Consolidated Dashboard. You can restore it at any time."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {plant.archived ? (
            <Button onClick={restore} disabled={busy}>
              <ArchiveRestore size={16} className="mr-1" /> Restore {plant.code}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setArchiveOpen(true)} disabled={busy}>
              <Archive size={16} className="mr-1" /> Archive {plant.code}
            </Button>
          )}
        </CardContent>
      </Card>

      <Card className="border-rose-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-base text-rose-700">
            <Trash2 size={16} /> Delete permanently
          </CardTitle>
          <CardDescription>
            Only for a plant added by mistake. It is allowed when nothing but the plant&apos;s own setup points at it: its areas,
            departments, access, settings and factory profile go with it. Any record, or anyone based here, blocks the delete.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button variant="outline" onClick={check} disabled={checking || busy}>
            {checking ? <Loader2 size={16} className="mr-1 animate-spin" /> : <SearchCheck size={16} className="mr-1" />}
            Check what is linked
          </Button>

          {usage ? (
            usage.deletable ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  No records use this plant, so it can be deleted.
                </div>
                {usage.setup.length ? (
                  <div className="text-sm">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Removed with it</div>
                    <ul className="space-y-0.5 text-slate-700">
                      {usage.setup.map((u) => (
                        <li key={u.table} className="flex justify-between gap-3">
                          <span>{u.label}</span>
                          <span className="tabular-nums text-slate-500">{u.count}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <Button
                  variant="destructive"
                  onClick={() => {
                    setTyped("");
                    setDeleteOpen(true);
                  }}
                  disabled={busy}
                >
                  <Trash2 size={16} className="mr-1" /> Delete {plant.code}…
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  This plant is in use, so it can&apos;t be deleted. Archive it instead.
                </div>
                <div className="text-sm">
                  <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">What still uses it</div>
                  <ul className="max-h-64 space-y-0.5 overflow-auto text-slate-700">
                    {usage.blockers.map((u) => (
                      <li key={u.table} className="flex justify-between gap-3">
                        <span>{u.label}</span>
                        <span className="tabular-nums text-slate-500">{u.count.toLocaleString("en-IN")}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive {plant.code}?</DialogTitle>
            <DialogDescription>
              {plant.shortName} will leave every plant picker. Records stay, and people based here keep their accounts. You can
              restore it later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="archive-reason" className="text-xs font-medium text-slate-600">
              Reason (optional, kept in the audit trail)
            </Label>
            <Textarea id="archive-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Site closed in March 2026" />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setArchiveOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={archive} disabled={busy}>
              {busy ? "Archiving…" : "Archive plant"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-rose-700">Delete {plant.code} permanently?</DialogTitle>
            <DialogDescription>
              This can&apos;t be undone. The plant and its own setup are removed. Type the plant code{" "}
              <span className="font-mono font-semibold text-slate-800">{plant.code}</span> to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={plant.code} className="font-mono" aria-label="Plant code" autoFocus />
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setDeleteOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={destroy} disabled={busy || typed.trim().toUpperCase() !== plant.code.toUpperCase()}>
              {busy ? "Deleting…" : "Delete permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
