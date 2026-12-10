"use client";

// Super Admin — Organisation → Module Visibility.
//
// Two levels, both switchable:
//   * SECTION — a sidebar group ("Operational Safety"). Switching it off hides
//     every screen inside it, which is what makes the group vanish from the nav.
//   * SCREEN  — one sidebar entry ("Permit to Work", "Audit Calendar").
//
// The tree is the SAME `SECTIONS` the sidebar renders, imported rather than
// re-declared, so a screen added to the nav appears here with nothing else to
// maintain. Each screen is stored under its key (`NAV:<href>`) on the backend;
// sections are not stored at all — a section checkbox just sets its children.
//
// A hidden screen disappears for every user at every plant, the Super Admin
// included; opening it directly shows "contact your Super Admin". A handful of
// screens are protected (the way back in) and are never listed here.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Building2, ChevronRight, Eye, Info, RotateCcw, Save, Search, ShieldOff } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { SECTIONS } from "@/components/layout/app-sidebar";
import { moduleForPath } from "@/lib/licensing/route-map";
import { normaliseNavHref, useLicence } from "@/components/licensing/licence-provider";

type OrgModule = { code: string; name: string; group: string; enabled: boolean; licensed: boolean };

export type OrgModulesResponse = {
  organisation: { name: string | null; edition: string | null; plantCount: number };
  modules: OrgModule[];
  disabledSubModules: string[];
  protectedSubModules?: string[];
};

/** Screens that can never be hidden — the way back in. Mirrors the backend's
 *  PROTECTED_NAV_HREFS; the server's list is merged in on load. */
const PROTECTED = new Set(["/organisation/modules", "/licence", "/configuration", "/dashboard", "/inbox"]);

type ScreenRow = { href: string; label: string; icon: any };
type SectionRow = { key: string; label: string; items: ScreenRow[] };

/** The hideable tree: every sidebar section minus protected / Super-Admin-only entries. */
export function hideableSections(protectedHrefs: Set<string>): SectionRow[] {
  const seen = new Set<string>();
  return SECTIONS.map((s) => ({
    key: s.key,
    label: s.label ?? "General",
    items: s.items
      .filter((it) => !it.superAdminOnly && !protectedHrefs.has(normaliseNavHref(it.href)))
      .map((it) => ({ href: normaliseNavHref(it.href), label: it.label, icon: it.icon }))
      // The same href can sit in two sections; one switch per screen.
      .filter((it) => (seen.has(it.href) ? false : (seen.add(it.href), true))),
  })).filter((s) => s.items.length > 0);
}

export function OrganisationModuleGrid() {
  const { refresh: refreshLicence } = useLicence();
  const [org, setOrg] = useState<OrgModulesResponse["organisation"] | null>(null);
  const [modules, setModules] = useState<OrgModule[]>([]);
  const [protectedHrefs, setProtectedHrefs] = useState<Set<string>>(PROTECTED);
  /** href → visible. Every hideable screen has an entry. */
  const [screens, setScreens] = useState<Record<string, boolean>>({});
  const [baseline, setBaseline] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/licensing/organisation-modules", { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.detail?.message ?? j?.detail ?? `Failed to load (${res.status})`);
      const data = j as OrgModulesResponse;
      const prot = new Set([...PROTECTED, ...(data.protectedSubModules ?? []).map(normaliseNavHref)]);
      const off = new Set((data.disabledSubModules ?? []).map(normaliseNavHref));
      const next: Record<string, boolean> = {};
      for (const s of hideableSections(prot)) for (const it of s.items) next[it.href] = !off.has(it.href);
      setOrg(data.organisation);
      setModules(data.modules ?? []);
      setProtectedHrefs(prot);
      setScreens(next);
      setBaseline(next);
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load organisation modules");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sections = useMemo(() => hideableSections(protectedHrefs), [protectedHrefs]);
  const licensedByCode = useMemo(
    () => Object.fromEntries(modules.map((m) => [m.code, m.licensed])) as Record<string, boolean>,
    [modules],
  );

  const changed = Object.keys(screens).filter((h) => screens[h] !== baseline[h]);
  const dirty = changed.length > 0;
  const total = Object.keys(screens).length;
  const hiddenCount = Object.values(screens).filter((v) => !v).length;

  const q = query.trim().toLowerCase();
  const matches = (s: SectionRow, it: ScreenRow) =>
    !q || it.label.toLowerCase().includes(q) || it.href.includes(q) || s.label.toLowerCase().includes(q);

  const setMany = (hrefs: string[], visible: boolean) =>
    setScreens((p) => {
      const n = { ...p };
      for (const h of hrefs) n[h] = visible;
      return n;
    });

  async function save() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      // Only what changed — a full-tree PUT would rewrite every row on each save.
      const subModules: Record<string, boolean> = {};
      for (const h of changed) subModules[h] = screens[h];
      const res = await fetch("/api/licensing/organisation-modules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subModules }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.detail?.message ?? j?.detail ?? `Save failed (${res.status})`);
      setMessage(j.message ?? "Saved.");
      setBaseline(screens);
      // Re-read the licence view so this browser's sidebar updates at once.
      await refreshLicence();
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="text-sm text-slate-500">Loading module visibility…</div>;
  }

  if (!org && error) {
    return (
      <Card>
        <CardContent className="flex items-start gap-2 p-6 text-sm text-rose-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Building2 size={18} className="text-primary-700" />
          Module visibility
          {org?.name && <span className="text-sm font-normal text-slate-500">— {org.name}</span>}
        </CardTitle>
        <div className="shrink-0 text-right text-xs text-slate-500">
          <div>
            <span className="font-semibold text-slate-900">{total - hiddenCount}</span> of {total} screens visible
          </div>
          {org?.plantCount ? <div>applies to all {org.plantCount} plants</div> : null}
        </div>
      </CardHeader>

      <CardContent>
        <p className="mb-4 text-sm text-slate-600">
          Every screen in the portal, grouped as the sidebar groups them. <strong>Ticked = visible</strong>.
          Untick a screen to hide it, or untick a section to hide everything in it. A change applies to
          everyone in the organisation — every plant, every role — as soon as you save; anyone who opens a
          hidden screen is asked to contact you.
        </p>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {message && (
          <div className="mb-4 flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            <Info size={16} className="mt-0.5 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a screen…"
              className="pl-8"
              aria-label="Find a screen"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMany(Object.keys(screens), true)}
            disabled={hiddenCount === 0}
          >
            <Eye size={14} className="mr-1.5" />
            Show all
          </Button>
        </div>

        <div className="space-y-3">
          {sections.map((section) => {
            const items = section.items.filter((it) => matches(section, it));
            if (items.length === 0) return null;
            const on = section.items.filter((it) => screens[it.href]).length;
            const all = on === section.items.length;
            const none = on === 0;
            const isCollapsed = !q && (collapsed[section.key] ?? false);
            return (
              <div key={section.key} className="overflow-hidden rounded-lg border border-slate-200">
                <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-1.5">
                  <Checkbox
                    checked={all}
                    indeterminate={!all && !none}
                    onCheckedChange={(next) => setMany(section.items.map((it) => it.href), next === true)}
                    aria-label={`Show or hide every screen in ${section.label}`}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    className="flex min-w-0 flex-1 justify-start gap-2 px-1 text-left"
                    onClick={() => setCollapsed((p) => ({ ...p, [section.key]: !isCollapsed }))}
                    aria-expanded={!isCollapsed}
                  >
                    <ChevronRight
                      size={14}
                      className={`shrink-0 text-slate-400 transition-transform ${isCollapsed ? "" : "rotate-90"}`}
                    />
                    <span className={`truncate text-sm font-semibold ${none ? "text-slate-400 line-through" : "text-slate-800"}`}>
                      {section.label}
                    </span>
                    <span className="shrink-0 text-xs font-normal text-slate-400">
                      {on}/{section.items.length}
                    </span>
                  </Button>
                  {none && (
                    <Badge className="border-amber-200 bg-amber-50 text-amber-800">
                      <ShieldOff size={12} /> Section hidden
                    </Badge>
                  )}
                </div>

                {!isCollapsed && (
                  <div className="divide-y divide-slate-100">
                    {items.map((item) => {
                      const visible = !!screens[item.href];
                      const code = moduleForPath(item.href);
                      const licensed = code ? (licensedByCode[code] ?? true) : true;
                      const Icon = item.icon;
                      const id = `screen-${item.href}`;
                      return (
                        <div key={item.href} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50">
                          <Checkbox
                            id={id}
                            checked={visible}
                            onCheckedChange={(next) => setScreens((p) => ({ ...p, [item.href]: next === true }))}
                          />
                          <Label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                            {Icon ? <Icon size={14} className={visible ? "text-slate-500" : "text-slate-300"} /> : null}
                            <span className="min-w-0 flex-1">
                              <span className={`block text-sm ${visible ? "text-slate-900" : "text-slate-400 line-through"}`}>
                                {item.label}
                              </span>
                              <span className="block truncate font-mono text-[11px] font-normal text-slate-400">
                                {item.href}
                                {code ? ` · ${code}` : ""}
                              </span>
                            </span>
                          </Label>
                          {!licensed && (
                            <Badge
                              className="border-slate-300 bg-slate-100 text-slate-500"
                              title={`The ${code} module is not in the current licence, so this screen is unavailable anyway. Your setting is kept and applies once a licence including it is uploaded.`}
                            >
                              Not in licence
                            </Badge>
                          )}
                          {!visible && (
                            <Badge className="border-amber-200 bg-amber-50 text-amber-800">Hidden</Badge>
                          )}
                          {visible !== baseline[item.href] && (
                            <Badge className="border-primary-200 bg-primary-50 text-primary-700">Unsaved</Badge>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          {q && sections.every((s) => s.items.every((it) => !matches(s, it))) && (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
              No screen matches “{query}”.
            </div>
          )}
        </div>

        <div className="sticky bottom-0 mt-5 flex items-center gap-3 border-t border-slate-100 bg-white py-3">
          <Button onClick={save} disabled={!dirty || saving}>
            <Save size={16} className="mr-1.5" />
            {saving ? "Saving…" : "Save changes"}
          </Button>
          <Button variant="outline" onClick={() => setScreens(baseline)} disabled={!dirty || saving}>
            <RotateCcw size={14} className="mr-1.5" />
            Discard
          </Button>
          {dirty && (
            <span className="text-xs text-amber-700">
              {changed.length} unsaved change{changed.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
