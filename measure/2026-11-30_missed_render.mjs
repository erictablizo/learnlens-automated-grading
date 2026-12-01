#!/usr/bin/env node
/**
 * measure/2026-11-30_missed_render.mjs
 * ====================================
 *
 * Ms. Melanie, Recommendations page 26 requirement 1, ON THE REAL SCREEN.
 *
 *     node measure/2026-11-30_missed_render.mjs
 *
 * measure/2026-11-30_missed_exam.mjs already proves lib/missedExam.ts
 * computes the right set, and measure/2026-11-30_missed_mutations.py proves
 * that bench can fail. What neither can prove is that THE PAGE wires it up:
 * the right array of papers, the right class list, the right place on the
 * screen. That is the half that has gone wrong on this project before - the
 * helper was correct and the screen did not call it (the total_points route
 * bug on 24 November, found on learnlens.tech and not by any bench).
 *
 * So this renders frontend/src/app/(dashboard)/analytics/page.tsx in
 * Chromium, with her own numbers: 30 students on the list for English 101 /
 * BSCS1B, 28 papers uploaded, and the section must read "2 students who
 * missed the exam" and name the two.
 *
 * THE SHIMS, each in its own file so none is mistaken for the thing under
 * test: next/navigation, lib/auth, Button, and the four services. The page,
 * lib/missedExam.ts, lib/textField.ts, lib/scoreStats.ts, lib/passing.ts,
 * lib/itemExtremes.ts, lib/majorityWrong.ts and the real ExamPicker are the
 * tree's own files.
 *
 * THIS BENCH NEEDS esbuild AND Playwright, so it runs where those are
 * installed. It exits 2 - never 0 - when they are not.
 *
 * EXIT CODES
 *   0  every case passed
 *   1  a case failed
 *   2  could not run
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

const NEEDED = [
  "frontend/src/app/(dashboard)/analytics/page.tsx",
  "frontend/src/lib/missedExam.ts",
  "bench18d/build.mjs",
  "bench18d/shim/classLists.ts",
];
for (const f of NEEDED) {
  if (!existsSync(join(ROOT, f))) {
    console.error(`CANNOT RUN: ${f} is not in this tree.\n` +
      "            Apply apply_2026-11-30_page26_missed.py first, and run " +
      "this from the folder that holds package.json.");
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
      "CANNOT RUN: Playwright is not installed, so this bench cannot render.\n" +
      "            npm i -D playwright && npx playwright install chromium");
    process.exit(2);
  }
}

let build;
try {
  ({ build } = await import("../bench18d/build.mjs"));
} catch (e) {
  console.error(`CANNOT RUN: the bundler would not load (${e.message}).\n` +
    "            npm i -D esbuild");
  process.exit(2);
}

const out = join(ROOT, "bench18d/build");
await build(out);

let passed = 0;
const failed = [];
/* Declared here and assigned once the browser exists. A timeout waiting for
   the section is a FAILURE OF THE PAGE, not a crash of the bench, and it has
   to be reported as one sentence rather than as a stack trace - the whole
   point of the bail() pattern this project settled on: a guard that holds the
   fixture together needs a named abort. */
let report = () => {};
const is = (label, cond, detail = "") =>
  cond ? passed++ : failed.push(detail ? `${label}: ${detail}` : label);
const eq = (label, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) passed++;
  else failed.push(`${label}\n      got  ${a}\n      want ${b}`);
};

/* ===========================================================================
 * THE FIXTURE - her page-26 example, at full size.
 *
 *   30 students on the list for English 101 / BSCS1B
 *   28 papers uploaded for Midterm 3
 *   -> 2 students missed the exam
 *
 * 30 and not 3, because 30 - 28 = 2 is the arithmetic she wrote down and
 * this is the case that has to produce it.
 *
 * TWO OF THE 28 CARRY NO student_id. Those are papers typed in by name, and
 * they are in here deliberately: on an id-only match their students would
 * appear in the "missed the exam" list with their graded papers on the same
 * screen. Students 11 and 12 are the two.
 * ======================================================================== */
const pad = (n) => String(n).padStart(2, "0");
const student = (i) => ({
  student_id: i,
  student_number: `2021-${String(100 + i).padStart(5, "0")}`,
  last_name: `Surname${pad(i)}`,
  first_name: `Given${pad(i)}`,
  middle_name: null,
  section: "BSCS1B",
  created_at: "2026-11-01T00:00:00",
});
const ROSTER30 = Array.from({ length: 30 }, (_, k) => student(k + 1));

const paperFor = (i, { withId = true, score = 20, checked = true } = {}) => ({
  paper_id: 1000 + i,
  student_id: withId ? i : null,
  student_name: `Surname${pad(i)}, Given${pad(i)}`,
  last_name: `Surname${pad(i)}`,
  first_name: `Given${pad(i)}`,
  total_score: score,
  checked,
});

/* Students 1..28 sat it; 29 and 30 did not. 11 and 12 have no student_id,
 * and 28's paper is uploaded but NOT CHECKED - she still sat the exam, and
 * counting only the checked papers would call her absent. */
const PAPERS28 = Array.from({ length: 28 }, (_, k) => {
  const i = k + 1;
  return paperFor(i, {
    withId: i !== 11 && i !== 12,
    checked: i !== 28,
    score: i === 28 ? 12 : 20,
  });
});

const keys = (n, pts) => Array.from({ length: n }, (_, i) =>
  ({ answer_key_id: i + 1, question_number: i + 1, correct_answer: "A", points: pts }));

const EXAM = { exam_id: 3, exam_name: "Midterm 3", subject: "English 101",
               schedule: "BSCS1B", answer_keys: keys(30, 1) };
/* Same exam name, a section with no list - arm C. */
const EXAM_OTHER = { exam_id: 5, exam_name: "Midterm 3 (1A)", subject: "English 101",
                     schedule: "BSCS1A", answer_keys: keys(30, 1) };

const ANALYTICS = { exam_id: 3, papers_total: 28, papers_checked: 27, items: [
  { question_number: 1, correct_answer: "A", wrong: 2, answered: 27, correct: 25, blank: 0, review: 0, key_mismatch: false },
] };

const FIXTURE = {
  exams:  [EXAM, EXAM_OTHER],
  detail: { 3: EXAM, 5: EXAM_OTHER },
  papers: { 3: PAPERS28, 5: PAPERS28 },
  items:  { 3: ANALYTICS, 5: { ...ANALYTICS, exam_id: 5 } },
};

const LISTS = [
  { class_list_id: 7, subject: "English 101", schedule: "BSCS1B", student_count: 30 },
  { class_list_id: 8, subject: "Math 1",      schedule: "BSCS1A", student_count: 12 },
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
const pageErrors = [];
page.on("pageerror", e => pageErrors.push(String(e)));
await page.goto(pathToFileURL(join(out, "index.html")).href);

report = async () => {
  await browser.close();
  console.log();
  console.log(`  ${passed} passed, ${failed.length} failed`);
  if (failed.length) {
    console.log();
    for (const f of failed) console.log(`  FAIL  ${f}`);
    process.exit(1);
  }
  console.log("  the real Data Analytics page rendered in Chromium; "
              + "her 30 - 28 = 2 came off the screen.");
  process.exit(0);
};

const waitUntil = async (fn, arg, what, ms = 5000) => {
  const t0 = Date.now();
  for (;;) {
    if (await page.evaluate(fn, arg)) return;
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for: ${what}`);
    await new Promise(r => setTimeout(r, 25));
  }
};
let helperOk = false;
try { await waitUntil(() => false, null, "never", 150); } catch { helperOk = true; }
if (!helperOk) {
  console.log("CANNOT RUN: waitUntil() resolved for an always-false predicate.");
  await browser.close(); process.exit(2);
}

/* `classFixture` is set BEFORE the render, because the page asks for the
 * lists as soon as it has an exam. The wait is for THIS mount's own first
 * call - see the same fix in measure/2026-11-23_analytics_page.mjs, where a
 * wait on the absence of a loading line was satisfied by the previous arm's
 * DOM. */
/**
 * Render one arm and WAIT FOR THAT ARM, which is harder than it looks and was
 * wrong twice before this version.
 *
 *   `expect`   text that must appear on the screen, chosen so it is NOT on
 *              the PREVIOUS arm's screen. This is the whole trick. Waiting
 *              for "the section has settled" cannot work, because the
 *              section's initial state and its no-matching-list state are
 *              THE SAME state - so a predicate looking for "No list of
 *              students matches" is satisfied the instant the component
 *              mounts, before the roster has been fetched at all. That read
 *              arm B's screen one moment too early and reported a count that
 *              had fallen to zero, which looks exactly like the count
 *              subtraction this whole module exists to avoid. Two of the
 *              three runs failed; one passed. A flaky bench is worse than no
 *              bench, because it teaches you to re-run it.
 *
 *   `calls`    how many class-list requests this arm should make (1 when no
 *              list matches, 2 when a roster is fetched). Waiting for the
 *              count first means `expect` is only consulted after this arm's
 *              own requests are in.
 */
const render = async (search, classFixture, {
  expect, calls = 2, fixture = FIXTURE,
} = {}) => {
  await page.evaluate((cf) => {
    window.__CLASS_FIXTURE__ = cf;
    window.__CLASS_CALLS__ = [];
  }, classFixture);
  await page.evaluate(([f, s]) => window.__RENDER__(f, s), [fixture, search]);
  await waitUntil(() => (window.__CALLS__ ?? []).includes("list"),
                  null, "the new mount to fetch the exam list");
  await waitUntil(() => !document.body.innerText.includes("Loading exams…"),
                  null, "the exam list to finish loading");
  await waitUntil((n) => (window.__CLASS_CALLS__ ?? []).length >= n,
                  calls, `${calls} class-list request(s)`);
  if (!expect) return;
  try {
    await waitUntil((t) => document.body.innerText.includes(t),
                    expect, `the screen to say "${expect}"`);
  } catch {
    failed.push(`THE SECTION DID NOT REACH ITS STATE. Waited for "${expect}" `
      + "and it never appeared. If NONE of the four states ever shows, the "
      + "section is not being rendered at all - check that <MissedBlock /> "
      + "is still in the returned JSX after the four CategoryBlocks.");
    await report();
  }
};

const text       = () => page.evaluate(() => document.body.innerText);
const classCalls = () => page.evaluate(() => window.__CLASS_CALLS__ ?? []);

/** The missed-exam table as rows of cells, or null when it is not rendered. */
const missedTable = () => page.evaluate(() => {
  const t = [...document.querySelectorAll("table")]
    .find(x => (x.getAttribute("aria-label") || "").includes("missed the exam"));
  if (!t) return null;
  return [...t.querySelectorAll("tr")].map(tr =>
    [...tr.querySelectorAll("th,td")].map(c => c.textContent.trim()));
});

/* =========================================================================
 * ARM A - her example. 30 on the list, 28 uploaded.
 * ====================================================================== */
await render("?exam=3", { lists: LISTS, rosters: { 7: ROSTER30 } },
             { expect: "students who missed the exam" });
const a = await text();

is("her sentence is on the screen", a.includes("2"), "the count is missing");
is("the label reads as she wrote it",
   /\b2\b[\s\S]{0,40}students who missed the exam/.test(a),
   "no \"2 ... students who missed the exam\" anywhere on the page");
is("and it is not singular at two", !a.includes("2 student who missed"));

const rows = await missedTable();
is("the table is rendered", rows !== null, "no table with that accessible name");
if (rows) {
  eq("her four headings, in her order", rows[0],
     ["#", "Last Name", "First Name", "Score"]);
  eq("two rows, the two with no paper", rows.slice(1).map(r => r.slice(0, 3)),
     [["1", "Surname29", "Given29"], ["2", "Surname30", "Given30"]]);
  /* "for the score (just leave it blank)" - and blank means EMPTY, not "0"
     and not "-": a 0 here is indistinguishable from the zeros in the
     "scored zero" table directly above, and these students did not score
     zero, they did not sit the exam. */
  eq("the Score cells are blank", rows.slice(1).map(r => r[3]), ["", ""]);
}

/* The two id-less papers are the reason this bench exists at full size.
   SCOPED TO THE TABLE, not to the page. Every one of these surnames also
   appears in the "passed" table above, so a whole-page search for them
   proves nothing: the first version of this assertion did exactly that and
   failed on a page that was right. */
const absent = new Set((rows ?? []).slice(1).map(r => r[1]));
is("a paper typed in by name still counts as present",
   !absent.has("Surname11") && !absent.has("Surname12"),
   "a student whose paper carries no student_id is listed as having missed it");

/* The uploaded-but-unchecked paper, student 28. */
is("an uploaded paper that is not graded yet still counts as present",
   !absent.has("Surname28"),
   "student 28's paper is uploaded but not checked, and she is listed as absent");

/* "Insert it after '0 scored zero' portion." */
const iZero   = a.indexOf("scored zero");
const iMissed = a.indexOf("students who missed the exam");
const iItems  = a.indexOf("Items incorrectly answered");
is("it sits AFTER the scored-zero block", iZero > -1 && iMissed > iZero,
   `scored zero at ${iZero}, missed at ${iMissed}`);
is("and BEFORE the per-item table", iItems > -1 && iMissed < iItems,
   `missed at ${iMissed}, items at ${iItems}`);

/* The roster is fetched UNFILTERED. The service takes a search term and the
   roster screen passes its search box through it; a filtered roster here
   would drop students into "missed the exam" for no reason but a word typed
   on another page. */
eq("the right list, with no search term", await classCalls(),
   ["list", "get:7:noquery"]);

is("the note names the list it compared against",
   a.includes("30 on the list for English 101 / BSCS1B"),
   "the note does not say which list the 30 came from");
is("and there is no outsider note when there is no outsider",
   !a.includes("belongs to nobody"),
   "an outsider note appeared with no outsider in the fixture");

/* ---------------------------------------------------------------- page 28
   Ms. Melanie, Recommendations page 28 requirement 1. The same two numbers
   as the section below, moved into the header and given labels that say
   which is which. Read off the HEADER here rather than off the section, so
   a screen that computes them correctly and prints them in the wrong place
   still fails. */
const lines = a.split("\n").map(l => l.trim());
is("page 28: the roster total is in the header",
   a.includes("Total Number of Students: 30"),
   "no \"Total Number of Students: 30\" in the page text");
is("page 28: and the papers count, relabelled",
   a.includes("Total Students who took the Exam: 28"),
   "no \"Total Students who took the Exam: 28\" in the page text");
is("page 28: the old bare \"Students:\" figure is gone",
   !lines.includes("Students: 28"),
   "the header still carries the old label, so the figure was copied rather "
   + "than moved and the screen now says 28 twice under two names");
/* The two numbers must not be the same number. If the header showed the
   papers count twice - the easiest way to get this wrong - both assertions
   above would still pass on an exam where 30 and 28 happened to be equal,
   which is why the fixture deliberately makes them differ. */
is("page 28: they are two different numbers",
   a.includes("Total Number of Students: 30")
   && a.includes("Total Students who took the Exam: 28")
   && !a.includes("Total Number of Students: 28"),
   "the roster total reads 28 - the papers count printed twice under two "
   + "labels, which is the easiest way to get this wrong and the reason the "
   + "fixture makes the two numbers differ");

is("CONTROL: nothing threw while rendering arm A",
   pageErrors.length === 0, pageErrors.join(" | "));

/* =========================================================================
 * ARM B - a paper graded for somebody who is not on the list.
 *
 * THE CASE HER ARITHMETIC GETS WRONG. 30 on the list, 30 papers uploaded,
 * so 30 - 30 = 0 - and yet THREE students on the list have no paper,
 * because three of the uploads belong to transferees. The number and the
 * names must agree with each other, and the note must explain the gap.
 * ====================================================================== */
const OUTSIDERS = [91, 92, 93].map(i => ({
  paper_id: 2000 + i, student_id: null,
  student_name: `Transferee${i}, Tess`,
  last_name: `Transferee${i}`, first_name: "Tess",
  total_score: 15, checked: true,
}));
const FIX_B = { ...FIXTURE, papers: { ...FIXTURE.papers, 3: [...PAPERS28, ...OUTSIDERS] } };
/* `expect` is the outsider note, which arm A's screen does NOT carry - so
   this cannot pass on the previous arm's DOM. */
await render("?exam=3", { lists: LISTS, rosters: { 7: ROSTER30 } },
             { expect: "papers belong to", fixture: FIX_B });
const b = await text();

is("equal counts, and still two absent",
   /\b2\b[\s\S]{0,40}students who missed the exam/.test(b),
   "the count fell to 0 - this is the count subtraction, not the set difference");
const rowsB = await missedTable();
eq("the names are the two who are really absent",
   (rowsB ?? []).slice(1).map(r => r[1]), ["Surname29", "Surname30"]);
is("and the three outsiders are reported as such",
   b.includes("3 uploaded papers belong to") && b.includes("nobody on it"),
   "no note explaining why 30 uploads left 2 students absent");
is("CONTROL: nothing threw while rendering arm B",
   pageErrors.length === 0, pageErrors.join(" | "));

/* =========================================================================
 * ARM C - an exam whose Subject / Section matches NO list.
 *
 * THE STATE THAT IS NOT A NUMBER. Zero absentees would be a false statement
 * about a real class, and it is the kind a panel reads off a screen.
 * ====================================================================== */
/* One class-list request only: no list matches, so no roster is fetched. */
await render("?exam=5", { lists: LISTS, rosters: { 7: ROSTER30 } },
             { expect: "No list of students matches", calls: 1 });
const c = await text();
is("it does NOT claim nobody missed it",
   !/\b0\b[\s\S]{0,40}students who missed the exam/.test(c),
   "the screen says 0 students missed the exam for a section with no list");
is("it says no list matches", c.includes("No list of students matches"));
is("and it names both labels it looked for",
   c.includes("English 101") && c.includes("BSCS1A"),
   "the teacher cannot see which of the two is spelled differently");
is("it points at the screen that fixes it", c.includes("List of Students"));
eq("and it did not fetch a roster", await classCalls(), ["list"]);
/* page 28, the state that is not a number - in the header this time. */
is("page 28: an unknown class size is a dash",
   c.includes("Total Number of Students: —"),
   "the header does not show a dash for a class whose list cannot be found");
is("page 28: and never a nought",
   !c.includes("Total Number of Students: 0"),
   "the header says a real class has no students in it");
is("page 28: the papers count is still shown",
   c.includes("Total Students who took the Exam: 28"),
   "a missing class list took the papers count with it");
is("CONTROL: nothing threw while rendering arm C",
   pageErrors.length === 0, pageErrors.join(" | "));

/* =========================================================================
 * ARM D - the class-list endpoint is down.
 * ====================================================================== */
await render("?exam=3", { listFails: true },
             { expect: "could not be read just now", calls: 1 });
const d = await text();
is("a failed lookup does not become a count",
   !/\b0\b[\s\S]{0,40}students who missed the exam/.test(d),
   "an endpoint failure printed itself as zero absentees");
is("it says the lists could not be read",
   d.includes("could not be read just now"));
is("and it says the rest of the page is unaffected",
   d.includes("Everything above is unaffected"));
is("the four tables above are still there",
   d.includes("scored zero") && d.includes("passed"),
   "a class-list failure took the rest of the analytics with it");
is("page 28: a failed lookup is a dash in the header too",
   d.includes("Total Number of Students: —")
   && !d.includes("Total Number of Students: 0"),
   "an endpoint failure printed itself as a class of nought");
is("CONTROL: nothing threw while rendering arm D",
   pageErrors.length === 0, pageErrors.join(" | "));

/* =========================================================================
 * ARM E - the list exists and everybody sat the exam.
 * ====================================================================== */
await render("?exam=3", { lists: LISTS, rosters: { 7: ROSTER30.slice(0, 28) } },
             { expect: "Every student on this list has a paper" });
const e = await text();
is("zero is printed when zero is the answer",
   /\b0\b[\s\S]{0,40}students who missed the exam/.test(e),
   "a complete class does not read as 0");
is("and it says so in words too",
   e.includes("Every student on this list has a paper in this exam"));
is("page 28: the header agrees with it",
   e.includes("Total Number of Students: 28")
   && e.includes("Total Students who took the Exam: 28"),
   "28 on the list and 28 papers, and the header does not say so");
eq("with no table", await missedTable(), null);
is("CONTROL: nothing threw while rendering arm E",
   pageErrors.length === 0, pageErrors.join(" | "));

await report();
