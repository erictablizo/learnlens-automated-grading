// CHANGED 2026-11-04: QuestionType is imported rather than re-spelled. The
// local union below used to be "true_false" | "encircled" | null, which has
// been WRONG since the 2026-10-22 button removal - the modal only ever sends
// "mixed", and that value was not in the union. types/exam.ts widened its own
// copy on 2026-11-01; this file was not updated with it.
import type { QuestionType } from "./exam";

export interface PaperPage {
  paper_page_id: number;
  page_number:   number;
  image_path:    string;
  uploaded_at:   string;
}

export interface PaperScore {
  score_id:        number;
  question_number: number;
  student_answer:  string;     // "—" = left blank / not detected
  correct_answer:  string;
  is_correct:      boolean;
  // NEW 2026-11-04 (drift fix). PaperScoreResponse in schemas/paper.py has
  // carried this since 2026-10-24 - "correct" | "review" | "wrong" - and this
  // interface never declared it, so the review state arrived in every response
  // and was invisible to TypeScript. Its own comment says as much: "Without
  // this field the review state exists in the database and is invisible to the
  // UI." The backend defaults it to "" for rows written before that migration.
  verdict:         string;
  ocr_confidence:  number | null;
}

export interface Paper {
  /* NEW 2026-12-03 - Grace, on the Re-check button. How many of this paper's
     answers were typed by a human rather than read by the scanner; the
     re-check dialog counts the papers where this is above nought, because
     re-checking overwrites exactly those answers. Optional with a `?` for
     the same reason student_number is: the list endpoint supplies it and
     the single-paper endpoint does not. */
  hand_corrected?: number;
  /* NEW 2026-11-30 - Ms. Melanie, page 27 requirement 2. OPTIONAL with a `?`,
     not required-and-nullable like student_id: the list endpoint supplies it
     and the single-paper endpoint does not, so ABSENT means "not supplied by
     this endpoint" and null means "this paper has no roster student". The
     rule in schemas/paper.py's comment, from this side. */
  student_number?: string | null;
  paper_id:     number;
  exam_id:      number;
  // NEW 2026-11-12 — the roster link (Alex & Bancud page 2 item 4).
  //
  // NOT optional with "?", for the same reason as last_name below: both
  // PaperResponse and PaperListResponse declare it, so Pydantic always
  // serialises the key. The VALUE is null for every paper that predates the
  // roster, and for any paper added by name through Add Paper rather than by
  // student number.
  //
  // The batch upload reads it off GET /exams/{id}/papers to know who already
  // has a paper here before it sends anything.
  student_id:   number | null;
  student_name: string;
  // NEW 2026-11-04 (Doc Rubrica, consultation, page 4): "Paper Table:
  // [Last Name] [First Name]".
  //
  // NOT optional with "?": PaperResponse and PaperListResponse both declare
  // them, so Pydantic always serialises the key. The VALUE is null for the 18
  // papers that predate the migration - it is deliberately not backfilled,
  // because 4 of 7 real student_name values split wrongly.
  //
  // student_name is KEPT and composed from these two by the service, so every
  // existing read site still works untouched.
  last_name:    string | null;
  first_name:   string | null;
  // NEW 2026-11-14 (Alex & Bancud, Recommendations page 1, "Student Middle
  // Name"). The THIRD part, and the same rule as the two above: NOT optional
  // with "?", because PaperResponse:158 and PaperListResponse:194 both declare
  // it and Pydantic therefore always serialises the key. The VALUE is null for
  // every paper that predates 2026-11-14, and for any paper whose student has
  // no middle name.
  //
  // EditPaperModal reads this to pre-fill its box. It has to: rename_paper
  // writes paper.middle_name unconditionally, so a save that does not send the
  // current value CLEARS the column.
  middle_name:  string | null;
  total_score:  number | null;
  checked:      boolean;
  added_at:     string;
  paper_pages?: PaperPage[];
  paper_scores?: PaperScore[];
}

// NEW 2026-11-04 — the request bodies, mirroring PaperCreate / PaperUpdate.
//
// Both fields are REQUIRED in both, exactly as the Pydantic models are. There
// is no student_name: it was REMOVED from the input models, not made optional,
// because the apostrophe is legal in a name part and illegal under the shared
// label rule, so "O'Brien" + "Ana" composes to a value check_student_name
// refuses. student_name is derived server-side now.
export interface PaperCreatePayload {
  last_name:  string;
  first_name: string;
  /** NEW 2026-11-14. Optional, and sent as `null` rather than `""` when the
   *  box is empty — the column must not hold two different spellings of
   *  "no middle name". `?` as well as `| null` so the batch and by-student
   *  paths, which never set it, still typecheck. */
  middle_name?: string | null;
}

/** The rename, and the hand-split of the 18 pre-migration papers. */
export interface PaperUpdatePayload {
  last_name:  string;
  first_name: string;
  /** NEW 2026-11-14 — and REQUIRED in practice even though it is optional
   *  here. rename_paper writes `paper.middle_name = middle_name`
   *  unconditionally, so a PUT that omits this sets the column to NULL. Edit
   *  Paper must always send it, exactly as it always sends both name parts. */
  middle_name?: string | null;
}

export interface GradeResult {
  success:       boolean;
  total_items:   number;
  answered:      number;
  correct:       number;
  score_percent: number;
  question_type?: QuestionType | null;   // NEW 2026-09-22, widened 2026-11-04
  warning?:       string | null;         // NEW 2026-09-22

  // NEW 2026-11-04 (drift fix). GradeResponse in schemas/paper.py has carried
  // these four since 2026-10-24 and this interface declared none of them, so
  // the browser could not see that a paper was still under review even though
  // the API said so on every grade. The backend comment records the symptom:
  // "The browser then sees '11 of 19' for a paper whose true score is 15, with
  // nothing to say four items are pending."
  //
  // `correct` is a FLOOR and `max_possible` is the ceiling: the student has at
  // least `correct` and at most `max_possible`. Show both.
  //
  // REQUIRED, not optional. Pydantic gives all four a default, so the server
  // puts every one of them in every response - a `?` here would be a lie that
  // costs `?? 0` at each use site and an `is_final !== false` dance instead of
  // `!is_final`. It is safe only because the backend and frontend of item B
  // must ship in the same deploy anyway (see PaperCreate, where student_name
  // was removed rather than relaxed).
  max_possible:  number;
  needs_review:  number;
  review_items:  number[];
  is_final:      boolean;
}

export interface PageUploadState {
  pageNumber: number;
  file:       File | null;
  uploaded:   boolean;
  uploading:  boolean;
  error:      string | null;
}