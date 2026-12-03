#!/usr/bin/env node
/**
 * measure/2026-12-03_recheck_dialog.mjs                         2026-12-03
 * ========================================================================
 *
 * Grace, 3 December: "an option if it's only a selected paper or all paper".
 *
 *     node measure/2026-12-03_recheck_dialog.mjs
 *
 * measure/2026-12-03_recheck_plan.mjs already proves lib/recheckPlan.ts
 * counts the right papers, and the mutation script proves that bench can
 * fail. What neither can prove is that THE DIALOG asks the right question:
 * that both options are there, that the counts, the estimate and the
 * warning all follow the one being pointed at, that the ticked option is
 * refused when nothing is ticked, and that the button hands back the scope
 * the teacher actually chose.
 *
 * THE REAL COMPONENT IS RENDERED IN CHROMIUM. RecheckDialog imports nothing
 * but React and the lib, which is what makes that cheap - no exam page, no
 * usePapers, no six other modals. Nothing here is shimmed; there is nothing
 * to shim.
 *
 * Needs esbuild and Playwright, so it runs where those are installed, and
 * exits 2 - never 0 - where they are not.
 *
 * EXIT CODES
 *   0  every case passed     1  a case failed     2  could not run
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

for (const f of ["frontend/src/components/papers/RecheckDialog.tsx",
                 "frontend/src/lib/recheckPlan.ts",
                 "bench_recheck/build.mjs"]) {
  if (!existsSync(join(ROOT, f))) {
    console.error(`CANNOT RUN: ${f} is not in this tree.\n` +
      "            Apply apply_2026-12-03_recheck_choice.py first, and run " +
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
    console.error("CANNOT RUN: Playwright is not installed.\n" +
      "            npm i -D playwright && npx playwright install chromium");
    process.exit(2);
  }
}
let build;
try { ({ build } = await import("../bench_recheck/build.mjs")); }
catch (e) {
  console.error(`CANNOT RUN: the bundler would not load (${e.message}).\n` +
    "            npm i -D esbuild");
  process.exit(2);
}

const out = join(ROOT, "bench_recheck/build");
await build(out);

let passed = 0;
const failed = [];
/* Assigned once the browser exists. A click that finds nothing is a FAILURE
   OF THE DIALOG - the button it names is not there - and has to be reported
   as one sentence rather than as a Playwright timeout and a stack trace.
   Added 2026-12-03 after a negative control (an empty selection falling back
   to "selected") produced no verdict at all: the bench crashed looking for a
   button that the broken dialog never drew, and a crash proves nothing. */
let report = () => {};
const is = (label, cond, detail = "") =>
  cond ? passed++ : failed.push(detail ? `${label}: ${detail}` : label);
const eq = (label, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) passed++;
  else failed.push(`${label}\n      got  ${a}\n      want ${b}`);
};

/* Eight papers. Three carry hand-typed answers: 2, 4 and 6. The numbers are
   chosen so no two counts in the dialog are the same number - 8 papers, 3
   ticked, 2 of the ticked hand-corrected - because a bench where 3 means
   three different things cannot tell them apart. */
const P = (id, last, first, corrected = 0) =>
  ({ paper_id: id, last_name: last, first_name: first, hand_corrected: corrected });
const PAPERS = [
  P(1, "Abad", "Carlo"), P(2, "Aquino", "Patricia", 2),
  P(3, "Bautista", "Angela"), P(4, "Bautista", "Angelo", 1),
  P(5, "Cabrera", "Stephanie"), P(6, "Castillo", "Denise", 4),
  P(7, "Colonel", "Bianca"), P(8, "Del Rosario", "Michelle"),
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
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
  console.log("  the real RecheckDialog rendered in Chromium; the counts "
              + "followed the choice.");
  process.exit(0);
};

/** A click that must land. Anything else is a verdict, not an exception. */
const click = async (sel, what) => {
  try {
    await page.click(sel, { timeout: 2500 });
  } catch {
    failed.push(`${what}: could not click \`${sel}\` - the dialog does not `
      + `have that control, so everything after this point is untested`);
    await report();
  }
};

let arm = 0;
const render = async (papers, ids, pages = 2) => {
  arm += 1;
  await page.evaluate(([p, i, g]) => window.__RENDER__(p, i, g), [papers, ids, pages]);
  /* Waits for THIS arm's marker. Waiting for the dialog's heading looked
     right and was not: the heading is still on the screen from the arm
     before, so the wait returned before the new render had committed and
     the assertions read the previous arm. It showed up as a flake - 33, 30,
     32 passed on three consecutive runs of an unchanged dialog. */
  try {
    /* state: "attached", not the default "visible" - the marker is a
       `hidden` span and a visible-wait on it never resolves. */
    await page.waitForSelector(`[data-arm="${arm}"]`,
                               { state: "attached", timeout: 3000 });
  } catch {
    failed.push(`arm ${arm} never rendered - no [data-arm="${arm}"] marker `
      + "appeared, so the dialog did not mount at all");
    await report();
  }
};
const text = () => page.evaluate(() => document.body.innerText);
const radios = () => page.evaluate(() =>
  [...document.querySelectorAll('input[name="recheck-scope"]')]
    .map(r => ({ value: r.value, checked: r.checked, disabled: r.disabled })));
const confirmBtn = () => page.evaluate(() => {
  const b = [...document.querySelectorAll("button")]
    .find(x => /re-check|Nothing to re-check/i.test(x.textContent || ""));
  return b ? { label: b.textContent.trim(), disabled: b.disabled } : null;
});

/* ===================================================== ARM A - 3 ticked */
await render(PAPERS, [2, 4, 1]);
const a = await text();

eq("both options are offered", (await radios()).map(r => r.value),
   ["selected", "all"]);
eq("the ticked one is chosen by default",
   (await radios()).find(r => r.value === "selected")?.checked, true);
is("it says how many are ticked", a.includes("The 3 papers you ticked"),
   "no \"The 3 papers you ticked\" on the dialog");
is("and how many there are in all", a.includes("All 8 papers"));
eq("the button names the run", (await confirmBtn())?.label,
   "Yes, re-check 3 papers");

/* 3 papers, 2 pages, 40.1s a page = 240.6s = 4 minutes. */
is("the estimate is for the TICKED papers", a.includes("4 minutes"),
   "the estimate is not 4 minutes - it is being computed for the wrong set");

/* Two of the three ticked - 2 and 4 - carry hand-typed answers. */
is("the warning counts the ticked papers",
   a.includes("2 of these 3 papers have answers you corrected by hand"),
   "the warning does not say 2 of these 3");
is("and says what re-checking does to them",
   a.includes("Re-checking replaces them with what the scanner reads"));
is("and what to do about it", a.includes("Untick those papers"));
is("the cheaper path is offered",
   a.includes("edit that item instead"),
   "the dialog no longer points at editing the key item, which cascades "
   + "and KEEPS hand corrections");
is("no stale note when nothing is stale", !a.includes("no longer in this exam"));

/* ============================================ ARM A2 - switch to "all" */
await click('input[name="recheck-scope"][value="all"]', "switching to all");
const a2 = await text();
eq("the button follows the choice", (await confirmBtn())?.label,
   "Yes, re-check 8 papers");
is("so does the warning",
   a2.includes("3 of these 8 papers have answers you corrected by hand"),
   "the warning did not recount when the scope changed - a teacher would "
   + "read the cost of the option she did NOT pick");
/* 8 papers, 2 pages = 641.6s = 11 minutes. */
is("and so does the estimate", a2.includes("11 minutes"));

/* The button hands back the scope that is CHOSEN, not the default. */
await click('button:has-text("Yes, re-check 8 papers")', "confirming all");
eq("confirm reports the chosen scope",
   await page.evaluate(() => window.__CONFIRMED__), ["all"]);

/* ====================================== ARM B - nothing ticked at all */
await render(PAPERS, []);
const b = await text();
const rb = await radios();
eq("the ticked option is refused when nothing is ticked",
   rb.find(r => r.value === "selected")?.disabled, true);
eq("and all is chosen instead", rb.find(r => r.value === "all")?.checked, true);
is("with a line saying what to do",
   b.includes("Tick the papers in the table first"));
eq("the button runs all of them", (await confirmBtn())?.label,
   "Yes, re-check 8 papers");
/* THE RULE THIS DIALOG EXISTS FOR: an empty selection must never quietly
   become every paper. It is offered, plainly labelled, and chosen. */
await click('button:has-text("Yes, re-check 8 papers")',
            "confirming with nothing ticked");
eq("and it says so - scope all, not selected",
   await page.evaluate(() => window.__CONFIRMED__), ["all"]);

/* ============================ ARM C - a tick whose paper is deleted */
await render(PAPERS, [2, 4, 999]);
const c = await text();
is("the stale tick is reported",
   c.includes("1 ticked paper is no longer in this exam"),
   "a ticked paper that has been deleted is not mentioned");
is("and it is not counted", c.includes("The 2 papers you ticked"),
   "the count still includes the deleted paper");
eq("nor by the button", (await confirmBtn())?.label, "Yes, re-check 2 papers");

/* ================================= ARM D - one ticked, singular wording */
await render(PAPERS, [2]);
const d = await text();
is("singular at one", d.includes("The 1 paper you ticked"));
is("the warning is singular too",
   d.includes("This paper has answers you corrected by hand"),
   "it says \"1 of these 1 papers\"");
eq("and so is the button", (await confirmBtn())?.label, "Yes, re-check 1 paper");

/* ===================================== ARM E - an exam with no papers */
await render([], []);
const e = await text();
eq("the button is disabled", (await confirmBtn())?.disabled, true);
eq("and says why", (await confirmBtn())?.label, "Nothing to re-check");
is("and the dialog says it in words",
   e.includes("there is nothing to re-check"));
await page.click('button:has-text("Nothing to re-check")', { force: true }).catch(() => {});
eq("a disabled button confirms nothing",
   await page.evaluate(() => window.__CONFIRMED__), []);

/* ======================================================= ARM F - cancel */
await render(PAPERS, [1]);
await click('button:has-text("Cancel")', "cancelling");
eq("cancel cancels", await page.evaluate(() => window.__CANCELLED__), 1);
eq("and confirms nothing",
   await page.evaluate(() => window.__CONFIRMED__), []);

is("CONTROL: nothing threw in any arm", pageErrors.length === 0,
   pageErrors.join(" | "));

await report();
