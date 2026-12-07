#!/usr/bin/env node
/**
 * measure/2026-11-24_setup_directions.mjs
 * =======================================
 *
 * Ms. Melanie, page 18 requirement 1, on the screen she names FIRST:
 *
 *   "Put directions for user because not everyone is technically inclined,
 *    make every form user friendly; Application is for Set Up Profile (For
 *    New Users), and Create Exam"
 *
 * and the contradiction found while writing those directions: the Year Level
 * prompt said "(optional)" while handleSave refused to continue without it.
 *
 *   node measure/2026-11-24_setup_directions.mjs
 *
 * WHAT THIS CAN AND CANNOT SAY
 *   CAN     what the file says, on comment-stripped source - which is the
 *           right tool here, because every defect it is chasing is a
 *           SENTENCE that contradicts a RULE in the same file
 *   CANNOT  that the screen renders. There is no Chromium harness for
 *           app/setup/page.tsx: its `useReferenceLists` hook, profileService
 *           and lib/auth would all need shims, and measure/
 *           2026-11-23_create_exam_form.mjs is the rendered proof for the
 *           twin screen. measure/2026-11-23_enter_advance.mjs proves the
 *           Enter walk, measure/2026-11-24_req3_screens.mjs proves the
 *           wiring. Stated here rather than implied.
 *
 * THE CENTRAL CHECK IS NOT A STRING MATCH. It reads which fields handleSave
 * REQUIRES out of handleSave itself, then requires that no prompt for one of
 * those fields calls itself optional. Hardcoding "year" would pass the day
 * somebody makes Position optional-but-required instead.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
/* TWO SPELLINGS, one screen. ADDED 2026-11-24: Grace's tree keeps the auth
 * screens in an `(auth)` route group — `find` printed
 * frontend/src/app/(auth)/register/page.tsx — where this bench tree has them
 * at the top level. Route groups do not appear in URLs, so both serve /setup.
 * A bench that knows one spelling exits 2 on the other and reads as a broken
 * tree rather than a different, equally correct layout. */
const CANDIDATES = [
  "frontend/src/app/setup/page.tsx",
  "frontend/src/app/(auth)/setup/page.tsx",
];
const FILE = CANDIDATES.find(f => existsSync(join(ROOT, f)));
if (!FILE) {
  console.error("FATAL: the Set Up screen was not found at either of:");
  for (const c of CANDIDATES) console.error("       " + c);
  console.error("       Run this from the repository root.");
  process.exit(2);
}
const P = join(ROOT, FILE);
const raw = readFileSync(P, "utf8");
const strip = (s) => s
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");
const code = strip(raw);

let passed = 0;
const failed = [];
const is = (label, cond, detail = "") =>
  cond ? passed++ : failed.push(detail ? `${label}: ${detail}` : label);

/* ── the directions ─────────────────────────────────────────────────── */
const ol = code.match(/<ol[\s\S]*?<\/ol>/);
const steps = ol ? [...ol[0].matchAll(/<li>([\s\S]*?)<\/li>/g)]
                     .map(m => m[1].replace(/\s+/g, " ").trim()) : [];

is("there are directions, not only the reminder", steps.length >= 4,
   `found ${steps.length} step(s)`);
is("the reminder is still there too",
   code.includes("Please fill-up all information:"));
is("the directions say which field may be left blank",
   steps.some(s => /leave blank|only thing/i.test(s)),
   "nothing tells a new user what is optional on a form of required fields");
is("the directions explain that College comes first",
   steps.some(s => /college first/i.test(s)),
   "Course and Year Level are not rendered until a College is chosen, and " +
   "no step says so");
is("the directions name the button that submits",
   steps.some(s => /Continue/.test(s)),
   "the steps never name Continue");
is("the directions are NOT an alert",
   !/<ol[^>]*role="alert"/.test(code),
   "a screen reader would announce the directions as a problem");
is("the directions come before the first text box",
   ol ? code.indexOf(ol[0]) < code.indexOf('placeholder="First name"') : false,
   "the steps are below the fields they describe");

/* ── the contradiction: required, but called optional ───────────────── */
const save = code.match(/const handleSave[\s\S]*?\n  \};/);
is("CONTROL: handleSave was located, so the rules below were really read",
   !!save, "the handleSave block could not be found — every check that " +
           "depends on it is vacuous");

const saveSrc = save ? save[0] : "";
/* field -> the test in handleSave that makes it required, and the prompt
 * text the teacher reads for it. Both halves come out of the file. */
const FIELDS = [
  { name: "College",    required: /!college\s*\?/.test(saveSrc),
    prompt: /<option value="" disabled>([^<]*college[^<]*)<\/option>/i },
  { name: "Course",     required: /!course\s*\?/.test(saveSrc),
    prompt: /<option value="" disabled>([^<]*course[^<]*)<\/option>/i },
  { name: "Year Level", required: /!year\s*\?/.test(saveSrc),
    prompt: /<option value=""[^>]*>([^<]*year level[^<]*)<\/option>/i },
  { name: "Position",   required: /checkPosition\(position,\s*true\)/.test(saveSrc),
    /* CHANGED 2026-12-07 - Position became a <select> (page 25 requirement
       2), so its prompt moved out of a placeholder and into the first
       <option>, exactly as College's and Course's already had. The rule
       this bench enforces is unchanged: a field handleSave refuses to
       continue without must not describe itself as optional. The regex
       matches the option whether or not it is disabled, so a later change
       to that attribute does not quietly stop this case from looking. */
    prompt: /<option value=""[^>]*>\s*\{[^}]*:\s*"([^"]*position[^"]*)"\s*\}/i },
];

is("CONTROL: at least three fields were detected as required",
   FIELDS.filter(f => f.required).length >= 3,
   `detected ${FIELDS.filter(f => f.required).map(f => f.name).join(", ") || "none"} ` +
   "— if this is wrong, the optional-check below proves nothing");

for (const f of FIELDS) {
  if (!f.required) continue;
  const m = code.match(f.prompt);
  is(`${f.name}: its prompt was found`, !!m,
     "no prompt text located, so it cannot be checked for the word optional");
  if (!m) continue;
  is(`${f.name} is required, so its prompt must not call it optional`,
     !/optional/i.test(m[1]),
     `handleSave refuses to continue without it, but the teacher reads ` +
     `${JSON.stringify(m[1])}`);
}

/* The photo IS optional and must keep saying so — the other side of the
 * same coin, and the check that stops "remove the word optional" being a
 * valid way to pass the checks above. */
is("the photo, which really is optional, still says so",
   /Profile photo \(optional\)/.test(code),
   "the one genuinely optional field no longer tells the teacher that");

/* ── the Year Level prompt behaves like its two neighbours ────────────
 * CONDITIONAL, corrected while mutating. This demanded `disabled`
 * unconditionally, and then failed on a mutation that made Year Level
 * genuinely optional in BOTH handleSave and the prompt — which is a
 * perfectly good resolution of the contradiction, and one where a
 * selectable blank is RIGHT, because that is how you clear an optional
 * dropdown. A check that forbids the correct fix is a check that is wrong. */
{
  const yearRequired = /!year\s*\?/.test(saveSrc);
  is(yearRequired
       ? "Year Level is required, so its prompt is disabled like College's and Course's"
       : "Year Level is optional, so its blank stays selectable",
     /<option value=""( disabled)?>[^<]*year level[^<]*<\/option>/i.test(code) &&
     (/<option value="" disabled>[^<]*year level[^<]*<\/option>/i.test(code) === yearRequired),
     yearRequired
       ? "the prompt can be re-selected after a year is chosen, unlike the other two"
       : "the prompt is disabled, so an optional field cannot be cleared again");
}

/* ── the preview must not offer a value the form will reject ────────── */
const preview = code.match(/Sidebar will show:[\s\S]*?<\/strong>/);
is("CONTROL: the sidebar preview was located", !!preview);
if (preview) {
  is("the preview does not fall back to a Position the form refuses",
     !/\|\|\s*"Teacher"/.test(preview[0]),
     'the preview shows "Teacher" when Position is blank, while ' +
     "checkPosition(position, true) refuses to save it blank");
}

/* ── requirement 3, FIFTH revision: Enter validates before it moves ──
 *
 * This screen's boxes have NO ids — they are `.field input` and bare
 * `<select>`s — so makeFieldCheck is keyed by aria-label. That makes the
 * keys a CLAIM ABOUT THE MARKUP: rename an aria-label and the rule silently
 * stops applying, with nothing failing anywhere. So the two are compared
 * here rather than trusted. */
{
  const m = code.match(/makeFieldCheck\(\{([\s\S]*?)\}\), \[\]\)/);
  is("Enter is wired to validate on this screen",
     !!m && /advanceOnEnter\(e,\s*cardRef\.current,\s*undefined,\s*fieldCheck\)/.test(code),
     "advanceOnEnter is called without a field check, so Enter still walks " +
     "past a blank box");
  const keys = m ? [...m[1].matchAll(/"([^"]+)":\s*\{/g)].map(x => x[1]) : [];
  const labels = [...code.matchAll(/aria-label="([^"]+)"/g)].map(x => x[1]);

  is("every rule key is an aria-label that exists in the markup",
     keys.length > 0 && keys.every(k => labels.includes(k)),
     `these keys match no aria-label: ${JSON.stringify(keys.filter(k => !labels.includes(k)))}`);

  /* The avatar is a BUTTON, not a box Enter can land in, and the photo is
   * the one genuinely optional thing on this screen — step 1 of the
   * directions says so. Excused by name so that excusing a seventh field
   * later has to be a deliberate edit here. */
  const EXCUSED = ["Upload profile photo"];
  const unruled = labels.filter(l => !keys.includes(l) && !EXCUSED.includes(l));
  is("every labelled box has a rule, or is excused by name",
     unruled.length === 0,
     `no Enter validation for: ${JSON.stringify(unruled)}`);

  is("the rules are the same functions handleSave uses",
     /checkPersonName\(v, "First name", true\)/.test(code) &&
     /checkPosition\(v, true\)/.test(code),
     "the Enter rules are a second, weaker copy — Enter and Continue will " +
     "disagree about what is valid");
}

/* ── controls ───────────────────────────────────────────────────────── */
/* FLATTENED FIRST. Her sentence is WRAPPED across two comment lines
 * ("technically\n            inclined"), so a literal-space regex finds it in
 * neither the raw file nor the stripped one and this control passed itself by
 * failing. Same trap as the globals.css guard on 23 November; the lesson is
 * that a check on comment text must normalise whitespace before matching. */
const flat = (s) => s.replace(/\s+/g, " ");
is("CONTROL: the stripper removes her requirement from the comments",
   /not everyone is technically inclined/.test(flat(raw)) &&
   !/not everyone is technically inclined/.test(flat(code)),
   "either the comment is gone or the stripper missed it — the checks above " +
   "would then be matching prose");
is("CONTROL: requirement 3 is still wired on this screen",
   /advanceOnEnter\(e,\s*cardRef\.current/.test(code) && /\bautoFocus\b/.test(code),
   "this edit disturbed the requirement-3 wiring");

console.log();
console.log(`  ${passed} passed, ${failed.length} failed`);
if (failed.length) { console.log(); for (const f of failed) console.log(`  FAIL  ${f}`); process.exit(1); }
console.log("  source-level only: app/setup/page.tsx is not rendered here (see the header).");
process.exit(0);
