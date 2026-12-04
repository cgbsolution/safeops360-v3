"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserPicker } from "@/components/ui/user-picker";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { plantApi, type PlantArea, type PlantDetail } from "@/lib/plants/plant-admin";

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

export function PlantAreasTab({ plant }: { plant: PlantDetail }) {
  const router = useRouter();
  const { toast } = useToast();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canEdit = plant.caps.canUpdate;

  async function run<T>(fn: () => Promise<T>, ok?: (r: T) => string | null) {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      const msg = ok?.(r);
      if (msg) toast({ title: msg, variant: "success" });
      router.refresh();
      return true;
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const add = () =>
    run(
      () => plantApi<{ added: string[]; skipped: string[] }>(`/${plant.id}/areas`, { method: "POST", json: { names: lines(draft) } }),
      (r) => {
        setDraft("");
        const bits = [`${r.added.length} area(s) added`];
        if (r.skipped.length) bits.push(`${r.skipped.length} already existed`);
        return bits.join(", ");
      }
    );

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Areas</CardTitle>
          <CardDescription>
            The places inside this plant that observations, permits, HIRA and incidents are logged against. An area that records
            already use can be renamed but not deleted.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
          ) : null}
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <Table className="w-full text-sm">
              <TableHeader className="bg-slate-50">
                <TableRow className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <TableHead className="px-3 py-2">Area</TableHead>
                  <TableHead className="px-3 py-2">Owner</TableHead>
                  <TableHead className="px-3 py-2 text-right">Used by</TableHead>
                  <TableHead className="px-3 py-2" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {plant.areas.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="px-3 py-8 text-center text-sm text-slate-400">
                      No areas yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  plant.areas.map((a) => <AreaRow key={a.id} area={a} plantId={plant.id} canEdit={canEdit} busy={busy} run={run} />)
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add areas</CardTitle>
            <CardDescription>One per line. Names already here are skipped.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Label htmlFor="add-areas" className="sr-only">
              New areas
            </Label>
            <Textarea
              id="add-areas"
              rows={6}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={"Melt Shop\nRolling Mill\nUtilities Block"}
              disabled={busy}
            />
            <Button onClick={add} disabled={busy || lines(draft).length === 0}>
              <Plus size={16} className="mr-1" /> Add {lines(draft).length > 1 ? `${lines(draft).length} areas` : "area"}
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function AreaRow({
  area,
  plantId,
  canEdit,
  busy,
  run,
}: {
  area: PlantArea;
  plantId: string;
  canEdit: boolean;
  busy: boolean;
  run: <T>(fn: () => Promise<T>, ok?: (r: T) => string | null) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(area.name);

  const rename = async () => {
    const done = await run(
      () => plantApi(`/${plantId}/areas/${area.id}`, { method: "PATCH", json: { name } }),
      () => "Area renamed"
    );
    if (done) setEditing(false);
  };

  const setOwner = (userId: string | null) =>
    run(
      () =>
        plantApi(`/${plantId}/areas/${area.id}`, {
          method: "PATCH",
          json: userId ? { ownerUserId: userId } : { clearOwner: true },
        }),
      () => (userId ? "Area owner set" : "Area owner cleared")
    );

  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete area “${area.name}”?`, description: "Nothing uses it yet, so it can be removed.", confirmLabel: "Delete", destructive: true }))) return;
    await run(() => plantApi(`/${plantId}/areas/${area.id}`, { method: "DELETE" }), () => "Area deleted");
  };

  return (
    <TableRow className="border-t border-slate-100">
      <TableCell className="px-3 py-2">
        {editing ? (
          <div className="flex items-center gap-1.5">
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8" aria-label="Area name" autoFocus />
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={rename} disabled={busy || name.trim().length < 2} aria-label="Save">
              <Check size={14} />
            </Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setEditing(false); setName(area.name); }} aria-label="Cancel">
              <X size={14} />
            </Button>
          </div>
        ) : (
          <span className="font-medium text-slate-800">{area.name}</span>
        )}
      </TableCell>
      <TableCell className="min-w-[220px] px-3 py-2">
        {canEdit ? (
          <UserPicker value={area.ownerUserId} onChange={(id) => setOwner(id)} placeholder="No owner" disabled={busy} className="min-h-8 py-1" />
        ) : (
          <span className="text-xs text-slate-600">{area.ownerName ?? "—"}</span>
        )}
      </TableCell>
      <TableCell className="px-3 py-2 text-right text-xs tabular-nums text-slate-600">
        {area.usage ? `${area.usage.toLocaleString("en-IN")} record${area.usage === 1 ? "" : "s"}` : "—"}
      </TableCell>
      <TableCell className="px-3 py-2 text-right">
        {canEdit && !editing ? (
          <div className="flex justify-end gap-1">
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditing(true)} disabled={busy} aria-label={`Rename ${area.name}`}>
              <Pencil size={14} />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-rose-600 hover:bg-rose-50"
              onClick={remove}
              disabled={busy || area.usage > 0}
              title={area.usage > 0 ? "Records use this area; rename it instead" : `Delete ${area.name}`}
              aria-label={`Delete ${area.name}`}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
