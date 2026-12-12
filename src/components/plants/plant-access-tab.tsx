"use client";

// Who can reach this plant: people whose home plant it is, plus people given
// extra access. Extra access re-uses a role the person already holds, scoped to
// this plant — it adds the plant to what they see, never new permissions.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Home, Info, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { UserPicker } from "@/components/ui/user-picker";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { humanize, parseApiDate, APP_TIME_ZONE } from "@/lib/utils";
import { plantApi, type PlantDetail, type PlantPerson } from "@/lib/plants/plant-admin";

function fmtDate(iso: string | null) {
  return iso ? parseApiDate(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: APP_TIME_ZONE }) : "—";
}

function PersonCell({ p }: { p: PlantPerson }) {
  return (
    <div>
      <div className="font-medium text-slate-800">{p.name}</div>
      <div className="text-xs text-slate-400">{[p.designation, p.email].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

export function PlantAccessTab({ plant }: { plant: PlantDetail }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canManage = plant.caps.canManageAccess;

  async function revoke(id: string, name: string) {
    if (!(await confirmDialog({ title: `Remove ${name}'s access?`, description: `${name} will no longer see ${plant.code} (unless a role of theirs covers every plant).`, confirmLabel: "Remove access", destructive: true }))) return;
    setBusy(true);
    setError(null);
    try {
      await plantApi(`/${plant.id}/access/${id}`, { method: "DELETE" });
      toast({ title: "Access removed", variant: "success" });
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not remove access");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
        <Info size={16} className="mt-0.5 shrink-0 text-slate-400" />
        <p>
          People see their home plant and any plant they&apos;re given access to here. Someone whose role covers <em>all plants</em>{" "}
          (for example System Admin or HSE Manager) already sees every plant, so they don&apos;t need to be added.
          {canManage ? null : " Changing access needs the user-administration right."}
        </p>
      </div>
      {error ? <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div> : null}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">Extra access ({plant.grants.length})</CardTitle>
            <CardDescription>People based at another plant who also work here.</CardDescription>
          </div>
          {canManage && !plant.archived ? <AddPersonDialog plantId={plant.id} plantCode={plant.code} /> : null}
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <Table className="w-full text-sm">
              <TableHeader className="bg-slate-50">
                <TableRow className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <TableHead className="px-3 py-2">Person</TableHead>
                  <TableHead className="px-3 py-2">Acts here as</TableHead>
                  <TableHead className="px-3 py-2">Given</TableHead>
                  <TableHead className="px-3 py-2" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {plant.grants.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="px-3 py-6 text-center text-sm text-slate-400">
                      Nobody from another plant has been given access.
                    </TableCell>
                  </TableRow>
                ) : (
                  plant.grants.map((g) => (
                    <TableRow key={g.id} className="border-t border-slate-100">
                      <TableCell className="px-3 py-2">
                        <PersonCell p={g.user} />
                      </TableCell>
                      <TableCell className="px-3 py-2 text-xs text-slate-600">{g.roleName}</TableCell>
                      <TableCell className="px-3 py-2 text-xs text-slate-500">{fmtDate(g.assignedAt)}</TableCell>
                      <TableCell className="px-3 py-2 text-right">
                        {canManage ? (
                          <Button size="sm" variant="ghost" className="h-8 text-xs text-rose-600 hover:bg-rose-50" onClick={() => revoke(g.id, g.user.name)} disabled={busy}>
                            <X size={14} className="mr-1" /> Remove
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-base">
            <Home size={16} className="text-slate-500" /> Home plant ({plant.homeUsers.length}
            {plant.homeUsers.length === 500 ? "+" : ""})
          </CardTitle>
          <CardDescription>People based at this plant. Move someone to another plant from their user profile.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="max-h-[480px] overflow-auto rounded-lg border border-slate-200">
            <Table className="w-full text-sm">
              <TableHeader className="sticky top-0 bg-slate-50">
                <TableRow className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <TableHead className="px-3 py-2">Person</TableHead>
                  <TableHead className="px-3 py-2">Department</TableHead>
                  <TableHead className="px-3 py-2">Role</TableHead>
                  <TableHead className="px-3 py-2" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {plant.homeUsers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="px-3 py-6 text-center text-sm text-slate-400">
                      Nobody has this as their home plant yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  plant.homeUsers.map((u) => (
                    <TableRow key={u.id} className="border-t border-slate-100">
                      <TableCell className="px-3 py-2">
                        <PersonCell p={u} />
                      </TableCell>
                      <TableCell className="px-3 py-2 text-xs text-slate-600">{u.department ?? "—"}</TableCell>
                      <TableCell className="px-3 py-2 text-xs text-slate-600">{humanize(u.role)}</TableCell>
                      <TableCell className="px-3 py-2 text-right">
                        {canManage ? (
                          <Button asChild size="sm" variant="ghost" className="h-8 text-xs">
                            <Link href={`/configuration/users/${u.id}/edit`}>Edit user</Link>
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function AddPersonDialog({ plantId, plantCode }: { plantId: string; plantCode: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [mode, setMode] = useState<"grant" | "home">("grant");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!userId) return;
    setBusy(true);
    setError(null);
    try {
      const r = await plantApi<{ roleName?: string }>(`/${plantId}/access`, { method: "POST", json: { userId, mode } });
      toast({
        title: mode === "home" ? `Home plant changed to ${plantCode}` : "Access given",
        description: mode === "grant" && r.roleName ? `They act here as ${r.roleName}.` : undefined,
        variant: "success",
      });
      setOpen(false);
      setUserId(null);
      setMode("grant");
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not add this person");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <UserPlus size={14} className="mr-1" /> Add person
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a person to {plantCode}</DialogTitle>
          <DialogDescription>They keep the role(s) they already have; this only changes which plants they work in.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label className="text-xs font-medium text-slate-600">Person</Label>
            <UserPicker value={userId} onChange={(id) => setUserId(id)} placeholder="Search by name or designation" />
          </div>
          <RadioGroup value={mode} onValueChange={(v) => setMode(v as "grant" | "home")} className="gap-3">
            <Label htmlFor="mode-grant" className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 font-normal">
              <RadioGroupItem id="mode-grant" value="grant" className="mt-0.5" />
              <span>
                <span className="block text-sm font-medium text-slate-800">Give access to this plant</span>
                <span className="block text-xs text-slate-500">Adds {plantCode} to the plants they work in; their home plant stays the same.</span>
              </span>
            </Label>
            <Label htmlFor="mode-home" className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 font-normal">
              <RadioGroupItem id="mode-home" value="home" className="mt-0.5" />
              <span>
                <span className="block text-sm font-medium text-slate-800">Make this their home plant</span>
                <span className="block text-xs text-slate-500">Moves them here; they stop seeing their old home plant unless they have access to it.</span>
              </span>
            </Label>
          </RadioGroup>
          {error ? <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!userId || busy}>
            {busy ? "Saving…" : mode === "home" ? "Move here" : "Give access"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
