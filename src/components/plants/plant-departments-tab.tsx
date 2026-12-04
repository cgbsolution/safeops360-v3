"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { plantApi, type PlantDepartment, type PlantDetail } from "@/lib/plants/plant-admin";

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

type Run = <T>(fn: () => Promise<T>, ok?: (r: T) => string | null) => Promise<boolean>;

export function PlantDepartmentsTab({ plant }: { plant: PlantDetail }) {
  const router = useRouter();
  const { toast } = useToast();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canEdit = plant.caps.canUpdate;

  const run: Run = async (fn, ok) => {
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
  };

  const add = () =>
    run(
      () =>
        plantApi<{ added: string[]; skipped: string[] }>(`/${plant.id}/departments`, {
          method: "POST",
          json: { names: lines(draft) },
        }),
      (r) => {
        setDraft("");
        const bits = [`${r.added.length} department(s) added`];
        if (r.skipped.length) bits.push(`${r.skipped.length} already existed`);
        return bits.join(", ");
      }
    );

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Departments</CardTitle>
          <CardDescription>
            Offered on this plant&apos;s forms. Renaming a department also renames it on its people&apos;s profiles, so their
            own-department access keeps working. A department in use can be made inactive instead of deleted.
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
                  <TableHead className="px-3 py-2">Department</TableHead>
                  <TableHead className="px-3 py-2">Code</TableHead>
                  <TableHead className="px-3 py-2">Status</TableHead>
                  <TableHead className="px-3 py-2 text-right">People</TableHead>
                  <TableHead className="px-3 py-2 text-right">Records</TableHead>
                  <TableHead className="px-3 py-2" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {plant.departments.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="px-3 py-8 text-center text-sm text-slate-400">
                      No departments yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  plant.departments.map((d) => (
                    <DepartmentRow key={d.id} dept={d} plantId={plant.id} canEdit={canEdit} busy={busy} run={run} />
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add departments</CardTitle>
            <CardDescription>One per line. Names already here are skipped.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Label htmlFor="add-depts" className="sr-only">
              New departments
            </Label>
            <Textarea
              id="add-depts"
              rows={6}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={"Production\nMaintenance\nSafety"}
              disabled={busy}
            />
            <Button onClick={add} disabled={busy || lines(draft).length === 0}>
              <Plus size={16} className="mr-1" /> Add {lines(draft).length > 1 ? `${lines(draft).length} departments` : "department"}
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function DepartmentRow({
  dept,
  plantId,
  canEdit,
  busy,
  run,
}: {
  dept: PlantDepartment;
  plantId: string;
  canEdit: boolean;
  busy: boolean;
  run: Run;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(dept.name);
  const [code, setCode] = useState(dept.code ?? "");
  const inUse = dept.usage > 0 || dept.people > 0;

  const save = async () => {
    const done = await run(
      () =>
        plantApi<{ peopleRenamed: number }>(`/${plantId}/departments/${dept.id}`, {
          method: "PATCH",
          json: { name, code },
        }),
      (r) => (r.peopleRenamed ? `Department saved; ${r.peopleRenamed} person(s) moved to the new name` : "Department saved")
    );
    if (done) setEditing(false);
  };

  const toggle = () =>
    run(
      () => plantApi(`/${plantId}/departments/${dept.id}`, { method: "PATCH", json: { active: !dept.active } }),
      () => (dept.active ? "Department made inactive" : "Department reactivated")
    );

  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete department “${dept.name}”?`, description: "Nothing uses it yet, so it can be removed.", confirmLabel: "Delete", destructive: true }))) return;
    await run(() => plantApi(`/${plantId}/departments/${dept.id}`, { method: "DELETE" }), () => "Department deleted");
  };

  return (
    <TableRow className="border-t border-slate-100">
      <TableCell className="px-3 py-2">
        {editing ? (
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8" aria-label="Department name" autoFocus />
        ) : (
          <span className={dept.active ? "font-medium text-slate-800" : "font-medium text-slate-400"}>{dept.name}</span>
        )}
      </TableCell>
      <TableCell className="px-3 py-2">
        {editing ? (
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="h-8 w-28 font-mono" aria-label="Department code" maxLength={20} />
        ) : (
          <span className="font-mono text-xs text-slate-500">{dept.code ?? "—"}</span>
        )}
      </TableCell>
      <TableCell className="px-3 py-2">
        {dept.active ? (
          <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">Active</Badge>
        ) : (
          <Badge className="border-slate-300 bg-slate-100 text-slate-500">Inactive</Badge>
        )}
      </TableCell>
      <TableCell className="px-3 py-2 text-right text-xs tabular-nums text-slate-600">{dept.people || "—"}</TableCell>
      <TableCell className="px-3 py-2 text-right text-xs tabular-nums text-slate-600">{dept.usage ? dept.usage.toLocaleString("en-IN") : "—"}</TableCell>
      <TableCell className="px-3 py-2 text-right">
        {canEdit ? (
          editing ? (
            <div className="flex justify-end gap-1">
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={save} disabled={busy || name.trim().length < 2} aria-label="Save">
                <Check size={14} />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                onClick={() => {
                  setEditing(false);
                  setName(dept.name);
                  setCode(dept.code ?? "");
                }}
                aria-label="Cancel"
              >
                <X size={14} />
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-1">
              <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={toggle} disabled={busy}>
                {dept.active ? "Make inactive" : "Reactivate"}
              </Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditing(true)} disabled={busy} aria-label={`Edit ${dept.name}`}>
                <Pencil size={14} />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-rose-600 hover:bg-rose-50"
                onClick={remove}
                disabled={busy || inUse}
                title={inUse ? "In use; make it inactive instead" : `Delete ${dept.name}`}
                aria-label={`Delete ${dept.name}`}
              >
                <Trash2 size={14} />
              </Button>
            </div>
          )
        ) : null}
      </TableCell>
    </TableRow>
  );
}
