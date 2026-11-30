/**
 * lib/missedExam.ts
 * =================
 * NEW 2026-11-30 — Ms. Melanie, Recommendations page 26, requirement 1.
 *
 *   "Insert Section for Students who missed the exam under the specific
 *    <Subject> and specific <Section>. Label: '___ students who missed the
 *    exam'. Provide also the ff. info (similar with the other tables), for
 *    the score (just leave it blank). Insert it after '0 scored zero'
 *    portion."
 *
 *   "Basis of the students who missed the exam is the data 'from the List of
 *    Students under <Subject> / <Section>'."
 *
 * HER ARITHMETIC IS NOT THE IMPLEMENTATION, and that is deliberate.
 * Her example reads 30 - 28 = 2. This module does not subtract counts; it
 * subtracts SETS, and then counts what is left. The two agree whenever the
 * 28 are all on the list of 30, and they disagree exactly when something is
 * wrong that a teacher needs to see: a paper uploaded for a student who is
 * not on this list at all. Subtracting counts there would print "2 students
 * missed the exam" and then list three names, or list two names that are not
 * the two who missed. The set difference cannot do that.
 *
 * WHY THE MATCH IS ON TWO KEYS, NOT ONE.
 * A paper carries `student_id` only when it was added from the roster - by
 * student number, or by the batch upload. A paper typed in by name has
 * student_id NULL, and every paper created before 2026-11-12 does too. If
 * this module matched on student_id alone, each of those papers would leave
 * its student standing in the "missed the exam" list while her exam sits
 * graded on the same screen. So an id match OR a name match counts as having
 * sat the exam, and the id is tried first because it is the one that cannot
 * be spelled two ways.
 *
 * WHAT A NAME KEY NORMALISES, and why it is not check_name_part's rule:
 * trim, collapse runs of whitespace, lowercase. Nothing else. It does NOT
 * strip punctuation - "Dela Cruz Jr." and "Dela Cruz Jr" are different keys
 * - because a roster and a paper that disagree about a suffix are a real
 * discrepancy and silently fusing them would hide it. The teacher can fix
 * either spelling; this module will not guess which one she meant.
 *
 * NO IMPORTS. The page passes last and first names that it has already
 * extracted with lib/textField.ts, so the paper-shaped guesswork stays in
 * the one module that owns it and this one stays a set operation over
 * strings. That is also what makes it measurable without a browser - see
 * measure/2026-11-30_missed_exam.mjs.
 */

/** A student as the class-list endpoint returns them. */
export interface RosterStudent {
  student_id:     number;
  student_number: string;
  last_name:      string;
  first_name:     string;
}

/**
 * One paper that WAS uploaded for this exam, reduced to the two things that
 * can identify its student. `studentId` is null for a paper added by name.
 */
export interface Sitter {
  studentId: number | null;
  last:      string;
  first:     string;
}

/** Anything with the two labels a class list is keyed by. */
export interface LabelledList {
  subject:  string;
  schedule: string;
}

/** trim, collapse inner whitespace, lowercase. See the header. */
const norm = (v: string | null | undefined): string =>
  (v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** True when two labels are the same label differently typed. */
export const sameLabel = (a: string | null | undefined,
                          b: string | null | undefined): boolean =>
  norm(a) === norm(b);

/**
 * The class list for this exam, or null when there is none.
 *
 * NULL IS A DISTINCT ANSWER AND THE PAGE MUST TREAT IT AS ONE. An exam whose
 * subject and section match no list has an UNKNOWN number of absentees, not
 * zero of them, and "0 students who missed the exam" would be a false
 * statement about a real class.
 *
 * The comparison is the same `lower(trim(...))` the unique index
 * ux_class_lists_owner_subject_schedule is built on, which is why Create Exam
 * tells teachers to "Type the subject and the section the way they appear on
 * your class list": the two screens are matched on the same key the database
 * is.
 */
export function findClassList<T extends LabelledList>(
  lists: readonly T[],
  subject: string | null | undefined,
  schedule: string | null | undefined,
): T | null {
  const s = norm(subject);
  const c = norm(schedule);
  if (!s || !c) return null;
  return lists.find(l => norm(l.subject) === s && norm(l.schedule) === c) ?? null;
}

const SEP = "\u0000";

/** The two-part key a roster row and a paper are compared on. */
export const nameKey = (last: string | null | undefined,
                        first: string | null | undefined): string =>
  `${norm(last)}${SEP}${norm(first)}`;

const BLANK = nameKey("", "");

/**
 * The students on `roster` for whom no paper in `sat` was uploaded.
 *
 * A blank name key is never added to the lookup: a paper with neither part of
 * a name would otherwise match every roster row that is missing both, and
 * mark a real student present on the strength of two empty strings.
 */
export function missedExam<T extends RosterStudent>(
  roster: readonly T[],
  sat: readonly Sitter[],
): T[] {
  const ids = new Set<number>();
  const names = new Set<string>();
  for (const p of sat) {
    if (p.studentId !== null && p.studentId !== undefined) ids.add(p.studentId);
    const k = nameKey(p.last, p.first);
    if (k !== BLANK) names.add(k);
  }
  return roster.filter(r =>
    !ids.has(r.student_id) && !names.has(nameKey(r.last_name, r.first_name)));
}

/**
 * Papers in `sat` that match nobody on `roster`.
 *
 * This is the other half of the set difference, and it is the number that
 * explains a screen where 30 - 28 does not equal the list length. It is shown
 * as a note rather than as an error: a teacher may legitimately grade a
 * transferee who is not on this list yet.
 */
export function unlisted<T extends RosterStudent>(
  roster: readonly T[],
  sat: readonly Sitter[],
): Sitter[] {
  const ids = new Set<number>(roster.map(r => r.student_id));
  const names = new Set<string>(roster.map(r => nameKey(r.last_name, r.first_name)));
  return sat.filter(p =>
    !(p.studentId !== null && p.studentId !== undefined && ids.has(p.studentId)) &&
    !names.has(nameKey(p.last, p.first)));
}

/** Last name then first name, both normalised. Never arbitrary. */
export const byRosterName = (a: RosterStudent, b: RosterStudent): number =>
  norm(a.last_name).localeCompare(norm(b.last_name), undefined, { sensitivity: "base" }) ||
  norm(a.first_name).localeCompare(norm(b.first_name), undefined, { sensitivity: "base" });

/**
 * Her label, verbatim apart from the count: "___ students who missed the
 * exam". Singular at one, because "1 students" on a screen a panel is
 * reading is the kind of thing that gets written down.
 */
export const missedLabel = (n: number): string =>
  `${n} ${n === 1 ? "student" : "students"} who missed the exam`;
