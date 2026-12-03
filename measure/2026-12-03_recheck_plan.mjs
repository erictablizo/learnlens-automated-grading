/**
 * measure/2026-12-03_recheck_plan.mjs                            2026-11-30
 * =========================================================================
 * Grace, 3 December, on the Re-check button.
 *
 *     node measure/2026-12-03_recheck_plan.mjs
 *
 * WHAT THIS LOADS. frontend/src/lib/recheckPlan.ts, by path, from the tree it
 * is run in. If that file is not there this exits 2 and says so rather than
 * testing a copy of the rules written into the bench - a bench that carries
 * its own implementation measures the bench.
 *
 * TypeScript: this re-executes itself under --experimental-strip-types
 * (Node 22.6+), which erases the annotations and runs the real module. If
 * that is not available it falls back to esbuild from node_modules, and if
 * neither is there it exits 2. It never substitutes a hand-stripped copy.
 *
 * EXIT CODES
 *   0  every case passed
 *   1  a case failed - the rule changed, or broke
 *   2  could not run: the module is missing, or there is no way to load TS
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

/* FIXED 2026-11-30, rev b. This was `new URL(import.meta.url).pathname`,
   which on Windows is "/C:/Users/Eric/..." - a path that still carries a
   leading slash. path.resolve() then prefixes the current drive and the
   bench went looking in C:\C:\Users\Eric\..., reported the module it had
   just been handed as missing, and exited 2. It also leaves %20 in place of
   a space, so a folder with one in its name would fail the same way.
   fileURLToPath is the conversion that knows about both. */
const SELF = fileURLToPath(import.meta.url);
const HERE = path.dirname(SELF);
const ROOT = path.resolve(HERE, "..");
const LIB  = path.join(ROOT, "frontend/src/lib/recheckPlan.ts");

const bail = (msg) => { console.error(`CANNOT RUN: ${msg}`); process.exit(2); };

if (!fs.existsSync(LIB)) {
  bail(`frontend/src/lib/recheckPlan.ts is not in this tree.
  Expected at: ${LIB}
  Apply apply_2026-12-03_recheck_choice.py first - it writes that file.`);
}

/* ---------------------------------------------------------------- loading */
/* REWRITTEN 2026-12-03, rev b. This used to re-execute itself in a CHILD
   process under --experimental-strip-types. On Grace's Windows Node that
   child printed its verdict and then died on the way out:

       44 passed, 0 failed
       Assertion failed: !(handle->flags & UV_HANDLE_CLOSING),
         file src\win\async.c, line 76

   libuv asserting during teardown, after the work was done. The exit code
   was then neither 0 nor 1, the parent fell through to its esbuild branch
   and announced that TypeScript could not be loaded - on a run that had
   just passed every case. The bench was right and its exit code was not.

   So there is no child any more. node:module's stripTypeScriptTypes does
   the same erasure the flag does, in process, synchronously, with no
   handles to close and no exit code to misread.

   THE TEMP FILE SITS BESIDE THE LIB, which is only safe because the lib
   imports NOTHING - a relative import would resolve from the temp file's
   directory. If this module ever grows an import, bundle it instead.

   The esbuild and child-process paths are kept below as fallbacks for a
   Node too old for the stripper, in that order. */
/* The stripper is flagged experimental and says so on first use. The notice
   is true and unhelpful here - it would print above every run of every
   bench - so it is filtered out BY MESSAGE and every other warning is still
   shown. Suppressing all warnings would also hide the ones worth reading. */
process.removeAllListeners("warning");
process.on("warning", w => {
  if (!/stripTypeScriptTypes|Type Stripping|experimental/i.test(String(w.message))) {
    console.warn(w);
  }
});

async function load() {
  const src = fs.readFileSync(LIB, "utf8");
  const tmp = path.join(path.dirname(LIB), ".recheckPlan.mjs");

  try {
    const nodeModule = await import("node:module");
    if (typeof nodeModule.stripTypeScriptTypes === "function") {
      fs.writeFileSync(tmp, nodeModule.stripTypeScriptTypes(src, { mode: "strip" }));
      try {
        return await import(`${pathToFileURL(tmp).href}?t=${Date.now()}`);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
  } catch (e) {
    if (process.env.BENCH_DEBUG) console.error("in-process strip failed:", e);
    fs.rmSync(tmp, { force: true });
  }

  let esbuild = null;
  try { esbuild = await import("esbuild"); } catch { /* not installed */ }
  if (esbuild) {
    await esbuild.build({
      entryPoints: [LIB], outfile: tmp, format: "esm",
      loader: { ".ts": "ts" }, logLevel: "warning",
    });
    try {
      return await import(`${pathToFileURL(tmp).href}?t=${Date.now()}`);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }

  /* Last resort, for a Node with the flag but no stripper: the child. Its
     exit code is used only when it is one this bench understands, for the
     reason written at the top of this comment. */
  if (process.env.BENCH_STRIPPED !== "1") {
    const r = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", SELF],
      { stdio: "inherit", env: { ...process.env, BENCH_STRIPPED: "1" } },
    );
    if (r.status === 0 || r.status === 1 || r.status === 2) {
      process.exitCode = r.status;
      return null;
    }
  } else {
    return import(pathToFileURL(LIB).href);
  }

  bail(`this Node cannot load TypeScript.
  node:module.stripTypeScriptTypes is missing (Node 22.13+ has it), esbuild
  is not installed, and the --experimental-strip-types child did not finish
  cleanly. Either upgrade Node, or run:
      npm install --no-save esbuild
  from the folder that holds package.json, then run this again.`);
}

const M = await load();
if (M === null) {
  /* The child did the work and its status is already on process.exitCode. */
} else {

for (const name of ["papersInScope", "staleSelection", "handCorrectedPapers",
                    "handCorrectedAnswers", "estimateMinutes", "canRun",
                    "scopeLabel", "correctionWarning", "progressLabel",
                    "paperLabel", "outcomeSummary"]) {
  if (typeof M[name] !== "function") {
    bail(`recheckPlan.ts does not export a function called ${name}.`);
  }
}

/* ---------------------------------------------------------------- harness */
let pass = 0, fail = 0;
const eq = (what, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  fail++;
  console.log(`FAIL  ${what}\n        got  ${g}\n        want ${w}`);
};


const P = (id, last, first, corrected = 0) =>
  ({ paper_id: id, last_name: last, first_name: first, hand_corrected: corrected });
const ids = (rows) => rows.map(r => r.paper_id);

/* Her exam 20, shortened: 28 papers, of which three carry answers she typed
   over by hand. */
const PAPERS = [
  P(1, "Abad", "Carlo"), P(2, "Aquino", "Patricia", 2),
  P(3, "Bautista", "Angela"), P(4, "Bautista", "Angelo", 1),
  P(5, "Cabrera", "Stephanie"), P(6, "Castillo", "Denise", 4),
  P(7, "Colonel", "Bianca"), P(8, "Del Rosario", "Michelle"),
];

/* ------------------------------------------------------------- the scope */
eq("all means every paper, in the table's order",
   ids(M.papersInScope(PAPERS, [], "all")), [1, 2, 3, 4, 5, 6, 7, 8]);
eq("selected means the ticked ones",
   ids(M.papersInScope(PAPERS, [4, 2], "selected")), [2, 4]);
eq("and they come back in the TABLE's order, not the tick order",
   ids(M.papersInScope(PAPERS, [8, 1, 5], "selected")), [1, 5, 8]);
eq("nothing ticked gives nothing - never everything",
   ids(M.papersInScope(PAPERS, [], "selected")), []);
eq("and that is the case the button must refuse",
   M.canRun(M.papersInScope(PAPERS, [], "selected")), false);
eq("all is runnable", M.canRun(M.papersInScope(PAPERS, [], "all")), true);
eq("an exam with no papers at all is not runnable",
   M.canRun(M.papersInScope([], [], "all")), false);

/* THE TICK THAT OUTLIVED ITS PAPER. Deleted in another tab, or by Mark on
   his machine. The id is still in the tick-box state; the dialog must not
   promise to re-check it. */
eq("a ticked paper that is gone is dropped",
   ids(M.papersInScope(PAPERS, [2, 999], "selected")), [2]);
eq("and it is reported rather than silently corrected",
   M.staleSelection(PAPERS, [2, 999, 1000]), [999, 1000]);
eq("no stale ticks in the ordinary case",
   M.staleSelection(PAPERS, [1, 2, 3]), []);
eq("a tick listed twice is one tick",
   M.staleSelection(PAPERS, [999, 999]), [999]);
eq("duplicates in the selection do not duplicate the paper",
   ids(M.papersInScope(PAPERS, [3, 3, 3], "selected")), [3]);

/* --------------------------------------------- the hand-corrected warning */
eq("papers with hand corrections, counted as PAPERS",
   M.handCorrectedPapers(PAPERS), 3);
eq("and the answers behind them, carried",
   M.handCorrectedAnswers(PAPERS), 7);
eq("a paper with no corrections counts for nothing",
   M.handCorrectedPapers([P(1, "A", "a"), P(2, "B", "b")]), 0);
eq("a missing hand_corrected is treated as none",
   M.handCorrectedPapers([{ paper_id: 1 }]), 0);

eq("no warning when nothing was corrected",
   M.correctionWarning([P(1, "A", "a")]), null);
eq("the warning names both numbers",
   M.correctionWarning(M.papersInScope(PAPERS, [2, 4, 6, 1, 3], "selected")),
   "3 of these 5 papers have answers you corrected by hand. Re-checking "
   + "replaces them with what the scanner reads this time.");
eq("all of them is said as all, not as 3 of 3",
   M.correctionWarning([P(1, "A", "a", 1), P(2, "B", "b", 2), P(3, "C", "c", 1)]),
   "All 3 of these papers have answers you corrected by hand. Re-checking "
   + "replaces them with what the scanner reads this time.");
eq("one paper is said in the singular",
   M.correctionWarning([P(1, "A", "a", 1)]),
   "This paper has answers you corrected by hand. Re-checking replaces them "
   + "with what the scanner reads this time.");

/* ------------------------------------------------------------ the estimate */
/* 40.1 s a page. 28 papers of 2 pages is 2245.6 s, 37.4 minutes -> 37. */
eq("her exam, two pages a paper", M.estimateMinutes(28, 2), 37);
eq("one paper of one page still rounds up to a minute",
   M.estimateMinutes(1, 1), 1);
eq("nothing to do is nought minutes, not one", M.estimateMinutes(0, 2), 0);
eq("a negative count is nought too", M.estimateMinutes(-3, 2), 0);
eq("an exam with no key pages is costed as one page",
   M.estimateMinutes(10, 0), M.estimateMinutes(10, 1));
eq("the per-page figure is the measured one", M.SECONDS_PER_PAGE, 40.1);
eq("and it can be overridden for a bench", M.estimateMinutes(60, 1, 60), 60);

/* -------------------------------------------------------------- the labels */
eq("the all choice", M.scopeLabel("all", 28), "All 28 papers");
eq("the all choice at one", M.scopeLabel("all", 1), "All 1 paper");
eq("the ticked choice", M.scopeLabel("selected", 5), "The 5 papers you ticked");
eq("the ticked choice at one", M.scopeLabel("selected", 1),
   "The 1 paper you ticked");

eq("progress, plain", M.progressLabel(3, 28), "3 of 28 done");
eq("progress, with the paper being read", M.progressLabel(3, 28, "Abad, Carlo"),
   "3 of 28 done — reading Abad, Carlo");
eq("progress at the start", M.progressLabel(0, 28), "0 of 28 done");

eq("a paper's label", M.paperLabel(P(1, "Abad", "Carlo")), "Abad, Carlo");
eq("surname only", M.paperLabel(P(1, "Abad", "")), "Abad");
eq("given name only", M.paperLabel(P(1, "", "Carlo")), "Carlo");
eq("neither falls back to the id, never to a bare comma",
   M.paperLabel({ paper_id: 7 }), "paper 7");
eq("whitespace is not a name", M.paperLabel(P(1, "  ", " ")), "paper 1");

/* ------------------------------------------------------------ the outcome */
eq("a clean run", M.outcomeSummary({ done: 5, failed: 0, review: 0, stopped: false }),
   "5 paper(s) re-checked");
eq("partial success is named, not averaged away",
   M.outcomeSummary({ done: 26, failed: 2, review: 3, stopped: false }),
   "26 paper(s) re-checked · 3 need your review · 2 could not be read");
eq("stopping early is said",
   M.outcomeSummary({ done: 4, failed: 0, review: 0, stopped: true }),
   "4 paper(s) re-checked · stopped early");

/* ------------------------------------------------------- nothing is mutated */
{
  const before = JSON.stringify(PAPERS);
  M.papersInScope(PAPERS, [1, 2], "selected");
  M.papersInScope(PAPERS, [], "all");
  M.staleSelection(PAPERS, [999]);
  eq("the papers array is not mutated", JSON.stringify(PAPERS), before);
}
{
  /* `all` must hand back a COPY: the caller sorts the run order and a page
     that sorted the live papers array would reorder the table under the
     teacher while the run is going. */
  const src = [P(2, "B", "b"), P(1, "A", "a")];
  const got = M.papersInScope(src, [], "all");
  got.reverse();
  eq("all returns a copy, not the array itself", ids(src), [2, 1]);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail === 0 ? 0 : 1;
}
