// Facilities → Plants: shared types and helpers for the plant (= factory site)
// register and settings screens. The backend is /api/plant-admin.

/** Prisma `where` for plant pickers: archived plants keep their records but
 *  are no longer offered for new work. */
export const ACTIVE_PLANT = { archivedAt: null } as const;

/** Plant names are stored as "<short name> — <full title>"; the header and
 *  sidebar show only the short part. Kept in step with services/plant_admin.py. */
export const NAME_SEP = " — ";

export function splitPlantName(name: string | null | undefined): { shortName: string; title: string } {
  const [short, ...rest] = (name ?? "").trim().split(/\s+—\s+/);
  return { shortName: (short ?? "").trim(), title: rest.join(NAME_SEP).trim() };
}

export function joinPlantName(shortName: string, title?: string | null): string {
  const s = shortName.trim();
  const t = (title ?? "").trim();
  return t ? `${s}${NAME_SEP}${t}` : s;
}

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh",
  "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry",
  "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
  "West Bengal",
];

export type PlantProfileLink = { id: string; factoryName: string; profileStatus: string } | null;

export type PlantBase = {
  id: string;
  code: string;
  name: string;
  shortName: string;
  title: string;
  location: string;
  state: string;
  unitType: string;
  createdAt: string | null;
  archivedAt: string | null;
  archived: boolean;
};

export type PlantRegisterRow = PlantBase & {
  areaCount: number;
  departmentCount: number;
  homeUserCount: number;
  grantCount: number;
  keyRecordCount: number;
  profile: PlantProfileLink;
};

export type PlantRegister = {
  plants: PlantRegisterRow[];
  canCreate: boolean;
  unitTypes: string[];
};

export type PlantPerson = {
  id: string;
  name: string;
  email: string;
  designation: string | null;
  department: string | null;
  role: string;
};

export type PlantArea = { id: string; name: string; ownerUserId: string | null; ownerName: string | null; usage: number };
export type PlantDepartment = { id: string; name: string; code: string | null; active: boolean; usage: number; people: number };
export type PlantGrant = { id: string; assignedAt: string | null; roleId: string; roleCode: string; roleName: string; user: PlantPerson };

export type PlantCaps = {
  canUpdate: boolean;
  canRemove: boolean;
  canManageAccess: boolean;
  canManageModules: boolean;
  canSetCost: boolean;
  canCreateProfile: boolean;
};

export type PlantDetail = PlantBase & {
  archivedById: string | null;
  profile: PlantProfileLink;
  areas: PlantArea[];
  departments: PlantDepartment[];
  homeUsers: PlantPerson[];
  grants: PlantGrant[];
  unitTypes: string[];
  caps: PlantCaps;
};

export type UsageItem = { table: string; label: string; count: number };
export type PlantUsage = { setup: UsageItem[]; blockers: UsageItem[]; homeUsers: number; deletable: boolean };

/** Reads the message out of any backend / proxy error body. */
export async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const j = await res.json();
    const d = j?.detail ?? j?.error ?? j?.message;
    if (typeof d === "string") return d;
    if (d && typeof d.message === "string") return d.message;
    if (Array.isArray(d) && d[0]?.msg) return String(d[0].msg);
  } catch {
    /* non-JSON body */
  }
  return `${fallback} (${res.status})`;
}

/** fetch → JSON, throwing the backend's own message on a non-2xx. */
export async function plantApi<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(`/api/plant-admin${path}`, {
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Request failed"));
  return (await res.json().catch(() => ({}))) as T;
}
