"use client";

// Small controlled inputs shared by the Vision screens: plant picker, the
// reason-required confirm dialog, comboboxes over master lists (equipment,
// STOP taxonomy, areas). shadcn parts only.

import * as React from "react";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { PlantOption } from "@/lib/vision/types";

export function PlantPicker({
  plants,
  value,
  onChange,
  className,
}: {
  plants: PlantOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  className?: string;
}) {
  if (plants.length === 0) return null;
  return (
    <Select
      value={value ?? ""}
      onValueChange={(v) => onChange(v || null)}
      className={cn("h-9 w-64", className)}
      aria-label="Plant"
      placeholder="Choose a plant"
    >
      <SelectItem value="" disabled>
        Choose a plant
      </SelectItem>
      {plants.map((p) => (
        <SelectItem key={p.id} value={p.id}>
          {p.name}
        </SelectItem>
      ))}
    </Select>
  );
}

/**
 * Confirm dialog with an optional required reason. Used for revoke / rotate,
 * auto-promote changes (reason required + audited) and the attribution toggle.
 */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  destructive,
  requireReason,
  reasonLabel = "Reason",
  reasonPlaceholder,
  minReasonLength = 5,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  minReasonLength?: number;
  onConfirm: (reason: string) => Promise<void> | void;
  children?: React.ReactNode;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);
  const tooShort = requireReason && reason.trim().length < minReasonLength;
  const submit = async () => {
    if (tooShort) {
      setError(`Give a reason (at least ${minReasonLength} characters). It is recorded in the audit trail.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onOpenChange(false);
    } catch (e: any) {
      setError(e?.message ?? "Request failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription asChild><div className="text-sm text-slate-600">{description}</div></DialogDescription> : null}
        </DialogHeader>
        {children}
        {requireReason ? (
          <div className="space-y-1.5">
            <Label htmlFor="vision-reason">{reasonLabel}</Label>
            <Textarea
              id="vision-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder ?? "Why? This is recorded in the audit trail."}
              rows={3}
            />
          </div>
        ) : null}
        {error ? <p className="text-sm text-rose-700">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={submit} disabled={busy || !!tooShort}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type ComboOption = { value: string; label: string; hint?: string | null; group?: string | null; disabled?: boolean };

/**
 * Popover state for a list that may sit inside a modal dialog. Rendered on document.body, the list is
 * outside the dialog's modal layer, so it ignores the mouse and keyboard; `host` puts it inside instead.
 */
function useDialogPopover() {
  const [open, setOpen] = React.useState(false);
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const onOpenChange = (o: boolean) => {
    if (o) setHost(triggerRef.current?.closest<HTMLElement>('[role="dialog"]') ?? null);
    setOpen(o);
  };
  // Escape closes only the list. The dialog uses another copy of the Radix layer code, doesn't know the
  // list is above it, and would close too, losing unsaved edits. Window capture runs before its listener.
  React.useEffect(() => {
    if (!open || !host) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, host]);
  return { open, setOpen, onOpenChange, triggerRef, host };
}

/** Single-select combobox (Popover + Command), the hazard-combobox pattern. */
export function Combobox({
  options,
  value,
  onChange,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  emptyText = "Nothing matches.",
  disabled,
  loading,
  className,
  allowClear,
  id,
}: {
  options: ComboOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
  allowClear?: boolean;
  id?: string;
}) {
  const { open, onOpenChange, setOpen, triggerRef, host } = useDialogPopover();
  const current = options.find((o) => o.value === value) ?? null;
  const groups = React.useMemo(() => {
    const m = new Map<string, ComboOption[]>();
    for (const o of options) {
      const g = o.group ?? "";
      m.set(g, [...(m.get(g) ?? []), o]);
    }
    return Array.from(m.entries());
  }, [options]);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn("h-auto min-h-10 w-full justify-between gap-2 text-left font-normal", className)}
        >
          {current ? (
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-slate-900">{current.label}</span>
              {current.hint ? <span className="truncate text-xs text-slate-500">{current.hint}</span> : null}
            </span>
          ) : (
            <span className="truncate text-slate-500">{loading ? "Loading…" : placeholder}</span>
          )}
          {loading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin opacity-50" /> : <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent container={host} align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[18rem] p-0">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            {allowClear && value ? (
              <CommandGroup>
                <CommandItem
                  value="__clear__"
                  onSelect={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                >
                  <span className="text-slate-500">Clear selection</span>
                </CommandItem>
              </CommandGroup>
            ) : null}
            {groups.map(([g, list]) => (
              <CommandGroup key={g || "_"} heading={g || undefined}>
                {list.map((o) => (
                  <CommandItem
                    key={o.value}
                    value={o.value}
                    keywords={[o.label, o.hint ?? ""]}
                    disabled={o.disabled}
                    onSelect={() => {
                      onChange(o.value);
                      setOpen(false);
                    }}
                    className="items-start"
                  >
                    <Check className={cn("mt-0.5 h-4 w-4 shrink-0", o.value === value ? "opacity-100" : "opacity-0")} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{o.label}</span>
                      {o.hint ? <span className="truncate text-xs text-slate-500">{o.hint}</span> : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Multi-select combobox; selected values show as a count + names. */
export function MultiCombobox({
  options,
  values,
  onChange,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  emptyText = "Nothing matches.",
  disabled,
  className,
}: {
  options: ComboOption[];
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
}) {
  const { open, onOpenChange, triggerRef, host } = useDialogPopover();
  const set = new Set(values);
  const names = options.filter((o) => set.has(o.value)).map((o) => o.label);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn("h-auto min-h-10 w-full justify-between gap-2 text-left font-normal", className)}
        >
          <span className={cn("truncate", names.length ? "text-slate-900" : "text-slate-500")}>
            {names.length ? `${names.length} selected · ${names.join(", ")}` : placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent container={host} align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[18rem] p-0">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={o.value}
                  keywords={[o.label, o.hint ?? ""]}
                  onSelect={() => onChange(set.has(o.value) ? values.filter((v) => v !== o.value) : [...values, o.value])}
                  className="items-start"
                >
                  <Check className={cn("mt-0.5 h-4 w-4 shrink-0", set.has(o.value) ? "opacity-100" : "opacity-0")} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{o.label}</span>
                    {o.hint ? <span className="truncate text-xs text-slate-500">{o.hint}</span> : null}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
