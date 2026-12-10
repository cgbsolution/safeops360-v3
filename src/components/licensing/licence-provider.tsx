"use client";

// Client-side licence state. Two layers:
//   * deployment view  — /api/licensing/status (status, edition, limits…),
//   * per-factory set   — /api/licensing/modules?plantId=<active>, the modules
//     usable in the ACTIVE factory (signed ceiling minus the admin's per-factory
//     restrictions). hasModule() reflects the active factory, so nav + the route
//     guard gate per factory.
//
// The active plant is resolved from ?plantId= (the plant switcher) or the user's
// home plant, and written to the `safeops_active_plant` cookie so the API proxy
// forwards it and the Python API enforces per-factory access too.
//
// The Super Admin layer rides along on /api/licensing/modules:
//   * orgDisabledModules — licensed modules switched off for the organisation
//     (so the route guard can say "ask your Super Admin", not "buy a licence"),
//   * disabledSubModules — individual screens (sidebar hrefs) hidden for
//     everyone; the sidebar drops them and the route guard blocks them.
//
// IMPORTANT: UX layer. The Python API is the real boundary — on a fetch error we
// fail OPEN here (assume operational + ceiling) since the API still enforces.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";

export type LicenceModule = { code: string; name: string; group: string };

export type LicenceStatusView = {
  status: "ACTIVE" | "EXPIRING_SOON" | "GRACE" | "EXPIRED_LOCKED" | "INVALID" | "MISSING";
  isOperational: boolean;
  isLocked: boolean;
  daysToExpiry: number | null;
  edition: string | null;
  editionName: string | null;
  customerName: string | null;
  licenceType: string | null;
  deploymentMode: string | null;
  validFrom: string | null;
  validUntil: string | null;
  gracePeriodDays: number | null;
  warnDaysWindow: number | null;
  enabledModules: LicenceModule[];
  limits: { maxSites: number | null; maxUsers: number | null; maxFactories: number | null };
  featureFlags: Record<string, boolean>;
  isAdmin?: boolean;
  /** The organisation owner — can hide / show modules and screens for everyone. */
  isSuperAdmin?: boolean;
  /** Licensed modules the Super Admin switched off for the whole organisation. */
  orgDisabledModules?: string[];
  usage?: { users: number; sites: number; factories: number };
  installationId?: string | null;
  clockTamperWarning?: boolean;
  bindingWarning?: boolean;
  lastValidatedAt?: string;
  validationError?: string | null;
};

type LicenceContextValue = {
  loading: boolean;
  view: LicenceStatusView | null;
  enabledModules: Set<string>;
  isLocked: boolean;
  activePlantId: string | null;
  hasModule: (code: string) => boolean;
  /** Licensed modules the Super Admin switched off for the whole organisation. */
  orgDisabledModules: Set<string>;
  /** Why a module is missing: true when the organisation turned it off. */
  isOrgDisabled: (code: string) => boolean;
  /** Screen hrefs the Super Admin has hidden for everyone. */
  disabledSubModules: Set<string>;
  /** False when the Super Admin hid this screen. Takes a sidebar href. */
  isNavEnabled: (href: string) => boolean;
  refresh: () => Promise<void>;
};

/** One spelling per screen: `/cams/` and `/cams` are the same entry. */
export function normaliseNavHref(href: string): string {
  return href.replace(/\/+$/, "") || "/";
}

const FALLBACK: LicenceContextValue = {
  loading: true,
  view: null,
  enabledModules: new Set(),
  isLocked: false,
  activePlantId: null,
  hasModule: () => true,
  orgDisabledModules: new Set(),
  isOrgDisabled: () => false,
  disabledSubModules: new Set(),
  isNavEnabled: () => true,
  refresh: async () => {},
};

const LicenceContext = createContext<LicenceContextValue>(FALLBACK);

function setActivePlantCookie(plantId: string | null) {
  if (typeof document === "undefined") return;
  if (plantId) {
    document.cookie = `safeops_active_plant=${encodeURIComponent(plantId)}; path=/; SameSite=Lax`;
  } else {
    document.cookie = "safeops_active_plant=; path=/; Max-Age=0; SameSite=Lax";
  }
}

export function LicenceProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const urlPlant = searchParams?.get("plantId") ?? null;
  const homePlant = (session?.user as any)?.plantId ?? null;
  const activePlantId: string | null = urlPlant ?? homePlant ?? null;

  const [view, setView] = useState<LicenceStatusView | null>(null);
  // effective module codes for the active factory; null until first load.
  const [effective, setEffective] = useState<Set<string> | null>(null);
  // Licensed-but-org-disabled module codes, for the "ask your Super Admin" copy.
  const [orgDisabled, setOrgDisabled] = useState<Set<string>>(new Set());
  // Screen-level hides (sidebar hrefs). Separate from orgDisabled: that holds
  // module codes, this holds hrefs, and different gates consume them.
  const [subDisabled, setSubDisabled] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const qs = activePlantId ? `?plantId=${encodeURIComponent(activePlantId)}` : "";
      const [statusRes, modulesRes] = await Promise.all([
        fetch("/api/licensing/status", { cache: "no-store" }),
        fetch(`/api/licensing/modules${qs}`, { cache: "no-store" }),
      ]);
      setView(statusRes.ok ? ((await statusRes.json()) as LicenceStatusView) : null);
      if (modulesRes.ok) {
        const j = await modulesRes.json();
        setEffective(new Set<string>(j.enabledModules ?? []));
        setOrgDisabled(new Set<string>(j.orgDisabledModules ?? []));
        setSubDisabled(new Set<string>((j.disabledSubModules ?? []).map(normaliseNavHref)));
      } else {
        setEffective(null);
        setOrgDisabled(new Set());
        setSubDisabled(new Set());
      }
    } catch {
      setView(null);
      setEffective(null);
      setOrgDisabled(new Set());
      setSubDisabled(new Set());
    } finally {
      setLoading(false);
    }
  }, [activePlantId]);

  // Keep the cookie in sync so the proxy/API enforce the same active factory.
  useEffect(() => {
    setActivePlantCookie(activePlantId);
  }, [activePlantId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo<LicenceContextValue>(() => {
    const known = !!view;
    // hasModule prefers the per-factory effective set; falls back to the
    // deployment ceiling (from the status view) until it resolves, and fails
    // open while loading / on error.
    const ceiling = new Set((view?.enabledModules ?? []).map((m) => m.code));
    const set = effective ?? ceiling;
    return {
      loading,
      view,
      enabledModules: set,
      isLocked: known ? view!.isLocked : false,
      activePlantId,
      hasModule: (code: string) =>
        !known && !effective ? true : set.has(code),
      orgDisabledModules: orgDisabled,
      // Only meaningful for a module NOT in the effective set — it answers
      // "why is this missing", not "is this missing".
      isOrgDisabled: (code: string) => orgDisabled.has(code),
      disabledSubModules: subDisabled,
      isNavEnabled: (href: string) => !subDisabled.has(normaliseNavHref(href)),
      refresh,
    };
  }, [view, effective, orgDisabled, subDisabled, loading, activePlantId, refresh]);

  return <LicenceContext.Provider value={value}>{children}</LicenceContext.Provider>;
}

export function useLicence(): LicenceContextValue {
  return useContext(LicenceContext);
}
