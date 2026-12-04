"use client";

// "Add plant" — creates the plant (= factory site) itself, optionally with its
// first areas and departments, then opens its settings page or goes straight
// on to the factory-profile wizard for it.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { plantApi, type PlantBase } from "@/lib/plants/plant-admin";
import { EMPTY_PLANT_FORM, PlantIdentityFields, plantFormComplete, type PlantFormValues } from "./plant-identity-fields";

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

export function NewPlantButton({ unitTypes }: { unitTypes: string[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<PlantFormValues>(EMPTY_PLANT_FORM);
  const [areas, setAreas] = useState("");
  const [departments, setDepartments] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setValues(EMPTY_PLANT_FORM);
    setAreas("");
    setDepartments("");
    setError(null);
  };

  async function submit(thenProfile: boolean) {
    setBusy(true);
    setError(null);
    try {
      const created = await plantApi<PlantBase>("", {
        method: "POST",
        json: { ...values, areas: lines(areas), departments: lines(departments) },
      });
      toast({ title: `Plant ${created.code} added`, variant: "success" });
      setOpen(false);
      reset();
      router.push(thenProfile ? `/facilities/new?siteId=${created.id}` : `/facilities/plants/${created.id}`);
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not add the plant");
    } finally {
      setBusy(false);
    }
  }

  const ready = plantFormComplete(values, true);

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus size={16} className="mr-1" /> Add plant
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a plant</DialogTitle>
          <DialogDescription>
            A plant is a factory site. Every record (observations, permits, HIRA, incidents) belongs to one. You can add
            the factory profile (buildings, workforce, licences) right after.
          </DialogDescription>
        </DialogHeader>

        <PlantIdentityFields values={values} onChange={setValues} unitTypes={unitTypes} codeEditable idPrefix="new-plant" />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="new-plant-areas" className="text-xs font-medium text-slate-600">
              Areas (optional, one per line)
            </Label>
            <Textarea
              id="new-plant-areas"
              rows={4}
              value={areas}
              onChange={(e) => setAreas(e.target.value)}
              placeholder={"Melt Shop\nRolling Mill\nUtilities Block"}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-plant-depts" className="text-xs font-medium text-slate-600">
              Departments (optional, one per line)
            </Label>
            <Textarea
              id="new-plant-depts"
              rows={4}
              value={departments}
              onChange={(e) => setDepartments(e.target.value)}
              placeholder={"Production\nMaintenance\nSafety"}
            />
          </div>
        </div>

        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
        ) : null}

        <DialogFooter className="gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" variant="outline" onClick={() => submit(true)} disabled={!ready || busy}>
            Add and set up factory profile
          </Button>
          <Button type="button" onClick={() => submit(false)} disabled={!ready || busy}>
            {busy ? "Adding…" : "Add plant"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
