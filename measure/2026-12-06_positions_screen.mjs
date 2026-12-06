#!/usr/bin/env node
/**
 * measure/2026-12-06_positions_screen.mjs                       2026-12-06
 * ========================================================================
 *
 * Ms. Melanie, page 25 requirement 3, ON THE REAL SCREEN.
 *
 *     node measure/2026-12-06_positions_screen.mjs
 *
 * measure/2026-12-06_positions.py proves the schemas accept the bodies and
 * the migration seeds the table. What it cannot prove is that the SCREEN
 * sends those bodies, draws her two columns, and hides Delete on a row a
 * profile is standing on.
 *
 * THE SHIMMED SERVICE RECORDS WHAT IT WAS GIVEN, which matters more here
 * than usual: the defect fixed alongside this change was the admin screen
 * sending a partial body and the server refusing it. A shim that only
 * returned rows would not have noticed, and did not, for three weeks.
 *
 * Needs esbuild and Playwright; exits 2 - never 0 - without them.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
for (const f of ["frontend/src/components/admin/ReferenceLists.tsx",
                 "bench_reflists/build.mjs"]) {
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
  console.error("CANNOT RUN: Playwright is not installed.\n" +
    "            npm i -D playwright && npx playwright install chromium");
  process.exit(2);
}
let build;
try { ({ build } = await import("../bench_reflists/build.mjs")); }
catch (e) {
  console.error(`CANNOT RUN: the bundler would not load (${e.message}).`);
  process.exit(2);
}
const out = join(ROOT, "bench_reflists/build");
await build(out);

let passed = 0;
const failed = [];
let report = () => {};
const is = (l, c, d = "") => c ? passed++ : failed.push(d ? `${l}: ${d}` : l);
const eq = (l, g, w) => {
  const a = JSON.stringify(g), b = JSON.stringify(w);
  if (a === b) passed++; else failed.push(`${l}\n      got  ${a}\n      want ${b}`);
};

const P = (id, name, description, in_use, active = true) =>
  ({ position_id: id, name, description, sort_order: id, active, in_use });

/* Instructor is free, Professor is held by two teachers - which is what
   decides whether Delete is offered at all. */
const POSITIONS = [
  P(1, "Instructor", "Instructor", 0),
  P(2, "Professor", "Professor", 2),
  P(3, "Dean", "Dean", 0, false),
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 1400 } });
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
  console.log("  the real ReferenceLists rendered in Chromium; the Position "
              + "table sent the bodies it should.");
  process.exit(0);
};

/** Click a button INSIDE the Positions section, by its exact label.
 *
 *  Not page.click('button:has-text("Add")'): `has-text` is a substring
 *  match and the college block's "Add college" button is on the same
 *  screen, disabled, and matched first - which timed out waiting for a
 *  button that is meant to be disabled. Exact text, scoped to the section.
 */
const clickIn = async (label, what) => {
  const hit = await page.evaluate((lbl) => {
    const h = [...document.querySelectorAll("h3")]
      .find(x => (x.textContent || "").trim() === "Positions");
    if (!h) return "no Positions section";
    const b = [...h.parentElement.querySelectorAll("button")]
      .find(x => x.textContent.trim() === lbl);
    if (!b) return `no button labelled ${lbl}`;
    if (b.disabled) return `the ${lbl} button is disabled`;
    b.click();
    return null;
  }, label);
  if (hit) {
    failed.push(`${what}: ${hit}`);
    await report();
  }
  await page.waitForTimeout(120);
};

/** Type into a box inside the Positions section. */
const fillIn = async (aria, value, what) => {
  const el = await page.$(`input[aria-label="${aria}"]`);
  if (!el) { failed.push(`${what}: no box labelled ${aria}`); await report(); }
  await el.fill(value);
  await page.waitForTimeout(60);
};

let arm = 0;
const render = async (fixture) => {
  arm += 1;
  await page.evaluate(f => window.__RENDER__(f), fixture);
  try {
    await page.waitForSelector(`[data-arm="${arm}"]`,
                               { state: "attached", timeout: 3000 });
    await page.waitForFunction(
      () => (window.__CALLS__ ?? []).some(c => c.fn === "positions"),
      null, { timeout: 3000 });
  } catch {
    failed.push(`arm ${arm} never rendered, or never asked for the positions`);
    await report();
  }
  await page.waitForTimeout(80);
};
const calls = () => page.evaluate(() => window.__CALLS__ ?? []);
const text  = () => page.evaluate(() => document.body.innerText);

/** The Positions table as rows of cells. */
const table = () => page.evaluate(() => {
  const h = [...document.querySelectorAll("h3")]
    .find(x => (x.textContent || "").trim() === "Positions");
  const t = h?.parentElement?.querySelector("table");
  if (!t) return null;
  return [...t.querySelectorAll("tr")].map(tr =>
    [...tr.querySelectorAll("th,td")].map(c => c.textContent.trim()));
});

/* =============================================== her table, as she drew it */
await render({ colleges: [], positions: POSITIONS });
const rows = await table();
is("the Positions table is on the screen", rows !== null,
   "no table under a Positions heading");
if (rows) {
  eq("her two columns, in her order", rows[0].slice(0, 2),
     ["Position", "Position Description"]);
  eq("and the machinery the other lists have", rows[0].slice(2, 4),
     ["In use", "Status"]);
  eq("her three values", rows.slice(1).map(r => r[0]),
     ["Instructor", "Professor", "Dean"]);
  eq("with their descriptions", rows.slice(1).map(r => r[1]),
     ["Instructor", "Professor", "Dean"]);
  eq("the in-use count is said in words, as the colleges do",
     rows.slice(1).map(r => r[2]), ["not in use", "2 profiles", "not in use"]);
  eq("a switched-off row says so", rows[3][3], "Hidden");
}

/* It is OUTSIDE the college branch: no college is selected in this arm, and
   the table is on screen anyway. */
is("it does not need a college to be chosen",
   (await text()).includes("Choose a college above"),
   "the college prompt is not showing, so this arm proves nothing");

/* ============================ the Active switch - the body that was 422 */
await page.evaluate(() => {
  const h = [...document.querySelectorAll("h3")]
    .find(x => (x.textContent || "").trim() === "Positions");
  const box = h.parentElement.querySelectorAll('input[type="checkbox"]')[0];
  box.click();
});
await page.waitForTimeout(120);
const afterToggle = (await calls()).filter(c => c.fn === "editPosition");
eq("switching a row off calls editPosition", afterToggle.length, 1);
eq("with ONLY active in the body - the shape that used to be refused",
   afterToggle[0]?.args, [1, { active: false }]);

/* ================================= Edit edits the DESCRIPTION, not the name */
await render({ colleges: [], positions: POSITIONS });
await page.evaluate(() => {
  const h = [...document.querySelectorAll("h3")]
    .find(x => (x.textContent || "").trim() === "Positions");
  const btn = [...h.parentElement.querySelectorAll("button")]
    .find(b => b.textContent.trim() === "Edit");
  btn.click();
});
await fillIn("Position description", "Teaching Instructor", "editing a description");
await clickIn("Save", "saving a description");
const edits = (await calls()).filter(c => c.fn === "editPosition");
eq("Edit sends the description and nothing else", edits[0]?.args,
   [1, { description: "Teaching Instructor" }]);
is("and it does NOT send a name",
   !JSON.stringify(edits[0]?.args ?? []).includes('"name"'),
   "renaming a position a profile holds is refused by the server; the "
   + "screen must not offer it");

/* ===================================== Delete, only where nothing holds it */
await render({ colleges: [], positions: POSITIONS });
const deletes = await page.evaluate(() => {
  const h = [...document.querySelectorAll("h3")]
    .find(x => (x.textContent || "").trim() === "Positions");
  return [...h.parentElement.querySelectorAll("tbody tr")].map(tr => {
    const b = [...tr.querySelectorAll("button")]
      .find(x => x.textContent.trim() === "Delete");
    return b ? { hidden: b.style.visibility === "hidden", disabled: b.disabled } : null;
  });
});
eq("Delete is offered on the rows nothing is using",
   deletes.map(d => d && d.hidden), [false, true, false]);
eq("and disabled as well as hidden where it is not",
   deletes.map(d => d && d.disabled), [false, true, false]);

/* ================================================== Add sends just the name */
await fillIn("New position", "  Associate Dean  ", "adding a position");
await clickIn("Add", "adding a position");
const adds = (await calls()).filter(c => c.fn === "addPosition");
eq("Add sends the trimmed name and a sort order", adds[0]?.args,
   [{ name: "Associate Dean", sort_order: 4 }]);
is("and no description - the server copies the name",
   !JSON.stringify(adds[0]?.args ?? []).includes("description"));

/* ======================================================= an empty list */
await render({ colleges: [], positions: [] });
is("an empty list says what to do",
   (await text()).includes("Add Instructor, Professor and Dean below"));

is("CONTROL: nothing threw in any arm", errs.length === 0, errs.join(" | "));
await report();
