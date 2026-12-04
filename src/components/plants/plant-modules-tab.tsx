"use client";

import { Card, CardContent } from "@/components/ui/card";
import { FactoryModuleMatrix } from "@/components/licensing/factory-module-matrix";
import type { PlantDetail } from "@/lib/plants/plant-admin";

// Which licensed modules this plant can use — the same per-factory allocation
// as Licensing, locked to this plant.
export function PlantModulesTab({ plant }: { plant: PlantDetail }) {
  if (plant.archived) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-slate-500">Restore the plant to change which modules it can use.</CardContent>
      </Card>
    );
  }
  if (!plant.caps.canManageModules) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-slate-500">
          Module allocation is managed by licence administrators. Ask a System Admin to turn modules on or off for {plant.code}.
        </CardContent>
      </Card>
    );
  }
  return <FactoryModuleMatrix plantId={plant.id} />;
}
