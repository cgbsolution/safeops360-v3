"use client";

// The plant's own identity fields, shared by "Add plant" and the settings
// page's General tab. The name is edited as two halves (short name + full
// title) because the portal shows only the short half in the header and
// sidebar; the preview line shows how the stored name will read.

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectItem } from "@/components/ui/select";
import { INDIAN_STATES, joinPlantName } from "@/lib/plants/plant-admin";
import { UnitTypeCombobox } from "./unit-type-combobox";

export type PlantFormValues = {
  code: string;
  shortName: string;
  title: string;
  location: string;
  state: string;
  unitType: string;
};

export const EMPTY_PLANT_FORM: PlantFormValues = { code: "", shortName: "", title: "", location: "", state: "", unitType: "" };

export function plantFormComplete(v: PlantFormValues, needCode: boolean): boolean {
  return (
    (!needCode || v.code.trim().length >= 2) &&
    v.shortName.trim().length >= 2 &&
    !!v.location.trim() &&
    !!v.state.trim() &&
    !!v.unitType.trim()
  );
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor} className="text-xs font-medium text-slate-600">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-[11px] text-slate-400">{hint}</p> : null}
    </div>
  );
}

export function PlantIdentityFields({
  values,
  onChange,
  unitTypes,
  codeEditable,
  disabled,
  idPrefix = "plant",
}: {
  values: PlantFormValues;
  onChange: (next: PlantFormValues) => void;
  unitTypes: string[];
  codeEditable: boolean;
  disabled?: boolean;
  idPrefix?: string;
}) {
  const set = (k: keyof PlantFormValues, v: string) => onChange({ ...values, [k]: v });
  const states = values.state && !INDIAN_STATES.includes(values.state) ? [values.state, ...INDIAN_STATES] : INDIAN_STATES;
  const preview = values.shortName.trim() ? joinPlantName(values.shortName, values.title) : "";

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field
        label={codeEditable ? "Plant code *" : "Plant code"}
        htmlFor={`${idPrefix}-code`}
        hint={codeEditable ? "Short and unique, e.g. JSL-HSR. Used in record numbers." : "Used in record numbers, so it can't be changed."}
      >
        <Input
          id={`${idPrefix}-code`}
          value={values.code}
          onChange={(e) => set("code", e.target.value.toUpperCase().replace(/\s+/g, "-"))}
          placeholder="e.g. NW2"
          maxLength={20}
          disabled={disabled || !codeEditable}
          className="font-mono"
        />
      </Field>
      <Field label="Unit type *" htmlFor={`${idPrefix}-unit`}>
        <UnitTypeCombobox
          id={`${idPrefix}-unit`}
          value={values.unitType}
          options={unitTypes}
          onChange={(v) => set("unitType", v)}
          disabled={disabled}
        />
      </Field>
      <Field label="Plant name *" htmlFor={`${idPrefix}-short`} hint="Shown in the header, sidebar and plant pickers.">
        <Input
          id={`${idPrefix}-short`}
          value={values.shortName}
          onChange={(e) => set("shortName", e.target.value)}
          placeholder="e.g. Meridian North Works"
          maxLength={80}
          disabled={disabled}
        />
      </Field>
      <Field label="Full title (optional)" htmlFor={`${idPrefix}-title`} hint="Shown after the name on registers and reports.">
        <Input
          id={`${idPrefix}-title`}
          value={values.title}
          onChange={(e) => set("title", e.target.value)}
          placeholder="e.g. Integrated Manufacturing Unit"
          maxLength={140}
          disabled={disabled}
        />
      </Field>
      <Field label="Location *" htmlFor={`${idPrefix}-location`} hint="Town or industrial area.">
        <Input
          id={`${idPrefix}-location`}
          value={values.location}
          onChange={(e) => set("location", e.target.value)}
          placeholder="e.g. Sector 7, Bharatpur"
          maxLength={160}
          disabled={disabled}
        />
      </Field>
      <Field label="State *" htmlFor={`${idPrefix}-state`}>
        <Select
          id={`${idPrefix}-state`}
          value={values.state}
          onChange={(e) => set("state", e.target.value)}
          disabled={disabled}
        >
          <SelectItem value="" disabled>
            Select a state
          </SelectItem>
          {states.map((s) => (
            <SelectItem key={s} value={s}>
              {s}
            </SelectItem>
          ))}
        </Select>
      </Field>
      {preview ? (
        <p className="sm:col-span-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
          Stored name: <span className="font-medium text-slate-800">{preview}</span>
        </p>
      ) : null}
    </div>
  );
}
