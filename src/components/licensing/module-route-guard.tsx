"use client";

// Route guard (build prompt §5.2): blocks direct navigation to a module or
// screen the user can't reach and explains why. One guard for the whole content
// area. Core/unmatched routes always pass.
//
// Three reasons something is unreachable, with different next steps:
//   * the Super Admin hid this screen for everyone        → ask your Super Admin
//   * the Super Admin switched the module off org-wide    → ask your Super Admin
//   * the licence never included the module               → contact Vizionforge
// Collapsing them into one message would send people to the wrong person.
//
// This is UX hardening; the Python API independently 403s a disabled module, so
// even if this guard were bypassed the data stays protected.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock, ShieldOff } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { SECTIONS } from "@/components/layout/app-sidebar";
import { moduleForPath } from "@/lib/licensing/route-map";
import { normaliseNavHref, useLicence, type LicenceStatusView } from "./licence-provider";

// Every screen the sidebar can show, longest href first, so the most specific
// screen owns a path: /erm/register/123 belongs to /erm/register, not /erm.
const SCREEN_HREFS: string[] = Array.from(
  new Set(SECTIONS.flatMap((section) => section.items.map((item) => normaliseNavHref(item.href)))),
).sort((a, b) => b.length - a.length);

/**
 * The sidebar screen that owns `pathname` (by path prefix), or null when no
 * screen covers it. A hidden screen takes its record pages with it: blocking
 * only the exact href would leave /observations/<id> one URL away.
 */
export function screenForPath(pathname: string): string | null {
  const path = normaliseNavHref(pathname);
  for (const href of SCREEN_HREFS) {
    if (path === href || path.startsWith(`${href}/`)) return href;
  }
  return null;
}

export function ModuleRouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { hasModule, isOrgDisabled, isNavEnabled, loading, view } = useLicence();

  // Screen-level hide first: a screen the Super Admin hid is unreachable even
  // though its module is licensed, so the "not in your edition" copy would be wrong.
  const screen = screenForPath(pathname);
  if (!loading && view && screen && !isNavEnabled(screen)) {
    return <SuperAdminBlocked what="screen" view={view} />;
  }

  const moduleCode = moduleForPath(pathname);
  // Pass while loading / on fetch error (fail open — API still enforces), for
  // core routes, and for entitled modules.
  if (!moduleCode || loading || !view || hasModule(moduleCode)) {
    return <>{children}</>;
  }

  if (isOrgDisabled(moduleCode)) {
    return <SuperAdminBlocked what="module" view={view} />;
  }

  return (
    <div>
      <PageHeader
        title="Not included in your edition"
        description="This module isn’t part of your current licence"
      />
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-8 max-w-2xl">
        <div className="flex items-center gap-2 font-semibold text-slate-800 mb-2">
          <Lock size={18} className="text-slate-500" />
          This module isn’t enabled on your licence
        </div>
        <p className="text-sm text-slate-600">
          Your edition
          {view.editionName ? ` (${view.editionName})` : ""} doesn’t include this module. Contact
          Vizionforge to add it — once a new licence is uploaded, it’s available immediately, no
          reinstall.
        </p>
        <div className="flex gap-2 mt-5">
          <Button asChild variant="outline">
            <Link href="/dashboard">← Back to dashboard</Link>
          </Button>
          {view.isAdmin && (
            <Button asChild>
              <Link href="/licence">Manage licence</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The organisation has this, but the Super Admin has hidden it for everyone.
 * Nothing to renew or buy — point at the Super Admin, not the vendor.
 */
function SuperAdminBlocked({ what, view }: { what: "module" | "screen"; view: LicenceStatusView }) {
  const isScreen = what === "screen";
  return (
    <div>
      <PageHeader
        title={isScreen ? "Screen not enabled" : "Module not enabled"}
        description={`This ${what} is turned off for your organisation`}
      />
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-8 max-w-2xl">
        <div className="flex items-center gap-2 font-semibold text-slate-800 mb-2">
          <ShieldOff size={18} className="text-amber-600" />
          Please contact your Super Admin to request access to this {what}.
        </div>
        <p className="text-sm text-slate-600">
          {view.customerName ?? "Your organisation"} has this {what}, but it is currently hidden for
          everyone. Your Super Admin can show it again from Organisation → Module Visibility — it comes back
          immediately, with no reinstall and no licence change.
        </p>
        <div className="flex gap-2 mt-5">
          <Button asChild variant="outline">
            <Link href="/dashboard">← Back to dashboard</Link>
          </Button>
          {view.isSuperAdmin && (
            <Button asChild>
              <Link href="/organisation/modules">Manage organisation modules</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
