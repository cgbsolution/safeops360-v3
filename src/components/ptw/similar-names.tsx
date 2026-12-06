"use client";

import { Button } from "@/components/ui/button";

/** Users whose name is close to the one written on a scanned permit. People are never
 *  matched on spelling likeness ("Rakesh" is not "Ramesh"), so these are offered for the
 *  user to pick, never picked for them. */
export function SimilarNames({ items, onPick }: { items?: { id: string; name: string }[]; onPick: (id: string) => void }) {
  if (!items?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
      <span>Similar name{items.length === 1 ? "" : "s"}:</span>
      {items.map((c) => (
        <Button key={c.id} type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => onPick(c.id)}>
          {c.name}
        </Button>
      ))}
      <span>Pick only if it is the same person.</span>
    </div>
  );
}
