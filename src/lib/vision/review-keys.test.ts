// Review Queue keyboard flow (brief §11 "review queue keyboard flow"). npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { canSubmitReject, initialKeyState, reasonForKey, reduceKey, setNote, withCount, type KeyContext, type QueueKeyState } from "./review-keys";
import { REJECT_REASONS } from "./types";

const ctx: KeyContext = { canReview: true, reviewable: true };
const press = (s: QueueKeyState, key: string, extra: Partial<Parameters<typeof reduceKey>[1]> = {}, c = ctx) =>
  reduceKey(s, { key, ...extra }, c);

test("A accepts from browse mode", () => {
  const r = press(initialKeyState(3), "a");
  assert.deepEqual(r.intent, { type: "accept" });
  assert.equal(r.state.mode, "browse");
  assert.deepEqual(press(initialKeyState(3), "A").intent, { type: "accept" }, "upper-case works too");
});

test("E opens the editor; A / Enter / Ctrl+Enter then accepts with edits; Esc cancels", () => {
  const e = press(initialKeyState(3), "e");
  assert.equal(e.state.mode, "edit");
  assert.deepEqual(e.intent, { type: "open_edit" });
  assert.deepEqual(press(e.state, "a").intent, { type: "accept_edited" });
  assert.equal(press(e.state, "a").state.mode, "browse");
  assert.deepEqual(press(e.state, "Enter").intent, { type: "accept_edited" });
  assert.deepEqual(press(e.state, "Enter", { ctrlKey: true }).intent, { type: "accept_edited" });
  const esc = press(e.state, "Escape");
  assert.equal(esc.state.mode, "browse");
  assert.deepEqual(esc.intent, { type: "cancel" });
  // J does not navigate away while editing
  assert.deepEqual(press(e.state, "j").intent, { type: "none" });
});

test("R opens the reason picker; 1–8 choose the eight reasons in order", () => {
  const r = press(initialKeyState(3), "r");
  assert.equal(r.state.mode, "reject");
  assert.deepEqual(r.intent, { type: "open_reject" });
  for (let i = 1; i <= 8; i++) {
    const s = press(r.state, String(i)).state;
    assert.equal(s.rejectReason, REJECT_REASONS[i - 1]);
    assert.equal(s.mode, "reject");
  }
  assert.equal(reasonForKey("9"), null);
  assert.equal(reasonForKey("0"), null);
});

test("R without a reason cannot submit", () => {
  const r = press(initialKeyState(3), "r");
  const enter = press(r.state, "Enter");
  assert.equal(enter.intent.type, "blocked");
  assert.equal(enter.state.mode, "reject", "stays in the picker");
  assert.equal(canSubmitReject(r.state), false);
});

test("R → 1 → Enter rejects with FALSE_DETECTION and returns to browse", () => {
  let s = press(initialKeyState(3), "r").state;
  s = press(s, "1").state;
  assert.equal(canSubmitReject(s), true);
  const done = press(s, "Enter");
  assert.deepEqual(done.intent, { type: "reject", reason: "FALSE_DETECTION", note: "" });
  assert.equal(done.state.mode, "browse");
  assert.equal(done.state.rejectReason, null);
});

test("OTHER (8) needs a note before it can submit", () => {
  let s = press(press(initialKeyState(3), "r").state, "8").state;
  assert.equal(s.rejectReason, "OTHER");
  assert.equal(press(s, "Enter").intent.type, "blocked");
  s = setNote(s, "Contractor induction walk-through");
  const done = press(s, "Enter");
  assert.deepEqual(done.intent, { type: "reject", reason: "OTHER", note: "Contractor induction walk-through" });
});

test("M opens merge; Esc returns to browse", () => {
  const m = press(initialKeyState(3), "m");
  assert.equal(m.state.mode, "merge");
  assert.deepEqual(m.intent, { type: "open_merge" });
  assert.equal(press(m.state, "Escape").state.mode, "browse");
  // a spot-check candidate cannot be merged
  assert.deepEqual(press(initialKeyState(3), "m", {}, { ...ctx, spotCheck: true }).intent, { type: "none" });
});

test("J / K move the cursor and clamp at both ends", () => {
  let s = initialKeyState(3);
  let r = press(s, "j");
  assert.deepEqual(r.intent, { type: "select", index: 1 });
  s = press(r.state, "j").state;
  assert.equal(s.index, 2);
  r = press(s, "j");
  assert.equal(r.state.index, 2);
  assert.deepEqual(r.intent, { type: "none" }, "already at the end");
  s = press(press(s, "k").state, "k").state;
  assert.equal(s.index, 0);
  assert.deepEqual(press(s, "k").intent, { type: "none" });
});

test("without VISION.REVIEW, decision keys do nothing but J/K still navigate", () => {
  const noReview = { canReview: false, reviewable: true };
  for (const k of ["a", "e", "r", "m"]) assert.deepEqual(press(initialKeyState(2), k, {}, noReview).intent, { type: "none" });
  assert.deepEqual(press(initialKeyState(2), "j", {}, noReview).intent, { type: "select", index: 1 });
});

test("an empty queue ignores decision keys; a shrinking list keeps the cursor in range", () => {
  assert.deepEqual(press(initialKeyState(0), "a").intent, { type: "none" });
  const s = withCount({ ...initialKeyState(5), index: 4 }, 2);
  assert.equal(s.index, 1);
});

test("modifier keys are not shortcuts (Ctrl+R reloads the page, not a reject)", () => {
  assert.deepEqual(press(initialKeyState(2), "r", { ctrlKey: true }).intent, { type: "none" });
  assert.deepEqual(press(initialKeyState(2), "a", { metaKey: true }).intent, { type: "none" });
  assert.deepEqual(press(initialKeyState(2), "a", { altKey: true }).intent, { type: "none" });
});
