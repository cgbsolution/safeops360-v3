import Link from "next/link";
import { Suspense } from "react";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { buildPermitListWhere } from "@/lib/auth/list-filters";
import { PageHeader } from "@/components/page-header";
import { RegisterTabs, RegisterWorkspacePane } from "@/components/analytics/register-workspace";
import { resolveTab } from "@/lib/registers";
import { Button } from "@/components/ui/button";
import { Archive, FileDown, Plus, ScanLine } from "lucide-react";
import { statusColor, humanize } from "@/lib/utils";
import { WorkflowEngine } from "@/lib/workflow/engine";
import { Can } from "@/components/auth/can";
import { PtwTable, type PermitRow } from "./ptw-table";
import { FilterTab, FilterTabsList } from "@/components/ui/filter-tabs";
import { AnalyticsStripSkeleton } from "@/components/dashboard/analytics-strip";
import { PtwAnalyticsStrip } from "@/components/ptw/analytics-strip";
import { PtwControlCenter } from "@/components/ptw/control-center/control-center";
import { OcrAccuracyPanel } from "@/components/ptw/jsl/ocr-accuracy";
import { PtwImpairmentsWorkspace } from "@/components/ptw/impairments/impairments-workspace";
import { STEP_FILTERS } from "@/lib/ptw/steps";
import { PtwInsightsPanel } from "@/components/ptw/insights-panel";
import { resolvePlantContext } from "@/lib/plant-context";

export const dynamic = "force-dynamic";

const PERMIT_TYPE_COLORS: Record<string, string> = {
  HOT_WORK: "bg-orange-100 text-orange-800 border-orange-200",
  CONFINED_SPACE: "bg-violet-100 text-violet-800 border-violet-200",
  WORK_AT_HEIGHT: "bg-blue-100 text-blue-800 border-blue-200",
  EXCAVATION: "bg-amber-100 text-amber-800 border-amber-200",
  ELECTRICAL_LOTO: "bg-yellow-100 text-yellow-800 border-yellow-200",
  LIFTING: "bg-teal-100 text-teal-800 border-teal-200",
  GENERAL_COLD: "bg-slate-100 text-slate-800 border-slate-200"
};

const TYPE_OPTIONS = [
  { code: "HOT_WORK", label: "Hot Work" },
  { code: "CONFINED_SPACE", label: "Confined Space" },
  { code: "WORK_AT_HEIGHT", label: "Work at Height" },
  { code: "EXCAVATION", label: "Excavation" },
  { code: "ELECTRICAL_LOTO", label: "Electrical / LOTO" },
  { code: "LIFTING", label: "Lifting Operations" },
  { code: "GENERAL_COLD", label: "Cold Work" }
];

const STATUS_OPTIONS = [
  { code: "DRAFT", label: "Draft" },
  { code: "SUBMITTED", label: "Submitted" },
  { code: "ISSUER_APPROVED", label: "Issuer Approved" },
  { code: "SAFETY_APPROVED", label: "Safety Approved" },
  { code: "PLANT_HEAD_APPROVED", label: "Plant Head Approved" },
  { code: "ACTIVE", label: "Active" },
  { code: "SUSPENDED", label: "Suspended" },
  { code: "EXPIRED", label: "Expired" },
  { code: "CLOSED", label: "Closed" },
  { code: "REJECTED", label: "Rejected" }
];

// Permit row colour preference: physical state (SUSPENDED/EXPIRED) overrides
// workflow status when the permit is in a non-workflow lifecycle state.
function permitWorkflowColor(workflowStatus: string | undefined, permitStatus: string) {
  if (permitStatus === "SUSPENDED") return "bg-amber-100 text-amber-800 border-amber-200";
  if (permitStatus === "EXPIRED") return "bg-rose-100 text-rose-800 border-rose-200";
  if (workflowStatus === "COMPLETED") return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (workflowStatus === "REJECTED") return "bg-rose-100 text-rose-800 border-rose-200";
  if (workflowStatus === "IN_PROGRESS") return "bg-blue-100 text-blue-800 border-blue-200";
  return statusColor(permitStatus);
}

export default async function PTWPage(props: { searchParams: Promise<{ tab?: string; type?: string; status?: string; archived?: string; plantId?: string; plant?: string; step?: string }> }) {
  const searchParams = await props.searchParams;

  // Tier-2 workspace tabs. Analytics, Signals and Control Center are PANES on
  // this route, not screens of their own — see @/lib/registers.
  // Control Center is the default pane, but an old register link (?status=,
  // ?type=, ?archived=, ?step=) still lands on the register it was written for.
  const registerFilter = searchParams.status || searchParams.type || searchParams.archived || searchParams.step;
  const activeTab = resolveTab("ptw", searchParams.tab ?? (registerFilter ? "register" : undefined));
  if (activeTab !== "register") {
    // Plant picker options for the live board and the insights panel (both
    // re-check plant scope server-side; this list only drives the dropdown).
    const needsPlants = activeTab === "control-center" || activeTab === "analytics" || activeTab === "impairments" || activeTab === "ocr-accuracy";
    const plantCtx = needsPlants
      ? await resolvePlantContext(searchParams.plantId ?? searchParams.plant ?? null)
      : null;
    const plantOptions = (plantCtx?.plants ?? []).map((p) => ({ id: p.id, name: p.name }));
    return (
      <RegisterWorkspacePane
        register="ptw"
        tab={activeTab}
        searchParams={props.searchParams}
        panes={
          activeTab === "control-center"
            ? { "control-center": <Suspense fallback={null}><PtwControlCenter plants={plantOptions} defaultPlantId={plantCtx?.plantId ?? null} /></Suspense> }
            : activeTab === "impairments"
              ? { impairments: <PtwImpairmentsWorkspace plants={plantOptions} defaultPlantId={searchParams.plant ?? plantCtx?.plantId ?? null} /> }
              : activeTab === "ocr-accuracy"
                ? { "ocr-accuracy": <OcrAccuracyPanel plants={plantOptions} defaultPlantId={searchParams.plant ?? plantCtx?.plantId ?? null} /> }
                : undefined
        }
        analyticsExtra={
          activeTab === "analytics"
            ? <PtwInsightsPanel plants={plantOptions} defaultPlantId={searchParams.plant ?? plantCtx?.plantId ?? null} />
            : undefined
        }
      />
    );
  }

  // Lazy auto-expiry sweep — flips permits whose validTo has passed to EXPIRED
  // before we render counts. Cheap when nothing is overdue.
  try {
    await WorkflowEngine.sweepExpiredPermits();
  } catch (e) {
    console.error("PTW expiry sweep failed:", e);
  }

  // Hide soft-deleted permits (governed-entity delete). The backend filters
  // these out of its API reads; the frontend reads via Prisma directly, so we
  // exclude them here in the list + the type/status counts.
  // Archived permits (closed-loop retention flag) are hidden from the default
  // register; ?archived=1 shows only the archived ones.
  const showArchived = searchParams.archived === "1";
  // RBAC: the same rows GET /api/ptw would return (PTW.READ scope + the
  // named-party rule). Without this every user saw every permit.
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id ?? "";
  const scopeWhere = await buildPermitListWhere(userId);
  const where: any = { AND: [scopeWhere, { isDeleted: false, isArchived: showArchived }] };
  if (searchParams.type) where.AND.push({ type: searchParams.type });
  if (searchParams.status) where.AND.push({ status: searchParams.status });
  // Pipeline tile → register: a step is a status set, plus the current
  // workflow step name for the approval sub-steps (all under SUBMITTED).
  const stepFilter = searchParams.step ? STEP_FILTERS[searchParams.step] : undefined;
  if (stepFilter) {
    where.AND.push({ status: { in: stepFilter.statuses } });
    if (stepFilter.workflowStepContains) {
      const inst = await prisma.workflowInstance.findMany({
        where: { module: "PTW", currentStepName: { contains: stepFilter.workflowStepContains, mode: "insensitive" } },
        select: { recordId: true },
      });
      where.AND.push({ id: { in: inst.map((i) => i.recordId) } });
    }
  }

  // Three independent reads — run them in parallel.
  const [items, typeCounts, statusCounts] = await Promise.all([
    prisma.permit.findMany({
      where,
      select: {
        id: true,
        number: true,
        type: true,
        scopeOfWork: true,
        validFrom: true,
        validTo: true,
        status: true,
        shiftId: true,
        plant: { select: { name: true } },
        area: { select: { name: true } }
      },
      orderBy: { createdAt: "desc" },
      take: 80
    }),
    prisma.permit.groupBy({ by: ["type"], where: { AND: [scopeWhere, { isDeleted: false }] }, _count: true }),
    prisma.permit.groupBy({ by: ["status"], where: { AND: [scopeWhere, { isDeleted: false }] }, _count: true })
  ]);

  const typeCountMap: Record<string, number> = {};
  typeCounts.forEach((c) => {
    typeCountMap[c.type] = c._count;
  });

  const ids = items.map((i) => i.id);
  const instances = ids.length
    ? await prisma.workflowInstance.findMany({
        where: { module: "PTW", recordId: { in: ids } },
        select: { recordId: true, status: true, currentStepName: true }
      })
    : [];
  const instanceByRecord = new Map(instances.map((i) => [i.recordId, i]));
  const shiftIds = [...new Set(items.map((i) => i.shiftId).filter((x): x is string => !!x))];
  const shiftCode = new Map(
    (shiftIds.length
      ? await prisma.masterItem.findMany({ where: { id: { in: shiftIds } }, select: { id: true, code: true } })
      : []
    ).map((m) => [m.id, m.code])
  );
  const statusCountMap: Record<string, number> = {};
  statusCounts.forEach((c) => {
    statusCountMap[c.status] = c._count;
  });

  const all = Object.values(statusCountMap).reduce((a, b) => a + b, 0);
  const active = statusCountMap.ACTIVE ?? 0;
  const closed = statusCountMap.CLOSED ?? 0;
  const expired = statusCountMap.EXPIRED ?? 0;
  const suspended = statusCountMap.SUSPENDED ?? 0;

  const rows: PermitRow[] = items.map((p) => {
    const inst = instanceByRecord.get(p.id);
    const workflowStep = inst ? inst.currentStepName ?? "Completed" : humanize(p.status);
    const workflowColor = permitWorkflowColor(inst?.status, p.status);
    return {
      id: p.id,
      number: p.number,
      type: p.type,
      typeColor: PERMIT_TYPE_COLORS[p.type] ?? "bg-slate-100 text-slate-800 border-slate-200",
      plantName: p.plant.name.replace(" Integrated Unit", "").replace(" Grinding Unit", ""),
      areaName: p.area?.name ?? null,
      scopeOfWork: p.scopeOfWork,
      validFrom: p.validFrom.toISOString(),
      validTo: p.validTo.toISOString(),
      shift: p.shiftId ? shiftCode.get(p.shiftId) ?? null : null,
      workflowStep,
      workflowColor
    };
  });

  return (
    <div>
      <PageHeader
        title="Permit to Work"
        description="High-risk work authorization with structured approvals and site safety checks"
        action={
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <a href="/api/ptw/export/register" target="_blank" rel="noreferrer">
                <FileDown size={14} /> Export Register
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={showArchived ? "/ptw?tab=register" : "/ptw?archived=1"}>
                <Archive size={14} /> {showArchived ? "Live Permits" : "Archived"}
              </Link>
            </Button>
            <Can permission="PTW.CREATE">
              <Button asChild variant="outline" size="sm">
                <Link href="/ptw/new?scan=1">
                  <ScanLine size={14} /> Scan paper permit
                </Link>
              </Button>
            </Can>
            <Can permission="PTW.CREATE">
              <Button asChild>
                <Link href="/ptw/new">
                  <Plus size={16} /> New Permit
                </Link>
              </Button>
            </Can>
          </div>
        }
      />
      <RegisterTabs register="ptw" />
      {stepFilter && (
        <div className="mb-3 flex items-center gap-2 text-sm text-slate-700">
          <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 font-medium text-amber-900">
            Pipeline step: {stepFilter.label}
          </span>
          <Link href="/ptw?tab=register" className="text-primary-700 underline-offset-4 hover:underline">Clear</Link>
        </div>
      )}

      <div className="mb-4">
        <Suspense fallback={<AnalyticsStripSkeleton />}>
          <PtwAnalyticsStrip />
        </Suspense>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-5">
        <StatBox label="Total" value={all} tone="default" />
        <StatBox label="Active" value={active} tone="success" />
        <StatBox label="Suspended" value={suspended} tone="warning" />
        <StatBox label="Closed" value={closed} tone="default" />
        <StatBox label="Expired" value={expired} tone="danger" />
      </div>

      {/* TYPE and STATUS filter tabs hidden — uncomment to restore
      <FilterTabsList label="Type" className="mb-3">
        ...
      </FilterTabsList>
      <FilterTabsList label="Status" className="mb-4">
        ...
      </FilterTabsList>
      */}

      <PtwTable data={rows} />
    </div>
  );
}

function StatBox({ label, value, tone }: { label: string; value: number; tone: "default" | "success" | "warning" | "danger" }) {
  const colors = {
    default: "bg-primary-50 text-primary-800",
    success: "bg-emerald-50 text-emerald-800",
    warning: "bg-amber-50 text-amber-800",
    danger: "bg-rose-50 text-rose-800"
  };
  return (
    <div className={`rounded-xl border p-4 ${colors[tone]}`}>
      <div className="text-xs uppercase tracking-wider opacity-70">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
    </div>
  );
}
