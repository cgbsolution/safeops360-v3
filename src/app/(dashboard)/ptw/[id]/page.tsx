import { redirectMissingRecord } from "@/lib/nav/missing-record";
import { assertRecordAccess } from "@/lib/backend/record-access";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { can, getUserRoleCodes } from "@/lib/auth/permissions";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { SITE_SAFETY_CHECK, FLRA_TOOLTIP } from "@/lib/flra/terminology";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { WorkflowTracker } from "@/components/workflow/workflow-tracker";
import { ActionRecordPanel } from "@/components/workflow/action-record";
import { PARTY_INCLUDE, toParty } from "@/lib/workflow/party";
import { markRecordTasksRead } from "@/lib/workflow/read-state";
import { ApprovalPanel } from "@/components/workflow/approval-panel";
import { ExecutionPanel, VerificationPanel } from "@/components/workflow/execution-panel";
import { ResubmitPanel } from "@/components/workflow/resubmit-panel";
import { SuspendResumePanel } from "@/components/ptw/suspend-resume-panel";
import { ActiveOperationsPanel } from "@/components/ptw/active-operations-panel";
import { ClosurePanel } from "@/components/ptw/closure-panel";
import { AnnexuresPanel } from "@/components/ptw/annexures-panel";
import { AcceptPanel } from "@/components/ptw/accept-panel";
import { ImpairmentControlsPanel } from "@/components/ptw/impairment-controls-panel";
import { PtwLifecycleActions } from "@/components/ptw/lifecycle-actions";
import { PtwLotoPanel } from "@/components/loto/ptw-loto-panel";
import {
  IsolationVerifyPanel,
  EvidenceTimelineCard
} from "@/components/ptw/isolation-verify-panel";
import {
  AuditTrailPanel,
  ApprovalsCard,
  IsolationsCard
} from "@/components/ptw/audit-trail-panel";
import { PrintButton } from "@/components/ui/print-button";
import { HiraSuggestionsPanel } from "@/components/hira/hira-suggestions-panel";
import { AgentAssistantCard } from "@/components/agents/agent-assistant-card";
import { PanelBoundary } from "@/components/ui/panel-boundary";
import { getPtwActivationGate } from "@/lib/ptw/activation-gate";
import { formatDateTime, statusColor, humanize } from "@/lib/utils";
import { CheckCircle2, XCircle, Clock, FileText, Hammer, AlertTriangle, PlayCircle, RefreshCcw } from "lucide-react";
import { TaskHandoverPanel } from "@/components/workflow/task-handover-panel";
import { backendFetch } from "@/lib/backend/fetch";
import { JslRecordPanel } from "@/components/ptw/jsl/jsl-record-panel";
import { PaperClosurePanel } from "@/components/ptw/jsl/paper-closure-panel";
import { PaperProgressCard } from "@/components/ptw/jsl/paper-progress-card";
import type { PermitFormView } from "@/lib/ptw/jsl-cwp";

export const dynamic = "force-dynamic";

function safeParseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export default async function PermitDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id ?? "";
  const role = (session?.user as any)?.role ?? "";

  // Same RBAC scope as the API before any Prisma read (see lib/backend/record-access).
  await assertRecordAccess(`/api/ptw/${encodeURIComponent(params.id)}`, "PTW.READ");

  const p = await prisma.permit.findUnique({
    where: { id: params.id },
    include: {
      plant: true,
      area: true,
      originator: true,
      issuer: true,
      receiver: true,
      flras: { include: { crewSignatures: true } },
      workCrew: { include: { user: { select: { id: true, name: true, designation: true } } } },
      extensions: {
        orderBy: { requestedAt: "desc" },
        include: {
          requestedBy: { select: { name: true } },
          approvedBy: { select: { name: true } }
        }
      },
      isolations: true,
      approvalsLog: {
        orderBy: { decidedAt: "asc" },
        include: { approver: { select: { name: true, designation: true } } }
      },
      suspensions: {
        orderBy: { suspendedAt: "asc" },
        include: {
          suspendedBy: { select: { name: true } },
          resumedBy: { select: { name: true } }
        }
      },
      gasTestReadings: {
        orderBy: { recordedAt: "asc" },
        take: 50,
        include: { recordedBy: { select: { name: true } } }
      },
      // Closed-loop field evidence (GPS + photo + signature per action)
      actionEvidence: {
        orderBy: { capturedAt: "asc" },
        include: {
          actor: { select: { name: true } },
          photos: { select: { id: true } }
        }
      }
    }
  });
  // Soft-deleted permits (governed-entity delete) are treated as gone — a
  // deep-link/bookmark to one 404s rather than rendering a removed record.
  if (!p || p.isDeleted) redirectMissingRecord("/ptw", "Permit");
  const shift = p.shiftId
    ? await prisma.masterItem.findUnique({ where: { id: p.shiftId }, select: { label: true } })
    : null;

  // Opening the record clears its Inbox unread state, however the viewer got
  // here. No-op unless they're the action owner.
  await markRecordTasksRead({ module: "PTW", recordId: p.id, userId });

  const activationGate = await getPtwActivationGate(p.id);
  // Plant permit format (JSL Common Work Permit). A failed read degrades to the
  // standard permit view rather than taking the page down.
  const formView = await backendFetch<PermitFormView>(`/api/ptw/${encodeURIComponent(p.id)}/form`)
    .catch(() => ({ format: null }) as PermitFormView);
  const jsl = formView.format && formView.definition ? formView : null;
  // A JSL permit digitised from paper is run on paper: nothing is approved in the tool, and
  // it is closed by scanning the closed paper. The approval stepper and action panels give
  // way to the paper progress card and the close-from-paper panel.
  const paper = jsl?.source === "PAPER_SCAN" ? jsl : null;
  const liveFlra = p.flras.find((f) => f.status === "IN_PROGRESS" || f.status === "COMPLETED") ?? null;
  const supersededFlras = p.flras.filter((f) => f.status === "SUPERSEDED");

  // B9 — defensive JSON parse
  const ppe = safeParseJson<Record<string, boolean>>(p.ppeChecklist, {});

  // Workflow context — same pattern as Observation / Near Miss
  const instance = await prisma.workflowInstance.findUnique({
    where: { module_recordId: { module: "PTW", recordId: p.id } },
    include: {
      definition: { include: { steps: { orderBy: { sequence: "asc" } } } },
      history: { include: { performedBy: { include: PARTY_INCLUDE } }, orderBy: { performedAt: "asc" } },
      pendingTasks: { include: { assignedTo: { include: PARTY_INCLUDE } } }
    }
  });

  // Include OVERDUE/ESCALATED so an assignee can still act once a task
  // slips past its due date (mirrors the near-miss page).
  const OPEN_TASK_STATUSES = ["PENDING", "OVERDUE", "ESCALATED"];
  // A paper permit has no task to act on here (one digitised before 2026-12-07 may still
  // hold an old approval task: it is closed from the paper, which closes that task).
  const myTask = paper ? undefined : instance?.pendingTasks.find((t) => t.assignedToId === userId && OPEN_TASK_STATUSES.includes(t.status));
  const isInitiator = !!instance && instance.initiatedById === userId;
  const showResubmit = !!instance && instance.status === "REJECTED" && isInitiator;
  const lastRejection = instance?.history
    .filter((h) => h.action === "REJECTED")
    .sort((a, b) => new Date(b.performedAt).getTime() - new Date(a.performedAt).getTime())[0];

  // Activation-gate hint shown to receiver during ASSIGNEE_TASK step
  const isReceiverStep =
    !!myTask &&
    myTask.taskType === "EXECUTION" &&
    myTask.assignedToId === p.receiverId;
  const activationBlocked = isReceiverStep && !activationGate.ok;

  // Closed-loop rebuild: the acceptance step is a dedicated signed act
  // (POST /api/ptw/{id}/accept); FLRA / legacy combined steps keep the
  // generic execution panel.
  const isAcceptStep =
    isReceiverStep && myTask!.stepName === "Receiver Accepts Permit";
  // By step type, not name: the JSL chain's closure step is "Area In-charge Closure".
  const myStep = myTask ? instance?.definition.steps.find((s) => s.id === myTask.stepId) : undefined;
  const isClosureApproval =
    !!myTask && myTask.taskType === "APPROVAL" && (myStep?.stepType === "CLOSURE" || myTask.stepName === "Closure");

  // The API decides every action below from the roles the user is ASSIGNED (UserRole) and from
  // PTW.UPDATE scoped to this permit. The session's single legacy role can disagree with both (an
  // account shown as HSE Manager may hold only Safety Officer, PTW.UPDATE on its own records), and
  // then the page offered buttons that failed with 403. Ask the same questions here.
  const roleCodes = userId ? await getUserRoleCodes(userId) : [];
  const holds = (...codes: string[]) => roleCodes.some((r) => codes.includes(r));
  const updateHere = userId
    ? (await can(userId, "PTW.UPDATE", {
        module: "PTW", recordId: p.id, plantId: p.plantId, departmentId: (p as any).departmentId ?? null,
        record: { originatorId: p.originatorId, issuerId: p.issuerId, receiverId: p.receiverId },
      })).allowed
    : false;
  const PRIV = ["HSE_MANAGER", "ADMIN", "SYSTEM_ADMIN"];
  const HANDBACK = ["PERMIT_ISSUER", "SAFETY_OFFICER", "PLANT_HEAD", ...PRIV];

  // Suspend / resume stays an HSE / Admin action in the UI (the API needs PTW.UPDATE on the permit).
  const canSuspendResume = updateHere && (holds(...PRIV) || role === "HSE_MANAGER" || role === "ADMIN");
  // Mirrors the role set enforced by `decide_extension` on the API. This used
  // to reuse `canSuspendResume` (HSE Manager / Admin only), which is narrower
  // than what the backend accepts — so a Plant Head saw no Approve/Reject on a
  // pending extension the API would have let them decide.
  // JSL permits: the issuer named on the permit also decides (API: is_named_format_issuer).
  const canDecideExtension = updateHere && (holds(...HANDBACK) || (!!jsl && userId === p.issuerId));
  // Mirrors _PRIV_ROLES on the API — the only roles allowed to declare Work
  // Completed for the receiver. Issuer/Safety Officer are deliberately absent.
  const isPrivRole = updateHere && holds(...PRIV);
  // Handback, isolation verification (with the receiver), archive: _HANDBACK_ROLES on the API.
  const canVerifyRoles = updateHere && holds(...HANDBACK);
  // Mirrors POST /cancel: before activation HSE/Admin, the originator or the issuer;
  // with work in progress (ACTIVE / SUSPENDED) only HSE/Admin. Anyone else got the
  // button and then a 403.
  const cancelPriv = updateHere && holds(...PRIV);
  const canCancel = updateHere && (holds(...PRIV) || userId === p.originatorId || userId === p.issuerId);

  // A permit closed through the unexecuted-withdrawal path is terminal but is
  // NOT a completed job. Both the header badge and the stepper have to say so
  // — a viewer skimming the top of the screen must not read "Cancelled" (or
  // worse, a completed-looking closure) and infer work was done or pulled
  // mid-job. `executionState` is the fact; `status` is only the workflow slot.
  const executionState = (p as any).executionState as string | null;
  const closureType = (p as any).closureType as string | null;
  const isUnexecutedClosure = closureType === "UNEXECUTED_CLOSURE";
  const terminalNotice = isUnexecutedClosure
    ? {
        label: "Withdrawn — Unexecuted",
        detail:
          "This permit expired before the receiver acknowledged it. No work was carried out under it, and no work-completion closure occurred."
      }
    : null;

  return (
    <div>
      <PageHeader
        title={p.number}
        description={`${humanize(p.type)} · ${p.scopeOfWork.slice(0, 60)}`}
        breadcrumbs={[{ label: "Permits", href: "/ptw?tab=register" }, { label: p.number }]}
        action={
          <div className="flex items-center gap-2">
            {isUnexecutedClosure ? (
              <Badge className="bg-slate-200 text-slate-700 border-slate-300">
                Withdrawn — Unexecuted
              </Badge>
            ) : instance ? (
              <Badge
                className={
                  instance.status === "COMPLETED"
                    ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                    : instance.status === "REJECTED" || p.status === "CANCELLED"
                      ? "bg-rose-100 text-rose-800 border-rose-200"
                      : p.status === "SUSPENDED"
                        ? "bg-amber-100 text-amber-800 border-amber-200"
                        : p.status === "EXPIRED"
                          ? "bg-rose-100 text-rose-800 border-rose-200"
                          : ["WORK_COMPLETED", "HANDBACK_INSPECTION"].includes(p.status)
                            ? "bg-teal-100 text-teal-800 border-teal-200"
                            : "bg-blue-100 text-blue-800 border-blue-200"
                }
              >
                {/* Closed-loop states live on the permit, not the workflow instance;
                    while approvals run, say whose step it is ("In Progress" said nothing). */}
                {paper || ["ACTIVE", "SUSPENDED", "EXPIRED", "ISSUED", "APPROVED", "WORK_COMPLETED", "HANDBACK_INSPECTION", "CANCELLED", "CLOSED"].includes(p.status)
                  ? humanize(p.status)
                  : instance.status === "IN_PROGRESS" && instance.currentStepName
                    ? `Awaiting ${instance.currentStepName}`
                    : humanize(instance.status)}
              </Badge>
            ) : (
              <Badge className={statusColor(p.status)}>{humanize(p.status)}</Badge>
            )}
            <PrintButton />
          </div>
        }
      />
      {/* HIRA context — visible to issuer + reviewers. Surfaces high-residual
          entries in the permit's area and any explicit influences-PTW flags.
          Sits above the workflow tracker so it's seen before approval action. */}
      <div className="mb-4">
        <PanelBoundary label="HIRA suggestions">
          <HiraSuggestionsPanel
            mode="ptw"
            plantId={p.plantId}
            areaId={p.areaId}
            permitType={p.type}
          />
        </PanelBoundary>
      </div>
      <div className="mb-4">
        <PanelBoundary label="Permit risk review">
          <AgentAssistantCard
            agentCode="PERMIT_RISK_REVIEWER"
            sourceModule="PTW"
            sourceRecordId={p.id}
            permission="AGENT.PERMIT_REVIEW_INVOKE"
            title="Permit Risk Reviewer"
            description="Review this permit for SIMOPS conflicts with concurrent permits, crew training currency, past incidents on similar work and recent findings in the area."
            runningLabel="Checking concurrent permits, crew competency and history…"
          />
        </PanelBoundary>
      </div>

      {paper && (
        <div className="mb-4">
          <PaperProgressCard
            status={p.status}
            paperSerialNo={paper.paperSerialNo}
            digitisedBy={paper.digitisedBy}
            digitisedAt={paper.createdAt}
            closedFromPaper={paper.closedFromPaper}
            lateSubmitted={paper.lateSubmitted}
            manualEntry={paper.manualEntry}
            closedAt={p.closedAt ? new Date(p.closedAt).toISOString() : null}
            outcome={(p as any).outcome ?? null}
            cancelledAt={(p as any).cancelledAt ? new Date((p as any).cancelledAt).toISOString() : null}
          />
        </div>
      )}
      {/* Workflow tracker */}
      {instance && !paper && (
        <div className="mb-4">
          <WorkflowTracker
            steps={instance.definition.steps.map((s) => ({
              id: s.id,
              sequence: s.sequence,
              stepType: s.stepType,
              name: s.name,
              approverRole: s.approverRole,
              approverField: s.approverField,
              slaHours: s.slaHours
            }))}
            history={instance.history.map((h) => ({
              id: h.id,
              stepId: h.stepId,
              stepName: h.stepName,
              action: h.action,
              performedAt: h.performedAt,
              comments: h.comments,
              // performedBy may be null if the actor was deleted; toParty
              // tolerates that (renders "Unassigned") so a missing actor never
              // crashes the audit-trail render.
              performedBy: toParty(h.performedBy)
            }))}
            // Only open tasks: once the last step is done its completed task
            // still sits at the current step and read as "Awaiting action".
            pendingTasks={instance.pendingTasks.filter((t) => OPEN_TASK_STATUSES.includes(t.status)).map((t) => ({
              id: t.id,
              stepId: t.stepId,
              stepName: t.stepName,
              status: t.status,
              dueAt: t.dueAt,
              assignedTo: toParty(t.assignedTo)
            }))}
            currentStepId={instance.currentStepId}
            status={instance.status}
            terminalNotice={terminalNotice}
          />
        </div>
      )}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          {/* The JSL Common Work Permit itself — what the issuer and area
              in-charge read before they sign. */}
          {paper?.paperClosable && updateHere && (
            <PanelBoundary label="Close from the paper">
              <PaperClosurePanel
                permitId={p.id}
                permitNumber={p.number}
                serialNo={paper.paperSerialNo}
                items={paper.definition?.closureItems}
              />
            </PanelBoundary>
          )}
          {jsl && (
            <PanelBoundary label="JSL work permit">
              <JslRecordPanel
                permitId={p.id}
                status={p.status}
                view={jsl}
                canAddGasTest={!paper && (canVerifyRoles || [p.receiverId, p.issuerId, jsl.people.areaIncharge.id].includes(userId))}
              />
            </PanelBoundary>
          )}
          {/* The narrative each actor wrote when completing their step —
              acceptance, hand-back, verification, rework reasons. Was only
              reachable by expanding the Audit Trail. */}
          {instance && (
            <ActionRecordPanel
              /* The open rejection is already quoted in full by the Resubmit panel;
                  don't print the same rework comment twice. Excluded by id, so an
                  earlier round's rejection still shows. */
              excludeIds={showResubmit && lastRejection ? [lastRejection.id] : []}
              history={instance.history.map((h) => ({
                id: h.id,
                stepId: h.stepId,
                stepName: h.stepName,
                action: h.action,
                performedAt: h.performedAt,
                comments: h.comments,
                attachments: h.attachments,
                performedBy: toParty(h.performedBy)
              }))}
              steps={instance.definition.steps.map((s) => ({ id: s.id, stepType: s.stepType }))}
            />
          )}

          {/* Closed-loop lifecycle actions: cancel / archive / report */}
          <PtwLifecycleActions
            permitId={p.id}
            status={p.status}
            isArchived={Boolean((p as any).isArchived)}
            canCancel={canCancel}
            canCancelActive={cancelPriv}
            canArchive={canVerifyRoles}
          />

          {/* Safety systems impaired in this zone: the controls the permit must
              carry (fire watch, co-sign, gas monitor…). Hidden when none apply. */}
          <ImpairmentControlsPanel permitId={p.id} />

          {/* Suspend / Resume banner — appears on ACTIVE or SUSPENDED permits.
              Not for a paper permit: it is suspended, extended and tested on paper. */}
          {!paper && (
          <SuspendResumePanel
            permitId={p.id}
            status={p.status}
            suspendedAt={p.suspendedAt}
            suspendedReason={p.suspendedReason}
            canAct={canSuspendResume}
          />
          )}

          {/* Active-phase operations: validity countdown, gas test, extensions, crew change */}
          {!paper && (
          <ActiveOperationsPanel
            permitId={p.id}
            plantId={p.plantId}
            status={p.status}
            validTo={p.validTo}
            type={p.type}
            workCrew={p.workCrew.map((c) => ({
              id: c.id,
              userId: c.userId,
              role: c.role,
              removedAt: c.removedAt,
              // c.user may be null if the linked user was deleted — fall
              // back to a placeholder so the row still renders.
              user: c.user
                ? { id: c.user.id, name: c.user.name, designation: c.user.designation }
                : { id: c.userId, name: "(deleted user)", designation: null }
            }))}
            extensions={p.extensions.map((e) => ({
              id: e.id,
              newValidTo: e.newValidTo,
              reason: e.reason,
              status: e.status as "PENDING" | "APPROVED" | "REJECTED",
              approverComments: e.approverComments
            }))}
            canAct={canSuspendResume}
            canDecideExtension={canDecideExtension}
            canRequestExtension={jsl ? canSuspendResume || userId === p.receiverId : undefined}
            jslExtension={jsl ? { maxHours: jsl.definition!.extensionMaxHours, heading: "Allowed only if the workers are the same" } : null}
          />
          )}

          {/* Approvals + Isolations summary cards */}
          <ApprovalsCard
            approvals={p.approvalsLog.map((a) => ({
              id: a.id,
              step: a.step,
              decision: a.decision,
              comments: a.comments,
              conditions: a.conditions,
              decidedAt: a.decidedAt,
              approver: a.approver
                ? { name: a.approver.name, designation: a.approver.designation }
                : null
            }))}
          />
          <IsolationsCard
            isolations={p.isolations.map((i) => ({
              id: i.id,
              isolationType: i.isolationType,
              description: i.description,
              isolationPointTag: i.isolationPointTag,
              lotoTagNumber: i.lotoTagNumber,
              isolationVerifiedAt: i.isolationVerifiedAt,
              restoredAt: i.restoredAt
            }))}
          />

          {/* Closed-loop: lock-out verification with field evidence — the
              activation gate blocks until every isolation is verified.
              (Previously nothing could set isolationVerifiedAt at all.) */}
          {!paper && ["APPROVED", "ISSUED", "SUBMITTED", "ACTIVE", "SUSPENDED"].includes(p.status) && (
            <IsolationVerifyPanel
              permitId={p.id}
              isolations={p.isolations.map((i) => ({
                id: i.id,
                isolationType: i.isolationType,
                description: i.description,
                isolationPointTag: i.isolationPointTag,
                lotoTagNumber: i.lotoTagNumber,
                isolationVerifiedAt: i.isolationVerifiedAt,
                restoredAt: i.restoredAt
              }))}
              canVerify={canVerifyRoles || (updateHere && userId === p.receiverId)}
            />
          )}

          {/* LOTO cross-reference (LOTO build spec §6). A reference/link only —
              the two data models stay separate. PanelBoundary so a LOTO backend
              hiccup degrades this one card instead of taking the permit page
              down; PTW must keep working whether or not LOTO is reachable. */}
          {/* Hazard annexures + precaution checklists. The screen the site EHS
              officer reads before approving: every attached checklist in one
              place, certified by a SINGLE signature at the safety step.
              PanelBoundary for the same reason as the LOTO card below. */}
          {!jsl && (
          <PanelBoundary label="Hazard annexures">
            {/* `editable` carries the STATUS only. Whether the checklists are
                already certified is the panel's own business: it reads
                precautionsCertifiedAt from the same API payload that renders
                the rows, so this page never needs a second source of truth for
                it (and does not have to select the column). */}
            <AnnexuresPanel
              permitId={p.id}
              editable={["DRAFT", "SUBMITTED"].includes(p.status)}
            />
          </PanelBoundary>
          )}

          <PanelBoundary label="Energy isolation (LOTO)">
            <PtwLotoPanel
              permitId={p.id}
              plantId={p.plantId}
              readOnly={["CLOSED", "CANCELLED", "REJECTED", "EXPIRED"].includes(p.status)}
            />
          </PanelBoundary>

          {/* Audit trail — unified timeline of approvals/suspensions/extensions/gas readings */}
          <AuditTrailPanel
            approvals={p.approvalsLog.map((a) => ({
              id: a.id,
              step: a.step,
              decision: a.decision,
              comments: a.comments,
              conditions: a.conditions,
              decidedAt: a.decidedAt,
              approver: a.approver
                ? { name: a.approver.name, designation: a.approver.designation }
                : null
            }))}
            suspensions={p.suspensions.map((s) => ({
              id: s.id,
              reason: s.reason,
              reasonDetail: s.reasonDetail,
              suspendedAt: s.suspendedAt,
              resumedAt: s.resumedAt,
              resumptionConditions: s.resumptionConditions,
              reFlraRequired: s.reFlraRequired,
              suspendedBy: s.suspendedBy ? { name: s.suspendedBy.name } : null,
              resumedBy: s.resumedBy ? { name: s.resumedBy.name } : null
            }))}
            extensions={p.extensions.map((e) => ({
              id: e.id,
              newValidTo: e.newValidTo,
              reason: e.reason,
              status: e.status,
              approverComments: e.approverComments,
              requestedAt: e.requestedAt,
              approvedAt: e.approvedAt,
              requestedBy: e.requestedBy ? { name: e.requestedBy.name } : null,
              approvedBy: e.approvedBy ? { name: e.approvedBy.name } : null
            }))}
            gasReadings={p.gasTestReadings.map((g) => ({
              id: g.id,
              recordedAt: g.recordedAt,
              isExceedance: g.isExceedance,
              isPreEntry: g.isPreEntry,
              instrumentSerial: g.instrumentSerial,
              readings: g.readings,
              recordedBy: g.recordedBy ? { name: g.recordedBy.name } : null
            }))}
            workflowHistory={(instance?.history ?? []).map((h) => ({
              id: h.id,
              action: h.action,
              stepName: h.stepName,
              performedAt: h.performedAt,
              comments: h.comments,
              performedBy: h.performedBy ? { name: h.performedBy.name } : null
            }))}
          />

          {/* Field evidence timeline — GPS + photo + signature per action */}
          <EvidenceTimelineCard
            items={((p as any).actionEvidence ?? []).map((ev: any) => ({
              id: ev.id,
              action: ev.action,
              actorName: ev.actor?.name ?? null,
              capturedAt: ev.capturedAt,
              gpsLatitude: ev.gpsLatitude,
              gpsLongitude: ev.gpsLongitude,
              gpsAccuracyMeters: ev.gpsAccuracyMeters,
              declarationText: ev.declarationText,
              hasSignature: Boolean(ev.signatureImageBase64),
              photoCount: (ev.photos ?? []).length
            }))}
          />

          {/* Work Completed → Handback Inspection → Closure (a paper permit closes from the paper) */}
          {!paper && (
          <ClosurePanel
            permitId={p.id}
            status={p.status}
            receiverId={p.receiverId}
            currentUserId={userId}
            canVerify={canVerifyRoles || (!!jsl && userId === p.issuerId)}
            canDeclareOnBehalf={isPrivRole}
            isOriginator={userId === p.originatorId}
            workCompletedAt={(p as any).workCompletedAt ?? null}
            outcome={(p as any).outcome ?? null}
            returnedAt={p.returnedAt}
            returnNotes={p.returnNotes}
            siteVerifiedAt={p.siteVerifiedAt}
            siteVerificationChecklist={p.siteVerificationChecklist}
            closingRemark={p.closingRemark}
            closedAt={p.closedAt}
            cancellationReason={(p as any).cancellationReason ?? null}
            cancelledAt={(p as any).cancelledAt ?? null}
            jsl={jsl ? {
              closureItems: jsl.definition!.closureItems,
              hasLoto: jsl.record.loto.rows.length > 0,
              receiverItems: jsl.record.closure?.receiverItems ?? null,
            } : null}
          />
          )}

          {/* Resubmit panel for rejected workflows where viewer is the originator */}
          {showResubmit && instance && (
            <ResubmitPanel
              instanceId={instance.id}
              rejectionReason={lastRejection?.comments ?? null}
              rejectedBy={lastRejection?.performedBy?.name ?? null}
              rejectedAt={lastRejection?.performedAt ?? null}
              // A permit's form cannot be changed once it is sent: say so, and
              // offer a fresh permit for corrections instead of promising an edit.
              description="A permit cannot be changed once it is sent. If nothing on the form needs to change, re-submit it with a note. To correct the form, raise a fresh permit."
              extraAction={
                <Button asChild variant="outline">
                  <Link href="/ptw/new">Raise a fresh permit</Link>
                </Button>
              }
            />
          )}

          {/* Activation-gate notice — shown to receiver while any blocker is open */}
          {activationBlocked && (
            <Card className="border-amber-300 ring-2 ring-amber-100">
              <CardHeader className="bg-amber-50 rounded-t-xl">
                <CardTitle className="text-amber-900 flex items-center gap-2">
                  <AlertTriangle size={18} /> Activation blocked
                </CardTitle>
                <CardDescription className="text-amber-800">
                  Resolve every item below before the permit can become ACTIVE.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 space-y-3">
                <ul className="space-y-2">
                  {activationGate.blockers.map((b) => (
                    <li
                      key={b.code}
                      className="flex items-start gap-2 text-sm rounded-md border border-amber-200 bg-white px-3 py-2"
                    >
                      {b.severity === "WARN" ? (
                        <AlertTriangle size={14} className="text-amber-600 mt-0.5 shrink-0" />
                      ) : (
                        <XCircle size={14} className="text-rose-600 mt-0.5 shrink-0" />
                      )}
                      <span className="text-slate-800">{b.message}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2 pt-1">
                  {/* Offer the fix for the blockers actually listed: a Site Safety Check
                      only when one is required or already exists. */}
                  {activationGate.blockers.some((b) => b.code === "ISOLATIONS_PENDING") && (
                    <Button asChild variant="outline">
                      <a href="#isolation-verification">
                        <CheckCircle2 size={14} /> Verify the isolations
                      </a>
                    </Button>
                  )}
                  {activationGate.flra ? (
                    <Button asChild>
                      <Link href={`/flra/${activationGate.flra.id}`}>
                        <Hammer size={14} /> Open Site Safety Check {activationGate.flra.number}
                      </Link>
                    </Button>
                  ) : activationGate.blockers.some((b) => b.code === "FLRA_MISSING") ? (
                    <Button asChild>
                      <Link href={`/flra/new?permitId=${p.id}`}>
                        <Hammer size={14} /> Start Site Safety Check now
                      </Link>
                    </Button>
                  ) : null}
                  {activationGate.crewPpeIssues.length > 0 && (
                    <Button asChild variant="outline">
                      <Link href="/ppe?tab=people">
                        <AlertTriangle size={14} /> Open PPE Compliance
                      </Link>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Not my task: show who the record is waiting on; HSE Manager / Admin can take over or reassign. */}
          {instance && !myTask && !paper && (
            <TaskHandoverPanel
              plantId={p.plantId}
              tasks={(instance.pendingTasks as any[])
                .filter((t) => OPEN_TASK_STATUSES.includes(t.status) && t.assignedToId !== userId)
                .map((t) => ({ id: t.id, stepName: t.stepName, status: t.status, assignedAt: t.assignedAt, dueAt: t.dueAt, assigneeName: t.assignedTo?.name ?? null }))}
            />
          )}
          {/* Action panels — closed-loop rebuild: every approval carries
              field evidence (GPS + photo + signature); the closure approval
              needs GPS + signature (photo optional per policy). */}
          {myTask && myTask.taskType === "APPROVAL" && (
            <ApprovalPanel
              task={{ id: myTask.id, stepName: myTask.stepName, taskType: myTask.taskType, dueAt: myTask.dueAt, assignedAt: myTask.assignedAt }}
              recordData={{
                type: p.type,
                plantId: p.plantId,
                originatorId: p.originatorId,
                issuerId: p.issuerId,
                receiverId: p.receiverId,
                flraRequired: Boolean((p as any).flraRequired)
              }}
              ptwEvidence={{ permitId: p.id, requirePhoto: !isClosureApproval }}
              commentRequired={isClosureApproval ? "Closing remark" : undefined}
            />
          )}
          {myTask && myTask.taskType === "EXECUTION" && isAcceptStep && (
            <AcceptPanel permitId={p.id} permitNumber={p.number} gateOk={activationGate.ok} />
          )}
          {myTask && myTask.taskType === "EXECUTION" && !isAcceptStep && (
            <ExecutionPanel
              task={{ id: myTask.id, stepName: myTask.stepName, taskType: myTask.taskType, dueAt: myTask.dueAt }}
              module="PTW"
              // Field-crew wording, PTW only. The panel is shared with Incidents,
              // Inspections, Near Miss and Observations — they keep the generic
              // "Action Narrative / Remark".
              narrativeLabel="What did you check or fix?"
              instruction={
                myTask.stepName === "FLRA & Crew Sign-off"
                  ? "Walk the job at the worksite, complete the site safety check and collect every crew signature, then close this step."
                  : isReceiverStep
                    ? "Acknowledge the permit on site. Confirm the site safety check is complete and PPE is in place. Submitting activates the permit."
                    : "Execute and acknowledge this step. Attach evidence."
              }
            />
          )}
          {myTask && myTask.taskType === "VERIFICATION" && (
            <VerificationPanel task={{ id: myTask.id, stepName: myTask.stepName, taskType: myTask.taskType, dueAt: myTask.dueAt }} />
          )}

          <Card>
            <CardHeader>
              <CardTitle>Scope of Work</CardTitle>
              <CardDescription>{p.location}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-slate-800 whitespace-pre-wrap">{p.scopeOfWork}</p>
            </CardContent>
          </Card>

          {Object.keys(ppe).length > 0 && (
            <Card>
              <CardHeader><CardTitle>PPE Checklist</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {Object.entries(ppe).map(([k, v]) => (
                    <div key={k} className="flex items-center gap-2 text-sm">
                      {v ? <CheckCircle2 size={14} className="text-emerald-600" /> : <XCircle size={14} className="text-slate-300" />}
                      <span className={v ? "text-slate-800" : "text-slate-400"}>{k.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase())}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {(p.gasTestRequired || p.isolationsRequired || p.fireWatchRequired || p.rescuePlan) && (
            <Card>
              <CardHeader><CardTitle>Safety Conditions</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {p.isolationsRequired && (
                  <div>
                    <div className="text-xs uppercase tracking-wider text-slate-500 mb-1">Isolations</div>
                    <p className="text-slate-700">{p.isolationsRequired}</p>
                  </div>
                )}
                {p.gasTestRequired && (
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded border bg-emerald-50 border-emerald-200 p-3">
                      <div className="text-xs text-emerald-600 uppercase">O₂ Level</div>
                      <div className="font-bold text-emerald-900">{p.o2Level ?? "—"}</div>
                    </div>
                    <div className="rounded border bg-emerald-50 border-emerald-200 p-3">
                      <div className="text-xs text-emerald-600 uppercase">LEL</div>
                      <div className="font-bold text-emerald-900">{p.lelLevel ?? "—"}</div>
                    </div>
                    <div className="rounded border bg-emerald-50 border-emerald-200 p-3">
                      <div className="text-xs text-emerald-600 uppercase">H₂S</div>
                      <div className="font-bold text-emerald-900">{p.h2sLevel ?? "—"}</div>
                    </div>
                  </div>
                )}
                {p.fireWatchRequired && (
                  <div className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-800 text-sm">
                    🔥 <strong>Fire Watch Required</strong> — A dedicated fire watcher must be present throughout the work and 30 minutes after.
                  </div>
                )}
                {p.rescuePlan && (
                  <div>
                    <div className="text-xs uppercase tracking-wider text-slate-500 mb-1">Rescue Plan</div>
                    <p className="text-slate-700">{p.rescuePlan}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Site Safety Check & Activation — status-aware panel. Closed-loop
              rebuild: the check is a conditional sub-flow; the card is hidden
              entirely when this permit doesn't require one (and none exists). */}
          {(activationGate.flraRequired || liveFlra || supersededFlras.length > 0) && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <PlayCircle size={18} className="text-primary-700" /> <span title={FLRA_TOOLTIP}>{SITE_SAFETY_CHECK} &amp; Activation</span>
                {!activationGate.flraRequired && (
                  <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px]">
                    Optional for this permit
                  </Badge>
                )}
              </CardTitle>
              <CardDescription>
                {p.status === "ACTIVE"
                  ? "Permit is live. Crew on site. Re-do the site safety check if conditions change materially."
                  : p.status === "SUSPENDED"
                    ? "Permit is paused. A new site safety check must be signed before resuming."
                    : p.status === "CLOSED"
                      ? "Permit closed. Site safety check history archived for audit."
                      : activationGate.flraRequired
                        ? "A site safety check must be completed and signed by every crew member before this permit can become ACTIVE."
                        : "A site safety check is not required for this permit under the site policy; any check raised is shown for reference."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {liveFlra ? (
                <Link
                  href={`/flra/${liveFlra.id}`}
                  className="flex items-start justify-between rounded-lg border p-3 hover:bg-slate-50"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold">{liveFlra.number}</span>
                      <Badge
                        className={
                          liveFlra.status === "COMPLETED"
                            ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                            : "bg-amber-100 text-amber-700 border-amber-200"
                        }
                      >
                        {humanize(liveFlra.status)}
                      </Badge>
                    </div>
                    <div className="text-sm text-slate-700">{liveFlra.jobDescription.slice(0, 90)}</div>
                    <div className="text-xs text-slate-500">
                      Crew sign-off: {liveFlra.crewSignatures.filter((s) => s.signed).length} of {liveFlra.crewSignatures.length} complete
                    </div>
                  </div>
                  <FileText size={16} className="text-slate-400" />
                </Link>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 p-3 text-sm text-slate-500">
                  No site safety check started yet for this permit.
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {!liveFlra && ["SUBMITTED", "APPROVED", "ISSUED", "ISSUER_APPROVED", "SAFETY_APPROVED", "PLANT_HEAD_APPROVED"].includes(p.status) && (
                  <Button asChild size="sm">
                    <Link href={`/flra/new?permitId=${p.id}`}><Hammer size={14} /> Start Check</Link>
                  </Button>
                )}
                {liveFlra && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/flra/${liveFlra.id}`}><FileText size={14} /> View Check</Link>
                  </Button>
                )}
                {liveFlra && liveFlra.status === "COMPLETED" && (p.status === "ACTIVE" || p.status === "SUSPENDED") && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/flra/${liveFlra.id}#redo`}><RefreshCcw size={14} /> Re-do Check</Link>
                  </Button>
                )}
              </div>

              {supersededFlras.length > 0 && (
                <Collapsible className="text-xs text-slate-500 pt-2 border-t">
                  <CollapsibleTrigger className="cursor-pointer hover:text-slate-700 w-full text-left">
                    {supersededFlras.length} superseded check{supersededFlras.length === 1 ? "" : "s"} (re-do history)
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                  <div className="mt-2 space-y-1.5">
                    {supersededFlras.map((f) => (
                      <Link
                        key={f.id}
                        href={`/flra/${f.id}`}
                        className="block rounded border bg-slate-50 px-3 py-2 hover:bg-slate-100"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[11px]">{f.number}</span>
                          <Badge className="bg-slate-200 text-slate-600 border-slate-300 text-[10px]">Superseded</Badge>
                        </div>
                        {f.supersededReason && (
                          <div className="text-[11px] text-slate-500 mt-1">{f.supersededReason}</div>
                        )}
                      </Link>
                    ))}
                  </div>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </CardContent>
          </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-sm">Validity</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-start gap-3">
                <Clock size={14} className="text-slate-400 mt-0.5" />
                <div>
                  <div className="text-xs text-slate-500">Valid From</div>
                  <div className="font-medium">{formatDateTime(p.validFrom)}</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Clock size={14} className="text-slate-400 mt-0.5" />
                <div>
                  <div className="text-xs text-slate-500">Valid To</div>
                  <div className="font-medium">{formatDateTime(p.validTo)}</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Clock size={14} className="text-slate-400 mt-0.5" />
                <div>
                  <div className="text-xs text-slate-500">Shift</div>
                  <div className="font-medium">{shift?.label ?? "Not set"}</div>
                </div>
              </div>
              {p.expiredAt && (
                <div className="flex items-start gap-3">
                  <Clock size={14} className="text-rose-500 mt-0.5" />
                  <div>
                    <div className="text-xs text-rose-600">Expired</div>
                    <div className="font-medium text-rose-700">{formatDateTime(p.expiredAt)}</div>
                  </div>
                </div>
              )}
              {p.closedAt && (
                <div className="flex items-start gap-3">
                  <Clock size={14} className="text-emerald-500 mt-0.5" />
                  <div>
                    <div className="text-xs text-emerald-600">Closed</div>
                    <div className="font-medium text-emerald-700">{formatDateTime(p.closedAt)}</div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-sm">People</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Row label="Originator" value={p.originator.name} />
              {/* A paper permit's people are named as on the paper; they may have no user account. */}
              <Row label="Issuer" value={paper?.people.issuer.name ?? p.issuer?.name ?? "—"} />
              <Row label="Receiver" value={paper?.people.receiver.name ?? p.receiver?.name ?? "—"} />
              {paper?.people.areaIncharge.name && <Row label="Area In-charge" value={paper.people.areaIncharge.name} />}
              {p.contractorName && <Row label="Contractor" value={p.contractorName} />}
            </CardContent>
          </Card>

          {p.workCrew.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Work Crew</CardTitle>
                <CardDescription className="text-xs">{p.workCrew.length} crew member{p.workCrew.length === 1 ? "" : "s"} named on this permit</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {p.workCrew.map((c) => (
                  <div key={c.id} className="flex items-center justify-between">
                    <div>
                      <div className="font-medium text-slate-900">{c.user?.name ?? "(deleted user)"}</div>
                      {c.user?.designation && <div className="text-xs text-slate-500">{c.user.designation}</div>}
                    </div>
                    <Badge className="bg-slate-100 text-slate-600 border-slate-200 text-[10px]">{c.role}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-slate-500">{label}</span>
      <span className="font-medium text-slate-900">{value}</span>
    </div>
  );
}
