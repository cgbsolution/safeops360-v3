// The SafeOps Vision workspace header: the standard PageHeader + the Tier-2
// workspace tab strip (Overview / Review Queue / Analytics / Signals + the
// module's own screens). Server-safe (no hooks). The selected plant rides
// along on every tab link so switching tabs keeps the plant.

import { PageHeader } from "@/components/page-header";
import { WorkspaceTabs } from "@/components/analytics/workspace-tabs";
import { REGISTERS } from "@/lib/registers";

export function visionTabs(plantId?: string | null) {
  return REGISTERS.vision.tabs.map((t) => {
    if (!plantId) return t;
    const sep = t.href.includes("?") ? "&" : "?";
    return { ...t, href: `${t.href}${sep}plant=${encodeURIComponent(plantId)}` };
  });
}

export function VisionHeader({
  active,
  title,
  description,
  action,
  crumbs = [],
  plantId,
}: {
  /** Key of the active workspace tab (see REGISTERS.vision.tabs). */
  active: string;
  title?: string;
  description?: string;
  action?: React.ReactNode;
  /** Extra breadcrumb levels after "SafeOps Vision". */
  crumbs?: { label: string; href?: string }[];
  plantId?: string | null;
}) {
  const spec = REGISTERS.vision;
  const activeTab = spec.tabs.find((t) => t.key === active);
  return (
    <>
      <PageHeader
        title={title ?? spec.title}
        description={description}
        breadcrumbs={[
          { label: "Operational Safety" },
          { label: spec.title, href: spec.base },
          ...(crumbs.length ? crumbs : activeTab ? [{ label: activeTab.label }] : []),
        ]}
        action={action}
      />
      <WorkspaceTabs tabs={visionTabs(plantId)} active={active} />
    </>
  );
}
