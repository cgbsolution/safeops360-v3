"use client";

// SafeOps app sidebar built on shadcn/ui Sidebar primitives.
// Owns the nav structure + permission filtering + inbox-count polling;
// delegates layout, collapse, mobile drawer, tooltips to shadcn.

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import {
  Activity,
  AlertTriangle,
  Banknote,
  BarChart3,
  Bell,
  BellRing,
  Boxes,
  Building2,
  Warehouse,
  CalendarDays,
  CalendarRange,
  ChevronRight,
  ChevronsUpDown,
  ClipboardCheck,
  Clock,
  Eye,
  Factory,
  Lightbulb,
  BookOpen,
  FileBarChart,
  FileCheck,
  FileText,
  TrendingUp,
  FlaskConical,
  Gauge,
  GitBranch,
  Globe2,
  GraduationCap,
  Grid3x3,
  Hammer,
  Handshake,
  HardHat,
  Inbox,
  Layers,
  Leaf,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Network,
  QrCode,
  ClipboardList,
  Radar,
  Scale,
  ScrollText,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Siren,
  SlidersHorizontal,
  Sparkles,
  Telescope,
  Truck,
  Trophy,
  Umbrella,
  UserCheck,
  Smartphone,
  Users,
  Target,
  FolderKanban,
  MessageSquarePlus,
  Workflow,
  FileStack,
  FileSearch,
  Bot,
  Star,
  ListChecks,
  Library,
  MessageSquareText,
  FolderCog,
  Plug,
  Cctv,
  ToggleRight,
} from "lucide-react";
import { usePermissions } from "@/components/auth/can";
import { useLicence } from "@/components/licensing/licence-provider";
import { moduleForPath } from "@/lib/licensing/route-map";
import { shortPlantName } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

export type NavItem = {
  href: string;
  label: string;
  icon: any;
  showBadge?: boolean;
  permission?: string;
  /** When true, only highlight this item on an exact pathname match (no sub-path prefix match). */
  exact?: boolean;
  /** Shown only to the organisation's Super Admin (see /api/licensing/status isSuperAdmin). */
  superAdminOnly?: boolean;
};

export type NavSection = {
  key: string;
  label: string | null;
  items: NavItem[];
  permissionPrefix?: string;
};

// Exported so the Super Admin's Organisation → Modules screen and the route
// guard use the SAME tree: every entry here is a screen the Super Admin can
// hide or show, with no second catalogue to keep in step.
export const SECTIONS: NavSection[] = [
  {
    key: "top",
    label: null,
    items: [
      { href: "/inbox", label: "Inbox", icon: Inbox, showBadge: true },
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    // ── Insight ───────────────────────────────────────────────────────────
    //
    // Four entries, ordered by the time horizon of the question each answers:
    // now / this period / across modules / drill down.
    //
    // This section used to be twenty-plus rows, eleven of which were one
    // module's analytics screen each. Those eleven crowded out the three that
    // actually answer a decision-maker's question, and nobody reads past a list
    // that long — they learn two entries and ignore the rest.
    //
    // Tier 1: three entries, ordered by the time horizon of the question each
    // answers — now / this period / across modules. The per-module analytics
    // are now an "Analytics" TAB on the register itself (see @/lib/registers),
    // which is where a module owner already is when they ask the question.
    //
    // The Analytics Explorer that briefly sat here as a fourth entry is gone
    // too. Once every register carried its own Analytics tab the Explorer was a
    // second door to the same screen; the one thing it knew that nothing else
    // did — which register has the biggest backlog — is now a band at the top
    // of Cross-Module Signals.
    key: "insight",
    label: "Insight",
    items: [
      { href: "/dashboard/daily", label: "Daily Brief", icon: BellRing, permission: "ALERT.READ", exact: true },
      { href: "/scorecard", label: "EHS Scorecard", icon: ClipboardList, exact: true },
      { href: "/signals", label: "Cross-Module Signals", icon: Radar, exact: true },
    ],
  },
  {
    // IMS / MIS (JSL Hisar #8): the plant MIS dashboard plus the governance
    // registers it counts that no other module owns.
    key: "ims",
    label: "IMS / MIS",
    items: [
      { href: "/ims", label: "MIS Dashboard", icon: Gauge, permission: "IMS.READ", exact: true },
      { href: "/ims/toolbox-talks", label: "Toolbox Talks", icon: MessageSquarePlus, permission: "IMS.READ" },
      { href: "/ims/show-cause", label: "Show Cause Notices", icon: ScrollText, permission: "IMS.READ" },
      { href: "/ims/meetings", label: "Safety Meetings", icon: Users, permission: "IMS.READ" },
      { href: "/ims/mom", label: "MOM Tracker", icon: ClipboardCheck, permission: "IMS.READ" },
      { href: "/ims/mock-drills", label: "Mock Drills", icon: Siren, permission: "FIRE.READ" },
    ],
  },
  {
    // Tier 3: the analysis that belongs to NO single register — each spans
    // several, or has a data model of its own. Everything that did belong to
    // one register has gone to that register's Analytics tab:
    //
    //   Risk Aggregation Dashboard → /risk-register?tab=analytics
    //   Training Intelligence      → a tab of the Training workspace
    //   Manhours MIS + Trends      → merged into /manhours/performance
    //
    // Root-Cause Analytics stays because RCA spans Incident, CAPA and Audit;
    // BRSR trends stay because the reporting cycle is its own data model.
    key: "analytics",
    label: "Cross-cutting analysis",
    items: [
      { href: "/erm/rca/analytics", label: "Root-Cause Analytics", icon: Telescope, permission: "RCA.READ" },
      { href: "/manhours/performance", label: "Manhours Performance", icon: BarChart3, permission: "MANHOURS.READ" },
      { href: "/brsr/trends", label: "BRSR Year-over-Year Trends", icon: TrendingUp, permission: "BRSR.READ" },
    ],
  },
  {
    key: "operational",
    label: "Operational Safety",
    items: [
      { href: "/observations", label: "Safety Observation", icon: Eye, permission: "OBSERVATION.READ" },
      { href: "/near-miss", label: "Near Miss", icon: AlertTriangle, permission: "NEAR_MISS.READ" },
      { href: "/ptw", label: "Permit to Work", icon: FileCheck, permission: "PTW.READ" },
      // LOTO sits next to PTW because that is where people look for it, but it
      // is a standalone module: the procedure library and its review cycle work
      // with no permit involved. Left non-exact (the /hira + /hira/reviews
      // precedent below) so procedure detail pages highlight the library link.
      // One entry, not two: the lockout register is the "Lockout Records" tab
      // of this workspace (see @/lib/registers).
      { href: "/loto", label: "LOTO — Lockout/Tagout", icon: Lock, permission: "LOTO.READ" },
      // Camera findings → reviewable candidates → Safety Observations. Not
      // licence-gated (no route-map entry): VISION.READ plus the per-plant
      // enable switch are the gates (docs/vision/ARCHITECTURE.md §2).
      { href: "/vision", label: "SafeOps Vision", icon: Cctv, permission: "VISION.READ" },
      // "FLRA" is jargon the shop floor does not read on sight; the module is
      // labelled in plain language everywhere user-facing (@/lib/flra/terminology).
      // Route, permission key and schema keep the original term.
      { href: "/flra", label: "Site Safety Check", icon: Hammer, permission: "FLRA.READ" },
      { href: "/incidents", label: "Incident Investigation", icon: ShieldAlert, permission: "INCIDENT.READ" },
      // Fire Safety & Emergency Response. The module has been live since P1-4
      // but was never linked. Gated on INCIDENT.READ, the permission its router uses.
      { href: "/fire-safety", label: "Fire Safety", icon: Siren, permission: "FIRE.READ", exact: true },
      // QR-code inspections (JSL Hisar #7): due list, register, printable labels.
      { href: "/fire-safety/due", label: "Fire Inspections Due", icon: ClipboardCheck, permission: "FIRE.READ" },
      { href: "/fire-safety/inspections", label: "Fire Inspection Register", icon: ClipboardList, permission: "FIRE.READ" },
      { href: "/fire-safety/labels", label: "Fire QR Labels", icon: QrCode, permission: "FIRE.MANAGE" },
      // Guided Field Capture — the technician wizard is a full-screen, offline,
      // no-chrome PWA (route group (field)); technicians also land there via
      // Role.defaultLanding. This link opens it from the desk for access/testing.
      { href: "/capture", label: "Field Capture", icon: QrCode, permission: "CAPTURE.CREATE", exact: true },
      // ...and the officer triage queue for what those captures produce.
      { href: "/field-reports", label: "Field Reports", icon: Smartphone, permission: "CAPTURE.READ" },
    ],
  },
  {
    key: "risk_management",
    label: "Risk Management",
    items: [
      { href: "/hira", label: "HIRA — Risk Register", icon: ShieldAlert, permission: "HIRA.READ" },
      { href: "/hira/reviews", label: "Review Cycles", icon: ClipboardCheck, permission: "HIRA.READ" },
      { href: "/eai", label: "EAI — Environmental Register", icon: ShieldAlert, permission: "EAI.READ", exact: true },
      { href: "/eai/reviews", label: "EAI Reviews", icon: Leaf, permission: "EAI.READ" },
      { href: "/risk-register", label: "Combined Risk Register", icon: ShieldAlert, permission: "RISK.COMBINED_VIEW" },
      { href: "/capa", label: "CAPA — Universal", icon: ClipboardCheck, permission: "CAPA.READ" },
      { href: "/moc", label: "MOC — Management of Change", icon: GitBranch },
      { href: "/compliance", label: "Statutory Registers", icon: ClipboardCheck }
    ],
  },
  {
    // Process safety (JSL Hisar #3, #6, #9): HAZOP, standalone PSSR, chemical
    // register / PSI library and the Chem advisor.
    key: "process-safety",
    label: "Process Safety",
    items: [
      { href: "/process-safety", label: "Process Safety Hub", icon: ShieldAlert, permission: "PHA.READ", exact: true },
      { href: "/process-safety/hazop", label: "PHA / HAZOP Studies", icon: FileSearch, permission: "PHA.READ" },
      { href: "/process-safety/pssr", label: "PSSR", icon: ClipboardCheck, permission: "PSSR.READ" },
      { href: "/process-safety/chemicals", label: "Chemical Register", icon: FlaskConical, permission: "PSI.READ" },
      { href: "/process-safety/psi-documents", label: "PSI Documents", icon: FileStack, permission: "PSI.READ" },
      { href: "/process-safety/chem-advisor", label: "Chem Advisor", icon: Bot, permission: "PSI.READ" },
    ],
  },
  {
    // Contractor Safety Management for plant contractors (JSL Hisar #4):
    // prequalification → work order → roster/gate → evaluation → sanctions.
    key: "csm",
    label: "Contractor Safety (CSM)",
    items: [
      { href: "/csm", label: "CSM Hub", icon: HardHat, permission: "CSM.READ", exact: true },
      { href: "/csm/contractors", label: "Contractors", icon: Building2, permission: "CSM.READ" },
      { href: "/csm/prequalifications", label: "Prequalification", icon: ClipboardCheck, permission: "CSM.READ" },
      { href: "/csm/work-orders", label: "Work Orders", icon: FileText, permission: "CSM.READ" },
      { href: "/csm/evaluations", label: "Evaluations", icon: Star, permission: "CSM.READ" },
      { href: "/csm/templates", label: "Questionnaires", icon: ListChecks, permission: "CSM.MANAGE" },
    ],
  },
  {
    // Knowledge bank (JSL Hisar #10): KB.READ is granted to every role.
    key: "knowledge-bank",
    label: "Knowledge Bank",
    items: [
      { href: "/knowledge-bank", label: "Standards & Policies", icon: Library, permission: "KB.READ", exact: true },
      { href: "/knowledge-bank/ask", label: "Ask the Knowledge Bank", icon: MessageSquareText, permission: "KB.READ" },
      { href: "/knowledge-bank/my-acknowledgements", label: "My Acknowledgements", icon: FileCheck, permission: "KB.READ" },
      { href: "/knowledge-bank/manage", label: "Manage Documents", icon: FolderCog, permission: "KB.MANAGE" },
    ],
  },
  {
    key: "erm",
    label: "Enterprise Risk (ERM)",
    permissionPrefix: "ERM",
    items: [
      { href: "/erm", label: "ERM Dashboard", icon: Gauge, permission: "ERM.READ", exact: true },
      { href: "/erm/register", label: "Risk Register", icon: ShieldAlert, permission: "ERM.READ" },
      { href: "/erm/heatmap", label: "Heat Map Explorer", icon: Grid3x3, permission: "ERM.READ" },
      { href: "/erm/network", label: "Interconnection Map", icon: Network, permission: "ERM.READ" },
      { href: "/erm/treatments", label: "Treatment Tracker", icon: Layers, permission: "ERM.READ" },
      { href: "/erm/kris", label: "KRI Monitoring", icon: Activity, permission: "KRI.READ" },
      { href: "/erm/appetite", label: "Risk Appetite", icon: Scale, permission: "APPETITE.READ" },
      { href: "/erm/compliance", label: "Compliance Register", icon: ShieldCheck, permission: "COMPLIANCE.READ" },
      { href: "/erm/loss", label: "Loss Events", icon: Banknote, permission: "LOSS.READ" },
      { href: "/erm/rca", label: "RCA Register", icon: ScrollText, permission: "RCA.READ", exact: true },
      { href: "/erm/rca/map", label: "Cause-to-Risk Map", icon: Radar, permission: "RCA.READ" },
      { href: "/erm/reviews", label: "Review Calendar", icon: CalendarDays, permission: "ERM.READ" },
      { href: "/erm/board-packs", label: "Board Packs", icon: FileText, permission: "ERM.READ" },
      { href: "/erm/reports", label: "Reports", icon: FileBarChart, permission: "ERM.EXPORT" },
      { href: "/erm/admin/taxonomy", label: "Taxonomy Admin", icon: Workflow, permission: "ERM.TAXONOMY_ADMIN" },
      { href: "/erm/admin/rca-taxonomy", label: "RCA Cause Taxonomy", icon: Workflow, permission: "RCA.TAXONOMY_ADMIN" },
      { href: "/erm/admin/matrix", label: "Scoring Matrix", icon: SlidersHorizontal, permission: "ERM.MATRIX_ADMIN" },
      { href: "/erm/admin/rollup", label: "Rollup Rules", icon: GitBranch, permission: "ERM.ROLLUP_ADMIN" },
    ],
  },
  {
    key: "bcm",
    label: "Business Continuity (BCM)",
    permissionPrefix: "BCM",
    items: [
      { href: "/erm/bcm", label: "BCM Dashboard", icon: Building2, permission: "BCM.READ", exact: true },
      { href: "/erm/bcm/processes", label: "Critical Processes", icon: Boxes, permission: "BCM.READ" },
      { href: "/erm/bcm/dependency-map", label: "Dependency Map", icon: Network, permission: "BCM.READ" },
      { href: "/erm/bcm/plans", label: "Continuity Plans", icon: FileText, permission: "BCM.READ" },
      { href: "/erm/bcm/crisis", label: "Crisis Management", icon: Siren, permission: "BCM.READ" },
      { href: "/erm/bcm/exercises", label: "Exercises & Drills", icon: FlaskConical, permission: "BCM.READ" },
      { href: "/erm/bcm/scenarios", label: "Scenario Analysis", icon: Radar, permission: "BCM.READ" },
      { href: "/erm/bcm/horizon", label: "Horizon Watchlist", icon: Telescope, permission: "BCM.READ" },
    ],
  },
  {
    key: "controls",
    label: "Internal Controls",
    permissionPrefix: "CONTROL",
    items: [
      { href: "/erm/controls", label: "Controls Dashboard", icon: ShieldCheck, permission: "CONTROL.READ", exact: true },
      { href: "/erm/controls/library", label: "Control Library", icon: ClipboardCheck, permission: "CONTROL.READ" },
      { href: "/erm/controls/matrix", label: "Risk-Control Matrix", icon: Grid3x3, permission: "CONTROL.READ" },
      { href: "/erm/controls/deficiencies", label: "Deficiency Tracker", icon: AlertTriangle, permission: "CONTROL.READ" },
    ],
  },
  {
    key: "vendors",
    label: "Vendor Risk",
    permissionPrefix: "VENDOR",
    items: [
      { href: "/erm/vendors", label: "Vendor Dashboard", icon: Gauge, permission: "VENDOR.READ", exact: true },
      { href: "/erm/vendors/register", label: "Vendor Register", icon: Handshake, permission: "VENDOR.READ" },
      { href: "/erm/vendors/esg", label: "ESG Portfolio", icon: Globe2, permission: "VENDOR.READ" },
    ],
  },
  {
    key: "insurance",
    label: "Insurance & Transfer",
    permissionPrefix: "INSURANCE",
    items: [
      { href: "/erm/insurance", label: "Insurance Dashboard", icon: Umbrella, permission: "INSURANCE.READ", exact: true },
      { href: "/erm/insurance/policies", label: "Policy Register", icon: FileText, permission: "INSURANCE.READ" },
      { href: "/erm/insurance/coverage-gap", label: "Coverage Gap", icon: Scale, permission: "INSURANCE.READ" },
    ],
  },
  {
    key: "facilities",
    label: "Facilities",
    items: [
      { href: "/facilities", label: "Consolidated Dashboard", icon: Factory, permission: "FACILITY.READ", exact: true },
      // Plants = the factory sites themselves: add / edit / archive / delete,
      // areas, departments, who can reach each one.
      { href: "/facilities/plants", label: "Plants & Settings", icon: Warehouse, permission: "FACILITY.READ" },
      { href: "/facilities/social-compliance", label: "Workforce & SA8000", icon: Users, permission: "FACILITY.READ" },
      { href: "/facilities/certifications", label: "Certifications Register", icon: ScrollText, permission: "FACILITY.READ" },
      { href: "/facilities/map", label: "Facilities Map", icon: MapPin, permission: "FACILITY.READ" },
      { href: "/facilities/compare", label: "Comparison", icon: BarChart3, permission: "FACILITY.COMPARE" },
      { href: "/facilities/reports", label: "Reports", icon: FileBarChart, permission: "FACILITY.EXPORT" },
      { href: "/facilities/new", label: "Add Factory", icon: Building2, permission: "FACILITY.CREATE" },
    ],
  },
  {
    // CAMS — Compliance & Audit Management System. The centralised module.
    // Audits run on the ComplianceAudit lifecycle engine (one row per
    // checkpoint, multi-auditor/auditee, reports); inspections run on the
    // lighter Cams engine. Dashboards present a union of both.
    key: "cams",
    label: "CAMS — Audit & Compliance",
    items: [
      { href: "/cams", label: "Command Centre", icon: LayoutDashboard, permission: "CAMS.READ", exact: true },
      { href: "/cams/programme", label: "Audit Programme", icon: CalendarRange, permission: "CAMS.READ" },
      { href: "/cams/calendar", label: "Audit Calendar", icon: CalendarDays, permission: "CAMS.READ" },
      { href: "/cams/audits", label: "Audits", icon: ClipboardCheck, permission: "AUDIT_COMPLIANCE.READ" },
      { href: "/cams/audits/my-checkpoints", label: "My Checkpoints", icon: Inbox, permission: "AUDIT_COMPLIANCE.READ" },
      { href: "/cams/engagements", label: "Inspections", icon: HardHat, permission: "CAMS.READ" },
      { href: "/cams/templates", label: "Templates", icon: FileCheck, permission: "CAMS.READ" },
      { href: "/cams/findings", label: "Findings", icon: AlertTriangle, permission: "CAMS.READ" },
      { href: "/cams/capa", label: "CAPA (Audit Source)", icon: Layers, permission: "CAMS.READ" },
      { href: "/cams/compliance", label: "Compliance Tracker", icon: ShieldCheck, permission: "CAMS.READ" },
      // Named for what it holds, and placed below the daily work. A
      // certification body asks for impartiality evidence as its own artefact
      // (ISO 19011 §5.4.2) — but it is reference material, consulted when asked,
      // not a queue anyone works through.
      { href: "/cams/assurance", label: "Independence Register", icon: UserCheck, permission: "CAMS.READ" },
      { href: "/cams/admin/types", label: "Audit Configuration", icon: Shield, permission: "CAMS.TYPE_CONFIG" },
      { href: "/cams/settings", label: "Audit Settings", icon: Bell, permission: "CAMS.READ" },
    ],
  },
  {
    // BRSR — SEBI Business Responsibility & Sustainability Reporting.
    // Standalone by design: it aggregates FROM ERM, Manhours, Incidents,
    // Training, Contractor Management and Facilities, but owns its own data
    // model, workflow and report generator — the Daily Brief pattern, not a
    // sub-module of ERM. Sits next to CAMS because both are disclosure/assurance
    // surfaces rather than operational queues.
    key: "brsr",
    label: "BRSR — Sustainability Reporting",
    items: [
      { href: "/brsr", label: "Reporting Cycles", icon: FileText, permission: "BRSR.READ", exact: true },
    ],
  },
  {
    // AI Assistance — visible to every logged-in user (no permission gate).
    // Invocation on a specific incident is still gated by AGENT.RCA_INVOKE
    // at the backend, but discovering that the feature exists is free.
    key: "ai",
    label: "AI Assistance",
    items: [
      { href: "/configuration/agents", label: "AI Agents", icon: Sparkles },
    ],
  },
  // EPC / Sites hidden — to restore, uncomment this block
  // {
  //   key: "epc",
  //   label: "EPC / Sites",
  //   items: [
  //     { href: "/epc", label: "Multi-Site Dashboard", icon: LayoutDashboard, permission: "EPC.READ" },
  //     { href: "/epc/sites", label: "Sites", icon: MapPin, permission: "EPC.READ" },
  //     { href: "/epc/contractors", label: "Contractor Companies", icon: Building2, permission: "EPC.READ" },
  //     { href: "/epc/workers", label: "Workers", icon: UserCheck, permission: "EPC.READ" },
  //     { href: "/epc/mobilization", label: "Mobilization", icon: Truck, permission: "EPC.READ" },
  //     { href: "/epc/gate", label: "Gate Clearance", icon: QrCode, permission: "EPC.READ" },
  //   ],
  // },
  {
    key: "people",
    label: "People & Competency",
    items: [
      { href: "/training", label: "Training", icon: GraduationCap, permission: "TRAINING.READ" },
      { href: "/training/assignments", label: "Training Assignments", icon: ClipboardCheck, permission: "SKILL_MATRIX.READ" },
      { href: "/training/my-training", label: "My Training", icon: UserCheck, permission: "TRAINING.READ" },
      { href: "/skill-matrix", label: "Skill Matrix", icon: Grid3x3, permission: "SKILL_MATRIX.READ" },
      { href: "/skill-matrix/rollup", label: "Competency Roll-up", icon: BarChart3, permission: "SKILL_MATRIX.READ" },
      { href: "/skill-matrix/correlation", label: "Training Impact", icon: Activity, permission: "SKILL_MATRIX.READ" },
      { href: "/skill-matrix/configuration/mappings", label: "Training Config", icon: SlidersHorizontal, permission: "SKILL_MATRIX.COMPETENCY_CONFIGURE" },
    ],
  },
  {
    key: "culture",
    label: "Safety Culture",
    items: [
      { href: "/safety-culture", label: "Culture Maturity", icon: Gauge, permission: "SAFETY_CULTURE.READ" },
      { href: "/safety-culture/leadership", label: "Leadership Walks", icon: Handshake, permission: "SAFETY_CULTURE.READ" },
      { href: "/safety-culture/leading-lagging", label: "Leading / Lagging Ratio", icon: Scale, permission: "SAFETY_CULTURE.READ" },
      { href: "/safety-culture/bbs-quality", label: "BBS Quality Index", icon: Eye, permission: "SAFETY_CULTURE.READ" },
      { href: "/safety-culture/perception", label: "Perception Surveys", icon: Radar, permission: "SAFETY_CULTURE.READ" },
      { href: "/safety-culture/recognition", label: "Recognition", icon: Trophy, permission: "SAFETY_CULTURE.READ" },
    ],
  },
  {
    key: "assets",
    label: "Assets & Inspection",
    items: [
      { href: "/ppe", label: "PPE Management", icon: HardHat },
      { href: "/inspections", label: "Inspection Schedule", icon: ClipboardCheck, permission: "INSPECTION.READ" },
      { href: "/inspections/inbox", label: "My Inspections", icon: Inbox, permission: "INSPECTION.READ" },
      { href: "/inspections/findings", label: "Findings", icon: AlertTriangle, permission: "INSPECTION_FINDING.READ" },
      { href: "/inspections/equipment", label: "Equipment Master", icon: Hammer, permission: "EQUIPMENT_MASTER.READ" },
      { href: "/inspections/types", label: "Inspection Types", icon: FileCheck, permission: "INSPECTION_TYPE.READ" },
      { href: "/inspections/checklists", label: "Checklist Templates", icon: ClipboardCheck, permission: "CHECKLIST_TEMPLATE.READ" },
    ],
  },
  {
    // Its own section rather than a row under Performance: Business Excellence
    // is a manufacturing discipline with its own audience (production and
    // quality, not EHS), and burying Kaizen under a safety heading is how a
    // suggestion scheme gets read as a safety form.
    key: "business-excellence",
    label: "Business Excellence",
    items: [
      { href: "/business-excellence", label: "Overview", icon: Factory, exact: true },
      { href: "/business-excellence/kaizen", label: "Kaizen", icon: Lightbulb, permission: "KAIZEN.READ" },
      { href: "/business-excellence/suggestions", label: "Suggestion Scheme", icon: MessageSquarePlus, permission: "SUGGESTION.READ" },
      { href: "/business-excellence/opl", label: "One Point Lessons", icon: BookOpen, permission: "OPL.READ" },
      { href: "/business-excellence/poka-yoke", label: "Poka Yoke", icon: ShieldCheck, permission: "POKAYOKE.READ" },
      // Circles and their projects are two entries because they are two
      // audiences: a facilitator manages the roster, a plant head reads the
      // project board. One combined entry would bury whichever they did not want.
      { href: "/business-excellence/qcc", label: "Quality Circles", icon: Users, permission: "QCC.READ", exact: true },
      { href: "/business-excellence/qcc/projects", label: "Circle Projects", icon: FolderKanban, permission: "QCC.READ" },
      { href: "/business-excellence/sip", label: "Improvement Projects", icon: Target, permission: "SIP.READ" },
    ],
  },
  {
    key: "performance",
    label: "Performance",
    items: [
      { href: "/manhours", label: "Manhours & KPIs", icon: Clock, permission: "MANHOURS.READ" },
      { href: "/anomalies", label: "Anomalies", icon: AlertTriangle },
    ],
  },
  {
    key: "configuration",
    label: "Configuration",
    permissionPrefix: "CONFIGURATION",
    items: [
      { href: "/configuration", label: "Admin Panel", icon: Shield },
      { href: "/configuration/dropdowns", label: "Form Dropdowns", icon: FileCheck, permission: "CONFIGURATION.MASTERS" },
      { href: "/configuration/users", label: "Users", icon: Users, permission: "CONFIGURATION.USERS" },
      { href: "/configuration/roles", label: "Roles & Permissions", icon: ShieldAlert, permission: "CONFIGURATION.ROLES" },
      { href: "/configuration/workflows", label: "Workflows", icon: Workflow, permission: "CONFIGURATION.WORKFLOWS" },
      // Gated on FORMS.PUBLISH, not CONFIGURATION.*: publishing a form decides
      // what every future record on it means, which is the same class of act as
      // editing a workflow but a different permission family.
      { href: "/configuration/forms", label: "Forms", icon: FileStack, permission: "FORMS.PUBLISH" },
      // External connectors (JSL SAS observations). Admin-only via INTEGRATION.READ.
      { href: "/configuration/integrations", label: "Integrations", icon: Plug, permission: "INTEGRATION.READ" },
      { href: "/licence", label: "Licence & Entitlements", icon: ScrollText },
      // Signal Engine data-quality register. No `permission` key for the same
      // reason as Licence above: the backend gates it to System-Admin roles and
      // returns nothing to anyone else, so a second client-side gate would only
      // be a place for the two to disagree.
      { href: "/admin/data-quality", label: "Data Quality", icon: Radar },
    ],
  },
  {
    // Super Admin only. Its own section rather than a row under Configuration
    // because the authority differs in kind: this decides which modules and
    // screens the whole ORGANISATION sees — every plant, every user, at once.
    key: "organisation",
    label: "Organisation",
    items: [
      { href: "/organisation/modules", label: "Module Visibility", icon: ToggleRight, superAdminOnly: true },
    ],
  },
];

export function AppSidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const user = session?.user as any;
  const permissions = usePermissions();
  const { hasModule, isNavEnabled, view: licenceView } = useLicence();
  const isSuperAdmin = !!licenceView?.isSuperAdmin;
  // Null on the server and on the first client paint (the licence view loads
  // after mount), so this can't cause a hydration mismatch.
  const roleLabel = isSuperAdmin ? "SUPER ADMIN" : (user?.role?.replace(/_/g, " ") ?? "");
  const [inboxCount, setInboxCount] = React.useState<number | null>(null);
  // Hydration guard. `permissions` and `hasModule()` come from client-only state
  // (async permission fetch + per-factory licence fetch) whose value at the first
  // client paint is NOT guaranteed to equal the server render — that divergence
  // was producing a React hydration mismatch on permission-less nav items (which
  // are gated only by hasModule()). Until mounted we render a deterministic,
  // hook-free baseline identical on server and client; the real filter applies
  // after hydration.
  const [hydrated, setHydrated] = React.useState(false);
  React.useEffect(() => {
    setHydrated(true);
  }, []);

  // Inbox poll — every 60s, paused when tab hidden
  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function load() {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const r = await fetch("/api/workflow/my-count");
        if (!r.ok) return;
        const j = await r.json();
        if (!cancelled) setInboxCount(j.count ?? 0);
      } catch {}
    }
    function start() {
      if (timer) return;
      load();
      timer = setInterval(load, 60_000);
    }
    function stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }

    start();
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const { isMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon">
      {/* ─── Brand header (with plant-info dropdown) ─── */}
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                  tooltip="SafeOps360"
                >
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground font-bold text-xs shrink-0">
                    S360
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-bold">SafeOps360</span>
                    <span className="truncate text-xs text-sidebar-foreground/70">
                      {shortPlantName(user?.plantName) ?? "All Plants"}
                    </span>
                  </div>
                  <ChevronsUpDown className="ml-auto size-4 opacity-70" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
                align="start"
                side={isMobile ? "bottom" : "right"}
                sideOffset={4}
              >
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  Plant
                </DropdownMenuLabel>
                <DropdownMenuItem className="gap-2 p-2" disabled>
                  <Building2 className="size-4 shrink-0 text-primary-700" />
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="font-medium">{shortPlantName(user?.plantName) ?? "All Plants"}</span>
                    <span className="text-xs text-muted-foreground">Active scope</span>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/dashboard">
                    <LayoutDashboard className="size-4" /> Dashboard
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/inbox">
                    <Inbox className="size-4" /> Inbox
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      {/* ─── Nav body ─── */}
      <SidebarContent>
        {SECTIONS.map((section) => {
          const visibleItems = section.items.filter((item) => {
            // Before hydration, do NOT consult client-only permission/licence
            // state — render the same deterministic baseline the server rendered
            // (permission-less items shown; everything else deferred), so SSR and
            // the first client paint are byte-identical. Real filtering resumes
            // once hydrated.
            if (!hydrated) return !item.permission && !item.superAdminOnly;
            if (item.superAdminOnly) return isSuperAdmin;
            // Module entitlement gate (licence) — hide items whose module the
            // licence doesn't include. Core/unmatched routes (module === null)
            // always pass. This is UX; the API enforces independently.
            const mod = moduleForPath(item.href);
            if (mod && !hasModule(mod)) return false;
            // Screen gate — the Super Admin can hide any screen for everyone.
            // A section whose screens are all hidden drops out via the
            // visibleItems.length check below.
            if (!isNavEnabled(item.href)) return false;
            if (!item.permission) return true;
            return !!permissions[item.permission];
          });
          if (visibleItems.length === 0) return null;
          if (section.permissionPrefix) {
            const anyMatching = Object.keys(permissions).some(
              (k) => k.startsWith(`${section.permissionPrefix}.`) && permissions[k],
            );
            if (!anyMatching) return null;
          }

          // Render the items list (used in both labelled + unlabelled variants)
          const itemsBlock = (
            <SidebarMenu>
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname.startsWith(item.href + "/");
                return (
                  <SidebarMenuItem key={`${section.key}-${item.href}-${item.label}`}>
                    <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                      <Link href={item.href}>
                        <Icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                    {item.showBadge && inboxCount !== null && inboxCount > 0 && (
                      <SidebarMenuBadge className="bg-rose-500 text-white">
                        {inboxCount > 99 ? "99+" : inboxCount}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          );

          // Sections without a label (Inbox / Dashboard) are non-collapsible
          if (!section.label) {
            return (
              <SidebarGroup key={section.key}>
                <SidebarGroupContent>{itemsBlock}</SidebarGroupContent>
              </SidebarGroup>
            );
          }

          // Labelled sections: collapsible with rotating chevron.
          // defaultOpen=true so the user sees everything on first paint;
          // they can collapse from there. Radix handles the animation.
          return (
            <Collapsible
              key={section.key}
              defaultOpen
              className="group/collapsible"
            >
              <SidebarGroup>
                <SidebarGroupLabel asChild>
                  <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 transition-colors">
                    <span className="flex-1 text-left">{section.label}</span>
                    <ChevronRight className="size-3.5 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                  </CollapsibleTrigger>
                </SidebarGroupLabel>
                <CollapsibleContent className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0">
                  <SidebarGroupContent>{itemsBlock}</SidebarGroupContent>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          );
        })}
      </SidebarContent>

      {/* ─── User footer (with profile dropdown) ─── */}
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                  tooltip={user?.name ?? "Profile"}
                >
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground font-semibold text-xs">
                    {user?.name
                      ? user.name
                          .split(" ")
                          .map((n: string) => n[0])
                          .slice(0, 2)
                          .join("")
                      : "—"}
                  </div>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">
                      {user?.name ?? "Loading..."}
                    </span>
                    <span className="truncate text-xs text-sidebar-foreground/70">
                      {roleLabel}
                    </span>
                  </div>
                  <ChevronsUpDown className="ml-auto size-4 opacity-70" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
                side={isMobile ? "bottom" : "right"}
                align="end"
                sideOffset={4}
              >
                <DropdownMenuLabel className="p-0 font-normal">
                  <div className="flex items-center gap-2 px-2 py-1.5 text-left text-sm">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-700 text-white font-semibold text-xs">
                      {user?.name
                        ? user.name
                            .split(" ")
                            .map((n: string) => n[0])
                            .slice(0, 2)
                            .join("")
                        : "—"}
                    </div>
                    <div className="grid flex-1 text-left text-sm leading-tight">
                      <span className="truncate font-semibold">{user?.name ?? "—"}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {user?.email ?? ""}
                      </span>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  Role · {roleLabel}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem asChild>
                    <Link href="/training/my-certifications">
                      <Sparkles className="size-4" /> My Certifications
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/inbox">
                      <Bell className="size-4" /> Inbox
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => signOut({ callbackUrl: "/login" })}
                  className="text-rose-600 focus:text-rose-700 focus:bg-rose-50"
                >
                  <LogOut className="size-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
