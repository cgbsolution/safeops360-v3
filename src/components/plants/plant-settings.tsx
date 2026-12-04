"use client";

// One plant's settings, under Facilities → Plants. Tabs: General, Areas,
// Departments, People & access, Modules, Archive & delete. Every tab saves
// straight to /api/plant-admin and refreshes the server data.

import { useState } from "react";
import { Archive } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { PlantDetail } from "@/lib/plants/plant-admin";
import { PlantGeneralTab } from "./plant-general-tab";
import { PlantAreasTab } from "./plant-areas-tab";
import { PlantDepartmentsTab } from "./plant-departments-tab";
import { PlantAccessTab } from "./plant-access-tab";
import { PlantModulesTab } from "./plant-modules-tab";
import { PlantRemoveTab } from "./plant-remove-tab";

const TABS = ["general", "areas", "departments", "people", "modules", "remove"] as const;
type Tab = (typeof TABS)[number];

export function PlantSettings({ plant, initialTab }: { plant: PlantDetail; initialTab?: string }) {
  const start = (TABS as readonly string[]).includes(initialTab ?? "") ? (initialTab as Tab) : "general";
  const [tab, setTab] = useState<Tab>(start);
  const people = plant.homeUsers.length + plant.grants.length;

  return (
    <div className="space-y-4">
      {plant.archived ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <Archive size={16} className="mt-0.5 shrink-0" />
          <div>
            <span className="font-semibold">This plant is archived.</span> Its records are kept, but it no longer appears in plant
            pickers, the plant switcher or the Consolidated Dashboard. Restore it from the Archive &amp; delete tab.
          </div>
        </div>
      ) : null}

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="areas">Areas ({plant.areas.length})</TabsTrigger>
          <TabsTrigger value="departments">Departments ({plant.departments.length})</TabsTrigger>
          <TabsTrigger value="people">People &amp; access ({people})</TabsTrigger>
          <TabsTrigger value="modules">Modules</TabsTrigger>
          <TabsTrigger value="remove">Archive &amp; delete</TabsTrigger>
        </TabsList>
        <TabsContent value="general" className="mt-4">
          <PlantGeneralTab plant={plant} />
        </TabsContent>
        <TabsContent value="areas" className="mt-4">
          <PlantAreasTab plant={plant} />
        </TabsContent>
        <TabsContent value="departments" className="mt-4">
          <PlantDepartmentsTab plant={plant} />
        </TabsContent>
        <TabsContent value="people" className="mt-4">
          <PlantAccessTab plant={plant} />
        </TabsContent>
        <TabsContent value="modules" className="mt-4">
          <PlantModulesTab plant={plant} />
        </TabsContent>
        <TabsContent value="remove" className="mt-4">
          <PlantRemoveTab plant={plant} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
