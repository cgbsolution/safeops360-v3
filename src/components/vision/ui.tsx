// SafeOps Vision — shared presentational pieces. No hooks, so every one of
// these renders on the server too (and in the renderToString check).
// Portal light theme only: slate / rose / amber / emerald / primary, the IMS
// dashboard tile style, shadcn Card / Badge / Button.

import Link from "next/link";
import { AlertTriangle, Flame, Info, Loader2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  CAMERA_STATUS_CLASS,
  CANDIDATE_STATUS_CLASS,
  GATEWAY_STATUS_CLASS,
  SEVERITY_CLASS,
  SUPPLEMENT_COPY,
  flagLabel,
  label,
  statusLabel,
} from "@/lib/vision/format";
import { AUTO_PROMOTE_BADGE, MATURITY_BADGE } from "@/lib/vision/rules";
import type { AutoPromoteState, CameraStatus, CandidateStatus, GatewayStatus, Maturity, Severity } from "@/lib/vision/types";

export type Tone = "good" | "warn" | "bad" | undefined;

/** The IMS dashboard tile. A tile with `href` is a link (Button asChild + next/link). */
export function VisionTile({
  title,
  value,
  sub,
  tone,
  href,
  children,
}: {
  title: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: Tone;
  href?: string | null;
  children?: React.ReactNode;
}) {
  const color =
    tone === "bad" ? "text-rose-600" : tone === "warn" ? "text-amber-600" : tone === "good" ? "text-emerald-600" : "text-slate-900";
  const body = (
    <div
      className={cn(
        "h-full w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition",
        href && "hover:border-primary-400 hover:shadow-sm"
      )}
    >
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</div>
      <div className={cn("mt-1 text-2xl font-bold tabular-nums", color)}>{value}</div>
      {sub ? <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div> : null}
      {children}
    </div>
  );
  if (!href) return body;
  return (
    <Button asChild variant="bare" size="bare" className="block h-full w-full rounded-xl">
      <Link href={href}>{body}</Link>
    </Button>
  );
}

export function Section({
  title,
  action,
  children,
  className,
  contentClassName,
  description,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  description?: React.ReactNode;
}) {
  return (
    <Card className={cn("mb-4", className)}>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
        <div className="min-w-0">
          <CardTitle className="text-sm">{title}</CardTitle>
          {description ? <p className="mt-1 text-xs text-slate-500">{description}</p> : null}
        </div>
        {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  );
}

export function ErrorBox({ error, className }: { error: string | null | undefined; className?: string }) {
  if (!error) return null;
  return (
    <div className={cn("mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800", className)}>
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <span>{error}</span>
    </div>
  );
}

export function NoticeBox({
  children,
  tone = "info",
  className,
  icon,
}: {
  children: React.ReactNode;
  tone?: "info" | "warn" | "bad" | "good";
  className?: string;
  icon?: React.ReactNode;
}) {
  const cls =
    tone === "warn"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : tone === "bad"
        ? "border-rose-200 bg-rose-50 text-rose-800"
        : tone === "good"
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-slate-200 bg-slate-50 text-slate-700";
  return (
    <div className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", cls, className)}>
      <span className="mt-0.5 shrink-0">{icon ?? <Info size={16} />}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function EmptyState({ title, children, className }: { title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center", className)}>
      <div className="text-sm font-medium text-slate-700">{title}</div>
      {children ? <div className="mx-auto mt-1 max-w-md text-xs text-slate-500">{children}</div> : null}
    </div>
  );
}

export function Loading({ label: text = "Loading…", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex items-center justify-center gap-2 py-12 text-sm text-slate-400", className)}>
      <Loader2 size={16} className="animate-spin" /> {text}
    </div>
  );
}

export function SeverityBadge({ severity, className }: { severity: Severity | string | null | undefined; className?: string }) {
  if (!severity) return null;
  return (
    <Badge className={cn(SEVERITY_CLASS[severity as Severity] ?? "border-slate-200 bg-slate-100 text-slate-700", className)}>
      {label(severity)}
    </Badge>
  );
}

export function CandidateStatusBadge({ status, className }: { status: CandidateStatus | string | null | undefined; className?: string }) {
  if (!status) return null;
  return (
    <Badge className={cn(CANDIDATE_STATUS_CLASS[status as CandidateStatus] ?? "border-slate-200 bg-slate-100 text-slate-700", className)}>
      {statusLabel(status)}
    </Badge>
  );
}

export function GatewayStatusBadge({ status }: { status: GatewayStatus | string | null | undefined }) {
  if (!status) return null;
  return <Badge className={GATEWAY_STATUS_CLASS[status as GatewayStatus] ?? "border-slate-200 bg-slate-100 text-slate-700"}>{label(status)}</Badge>;
}

export function CameraStatusBadge({ status }: { status: CameraStatus | string | null | undefined }) {
  if (!status) return null;
  return <Badge className={CAMERA_STATUS_CLASS[status as CameraStatus] ?? "border-slate-200 bg-slate-100 text-slate-700"}>{label(status)}</Badge>;
}

export function MaturityBadge({ maturity }: { maturity: Maturity | string | null | undefined }) {
  const m = MATURITY_BADGE[maturity as Maturity];
  if (!m) return null;
  return (
    <Badge className={m.className} title={m.hint}>
      {m.label}
    </Badge>
  );
}

export function AutoPromoteBadge({ state, prefix = "Auto-promote" }: { state: AutoPromoteState | string | null | undefined; prefix?: string }) {
  const s = AUTO_PROMOTE_BADGE[(state ?? "OFF") as AutoPromoteState] ?? AUTO_PROMOTE_BADGE.OFF;
  return (
    <Badge className={s.className}>
      {prefix ? `${prefix}: ` : ""}
      {s.label}
    </Badge>
  );
}

export function FlagChips({ flags, suppressed }: { flags: string[] | null | undefined; suppressed?: boolean }) {
  const list = flags ?? [];
  if (!list.length && !suppressed) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {suppressed ? <Badge className="border-slate-200 bg-slate-100 text-slate-700">Suppressed by context</Badge> : null}
      {list.map((f) => (
        <Badge
          key={f}
          className={
            f === "SIMOPS_OVERLAP" || f.startsWith("NO_ACTIVE")
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }
        >
          {flagLabel(f)}
        </Badge>
      ))}
    </span>
  );
}

/** CAMS "via X" chip, used for the camera source on observations. */
export function ViaChip({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("ml-1 rounded bg-slate-100 px-1 text-[10px] text-slate-500", className)}>via {children}</span>;
}

/**
 * Mandatory copy wherever escalations or smoke / fire appear (brief §5.7):
 * Vision supplements and does not replace fire detection, alarms or the site's
 * emergency response.
 */
export function SupplementNotice({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900", compact ? "text-[11px]" : "text-xs", className)}>
      <Flame size={compact ? 12 : 14} className="mt-0.5 shrink-0" />
      <span>{SUPPLEMENT_COPY}</span>
    </div>
  );
}

export function AccessNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-4 text-sm text-amber-900">
      <ShieldAlert size={16} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.25rem] items-center justify-center rounded border border-slate-300 bg-white px-1 font-mono text-[10px] font-semibold text-slate-600 shadow-sm">
      {children}
    </kbd>
  );
}

/** Label / value pair for detail sidebars. */
export function Field({ label: l, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{l}</div>
      <div className="mt-0.5 text-sm text-slate-900">{children ?? "—"}</div>
    </div>
  );
}

/** A text link rendered through the shadcn Button (variant=link) + next/link. */
export function TextLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Button asChild variant="link" size="bare" className={cn("h-auto p-0 text-sm", className)}>
      <Link href={href}>{children}</Link>
    </Button>
  );
}
