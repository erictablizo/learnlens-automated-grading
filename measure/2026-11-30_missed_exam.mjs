/**
 * measure/2026-11-30_missed_exam.mjs                            2026-11-30
 * =========================================================================
 * Ms. Melanie, Recommendations page 26 requirement 1.
 *
 *     node measure/2026-11-30_missed_exam.mjs
 *
 * WHAT THIS LOADS. frontend/src/lib/missedExam.ts, by path, from the tree it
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
const LIB  = path.join(ROOT, "frontend/src/lib/missedExam.ts");

const bail = (msg) => { console.error(`CANNOT RUN: ${msg}`); process.exit(2); };

if (!fs.existsSync(LIB)) {
  bail(`frontend/src/lib/missedExam.ts is not in this tree.
  Expected at: ${LIB}
  Apply apply_2026-11-30_page26_missed.py first - it writes that file.`);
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
  const tmp = path.join(path.dirname(LIB), ".missedExam.mjs");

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

for (const name of ["missedExam", "findClassList", "missedLabel", "nameKey",
                    "unlisted", "byRosterName", "sameLabel"]) {
  if (typeof M[name] !== "function") {
    bail(`missedExam.ts does not export a function called ${name}.`);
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

const S = (id, number, last, first) =>
  ({ student_id: id, student_number: number, last_name: last, first_name: first });
const P = (studentId, last, first) => ({ studentId, last, first });
const nums = (rows) => rows.map(r => r.student_number);

/* ------------------------------------------------- her own example, page 26
   30 on the list for English 101 / BSCS1B, 28 uploaded, 2 missed. Built at
   full size rather than shrunk to three rows: the figure she wrote down is
   30 - 28 = 2 and this is the case that has to produce it. */
{
  const roster = [];
  for (let i = 1; i <= 30; i++) {
    roster.push(S(i, `2021-${String(100 + i).padStart(5, "0")}`,
                  `Surname${String(i).padStart(2, "0")}`, `Given${i}`));
  }
  const sat = roster.slice(0, 28).map(r => P(r.student_id, r.last_name, r.first_name));
  const missed = M.missedExam(roster, sat);
  eq("page 26: 30 on the list, 28 uploaded -> 2 missed", missed.length, 2);
  eq("page 26: and they are the two with no paper",
     nums(missed), ["2021-00129", "2021-00130"]);
  eq("page 26: label reads as she wrote it",
     M.missedLabel(missed.length), "2 students who missed the exam");
}

/* ------------------------------------------------- the id-less paper
   The case that decides whether this is useful at all. A paper typed in by
   name carries student_id NULL; matching on the id alone would report its
   student as absent. */
{
  const roster = [S(1, "A-1", "Dela Cruz", "Jose"), S(2, "A-2", "Reyes", "Ana")];
  const sat = [P(null, "Dela Cruz", "Jose")];
  eq("name-only paper counts as present", nums(M.missedExam(roster, sat)), ["A-2"]);
}

/* Spelling: case and inner whitespace are the same name. */
{
  const roster = [S(1, "A-1", "Dela Cruz", "Jose"), S(2, "A-2", "Reyes", "Ana")];
  eq("case and spacing do not make a second person",
     nums(M.missedExam(roster, [P(null, "  dela   cruz ", "JOSE")])), ["A-2"]);
}

/* Punctuation is NOT normalised - documented in the module header. */
{
  const roster = [S(1, "A-1", "Dela Cruz Jr.", "Jose")];
  eq("a suffix spelled differently stays a discrepancy",
     nums(M.missedExam(roster, [P(null, "Dela Cruz Jr", "Jose")])), ["A-1"]);
}

/* Two blank-named papers must not mark a blank-named roster row present. */
{
  const roster = [S(1, "A-1", "", "")];
  eq("a blank name matches nobody", nums(M.missedExam(roster, [P(null, "", "")])), ["A-1"]);
}

/* An id match wins even when the name on the paper was later corrected. */
{
  const roster = [S(7, "A-7", "Tablizo", "Eric")];
  eq("id match does not need the name to agree",
     M.missedExam(roster, [P(7, "Tablzio", "Erci")]).length, 0);
}

/* Nobody uploaded anything: every student missed it. */
{
  const roster = [S(1, "A-1", "A", "a"), S(2, "A-2", "B", "b")];
  eq("no papers -> everyone missed", M.missedExam(roster, []).length, 2);
  eq("label at zero is plural", M.missedLabel(0), "0 students who missed the exam");
  eq("label at one is singular", M.missedLabel(1), "1 student who missed the exam");
}

/* A paper for somebody not on the list. The count of absentees must still be
   the number of names listed, which is what her subtraction would get wrong:
   3 on the list, 3 papers, but one of them belongs to a transferee, so one
   student on the list did NOT sit it. 3 - 3 = 0 is the wrong answer. */
{
  const roster = [S(1, "A-1", "A", "a"), S(2, "A-2", "B", "b"), S(3, "A-3", "C", "c")];
  const sat = [P(1, "A", "a"), P(2, "B", "b"), P(99, "Transferee", "Tess")];
  eq("equal counts, still one absent", nums(M.missedExam(roster, sat)), ["A-3"]);
  eq("and the unlisted paper is reported separately",
     M.unlisted(roster, sat).map(p => p.last), ["Transferee"]);

  /* A paper that carries a roster id but a name nobody on the list has - the
     teacher corrected the spelling on the roster after the paper was added.
     It belongs to this class and must NOT be reported as an outsider. */
  const corrected = [P(1, "A", "a"), P(2, "Bee", "bea"), P(99, "Transferee", "Tess")];
  eq("a renamed roster paper is not unlisted",
     M.unlisted(roster, corrected).map(p => p.last), ["Transferee"]);
}

/* Order: last name then first, and it never depends on roster order. */
{
  const rows = [S(3, "A-3", "reyes", "Bea"), S(1, "A-1", "Reyes", "ana"),
                S(2, "A-2", "Cruz", "Zoe")];
  eq("sorted by surname then given name",
     nums(rows.slice().sort(M.byRosterName)), ["A-2", "A-1", "A-3"]);
}

/* ------------------------------------------------- findClassList
   The null answer is the one that matters: it is the difference between
   "nobody missed it" and "we do not know who missed it". */
{
  const lists = [
    { class_list_id: 1, subject: "English 101", schedule: "BSCS1B" },
    { class_list_id: 2, subject: "Math 1",      schedule: "BSCS1A" },
  ];
  eq("exact match", M.findClassList(lists, "English 101", "BSCS1B")?.class_list_id, 1);
  eq("case and spacing match",
     M.findClassList(lists, " english   101 ", "bscs1b")?.class_list_id, 1);
  eq("subject right, section wrong -> no list",
     M.findClassList(lists, "English 101", "BSCS1A"), null);
  eq("no such subject -> no list", M.findClassList(lists, "History 2", "BSCS1B"), null);
  eq("exam with no section -> no list", M.findClassList(lists, "English 101", null), null);
  eq("exam with no subject -> no list", M.findClassList(lists, "", "BSCS1B"), null);
  eq("empty tree of lists -> no list", M.findClassList([], "English 101", "BSCS1B"), null);

  /* THE GUARD IS LOAD-BEARING ONLY HERE, and this is the case that shows it.
     With a list row whose labels are blank - a row written before the
     2026-11-24 character rule, or one a future import leaves empty - an exam
     that names neither a subject nor a section would otherwise MATCH it, and
     a class list belonging to nobody in particular would supply the
     absentees for an exam that has no section at all. */
  const withBlank = [...lists, { class_list_id: 9, subject: "", schedule: "" }];
  eq("a blank-labelled list is not matched by a blank-labelled exam",
     M.findClassList(withBlank, "", ""), null);
  eq("nor by an exam with a subject and no section",
     M.findClassList(withBlank, "English 101", ""), null);
  eq("nor by an exam with a section and no subject",
     M.findClassList(withBlank, null, "BSCS1B"), null);
  eq("sameLabel is the same rule", M.sameLabel(" A  b ", "a b"), true);
}

/* The roster must not be mutated - the page keeps it in state. */
{
  /* Deliberately NOT in surname order: a roster that is already sorted
     cannot tell an in-place sort from a copy. */
  const roster = [S(1, "A-1", "Reyes", "Ana"), S(2, "A-2", "Cruz", "Bea")];
  const before = JSON.stringify(roster);
  M.missedExam(roster, [P(1, "Reyes", "Ana")]);
  M.unlisted(roster, [P(1, "Reyes", "Ana")]);
  eq("roster is not mutated", JSON.stringify(roster), before);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail === 0 ? 0 : 1;
}
