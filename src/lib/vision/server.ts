// Server-side context for the SafeOps Vision pages (server components only).
//
// Plants come from the same accessible-plants lookup every plant-scoped page
// uses (resolvePlantContext). Equipment for the zone editor / camera form is
// the Equipment master for those plants, read through Prisma like the other
// Prisma-reading register pages; the backend re-validates that every
// equipment id belongs to the camera's plant on save.

import { prisma } from "@/lib/prisma";
import { resolvePlantContext } from "@/lib/plant-context";
import type { EquipmentOption, PlantOption } from "./types";

export type VisionSearchParams = Record<string, string | undefined>;

export async function visionPageContext(sp: VisionSearchParams): Promise<{ plants: PlantOption[]; plantId: string | null }> {
  try {
    const ctx = await resolvePlantContext(sp.plant ?? sp.plantId ?? null);
    return { plants: ctx.plants.map((p) => ({ id: p.id, name: p.name, code: p.code })), plantId: ctx.plantId };
  } catch {
    return { plants: [], plantId: sp.plant ?? sp.plantId ?? null };
  }
}

/** Active equipment at the user's accessible plants; null when it could not be read (never "none"). */
export async function visionEquipment(plantIds: string[]): Promise<EquipmentOption[] | null> {
  if (plantIds.length === 0) return [];
  try {
    const rows = await prisma.equipment.findMany({
      where: { plantId: { in: plantIds }, active: true },
      select: { id: true, code: true, name: true, plantId: true, location: true },
      orderBy: { name: "asc" },
      take: 5000,
    });
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, plantId: r.plantId, location: r.location }));
  } catch (e) {
    console.error("[vision] equipment lookup failed:", e);
    return null;
  }
}
