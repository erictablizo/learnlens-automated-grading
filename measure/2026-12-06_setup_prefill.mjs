#!/usr/bin/env node
/**
 * measure/2026-12-06_setup_prefill.mjs                          2026-12-06
 * ========================================================================
 *
 * Ms. Melanie, Recommendations page 25 requirement 1:
 *
 *   "Once the account created by the Admin ID, during first login of
 *    Teacher's ID. Automatic, the name of the teacher 'First Name' and
 *    'Last Name' will be automatically populated to these two fields."
 *
 *     node measure/2026-12-06_setup_prefill.mjs
 *
 * There is no arithmetic in this requirement and so no lib to measure: the
 * whole of it is what the screen does on mount. So the REAL /setup page is
 * rendered in Chromium and the two boxes are read.
 *
 * Her own sample is the first case - Gee / Tablizo, and the GT in the
 * avatar that follows from it, exactly as in her second screenshot.
 *
 * SHIMMED, each in its own file so none is mistaken for the thing under
 * test: next/navigation, lib/auth, useReferenceLists (the three dropdowns
 * are not what is being measured) and profileService, which is the
 * FIXTURE - it is what lets this bench make the request slow or make it
 * fail. The page itself, lib/personName.ts and lib/formNav.ts are the
 * tree's own files.
 *
 * Needs esbuild and Playwright; exits 2 - never 0 - without them.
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

for (const f of ["frontend/src/app/(auth)/setup/page.tsx", "bench_setup/build.mjs"]) {
  if (!existsSync(join(ROOT, f))) {
    console.error(`CANNOT RUN: ${f} is not in this tree.\n` +
      "            Run this from the folder that holds package.json.");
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
try { ({ build } = await import("../bench_setup/build.mjs")); }
catch (e) {
  console.error(`CANNOT RUN: the bundler would not load (${e.message}).\n` +
    "            npm i -D esbuild");
  process.exit(2);
}

const out = join(ROOT, "bench_setup/build");
await build(out);

let passed = 0;
const failed = [];
let report = () => {};
const is = (label, cond, detail = "") =>
  cond ? passed++ : failed.push(detail ? `${label}: ${detail}` : label);
const eq = (label, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) passed++;
  else failed.push(`${label}\n      got  ${a}\n      want ${b}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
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
  console.log("  the real /setup page rendered in Chromium; the name came "
              + "back filled in.");
  process.exit(0);
};

let arm = 0;
const render = async (fixture, refFixture) => {
  arm += 1;
  /* CHANGED 2026-12-07: __RENDER__ takes the reference-list fixture too,
     now that the harness runs the REAL useReferenceLists hook rather than
     a shim of it. Passing the college through keeps this bench's screen
     looking as it did. */
  await page.evaluate(([f, r]) => window.__RENDER__(f, r), [fixture, refFixture ?? {
    colleges: [{ college_id: 1, code: "CAST",
                 name: "College of Arts, Sciences and Technology (CAST)",
                 badge_bg: "#eef1f4", badge_color: "#334155", sort_order: 1,
                 active: true, in_use: null,
                 courses: [{ course_id: 1, college_id: 1,
                             name: "Bachelor of Science in Computer Science",
                             sort_order: 1, active: true, in_use: null }],
                 year_levels: [{ year_level_id: 1, college_id: 1, level: 3,
                                 label: "3rd Year", active: true, in_use: null }] }],
    positions: [{ position_id: 1, name: "Professor", description: "Professor",
                  sort_order: 1, active: true, in_use: null }],
  }]);
  try {
    await page.waitForSelector(`[data-arm="${arm}"]`,
                               { state: "attached", timeout: 3000 });
  } catch {
    failed.push(`arm ${arm} never rendered - the setup page did not mount`);
    await report();
  }
};

const first = () => page.inputValue('input[placeholder="First name"]');
const last  = () => page.inputValue('input[placeholder="Last name"]');
const text  = () => page.evaluate(() => document.body.innerText);
const initials = () => page.evaluate(() => {
  const el = [...document.querySelectorAll("span, div")]
    .find(e => e.children.length === 0 && /^[A-Z?]{1,2}$/.test((e.textContent || "").trim()));
  return el ? el.textContent.trim() : null;
});
const errorBanner = () => page.evaluate(() =>
  !!document.querySelector('[role="alert"]'));

/* Settled = the one request this page makes has been made and awaited. */
const settled = async () => {
  await page.waitForFunction(() => (window.__GETS__ ?? 0) > 0, null,
                             { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(120);
};

/* ============================================ ARM A - her own sample */
await render({ profile: { first_name: "Gee", last_name: "Tablizo" } });
await settled();

eq("the first name arrives filled in", await first(), "Gee");
eq("and the last name", await last(), "Tablizo");
eq("the avatar shows the initials that follow", await initials(), "GT");
is("the page asked for the profile exactly once",
   (await page.evaluate(() => window.__GETS__)) === 1,
   `it asked ${await page.evaluate(() => window.__GETS__)} times`);
is("no error banner on a good load", !(await errorBanner()));

/* The numbered list must not still tell her to type what is already there. */
const a = await text();
is("the instructions no longer say to type the name",
   !a.includes("Type your first and last name"),
   "instruction 2 still describes a screen that no longer exists");
is("and they say where it came from",
   a.includes("filled in from the account your administrator created"));

/* =================================== ARM B - an account with no name */
await render({ profile: { first_name: null, last_name: null } });
await settled();
eq("a profile with no name leaves the box empty", await first(), "");
eq("both boxes", await last(), "");
eq("and the avatar falls back to its placeholder", await initials(), "?");
is("still no error banner", !(await errorBanner()));

/* ======================================= ARM C - the request fails */
await render({ fails: true });
await settled();
eq("a failed load leaves the first box empty", await first(), "");
eq("and the second", await last(), "");
/* THE POINT OF THIS ARM. Empty boxes are what this screen has always
   shown; a red banner over a new teacher's first screen would report a
   problem she does not have, on a form that works perfectly. */
is("and it does NOT put an error on the screen", !(await errorBanner()),
   "a failed prefill is being reported as an error - the form works, the "
   + "boxes are simply empty, which is what they were before this change");
is("the form is still usable", (await text()).includes("Continue"));

/* ================= ARM D - she starts typing before the answer lands */
await render({ profile: { first_name: "Gee", last_name: "Tablizo" },
               delayMs: 400 });
await page.fill('input[placeholder="First name"]', "Grace");
await settled();
await page.waitForTimeout(400);
eq("typing beats a slow response", await first(), "Grace");
/* The box she did NOT touch still gets its value - the guard is per field,
   not a flag that switches the whole prefill off. */
eq("and the untouched box is still filled in", await last(), "Tablizo");

is("CONTROL: nothing threw in any arm", pageErrors.length === 0,
   pageErrors.join(" | "));

await report();
