#!/usr/bin/env node
/**
 * measure/2026-11-23_analytics_page.mjs
 * =====================================
 *
 * Ms. Melanie, Recommendations page 18, on the Data Analytics screen:
 *
 *   req 7a  reached from View Exam, showing THAT exam — no picker
 *   req 7b  "Section" instead of "Schedule" on this screen
 *   req 8   and in the details shown after Show
 *   req 9   "Insert 'Mean, Median and Mode' before the highest score table.
 *              Statistics (Measure) | Value
 *              Mean                 |
 *              Median               |
 *              Mode                 |"
 *
 * THE REAL PAGE IS RENDERED IN CHROMIUM. measure/2026-11-23_stats_twins.mjs
 * already proves lib/scoreStats.ts computes the three numbers correctly and
 * agrees with app/ml/statistics.py. What it cannot prove is that THIS screen
 * wires them up — the right array, the right denominator, above the right
 * table. That is the half that has gone wrong on this project before: the
 * helper was fine and the screen did not call it.
 *
 *   node measure/2026-11-23_analytics_page.mjs
 *
 * THE SHIMS, each named in its own file so it is not mistaken for the thing
 * under test: next/navigation and lib/auth (framework and login), the three
 * services (no server; they return the fixture), Button (this tree's copy is
 * a stand-in that renders NOTHING, so the bench substitutes a real <button>
 * carrying the label and handler the page passed), Navbar, and the
 * stylesheet. analytics/page.tsx, components/reports/ExamPicker.tsx,
 * components/ui/Modal.tsx, lib/scoreStats.ts, lib/passing.ts and
 * lib/analyticsLink.ts are the real files — the picker's "Section" label
 * (requirement 7b) is read off the real dialog.
 *
 * Exits 2 rather than measure a stand-in.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "../bench18d/build.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const NEEDED = [
  "frontend/src/app/(dashboard)/analytics/page.tsx",
  "frontend/src/lib/scoreStats.ts",
  "frontend/src/lib/analyticsLink.ts",
  "frontend/src/lib/passing.ts",
];
for (const f of NEEDED) {
  if (!existsSync(join(ROOT, f))) {
    console.error(`FATAL: ${f} not found. Run this from the repository root.`);
    process.exit(2);
  }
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

const out = join(ROOT, "bench18d/build");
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

/* ===========================================================================
 * THE FIXTURE. Exam 4 is Grace's own class — the seven scores the statistics
 * bench uses, so the three numbers here can be checked against numbers
 * already proved correct against app/ml/statistics.py:
 *
 *     65 65 63 58 44 39 21      mean 50.7   median 58   mode 65
 *
 * plus an EIGHTH paper that is not checked, which must change none of them.
 *
 * Exam 7 exists to pin Math.ceil on this screen: 60% of 17 points is 10.2,
 * and the mark is 11, not 10.
 * ======================================================================== */
const keys = (n, pts) => Array.from({ length: n }, (_, i) =>
  ({ answer_key_id: i + 1, question_number: i + 1, correct_answer: "A", points: pts }));

const paper = (id, last, score, checked = true) =>
  ({ paper_id: id, total_score: score, checked, last_name: last, first_name: "T" });

const EXAM4 = { exam_id: 4, exam_name: "Final Exam 1", subject: "Comp Fund",
                schedule: "BSCS 3A", answer_keys: keys(13, 5) };   // 65 points
const EXAM7 = { exam_id: 7, exam_name: "Recitation 1", subject: "Networking",
                schedule: "BSCS 1B", answer_keys: keys(17, 1) };   // 17 points

const FIXTURE = {
  exams: [EXAM4, EXAM7],
  detail: { 4: EXAM4, 7: EXAM7 },
  papers: {
    4: [paper(1, "Alvarez", 65), paper(2, "Bautista", 65), paper(3, "Cruz", 63),
        paper(4, "Dizon", 58),   paper(5, "Estrada", 44),  paper(6, "Flores", 39),
        paper(7, "Garcia", 21),  paper(8, "Herrera", 30, false)],
    7: [paper(9, "Alvarez", 11)],
  },
  /* Per-item counts for exam 4. Items 3 and 4 TIE for most-missed, and item
   * 2 is the only one everybody got right - so the Mode row has a tie on one
   * side and a single item on the other, and the two halves name different
   * items. Items 3 and 4 are also the only ones a majority missed (6 of 7),
   * so the Mode row and the table at the foot of the page must agree. */
  items: {
    4: { papers_checked: 7, items: [
      { question_number: 1, correct_answer: "A", wrong: 1, answered: 7, correct: 6, blank: 0, review: 0, key_mismatch: false },
      { question_number: 2, correct_answer: "B", wrong: 0, answered: 7, correct: 7, blank: 0, review: 0, key_mismatch: false },
      { question_number: 3, correct_answer: "C", wrong: 6, answered: 7, correct: 1, blank: 2, review: 0, key_mismatch: false },
      { question_number: 4, correct_answer: "D", wrong: 6, answered: 7, correct: 1, blank: 0, review: 0, key_mismatch: false },
      { question_number: 5, correct_answer: "A", wrong: 3, answered: 7, correct: 4, blank: 1, review: 0, key_mismatch: false },
    ] },
    7: { papers_checked: 1, items: [] },
  },
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1100 } });
const consoleErrors = [];
page.on("pageerror", e => consoleErrors.push(String(e)));
await page.goto(pathToFileURL(join(out, "index.html")).href);

/* Polled by hand, not with page.waitForFunction, which was observed on
 * 2026-11-23 returning before its predicate was true. A real function, never
 * a stringified one: page.evaluate("() => …") evaluates the string as an
 * expression and never calls it. */
const waitUntil = async (fn, arg, what, ms = 5000) => {
  const t0 = Date.now();
  for (;;) {
    if (await page.evaluate(fn, arg)) return;
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for: ${what}`);
    await new Promise(r => setTimeout(r, 25));
  }
};
await waitUntil(() => true, null, "a predicate that is already true", 500);
let helperOk = false;
try { await waitUntil(() => false, null, "never", 150); } catch { helperOk = true; }
if (!helperOk) {
  console.log("\n  FATAL: waitUntil() resolved for an always-false predicate.");
  await browser.close(); process.exit(2);
}

const render = async (search) => {
  await page.evaluate(([f, s]) => window.__RENDER__(f, s), [FIXTURE, search]);
  /* FIXED 2026-11-30. This waited only for "Loading exams…" to be ABSENT -
     a predicate the PREVIOUS arm's DOM already satisfied. Between the
     evaluate above and React's first paint the body still holds the last
     arm's screen, so the wait returned before the new mount had done
     anything, and the assertions that followed read the old arm.

     It passed for a week because that gap was shorter than one 25 ms poll.
     The page-26 roster fetch widened it, and arm 2 began reading arm 1's
     screen: "an unknown exam falls back to the picker" failed because the
     picker had not been reached yet, not because it does not open. The
     symptom pointed at the new code; the fault was here.

     __RENDER__ clears __CALLS__ synchronously before it renders, and every
     mount fetches the exam list first, so this waits for THIS mount's own
     first call before looking at anything. */
  await waitUntil(() => (window.__CALLS__ ?? []).includes("list"),
                  null, "the new mount to fetch the exam list");
  await waitUntil(
    () => !document.body.innerText.includes("Loading exams…"),
    null, "the exam list to finish loading");
};

const text  = () => page.evaluate(() => document.body.innerText);
const calls = () => page.evaluate(() => window.__CALLS__ ?? []);
const pushed = () => page.evaluate(() => window.__PUSHED__ ?? []);
/* The real ExamPicker renders through the real Modal: a dialog holding the
 * three dropdowns #an-subject, #an-section's id (still `an-schedule`) and
 * #an-exam, plus Cancel and the confirm button. */
const pickerOpen = () => page.evaluate(() =>
  document.querySelector('#an-exam') !== null);

/** Choose an exam in the real dialog and press the confirm button.
 *
 *  The two filter boxes are cleared first, and that is not ceremony: the
 *  dialog opens NARROWED to the exam already on screen — `current` seeds
 *  `subject` and `schedule` — so the Exam Name box lists only exams sharing
 *  that subject AND that section. An exam from another section is genuinely
 *  not selectable until the teacher widens the filters, which is what these
 *  two lines do. The first version of this bench selected the exam directly
 *  and timed out against a <select> that had never held that option. */
const pickExam = async (id) => {
  await page.selectOption("#an-subject", "");
  await page.selectOption("#an-schedule", "");
  await page.selectOption("#an-exam", String(id));
  await page.click('button:has-text("Show")');
};

/** The Statistics table, EVERY CELL AS ITS LINES: g[row][col][0] is the
 *  first line. Lines, not one joined string, because requirement 9's Mode
 *  cell holds TWO facts since 24 November - the item most got wrong and the
 *  item most got right - and joining them produces a sentence with two item
 *  numbers running together. */
const statsTable = () => page.evaluate(() => {
  const t = document.querySelector('table[aria-label="Mean, median and mode"]');
  if (!t) return null;
  const lines = (c) => (c.innerText ?? c.textContent ?? "")
    .split("\n").map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const row = (tr, sel) => Array.from(tr.querySelectorAll(sel)).map(lines);
  return [
    ...Array.from(t.querySelectorAll("thead tr")).map(tr => row(tr, "th")),
    ...Array.from(t.querySelectorAll("tbody tr")).map(tr => row(tr, "td")),
  ];
});

/** The first line of a cell. */
const top1 = (cell) => (cell && cell.length ? cell[0] : null);

// =========================================================================
// ARM 1 — ?exam=4: req 7a, 7b, 8 and 9 all on one screen
// =========================================================================
await render("?exam=4");
await waitUntil(() => !!document.querySelector('table[aria-label="Mean, median and mode"]'),
                null, "the statistics table");

is("CONTROL: nothing threw while rendering", consoleErrors.length === 0,
   consoleErrors.join(" | "));

// ---- req 7a -------------------------------------------------------------
is("the picker does NOT open when the URL names an exam", !(await pickerOpen()),
   "the teacher was asked to choose the exam she had already chosen");
eq("and that exam was the one loaded", await calls(),
   ["list", "get:4", "papers:4", "analytics:4"]);
is("the exam is on screen", (await text()).includes("Final Exam 1"));

// ---- req 7b / 8 ---------------------------------------------------------
is("the details say Section", (await text()).includes("Section: BSCS 3A"),
   "the header does not read 'Section: BSCS 3A'");
is("the word Schedule is gone from the screen",
   !(await text()).includes("Schedule"),
   "'Schedule' is still rendered somewhere on this page");

// ---- req 9 --------------------------------------------------------------
const g = await statsTable();
is("CONTROL: the statistics table exists", g !== null, "no table was rendered");
eq("her two column headings, word for word", g[0].map(top1),
   ["Statistics (Measure)", "Value"]);
eq("her three rows, in her order", g.slice(1).map(r => top1(r[0])),
   ["Mean", "Median", "Mode"]);
// 65 65 63 58 44 39 21 -> sum 355, /7 = 50.714… -> 50.7; 4th of 7 sorted = 58.
eq("Mean and Median are the SCORE statistics", [top1(g[1][1]), top1(g[2][1])],
   ["50.7", "58"]);

/* MODE IS THE ITEM, not the most common score - requirement 9's own words,
 * confirmed with Grace on 24 November. The statistical mode of these seven
 * scores is 65, and if that string ever appears in this cell the screen has
 * quietly reverted. */
/* UPDATED 2026-11-30. This assertion held the PRE-28-NOVEMBER wording and
 * had been failing since that day for a reason that was not a regression:
 * Ms. Melanie asked for the blanks to be shown beside the wrong answers
 * ("there's a difference between missed and wrong"), so itemModeLines now
 * appends ", 0 to 2 left blank" when any of the tied items has a blank. The
 * fixture's items 3 and 4 differ in their blank counts, which is why it
 * reads as a range rather than a number - that is the behaviour
 * measure/2026-11-28_mode_wording.mjs was written for, and this bench's job
 * is only to prove the SCREEN shows what the lib returns. Left failing it
 * would have been one red line nobody reads, under which a real regression
 * could hide. */
eq("Mode names the items, as requirement 9 defines it", g[3][1], [
  "Most wrong: items 3, 4 — 6 of 7 wrong, 0 to 2 left blank",
  "Most right: item 2 — 7 of 7 right",
]);
is("and it is NOT the statistical mode of the scores",
   !g[3][1].join(" ").includes("65"),
   "the Mode cell is showing 65 — the most common score — which is what this " +
   "screen showed before her definition was read");

/* RENAMED 2026-11-24 after seeing the real exam. The old label read "the
 * most-missed items are the ones the majority table lists", which is only
 * true WHEN the most-missed count is more than half - and in this fixture it
 * is (6 of 7). On Mid Exam 1 the worst item is 2 of 6, so no item is
 * majority-wrong, the Mode row names six items and the table at the foot
 * correctly says none was missed by more than half. Those two are not in
 * conflict, but the old label claimed a relationship that does not always
 * hold, and a bench name is a claim like any other. */
is("when an item IS majority-wrong, the Mode row and the table agree on the count",
   (await text()).includes("6 of 7"),
   "the per-item table does not show the same 6-of-7 the Mode row claims");

is("the statistics come BEFORE the highest-score table",
   await page.evaluate(() => {
     const s = document.querySelector('section[aria-label="Statistics"]');
     const h = document.querySelector('section[aria-label="got the highest score"]');
     if (!s || !h) return false;
     return !!(s.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING);
   }),
   "the Statistics section is not above the highest-score section");

is("the unchecked paper is excluded from the statistics",
   (await text()).includes("Over the 7 checked papers"),
   "the footnote does not say 7 — the 8th, unchecked, paper is being averaged");
is("and the page still says so above the tables",
   (await text()).includes("1 of 8 papers is not included"));

/* ADDED 2026-11-24, from a screenshot of learnlens.tech. The clause that
 * explains the exclusion was UNCONDITIONAL and hardcoded the word "one", so
 * an exam with nothing under review printed a false statement — the live
 * page said "one still waiting for your decision ... is not averaged" over
 * six papers that had all been averaged (mean 54.5 = 327/6).
 *
 * This arm has excluded = 1, so the clause BELONGS here; the arm that proves
 * it disappears is exam 7, below, which has nothing excluded. Both halves
 * are needed: a check that only ever sees excluded > 0 cannot see the bug. */
is("the exclusion clause says how many, and agrees with the banner",
   (await text()).includes("1 more is still waiting for your decision"),
   "the caption does not name the excluded paper count");
is("and it no longer hardcodes the word \"one\"",
   !/\bone still waiting for your decision\b/.test(await text()),
   "the hardcoded clause survived — it is false whenever nothing is excluded");

// The categories must still agree with the statistics: 2 students on 65.
is("the highest-score block still reads from the same papers",
   (await text()).includes("the highest anyone scored is 65 / 65"));

// ---- the back button ----------------------------------------------------
is("back goes to the exam it came from", (await text()).includes("← Back to Exam"),
   "the back button still says Manage Exams after a deep link");
await page.click("text=← Back to Exam");
eq("and it points at that exam", await pushed(), ["/exams/4"]);

// =========================================================================
// ARM 2 — ?exam=999, an exam this teacher does not have
// =========================================================================
await render("?exam=999");
is("an unknown exam falls back to the picker", await pickerOpen(),
   "no picker, so the teacher is stuck on a screen with nothing on it");
eq("and nothing was fetched for it", await calls(), ["list"]);
is("the empty line says section, not schedule",
   (await text()).includes("Choose a subject, a section and an exam"));

// =========================================================================
// ARM 3 — no query at all: the sidebar route, unchanged
// =========================================================================
await render("");
is("arriving from the sidebar still opens the picker", await pickerOpen());
eq("and nothing was fetched", await calls(), ["list"]);
eq("the picker is still titled and confirmed as before",
   await page.evaluate(() => [
     document.querySelector(".modal-title")?.textContent,
     Array.from(document.querySelectorAll("button")).map(b => b.textContent.trim())
          .find(t => t === "Show") ?? null,
   ]),
   ["Data Analytics", "Show"]);

// ---- req 7b: the picker's own middle box --------------------------------
eq("the middle dropdown is labelled Section",
   (await page.textContent('label[for="an-schedule"]'))?.trim(), "Section");
eq("and its empty option reads Select Section",
   await page.evaluate(() => document.querySelector("#an-schedule option")?.textContent),
   "Select Section");
is("the word Schedule is gone from the dialog too",
   !(await text()).includes("Schedule"),
   "'Schedule' is still rendered somewhere in the picker");
is("CONTROL: the dialog really has three boxes, so the label above is one of them",
   (await page.evaluate(() =>
      ["#an-subject", "#an-schedule", "#an-exam"]
        .filter(s => document.querySelector(s) !== null).length)) === 3,
   "the real ExamPicker did not render its three dropdowns");
// The FIELD must not have been renamed with the label: the box is filled
// from e.schedule, and renaming that empties it on every exam.
eq("the Section dropdown is still filled from the schedule field",
   await page.evaluate(() =>
     Array.from(document.querySelectorAll("#an-schedule option")).map(o => o.textContent)),
   ["Select Section", "BSCS 1B", "BSCS 3A"]);

// =========================================================================
// ARM 4 — deep link, then change exam: CEIL, and the back button reverts
// =========================================================================
await render("?exam=4");
await waitUntil(() => !!document.querySelector('table[aria-label="Mean, median and mode"]'),
                null, "the statistics table");
// The picker is closed after a deep link, so open it the way a teacher does.
is("CONTROL: the deep link really did close the picker", !(await pickerOpen()));
await page.click('button:has-text("Change exam")');
await waitUntil(() => document.querySelector("#an-exam") !== null,
                null, "the picker to open");

// Reopening starts on the exam already shown, narrowed to its subject and
// section — so the other section's exam is not offered until the filters are
// widened. Pinned because it is why pickExam() clears them.
eq("the picker reopens on the exam already being shown",
   await page.evaluate(() => [
     document.querySelector("#an-subject").value,
     document.querySelector("#an-schedule").value,
     document.querySelector("#an-exam").value,
   ]),
   ["Comp Fund", "BSCS 3A", "4"]);
eq("and the Exam Name box is narrowed to that section",
   await page.evaluate(() =>
     Array.from(document.querySelectorAll("#an-exam option")).map(o => o.textContent)),
   ["Select an exam…", "Final Exam 1"]);

await pickExam(7);
await waitUntil(() => document.body.innerText.includes("Recitation 1"),
                null, "the second exam to load");

// 60% of 17 points is 10.2. CEIL makes the mark 11; round would make it 10,
// and Student Record would then disagree with this screen about the same
// student. lib/passing.ts is the one function both call.
is("the passing mark is ceiled: 60% of 17 is 11",
   (await text()).includes("= 11 / 17"),
   `the mark line reads ${JSON.stringify(
      (await text()).split("\n").find(l => l.includes("/ 17")) ?? "(not found)")}`);

const g7 = await statsTable();
// One checked paper scoring 11. Mean and Median are that student's score;
// Mode is a DASH, because exam 7 has no per-item results to name an item
// from - and a dash is the honest answer rather than an invented item.
eq("a class of one: mean and median are that student's score",
   [top1(g7[1][1]), top1(g7[2][1])], ["11", "11"]);
eq("and Mode is a dash, because there are no per-item results",
   g7[3][1], ["—"]);

/* THE PRODUCTION CASE. Exam 7 has one paper and it is checked, so nothing is
 * excluded — which is what learnlens.tech was showing when it claimed one
 * paper had been held back. */
{
  const txt = await text();
  is("nothing excluded: the caption does not invent a paper under review",
     !txt.includes("waiting for your decision"),
     "the caption claims a paper was held back on an exam where none was");
  is("nothing excluded: and no exclusion banner is drawn",
     !txt.includes("not included below"),
     "the banner appeared with excluded = 0");
  is("one paper reads \"paper\", not \"paper(s)\"",
     txt.includes("Over the 1 checked paper,") && !txt.includes("paper(s)"),
     `the caption reads ${JSON.stringify(
        txt.split("\n").find(l => l.includes("checked paper")) ?? "(not found)")}`);
}

is("back reverts to Manage Exams once the exam has been changed",
   (await text()).includes("← Back to Manage Exams"),
   "back still offers to return to the exam the teacher has navigated away from");

is("CONTROL: still nothing thrown after four arms", consoleErrors.length === 0,
   consoleErrors.join(" | "));

await browser.close();

console.log();
console.log(`  ${passed} passed, ${failed.length} failed`);
if (failed.length) { console.log(); for (const f of failed) console.log(`  FAIL  ${f}`); process.exit(1); }
console.log("  the real Data Analytics page rendered in Chromium; the deep link really followed.");
process.exit(0);
