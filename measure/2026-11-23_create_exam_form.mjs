#!/usr/bin/env node
/**
 * measure/2026-11-23_create_exam_form.mjs
 * =======================================
 *
 * Ms. Melanie, Recommendations page 18, on the Create Exam screen:
 *
 *   req 1  the "Please fill-up all information:" reminder
 *          "Schedule" becomes "Section"
 *          the CAPITAL LETTERS box is removed
 *   req 3  the cursor starts in the first box; Enter moves to the next
 *
 * THE REAL CreateExamForm IS RENDERED IN CHROMIUM and the keys are actually
 * pressed. measure/2026-11-23_enter_advance.mjs already proves lib/formNav.ts
 * walks a form correctly; what it cannot prove is that THIS form wires it up —
 * the right ref, the right selector, the autoFocus. That is what this is for,
 * and it is the half that has gone wrong on this project before: the helper
 * was fine and the screen did not call it.
 *
 *   node measure/2026-11-23_create_exam_form.mjs
 *
 * THE SHIMS, named so they are not mistaken for the thing under test:
 * next/navigation (a framework module; the bench never navigates), and the
 * stylesheet, which is an approximation — the bench asks where the cursor is,
 * not what the boxes look like. CreateExamForm.tsx itself is the real file.
 *
 * Exits 2 rather than measure a stand-in.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "../bench18b/build.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SRC = join(ROOT, "frontend/src/components/exams/CreateExamForm.tsx");

if (!existsSync(SRC)) {
  console.error(`FATAL: ${SRC} not found. Run this from the repository root.`);
  process.exit(2);
}

const req = createRequire(import.meta.url);
const unwrap = (m) => m?.chromium ?? m?.default?.chromium;
let chromium;
try {
  chromium = unwrap(await import(pathToFileURL(req.resolve("playwright")).href));
  if (!chromium) throw new Error("no chromium export");
} catch {
  try {
    chromium = unwrap(await import("playwright"));
    if (!chromium) throw new Error("no chromium export");
  } catch {
    console.error(
      "FATAL: Playwright is not installed, so this bench cannot run.\n" +
      "       To run it:  npm i -D playwright && npx playwright install chromium");
    process.exit(2);
  }
}

const out = join(ROOT, "bench18b/build");
await build(out);

let passed = 0;
const failed = [];
const is = (label, cond, detail = "") =>
  cond ? passed++ : failed.push(detail ? `${label}: ${detail}` : label);
const eq = (label, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) passed++;
  else failed.push(`${label}\n      got  ${a}\n      want ${b}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
const consoleErrors = [];
page.on("pageerror", e => consoleErrors.push(String(e)));
await page.goto(pathToFileURL(join(out, "index.html")).href);
await page.waitForSelector("#exam-name");

const focused = () => page.evaluate(() => document.activeElement?.id ?? null);

// =========================================================================
// req 1 — the reminder, the label, the removed box
// =========================================================================
is("the reminder is on screen",
   (await page.textContent(".create-exam-form"))?.includes("Please fill-up all information:"),
   "the reminder text is not in the card");

is("the reminder is NOT announced as an error",
   (await page.locator('.create-exam-form [role="alert"]').count()) === 0,
   "something in the card carries role=alert before anything is wrong — it " +
   "would talk over the real error banner");

/* ADDED 2026-11-24 — the DIRECTIONS half of requirement 1. The reminder
 * above has been on screen since 23 November; her sentence asks for
 * directions "because not everyone is technically inclined", which the
 * reminder alone is not. */
{
  const steps = await page.$$eval(".create-exam-form ol li",
                                  ns => ns.map(n => n.textContent.trim()));
  is("there are directions, not only a reminder", steps.length >= 4,
     `found ${steps.length} step(s) under the reminder`);
  is("the directions say what to type first", /name/i.test(steps[0] ?? ""),
     `step 1 reads ${JSON.stringify(steps[0] ?? "(none)")}`);
  is("the directions cover the answer-key image, which is the technical bit",
     steps.some(s => /photo or scan/i.test(s)),
     "no step explains what to upload");
  is("the directions say what Save actually does",
     steps.some(s => /Save/.test(s) && /confirm/i.test(s)),
     "nothing tells the teacher the key is read and comes back for confirmation");
  is("the directions are NOT announced as an error",
     await page.$$eval(".create-exam-form ol",
                       ns => ns.every(n => n.getAttribute("role") !== "alert")),
     "the directions are an alert, so a screen reader reports them as a problem");
  is("the directions come BEFORE the first input",
     await page.evaluate(() => {
       const ol = document.querySelector(".create-exam-form ol");
       const first = document.querySelector("#exam-name");
       if (!ol || !first) return false;
       return !!(ol.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING);
     }),
     "the steps are below the box they describe");
}

is('the Section label exists',
   (await page.locator('label[for="exam-section"]').count()) === 1);
eq("and reads Section",
   (await page.textContent('label[for="exam-section"]'))?.trim().replace(/\s*\*$/, ""),
   "Section");
is("no Schedule label survives",
   (await page.locator('label[for="exam-schedule"]').count()) === 0 &&
   !(await page.textContent(".create-exam-form"))?.includes("Schedule"),
   "a Schedule label or caption is still rendered");
eq("the example is a section, not a timetable",
   await page.getAttribute("#exam-section", "placeholder"), "e.g. BSCS3A");

is("the CAPITAL LETTERS box is gone",
   !(await page.textContent(".create-exam-form"))?.includes("CAPITAL LETTERS"),
   "the hint box is still rendered");

// =========================================================================
// req 3 — the cursor starts in the first box, and Enter walks
// =========================================================================
eq("the cursor starts in Exam Name", await focused(), "exam-name");

/* ADDED 2026-11-24 — requirement 3, FIFTH revision:
 *
 *   "Apply validation if you click enter in the first box and it's blank,
 *    and contains special characters, that when the validaition appears,
 *    once first box has been entered with info then it will proceed to
 *    second box, apply it as well in the succeeding input box"
 *
 * measure/2026-11-23_enter_advance.mjs proves lib/formNav.ts does this on a
 * synthetic form. These checks prove THIS SCREEN passes it the real rules —
 * the same four functions validate() uses, so Enter and Save cannot disagree
 * about what is valid. That is the half that has gone wrong here before.
 */
const alerts = () => page.$$eval('.create-exam-form [role="alert"]',
                                 ns => ns.map(n => n.textContent.trim()));

await page.keyboard.press("Enter");
eq("blank Exam Name: Enter does NOT move the cursor", await focused(), "exam-name");
is("blank Exam Name: the validation appears",
   (await alerts()).some(a => /Exam name is required/i.test(a)),
   `the alerts read ${JSON.stringify(await alerts())}`);

await page.keyboard.type("Prelim@@@");
await page.keyboard.press("Enter");
eq("special characters: Enter does NOT move the cursor", await focused(), "exam-name");
is("special characters: the message names the character",
   (await alerts()).some(a => a.includes('"@"')),
   `the alerts read ${JSON.stringify(await alerts())}`);

/* Her length rule is in the same function, so Enter enforces it too — which
 * is the point of reusing checkExamName rather than writing "is it blank?" */
await page.keyboard.press("Control+A");
await page.keyboard.type("Exam");
await page.keyboard.press("Enter");
eq("too short: Enter does NOT move the cursor", await focused(), "exam-name");
is("too short: and says so, because it is the SAME function Save uses",
   (await alerts()).some(a => /at least 7 characters/i.test(a)),
   `the alerts read ${JSON.stringify(await alerts())}`);

await page.keyboard.press("Control+A");
await page.keyboard.type("Final Exam 1");
await page.keyboard.press("Enter");
eq("Enter -> Description", await focused(), "exam-desc");
is("and the validation message is gone once the box is valid",
   !(await alerts()).some(a => /Exam name/i.test(a)),
   `the alerts still read ${JSON.stringify(await alerts())}`);

/* "apply it as well in the succeeding input box" — the SECOND box, blank. */
await page.keyboard.press("Enter");
eq("blank Description: the cursor stays on the second box too",
   await focused(), "exam-desc");
is("blank Description: with its own message",
   (await alerts()).some(a => /Description is required/i.test(a)),
   `the alerts read ${JSON.stringify(await alerts())}`);

await page.keyboard.type("Midterm for BSCS 3A");
await page.keyboard.press("Enter");
eq("Enter -> Subject", await focused(), "exam-subject");

await page.keyboard.type("Computer Fundamentals");
await page.keyboard.press("Enter");
eq("Enter -> Section", await focused(), "exam-section");

await page.keyboard.type("BSCS 3A");
await page.keyboard.press("Enter");
eq("Enter on the LAST box stays there and does not submit",
   await focused(), "exam-section");

// Everything typed must still be there — Enter must not have cleared or
// re-selected anything on the way through.
eq("Exam Name kept what was typed", await page.inputValue("#exam-name"), "Final Exam 1");
eq("Description kept what was typed", await page.inputValue("#exam-desc"), "Midterm for BSCS 3A");
eq("Subject kept what was typed", await page.inputValue("#exam-subject"), "Computer Fundamentals");
eq("Section kept what was typed", await page.inputValue("#exam-section"), "BSCS 3A");

// Walking back through a filled box must put the caret at column 1, not
// select the text — the next keystroke would otherwise wipe it.
await page.focus("#exam-name");
await page.keyboard.press("Enter");
eq("re-entering a filled box lands the caret at column 1",
   await page.evaluate(() => {
     const el = document.activeElement;
     return [el.id, el.selectionStart, el.selectionEnd];
   }),
   ["exam-desc", 0, 0]);

// =========================================================================
// THE SELECTOR — Enter must not land on a file picker
//
// The real FileUpload was not available, so the stub renders the WORST CASE:
// a VISIBLE <input type="file">. If the real component hides its input, the
// `.form-input` selector is unnecessary insurance; if it shows one, the
// selector is the only thing stopping Enter from putting the cursor in a file
// picker. This stub cannot say which — it can only prove the selector handles
// the worse case, which is what these two checks do.
// =========================================================================
is("CONTROL: there IS a visible file picker to skip",
   (await page.locator('input[data-bench="file-picker"]').count()) > 0,
   "the stub rendered no file input, so the next check proves nothing");

await page.focus("#exam-section");
await page.keyboard.press("Enter");
eq("Enter from the last text box does NOT land on a file picker",
   await focused(), "exam-section");

// =========================================================================
// CONTROLS
// =========================================================================
is("CONTROL: the form really rendered (not an error boundary)",
   (await page.locator("#exam-name, #exam-desc, #exam-subject, #exam-section").count()) === 4,
   "fewer than four text boxes rendered");
is("CONTROL: nothing threw while rendering", consoleErrors.length === 0,
   consoleErrors.join(" | "));

// The payload key must NOT have been renamed yet — the backend still wants
// `schedule`, and renaming the wire on its own 422s every Create Exam.
{
  const src = readFileSync(SRC, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  is("the payload still sends `schedule`, not `section`",
     /schedule:\s*tidyText\(schedule\)/.test(src) && !/\bsection:\s*tidyText/.test(src),
     "the wire was renamed ahead of the backend — every Create Exam will 422 " +
     "until the migration and the API change land");
}

await browser.close();

console.log();
console.log(`  ${passed} passed, ${failed.length} failed`);
if (failed.length) { console.log(); for (const f of failed) console.log(`  FAIL  ${f}`); process.exit(1); }
console.log("  the real CreateExamForm.tsx rendered in Chromium; keys actually pressed.");
process.exit(0);
