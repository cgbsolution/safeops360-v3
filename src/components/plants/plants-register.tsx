"use client";

// Facilities → Plants register: every plant (= factory site), active and
// archived, with its setup at a glance and a way into its settings.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Archive, Factory, MapPin, Search, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PlantRegister } from "@/lib/plants/plant-admin";

type Filter = "active" | "archived" | "all";

function Tile({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{value}</div>
      {sub ? <div className="text-[11px] text-slate-400">{sub}</div> : null}
    </div>
  );
}

export function PlantsRegister({ data }: { data: PlantRegister }) {
  const [filter, setFilter] = useState<Filter>("active");
  const [q, setQ] = useState("");

  const active = data.plants.filter((p) => !p.archived);
  const archived = data.plants.length - active.length;
  const withProfile = active.filter((p) => p.profile).length;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.plants
      .filter((p) => (filter === "all" ? true : filter === "archived" ? p.archived : !p.archived))
      .filter(
        (p) =>
          !needle ||
          [p.code, p.name, p.location, p.state, p.unitType].some((v) => (v ?? "").toLowerCase().includes(needle))
      );
  }, [data.plants, filter, q]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Active plants" value={active.length} />
        <Tile label="With factory profile" value={withProfile} sub="on the Consolidated Dashboard" />
        <Tile label="No factory profile yet" value={active.length - withProfile} sub="set one up from the plant" />
        <Tile label="Archived" value={archived} sub="records kept, hidden from pickers" />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="active">Active ({active.length})</TabsTrigger>
            <TabsTrigger value="archived">Archived ({archived})</TabsTrigger>
            <TabsTrigger value="all">All ({data.plants.length})</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative ml-auto w-full max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search code, name, state, type"
            className="pl-8"
            aria-label="Search plants"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <Table className="w-full min-w-[980px] text-sm">
          <TableHeader className="bg-slate-50/95">
            <TableRow className="text-left text-[11px] uppercase tracking-wider text-slate-500">
              <TableHead className="px-3 py-2.5">Plant</TableHead>
              <TableHead className="px-3 py-2.5">Location</TableHead>
              <TableHead className="px-3 py-2.5">Unit type</TableHead>
              <TableHead className="px-3 py-2.5">Factory profile</TableHead>
              <TableHead className="px-3 py-2.5 text-right">Areas</TableHead>
              <TableHead className="px-3 py-2.5 text-right">Depts</TableHead>
              <TableHead className="px-3 py-2.5 text-right" title="Home plant + extra access">
                People
              </TableHead>
              <TableHead className="px-3 py-2.5 text-right" title="Observations, permits, incidents, near misses and HIRA studies">
                Key records
              </TableHead>
              <TableHead className="px-3 py-2.5">Status</TableHead>
              <TableHead className="px-3 py-2.5" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="px-3 py-10 text-center text-sm text-slate-400">
                  {data.plants.length === 0 ? "No plants yet. Use “Add plant” to create the first one." : "No plant matches."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((p) => (
                <TableRow key={p.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                  <TableCell className="px-3 py-2.5">
                    <Link href={`/facilities/plants/${p.id}`} className="group block">
                      <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">{p.code}</span>
                      <span className="font-medium text-slate-900 group-hover:text-primary-700">{p.shortName}</span>
                      {p.title ? <div className="mt-0.5 text-xs text-slate-400">{p.title}</div> : null}
                    </Link>
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} className="text-slate-400" />
                      {[p.location, p.state].filter(Boolean).join(", ")}
                    </span>
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-xs text-slate-600">{p.unitType}</TableCell>
                  <TableCell className="px-3 py-2.5">
                    {p.profile ? (
                      <Link href={`/facilities/${p.profile.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline">
                        <Factory size={12} /> Open profile
                      </Link>
                    ) : (
                      <span className="text-xs text-slate-400">Not set up</span>
                    )}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-right tabular-nums">{p.areaCount}</TableCell>
                  <TableCell className="px-3 py-2.5 text-right tabular-nums">{p.departmentCount}</TableCell>
                  <TableCell className="px-3 py-2.5 text-right tabular-nums">
                    {p.homeUserCount}
                    {p.grantCount ? <span className="text-xs text-slate-400"> +{p.grantCount}</span> : null}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-right tabular-nums">{p.keyRecordCount.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="px-3 py-2.5">
                    {p.archived ? (
                      <Badge className="border-slate-300 bg-slate-100 text-slate-600">
                        <Archive size={11} /> Archived
                      </Badge>
                    ) : (
                      <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">Active</Badge>
                    )}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/facilities/plants/${p.id}`}>
                        <Settings2 size={14} className="mr-1" /> Manage
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
