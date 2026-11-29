#!/usr/bin/env node
/**
 * measure/2026-11-24_section_rule.mjs
 * ===================================
 *
 * checkSection vs checkSchedule, on the REAL lib/textField.ts.
 *
 * WHY IT EXISTS. Two screenshots of learnlens.tech showed a box labelled
 * "Section" answering a blank with "Schedule is required." The three Section
 * boxes were calling checkSchedule; lib/textField.ts has exported
 * checkSection since 2026-11-15, mirroring check_section() on the server,
 * and nothing called it.
 *
 * Switching is not free: the two functions use different character classes.
 * This measures the difference instead of asserting it, over values taken
 * from the documents rather than invented — Ms. Melanie's own requirement-4
 * example ("comsci 1"), the placeholders on the live screens, and the five
 * day/time values Doc Rubrica wrote on 2026-11-04 that motivated the colon.
 *
 *   node measure/2026-11-24_section_rule.mjs
 *
 * CANNOT SAY: what the SERVER does. check_section() and check_schedule() in
 * backend/app/schemas/_text.py are not in this tree. The frontend is the
 * stricter of the two here, which fails safe — a value the browser accepts
 * and the server refuses is a 422 the teacher cannot act on; the reverse is
 * only a stricter browser. Worth confirming before the defence.
 */
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SRC = join(ROOT, "frontend/src/lib/textField.ts");
const TSC = join(ROOT, "frontend/node_modules/typescript/bin/tsc");
if (!existsSync(SRC) || !existsSync(TSC)) {
  console.error("FATAL: need frontend/src/lib/textField.ts and tsc.");
  process.exit(2);
}
if (/export const checkSchedule\s*=\s*\(_v: string\)/.test(readFileSync(SRC, "utf8"))) {
  console.error("FATAL: lib/textField.ts is the typecheck stub — every function\n"
              + "       returns null, so this bench would report no difference\n"
              + "       between any two of them. Exiting rather than measuring a\n"
              + "       stand-in.");
  process.exit(2);
}

const out = mkdtempSync(join(tmpdir(), "sectionrule-"));
execFileSync(process.execPath, [TSC, SRC, "--outDir", out, "--module", "esnext",
                                "--target", "es2022", "--moduleResolution", "bundler"]);
const tf = await import(pathToFileURL(join(out, "textField.js")).href);

let passed = 0; const failed = [];
const is = (label, cond, detail = "") =>
  cond ? passed++ : failed.push(detail ? `${label}: ${detail}` : label);

/* SECTION-SHAPED: what requirement 4 actually asks for. checkSection must
 * take all of these, or the switch broke the screens. */
const SECTIONS = [
  ["comsci 1",            "Ms. Melanie's OWN example, requirement 4"],
  ["comsci 2",            "her example"],
  ["BSCS 1B",             "the OLD placeholder, and the live data"],
  ["BSCS 3A",             "the other old placeholder"],
  ["BSCS1B",              "the NEW placeholder, page 24 requirement 1"],
  ["BSCS3A",              "page 24 requirement 3, superseded by page 25"],
  ["BSCS1A",              "the placeholder as of page 25, and live data"],
  ["BSCS 3A, morning",    "the comma lib/studentPaste.ts rejoins"],
  ["101",                 "digits only — a section can have no letters"],
  ["BSIT-2A",             "hyphen"],
  ["BSCS 1B (irregular)", "parentheses"],
];
for (const [v, why] of SECTIONS) {
  is(`checkSection accepts ${JSON.stringify(v)} — ${why}`,
     tf.checkSection(v, true) === null,
     `refused: ${tf.checkSection(v, true)}`);
}

/* REFUSED BY BOTH. */
for (const [v, why] of [["", "blank"], ["@@@", "the panel's favourite"],
                        ["   ", "spaces only"]]) {
  is(`checkSection refuses ${JSON.stringify(v)} — ${why}`,
     tf.checkSection(v, true) !== null);
}

/* THE GAP THE SWITCH CLOSES. */
is('checkSchedule accepts "---" as a section — the gap',
   tf.checkSchedule("---") === null,
   "checkSchedule now refuses it too, so this reason to switch has gone");
is('checkSection refuses "---"',
   tf.checkSection("---", true) !== null);

/* THE COST THE SWITCH CARRIES, measured rather than guessed. Every one of
 * these is a legacy value that can already be in the schedule column. */
const LEGACY = [
  ["MWF 7:30AM to 9:30AM", "the page-7 spec's own example"],
  ["1:00pm to 12pm",       "Doc Rubrica, 2026-11-04"],
  ["11:00AM - 7pm",        "Doc Rubrica, 2026-11-04"],
  ["12:00 PM",             "Doc Rubrica, 2026-11-04"],
  ["1:00 - 3:00",          "Doc Rubrica, 2026-11-04, no letters at all"],
];
for (const [v, why] of LEGACY) {
  is(`legacy ${JSON.stringify(v)} still passes checkSchedule — ${why}`,
     tf.checkSchedule(v) === null,
     `Edit Exam's guarded path would refuse it: ${tf.checkSchedule(v)}`);
  is(`and checkSection refuses it, which is why Edit Exam keeps the guard`,
     tf.checkSection(v, true) !== null,
     "the two no longer differ here, so Edit Exam's legacy guard is dead " +
     "code and should be removed rather than left to rot");
}

/* CONTROL: the two really are different functions. If a refactor ever makes
 * checkSection delegate to checkSchedule, every check above still passes and
 * the colon quietly comes back. */
is("CONTROL: the two functions disagree on at least one value",
   LEGACY.some(([v]) => (tf.checkSchedule(v) === null) !== (tf.checkSection(v, true) === null)),
   "checkSection and checkSchedule now agree everywhere — one of them has " +
   "been made to delegate to the other, and Edit Exam's guard is pointless");
is("CONTROL: required=false really is the default, so passing true matters",
   tf.checkSection("") === null && tf.checkSection("", true) !== null,
   "a call site that forgets `true` would accept a blank section silently");
is("CONTROL: the message names the field the teacher is looking at",
   /^Section /.test(tf.checkSection("", true) ?? ""),
   `the blank message reads ${JSON.stringify(tf.checkSection("", true))}`);

console.log();
console.log(`  ${passed} passed, ${failed.length} failed`);
if (failed.length) { console.log(); for (const f of failed) console.log(`  FAIL  ${f}`); process.exit(1); }
console.log("  the real lib/textField.ts, compiled and called — not a stand-in.");
process.exit(0);
