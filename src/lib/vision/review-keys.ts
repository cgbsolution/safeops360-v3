// Review Queue keyboard model (brief §7.1 screen 6). Pure reducer, no DOM:
//
//   A        accept the draft as-is
//   E        edit the draft, then accept (A / Enter / Ctrl+Enter submits)
//   R        reject → opens the reason picker; 1–8 pick a reason; Enter submits
//   M        merge into another candidate (same camera + rule)
//   J / K    next / previous candidate
//   Esc      back out of the current mode
//
// A reject can never be submitted without a reason, and an OTHER reason needs
// a note (the DB CHECK on VisionReview says the same). Keys are ignored while
// focus is in a text field — the container decides that and does not call the
// reducer — except Escape and Ctrl/Cmd+Enter, which it forwards.

import { REJECT_REASONS, type RejectReason } from "./types";

export type QueueMode = "browse" | "reject" | "edit" | "merge";

export interface QueueKeyState {
  mode: QueueMode;
  index: number;
  count: number;
  rejectReason: RejectReason | null;
  note: string;
}

export type KeyIntent =
  | { type: "none" }
  | { type: "accept" }
  | { type: "accept_edited" }
  | { type: "open_edit" }
  | { type: "open_reject" }
  | { type: "reject"; reason: RejectReason; note: string }
  | { type: "blocked"; message: string }
  | { type: "open_merge" }
  | { type: "select"; index: number }
  | { type: "cancel" };

export interface KeyInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export interface KeyContext {
  /** VISION.REVIEW at this plant (UI gating; the server re-checks). */
  canReview: boolean;
  /** Spot-check candidates take CONFIRM / OVERTURN rather than accept / reject. */
  spotCheck?: boolean;
  /** The selected candidate is still reviewable (a pending status). */
  reviewable?: boolean;
}

export function initialKeyState(count = 0): QueueKeyState {
  return { mode: "browse", index: 0, count, rejectReason: null, note: "" };
}

/** 1-based reason key ("1".."8") → reason, else null. */
export function reasonForKey(key: string): RejectReason | null {
  if (!/^[1-8]$/.test(key)) return null;
  return REJECT_REASONS[Number(key) - 1] ?? null;
}

export function canSubmitReject(s: Pick<QueueKeyState, "rejectReason" | "note">): boolean {
  if (!s.rejectReason) return false;
  if (s.rejectReason === "OTHER" && !s.note.trim()) return false;
  return true;
}

export function rejectBlockMessage(s: Pick<QueueKeyState, "rejectReason" | "note">): string | null {
  if (!s.rejectReason) return "Pick a reason (1–8) before rejecting.";
  if (s.rejectReason === "OTHER" && !s.note.trim()) return "Add a note to explain “Other”.";
  return null;
}

const clampIndex = (i: number, count: number) => (count <= 0 ? 0 : Math.max(0, Math.min(count - 1, i)));

/** The list changed (refresh, a decision removed a row): keep the cursor in range. */
export function withCount(s: QueueKeyState, count: number): QueueKeyState {
  return { ...s, count, index: clampIndex(s.index, count) };
}

export function setReason(s: QueueKeyState, reason: RejectReason | null): QueueKeyState {
  return { ...s, rejectReason: reason };
}

export function setNote(s: QueueKeyState, note: string): QueueKeyState {
  return { ...s, note };
}

const browse = (s: QueueKeyState): QueueKeyState => ({ ...s, mode: "browse", rejectReason: null, note: "" });

export function reduceKey(state: QueueKeyState, input: KeyInput, ctx: KeyContext): { state: QueueKeyState; intent: KeyIntent } {
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  const mod = !!(input.ctrlKey || input.metaKey);
  const none = { state, intent: { type: "none" } as KeyIntent };
  if (input.altKey) return none;
  const reviewable = ctx.canReview && ctx.reviewable !== false && state.count > 0;

  if (key === "Escape") {
    if (state.mode === "browse") return none;
    return { state: browse(state), intent: { type: "cancel" } };
  }

  switch (state.mode) {
    case "browse": {
      if (mod) return none;
      if (key === "j" || key === "ArrowDown") {
        const index = clampIndex(state.index + 1, state.count);
        return { state: { ...state, index }, intent: index === state.index ? { type: "none" } : { type: "select", index } };
      }
      if (key === "k" || key === "ArrowUp") {
        const index = clampIndex(state.index - 1, state.count);
        return { state: { ...state, index }, intent: index === state.index ? { type: "none" } : { type: "select", index } };
      }
      if (!reviewable) return none;
      if (key === "a") return { state, intent: { type: "accept" } };
      if (key === "e") return { state: { ...state, mode: "edit" }, intent: { type: "open_edit" } };
      if (key === "r") return { state: { ...state, mode: "reject", rejectReason: null, note: "" }, intent: { type: "open_reject" } };
      if (key === "m" && !ctx.spotCheck) return { state: { ...state, mode: "merge" }, intent: { type: "open_merge" } };
      return none;
    }
    case "reject": {
      const reason = mod ? null : reasonForKey(key);
      if (reason) return { state: { ...state, rejectReason: reason }, intent: { type: "none" } };
      if (key === "Enter") {
        const blocked = rejectBlockMessage(state);
        if (blocked || !state.rejectReason) return { state, intent: { type: "blocked", message: blocked ?? "Pick a reason." } };
        return { state: browse(state), intent: { type: "reject", reason: state.rejectReason, note: state.note.trim() } };
      }
      return none;
    }
    case "edit": {
      if (key === "Enter" && mod) return { state: browse(state), intent: { type: "accept_edited" } };
      if (!mod && (key === "a" || key === "Enter")) return { state: browse(state), intent: { type: "accept_edited" } };
      return none;
    }
    case "merge":
      return none;
    default:
      return none;
  }
}

/** Visible key legend; also the single source for the help text. */
export const KEY_LEGEND: { keys: string; label: string }[] = [
  { keys: "A", label: "Accept" },
  { keys: "E", label: "Edit, then accept" },
  { keys: "R", label: "Reject (then 1–8, Enter)" },
  { keys: "M", label: "Merge" },
  { keys: "J / K", label: "Next / previous" },
  { keys: "Esc", label: "Cancel" },
];
