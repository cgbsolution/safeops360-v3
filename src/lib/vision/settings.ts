// Effective per-plant Vision settings, for UI copy only. Pure.
//
// The server (services/vision/settings.effective) is the authority: plant
// override → deployment default, and the air-gap switch always wins. When the
// server sends `effective`, it is used as-is; otherwise this mirrors the merge.

import type { PlantSettings, VisionSettings } from "./types";

export interface EffectivePlant {
  enabled: boolean;
  enrichmentEnabled: boolean;
  patrolEnabled: boolean;
  airgapped: boolean;
}

export function effectivePlant(ps: PlantSettings | null | undefined, s: VisionSettings | null | undefined): EffectivePlant {
  const air = ps?.effective?.airgapped ?? s?.airgapped ?? false;
  const enrich = ps?.effective?.enrichmentEnabled ?? ((ps?.enrichmentEnabled ?? s?.enrichmentEnabled ?? false) && !air);
  const patrol = ps?.effective?.patrolEnabled ?? ((ps?.patrolEnabled ?? s?.patrolEnabled ?? false) && enrich);
  return {
    enabled: ps?.effective?.enabled ?? !!ps?.enabled,
    enrichmentEnabled: !!enrich,
    patrolEnabled: !!patrol,
    airgapped: !!air,
  };
}

/** Why the Virtual Safety Walk cannot run here, or null when it can. */
export function patrolBlocker(e: EffectivePlant): string | null {
  if (e.airgapped) return "This deployment is air-gapped: no frame or text ever leaves the site for enrichment, so the virtual safety walk cannot run here. Detection rules on the gateways are unaffected.";
  if (!e.enrichmentEnabled) return "The virtual safety walk needs enrichment, which is off for this plant. An administrator can switch it on in Privacy & Settings; until then patrol is disabled and nothing is sent anywhere.";
  if (!e.patrolEnabled) return "Patrol is switched off for this plant. An administrator can enable it in Privacy & Settings.";
  return null;
}
