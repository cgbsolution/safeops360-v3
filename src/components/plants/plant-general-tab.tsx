"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IndianRupee, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { errorMessage, plantApi, type PlantDetail } from "@/lib/plants/plant-admin";
import { PlantIdentityFields, plantFormComplete, type PlantFormValues } from "./plant-identity-fields";
import { parseApiDate, APP_TIME_ZONE } from "@/lib/utils";

function fmtDate(iso: string | null) {
  return iso ? parseApiDate(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: APP_TIME_ZONE }) : "—";
}

export function PlantGeneralTab({ plant }: { plant: PlantDetail }) {
  const router = useRouter();
  const { toast } = useToast();
  const initial: PlantFormValues = {
    code: plant.code,
    shortName: plant.shortName,
    title: plant.title,
    location: plant.location,
    state: plant.state,
    unitType: plant.unitType,
  };
  const [values, setValues] = useState<PlantFormValues>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = (Object.keys(initial) as (keyof PlantFormValues)[]).some((k) => values[k].trim() !== initial[k].trim());
  const canEdit = plant.caps.canUpdate;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await plantApi<{ profileSynced?: boolean }>(`/${plant.id}`, {
        method: "PATCH",
        json: {
          shortName: values.shortName,
          title: values.title,
          location: values.location,
          state: values.state,
          unitType: values.unitType,
        },
      });
      toast({
        title: "Plant details saved",
        description: res.profileSynced ? "The factory profile's name and state were updated to match." : undefined,
        variant: "success",
      });
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Plant details</CardTitle>
          <CardDescription>
            {canEdit
              ? "The name, location and type used everywhere this plant appears. Saved changes apply to every module."
              : "You can view these details; changing them needs the Facility update right for this plant."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <PlantIdentityFields
            values={values}
            onChange={setValues}
            unitTypes={plant.unitTypes}
            codeEditable={false}
            disabled={!canEdit || busy}
            idPrefix="edit-plant"
          />
          {error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
          ) : null}
          {canEdit ? (
            <div className="flex items-center gap-2">
              <Button onClick={save} disabled={!dirty || !plantFormComplete(values, false) || busy}>
                <Save size={16} className="mr-1" /> {busy ? "Saving…" : "Save changes"}
              </Button>
              {dirty ? (
                <Button variant="ghost" onClick={() => setValues(initial)} disabled={busy}>
                  Discard
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Record</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Added</span>
              <span className="text-slate-800">{fmtDate(plant.createdAt)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Status</span>
              <span className="text-slate-800">{plant.archived ? `Archived ${fmtDate(plant.archivedAt)}` : "Active"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Factory profile</span>
              <span className="text-slate-800">{plant.profile ? plant.profile.factoryName : "Not set up"}</span>
            </div>
          </CardContent>
        </Card>
        {plant.caps.canSetCost ? <CostCard plantId={plant.id} /> : null}
      </div>
    </div>
  );
}

// Cost-of-unsafety rates (Incident Intelligence) — the plant-level money
// figures the incident cost roll-up multiplies lost hours by.
function CostCard({ plantId }: { plantId: string }) {
  const { toast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [hourly, setHourly] = useState("");
  const [labour, setLabour] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/plants/${plantId}/cost-config`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled || !j) return;
        setHourly(j.hourlyProductionValue != null ? String(j.hourlyProductionValue) : "");
        setLabour(j.defaultLaborRate != null ? String(j.defaultLaborRate) : "");
      })
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [plantId]);

  const num = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/plants/${plantId}/cost-config`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hourlyProductionValue: num(hourly), defaultLaborRate: num(labour), currency: "INR" }),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Could not save rates"));
      toast({ title: "Cost rates saved", variant: "success" });
    } catch (e: any) {
      setError(e?.message ?? "Could not save rates");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base">
          <IndianRupee size={16} className="text-slate-500" /> Cost-of-unsafety rates
        </CardTitle>
        <CardDescription>Used to put a rupee figure on lost time from incidents at this plant.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="cost-hourly" className="text-xs font-medium text-slate-600">
            Production value per hour (₹)
          </Label>
          <Input id="cost-hourly" inputMode="decimal" value={hourly} onChange={(e) => setHourly(e.target.value)} disabled={!loaded || busy} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cost-labour" className="text-xs font-medium text-slate-600">
            Default labour rate per hour (₹)
          </Label>
          <Input id="cost-labour" inputMode="decimal" value={labour} onChange={(e) => setLabour(e.target.value)} disabled={!loaded || busy} />
        </div>
        {error ? <p className="text-xs text-rose-600">{error}</p> : null}
        <Button variant="outline" size="sm" onClick={save} disabled={!loaded || busy}>
          <Save size={14} className="mr-1" /> {busy ? "Saving…" : "Save rates"}
        </Button>
      </CardContent>
    </Card>
  );
}
