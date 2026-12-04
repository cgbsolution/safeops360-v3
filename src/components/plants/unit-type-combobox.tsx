"use client";

// Unit type picker: the types already used across plants, plus "use what I
// typed" for a new one (unit types are descriptive, not a closed master list).

import * as React from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

export function UnitTypeCombobox({
  id,
  value,
  options,
  onChange,
  disabled,
}: {
  id?: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const typed = query.trim().replace(/\s+/g, " ");
  const known = React.useMemo(() => {
    const all = value && !options.includes(value) ? [value, ...options] : options;
    return [...new Set(all)];
  }, [options, value]);
  const exact = known.some((o) => o.toLowerCase() === typed.toLowerCase());

  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className="h-10 w-full justify-between gap-2 font-normal"
        >
          <span className={cn("truncate", value ? "text-slate-900" : "text-slate-400")}>
            {value || "Select or type a unit type"}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[16rem] p-0">
        <Command>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Search, or type a new unit type" />
          <CommandList>
            <CommandEmpty>No match.</CommandEmpty>
            {typed && !exact && (
              <CommandGroup>
                <CommandItem value={`new ${typed}`} onSelect={() => pick(typed)}>
                  <Plus className="mr-2 h-4 w-4 text-primary-700" /> Use “{typed}”
                </CommandItem>
              </CommandGroup>
            )}
            <CommandGroup heading="Unit types in use">
              {known.map((o) => (
                <CommandItem key={o} value={o} onSelect={() => pick(o)}>
                  <Check className={cn("mr-2 h-4 w-4", value === o ? "opacity-100" : "opacity-0")} />
                  {o}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
