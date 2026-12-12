import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// The site's wall-clock timezone. Every timestamp is STORED in UTC and must be
// DISPLAYED here.
//
// This has to be pinned. Without it, `toLocaleString` uses whatever timezone the
// JavaScript runtime happens to be in — which is the browser for a client
// component but the *server* for a server component. Vercel's Node runtime is
// UTC, so a server-rendered timestamp read 5h30m earlier than the identical
// value rendered on the client: an action taken at 07:46 IST displayed as
// "02:16 am" in the Corrective Action panel while the resubmit panel next to it
// said "07:46 am".
//
// Override per deployment (e.g. a non-India instance) with
// NEXT_PUBLIC_APP_TIMEZONE. It must be a valid IANA zone name.
export const APP_TIME_ZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Kolkata";

/**
 * Parse an API timestamp. The backend stores UTC in zone-less columns, so a
 * date-time with no offset ("2026-11-30T12:14:00") is UTC — `new Date()` would
 * read it as browser-local time and show it 5 h 30 min early in IST.
 *
 * The API always sends seconds. A value without them ("2026-11-30T12:14") is what a person
 * typed into a date-and-time box (a form answer kept as entered): plant time already.
 */
export function parseApiDate(iso: string | Date): Date {
  if (iso instanceof Date) return iso;
  if (/T\d{2}:\d{2}$/.test(iso)) {
    const asUtc = new Date(`${iso}:00Z`);
    return new Date(2 * asUtc.getTime() - Date.parse(`${plantNow(asUtc)}:00Z`));
  }
  return new Date(/T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(iso) ? `${iso}Z` : iso);
}

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = parseApiDate(date); // a zone-less API time is UTC
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: APP_TIME_ZONE
  });
}

export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = parseApiDate(date); // a zone-less API time is UTC
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE
  });
}

/** Time of day on the plant clock: "02:41 pm". */
export function formatTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  return parseApiDate(date).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE });
}

/** Now on the plant clock, as a date-and-time input takes it: "2026-12-11T14:41".
 *  `toISOString()` is UTC: in IST it opens a form 5 h 30 min early, and on yesterday's date
 *  until 05:30. */
export function plantNow(at: Date = new Date()): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(at).map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Today on the plant clock, as a date input takes it: "2026-12-11". */
export function plantToday(at: Date = new Date()): string {
  return plantNow(at).slice(0, 10);
}

export function daysBetween(a: Date | string, b: Date | string = new Date()): number {
  const da = parseApiDate(a);
  const db = parseApiDate(b);
  return Math.floor((db.getTime() - da.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatINR(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(value);
}

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(value);
}

export function statusColor(status: string): string {
  const map: Record<string, string> = {
    OPEN: "bg-amber-100 text-amber-800 border-amber-200",
    ASSIGNED: "bg-blue-100 text-blue-800 border-blue-200",
    IN_PROGRESS: "bg-indigo-100 text-indigo-800 border-indigo-200",
    CLOSED: "bg-emerald-100 text-emerald-800 border-emerald-200",
    REPORTED: "bg-amber-100 text-amber-800 border-amber-200",
    UNDER_REVIEW: "bg-blue-100 text-blue-800 border-blue-200",
    ACTION_ASSIGNED: "bg-indigo-100 text-indigo-800 border-indigo-200",
    DRAFT: "bg-slate-100 text-slate-800 border-slate-200",
    SUBMITTED: "bg-amber-100 text-amber-800 border-amber-200",
    ISSUER_APPROVED: "bg-blue-100 text-blue-800 border-blue-200",
    SAFETY_APPROVED: "bg-indigo-100 text-indigo-800 border-indigo-200",
    PLANT_HEAD_APPROVED: "bg-violet-100 text-violet-800 border-violet-200",
    ACTIVE: "bg-emerald-100 text-emerald-800 border-emerald-200",
    EXPIRED: "bg-rose-100 text-rose-800 border-rose-200",
    REJECTED: "bg-rose-100 text-rose-800 border-rose-200",
    SCHEDULED: "bg-slate-100 text-slate-800 border-slate-200",
    DUE: "bg-amber-100 text-amber-800 border-amber-200",
    COMPLETED: "bg-emerald-100 text-emerald-800 border-emerald-200",
    OVERDUE: "bg-rose-100 text-rose-800 border-rose-200",
    INVESTIGATION: "bg-blue-100 text-blue-800 border-blue-200",
    CAPA_ASSIGNED: "bg-indigo-100 text-indigo-800 border-indigo-200",
    VERIFIED: "bg-violet-100 text-violet-800 border-violet-200",
  };
  return map[status] ?? "bg-slate-100 text-slate-800 border-slate-200";
}

export function severityColor(s: string): string {
  const map: Record<string, string> = {
    LOW: "bg-emerald-100 text-emerald-800 border-emerald-200",
    MEDIUM: "bg-amber-100 text-amber-800 border-amber-200",
    HIGH: "bg-orange-100 text-orange-800 border-orange-200",
    CRITICAL: "bg-rose-100 text-rose-800 border-rose-200"
  };
  return map[s] ?? "bg-slate-100 text-slate-800 border-slate-200";
}

// Plant names are stored as "Meridian North Works — Integrated Manufacturing
// Unit"; chrome (header/sidebar) shows only the part before the em dash.
export function shortPlantName(name: string | null | undefined): string | null {
  if (!name) return null;
  return name.split(/\s+—\s+/)[0].trim();
}

export function humanize(s: string): string {
  return s.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function workflowChipColor(status: string): string {
  if (status === "COMPLETED") return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (status === "REJECTED") return "bg-rose-100 text-rose-800 border-rose-200";
  if (status === "IN_PROGRESS") return "bg-blue-100 text-blue-800 border-blue-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}
