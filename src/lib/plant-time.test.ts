// Dates and times on screen are on the plant clock, whatever clock the browser or server runs on.
// Run with a UTC and an IST process clock: npm run test:unit (TZ=UTC and TZ=Asia/Kolkata both pass).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { formatDate, formatDateTime, formatTime, parseApiDate, plantNow, plantToday } from "./utils";
import { paperDatesIssue } from "./ptw/jsl-cwp";

const clean = (s: string) => s.replace(/[  ]/g, " ").replace("Sept", "Sep").toLowerCase();

test("an API time without a zone is UTC", () => {
  for (const s of ["2026-12-10T20:40:00", "2026-12-10T20:40:00.123456", "2026-12-10T20:40:00Z", "2026-12-11T02:10:00+05:30"]) {
    assert.equal(clean(formatDateTime(s)), "11 dec 2026, 02:10 am", s);
    assert.equal(clean(formatDate(s)), "11 dec 2026", s);
  }
  assert.equal(clean(formatTime("2026-12-11T09:11:00")), "02:41 pm");
});

test("a date alone, and a value typed into a date-and-time box, are not moved", () => {
  assert.equal(clean(formatDate("2026-12-11")), "11 dec 2026");
  assert.equal(clean(formatDate("2026-12-11T00:00:00")), "11 dec 2026");
  assert.equal(clean(formatDateTime("2026-12-11T14:30")), "11 dec 2026, 02:30 pm");
  assert.equal(parseApiDate("2026-12-11T14:30").toISOString(), "2026-12-11T09:00:00.000Z");
});

test("a form opens on the plant's time and day", () => {
  const at = new Date("2026-12-10T20:40:00Z"); // 02:10 on the 11th in India
  assert.equal(plantNow(at), "2026-12-11T02:10");
  assert.equal(plantToday(at), "2026-12-11");
  assert.equal(plantNow(new Date("2026-12-10T18:30:00Z")), "2026-12-11T00:00"); // not "24:00"
});

test("paper permit: closed on a day before it starts is refused, signed far away is pointed out", () => {
  const closed = { closureReceiver: { signed: true, at: "2026-12-11T12:50" } };
  const bad = paperDatesIssue("2026-12-21T12:30", closed);
  assert.equal(bad?.severity, "error");
  assert.match(bad?.message ?? "", /21\/12\/2026.*11\/12\/2026/);
  assert.equal(paperDatesIssue("2026-12-11T12:30", closed), null);
  assert.equal(paperDatesIssue("2026-12-21T12:30", { receiver: { signed: true, at: "2026-12-11T12:10" } })?.severity, "warning");
  assert.equal(paperDatesIssue("2026-12-12T06:00", { receiver: { signed: true, at: "2026-12-11T22:10" } }), null);
  assert.equal(paperDatesIssue("", closed), null);
});

// The fault this file exists for came from ~230 places formatting a date on their own. A new one
// must use formatDate / formatDateTime / formatTime, or pass timeZone: APP_TIME_ZONE.
test("no screen formats a date on the browser's or server's own clock", () => {
  const bad: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!/\.tsx?$/.test(name) || name.includes(".test.")) continue;
      const src = readFileSync(p, "utf8");
      for (const m of src.matchAll(/\.toLocale(?:Date|Time)String\(/g)) {
        const call = src.slice(m.index, (m.index ?? 0) + 260).split(");")[0];
        if (!/timeZone|\bopts\b/.test(call)) bad.push(`${p}: ${call.slice(0, 80).replace(/\s+/g, " ")}`);
      }
      for (const m of src.matchAll(/new Date\([^()]*\)\.toLocaleString\(([^)]*)\)/g)) if (!/timeZone/.test(m[1])) bad.push(`${p}: ${m[0]}`);
      for (const m of src.matchAll(/new Date\(\)\.toISOString\(\)\.slice\(0, 1[06]\)/g)) bad.push(`${p}: ${m[0]} (use plantToday / plantNow)`);
    }
  };
  walk(join(process.cwd(), "src"));
  // Built from a year and a month, so there is no clock to get wrong.
  const known = [/erm[\\/]reviews[\\/]page\.tsx/, /dashboard[\\/]widget-data\.ts/];
  assert.deepEqual(bad.filter((b) => !known.some((k) => k.test(b))), []);
});
