#!/usr/bin/env node
/**
 * measure/2026-12-07_position_dropdown.mjs                      2026-12-07
 * ========================================================================
 *
 * Ms. Melanie, Recommendations page 25 requirement 2 - the Position box
 * becomes a dropdown over the list an administrator maintains.
 *
 *     node measure/2026-12-07_position_dropdown.mjs
 *
 * THE REAL HOOK, NOT A SHIM OF IT. Only the HTTP layer under
 * hooks/useReferenceLists.ts is a fixture, so what is measured is the whole
 * chain: the endpoint's shape, the hook's parallel fetch, its options
 * mapping, its rule about a saved position that is no longer offered, and
 * the <select> the Setup screen builds from all of it.
 *
 * That distinction is the point. Until today this harness shimmed the hook
 * itself, and this tree also carried a stubs.d.ts declaring the hook's
 * shape for tsc - two stand-ins for the thing under test, each of which
 * proves only that the stand-in works. The stub was removed on 7 December
 * after it reported `positionOptionsFor does not exist` on a hook that had
 * just grown it.
 *
 * Needs esbuild and Playwright; exits 2 - never 0 - without them.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
for (const f of ["frontend/src/hooks/useReferenceLists.ts",
                 "frontend/src/app/(auth)/setup/page.tsx",
                 "bench_setup/build.mjs"]) {
  if (!existsSync(join(ROOT, f))) {
    console.error(`CANNOT RUN: ${f} is not in this tree.`);
    process.exit(2);
  }
}
const req = createRequire(import.meta.url);
const unwrap = (m) => m?.chromium ?? m?.default?.chromium;
let chromium;
try {
  chromium = unwrap(await import(pathToFileURL(req.resolve("playwright")).href));
  if (!chromium) throw new Error("no chromium");
} catch {
  console.error("CANNOT RUN: Playwright is not installed.");
  process.exit(2);
}
let build;
try { ({ build } = await import("../bench_setup/build.mjs")); }
catch (e) {
  console.error(`CANNOT RUN: the bundler would not load (${e.message}).`);
  process.exit(2);
}
const out = join(ROOT, "bench_setup/build");
await build(out);

let passed = 0;
const failed = [];
let report = () => {};
const is = (l, c, d = "") => c ? passed++ : failed.push(d ? `${l}: ${d}` : l);
const eq = (l, g, w) => {
  const a = JSON.stringify(g), b = JSON.stringify(w);
  if (a === b) passed++; else failed.push(`${l}\n      got  ${a}\n      want ${b}`);
};

const POS = (id, name, description, sort_order) =>
  ({ position_id: id, name, description, sort_order, active: true, in_use: null });
const COLLEGE = {
  college_id: 1, code: "CAST", name: "CAST", badge_bg: "#eee",
  badge_color: "#333", sort_order: 1, active: true, in_use: null,
  courses: [], year_levels: [],
};
/* Name and description DIFFER here, deliberately. Her table seeds them the
   same, so a screen that showed the wrong column would look right on real
   data and wrong only later. */
const POSITIONS = [
  POS(1, "Instructor", "Instructor", 1),
  POS(2, "Professor", "Professor, full-time", 2),
  POS(3, "Dean", "Dean", 3),
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
const errs = [];
page.on("pageerror", e => errs.push(String(e)));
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
  console.log("  the real hook ran under the real Setup screen; only the "
              + "HTTP under it was a fixture.");
  process.exit(0);
};

let arm = 0;
const render = async (ref, saved = "") => {
  arm += 1;
  await page.evaluate(([r, s]) => window.__RENDER__({ profile: {} }, r, s),
                      [ref, saved]);
  try {
    await page.waitForSelector(`[data-arm="${arm}"]`,
                               { state: "attached", timeout: 3000 });
  } catch {
    failed.push(`arm ${arm} never rendered`);
    await report();
  }
};
const probe = () => page.evaluate(() =>
  JSON.parse(document.querySelector("[data-probe]").getAttribute("data-probe")));
const settled = async () => {
  await page.waitForFunction(
    () => { const e = document.querySelector("[data-probe]");
            return e && JSON.parse(e.getAttribute("data-probe")).loading === false; },
    null, { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(60);
};
/** The Position <select> as { value, label } pairs, plus its state. */
const select = () => page.evaluate(() => {
  const s = document.querySelector('select[aria-label="Position or title"]');
  if (!s) return null;
  return {
    disabled: s.disabled,
    value: s.value,
    options: [...s.options].map(o => ({ value: o.value, label: o.textContent.trim(),
                                        disabled: o.disabled })),
  };
});

/* ========================================== ARM A - the administrator's list */
await render({ colleges: [COLLEGE], positions: POSITIONS });
await settled();
const a = await probe();

eq("the hook exposes the list", a.positions,
   [{ value: "Instructor", label: "Instructor" },
    { value: "Professor",  label: "Professor, full-time" },
    { value: "Dean",       label: "Dean" }]);
is("the VALUE is the position - what the profile stores",
   a.positions[1].value === "Professor");
is("and the LABEL is the description - what she asked to be shown",
   a.positions[1].label === "Professor, full-time");

const sa = await select();
is("the Setup screen renders a dropdown, not a text box", sa !== null,
   "no <select> with that accessible name - is it still an <input>?");
eq("with her three, after the prompt", sa.options.slice(1).map(o => o.label),
   ["Instructor", "Professor, full-time", "Dean"]);
eq("the prompt is not selectable", sa.options[0],
   { value: "", label: "Select your position", disabled: true });
eq("and nothing is chosen until she chooses", sa.value, "");
is("the dropdown is usable", !sa.disabled);

/* ======================== ARM B - a saved position that is NOT on the list */
await render({ colleges: [COLLEGE], positions: POSITIONS }, "Instructor II");
await settled();
const b = await probe();
eq("a saved position that is not offered is ADDED", b.forSaved.length, 4);
eq("at the end, and marked as hers", b.forSaved[3],
   { value: "Instructor II", label: "Instructor II (your current position)" });
eq("the administrator's list itself is unchanged", b.positions.length, 3);
/* THE WHOLE REASON THIS RULE EXISTS: without the extra entry, a select
   whose value matches no option falls back to the first one, and pressing
   Save would replace her title with "Instructor" as a side effect of
   opening the form. */
is("so her own title is still selectable",
   b.forSaved.some(o => o.value === "Instructor II"));

await render({ colleges: [COLLEGE], positions: POSITIONS }, "Professor");
await settled();
const c = await probe();
eq("a saved position that IS offered is not duplicated", c.forSaved.length, 3);

await render({ colleges: [COLLEGE], positions: POSITIONS }, "   ");
await settled();
eq("whitespace is not a saved position", (await probe()).forSaved.length, 3);

/* ============================== ARM C - the backend has not been rebuilt */
await render({ colleges: [COLLEGE], positions: POSITIONS, positionsFail: true },
             "Instructor II");
await settled();
const d = await probe();
eq("a 404 on /reference/positions leaves the list empty", d.positions, []);
/* AND TAKES NOTHING WITH IT. This is the deployment-order guard: inside a
   bare Promise.all that one rejection would blank the COLLEGE dropdown on
   every teacher's screen for the length of a deploy. */
eq("but the colleges still arrive", d.colleges, [{ value: "CAST", label: "CAST" }]);
eq("and no error is shown for it", d.error, null);
eq("while the teacher's own title is still offered", d.forSaved,
   [{ value: "Instructor II", label: "Instructor II (your current position)" }]);

/* ======================================= ARM D - /reference/lists is down */
await render({ listsFail: true });
await settled();
const e = await probe();
is("a failure of the lists themselves IS reported", !!e.error,
   "the college dropdown would be empty with nothing said");

/* ================================== ARM E - still loading, still honest */
await render({ colleges: [COLLEGE], positions: POSITIONS, delayMs: 600 });
const loading = await select();
is("the dropdown is disabled while the lists are arriving", loading.disabled,
   "an empty <select> that looks ready is worse than one that says it is "
   + "still loading");
eq("and says so", loading.options[0].label, "Loading positions…");
await settled();
is("and becomes usable once they have", !(await select()).disabled);

is("CONTROL: nothing threw in any arm", errs.length === 0, errs.join(" | "));
await report();
