/**
 * lib/recheckPlan.ts
 * ==================
 * NEW 2026-12-03 — Grace, on the Re-check button:
 *
 *   "Recheck Button should have an option if it's only a selected paper or
 *    all paper, then apply progress bar for rechecking as well like just
 *    like when you're uploading."
 *
 * WHAT IS IN HERE: the arithmetic the dialog and the progress line are made
 * of - which papers a run will touch, how many of them carry answers the
 * teacher typed by hand, how long it is likely to take, and the sentences
 * that report all three. No React, no network, so every one of those can be
 * checked without a browser: measure/2026-12-03_recheck_plan.mjs.
 *
 * WHY THIS IS NOT JUST `selected.length`
 * --------------------------------------
 * Re-checking is the one action in this system that DESTROYS work. It
 * re-reads the photograph and replaces paper_scores, so every answer a
 * teacher corrected by hand through the answer table is overwritten by
 * whatever the scanner reads this time - those corrections live in
 * `student_answer`, which is exactly what a re-read writes over. See
 * PAPER-ANSWER-OVERRIDE-2026-11-11.md, and the header of
 * apply_2026-11-24_recheck_all.py, which says the same thing and which I
 * then ignored three times in one week by recommending "Re-check all" as a
 * fix for something else.
 *
 * So the counting here is deliberately pessimistic in both directions:
 *
 *   A TICKED PAPER THAT IS NO LONGER THERE IS DROPPED, not counted. A paper
 *   deleted in another tab, or by the other researcher, leaves its id in the
 *   tick-box state; "the 5 papers you ticked" would then re-check four. The
 *   number in the dialog has to be the number of papers that will actually
 *   be read.
 *
 *   AN EMPTY SELECTION IS REFUSED, never promoted to "all". Running over 28
 *   papers because a tick-box did not register is sixteen minutes of OCR and
 *   the loss of every hand correction in the exam. `canRun` says no and the
 *   dialog has nothing to confirm.
 *
 * THE WARNING COUNTS PAPERS, NOT ANSWERS. A paper with nine corrected
 * answers and a paper with one are both one untick, and the teacher acts on
 * papers. The per-paper figure is still carried, so a future screen can show
 * it per row without changing this rule.
 */

/** Only the fields the planner reads. `hand_corrected` is the number of this
 *  paper's answers whose ocr_confidence IS NULL - the marker
 *  teacher_correction_service.py already uses for "a human typed this". */
export interface RecheckPaper {
  paper_id:        number;
  last_name?:      string | null;
  first_name?:     string | null;
  hand_corrected?: number;
}

/** Which papers a run covers. Two values, and no third that means "guess". */
export type RecheckScope = "selected" | "all";

/** 40.1 s per page, measured — THROUGHPUT-2026-10-23. The same figure the
 *  class upload and the Add Paper estimate already quote, so the three
 *  screens cannot disagree about how long an exam takes. */
export const SECONDS_PER_PAGE = 40.1;

/**
 * The papers a run will actually read, in the order they appear in `papers`
 * - which is the order of the table, so the progress line reads down the
 * screen rather than jumping about.
 *
 * Ticked ids that are no longer in `papers` are dropped; see the header.
 */
export function papersInScope(
  papers: readonly RecheckPaper[],
  selectedIds: Iterable<number>,
  scope: RecheckScope,
): RecheckPaper[] {
  if (scope === "all") return [...papers];
  const want = new Set(selectedIds);
  return papers.filter(p => want.has(p.paper_id));
}

/** Ticked ids with no paper behind them any more. Zero in the ordinary case;
 *  non-zero is worth saying out loud rather than quietly correcting. */
export function staleSelection(
  papers: readonly RecheckPaper[],
  selectedIds: Iterable<number>,
): number[] {
  const have = new Set(papers.map(p => p.paper_id));
  return [...new Set(selectedIds)].filter(id => !have.has(id));
}

/** How many of these papers carry at least one hand-typed answer. */
export function handCorrectedPapers(list: readonly RecheckPaper[]): number {
  return list.filter(p => (p.hand_corrected ?? 0) > 0).length;
}

/** Every hand-typed answer across these papers. Carried, not shown today. */
export function handCorrectedAnswers(list: readonly RecheckPaper[]): number {
  return list.reduce((n, p) => n + (p.hand_corrected ?? 0), 0);
}

/**
 * Minutes, rounded, never less than 1 when there is anything to do and
 * always 0 when there is not.
 *
 * `pagesPerPaper` is the exam's page count, which is what the screen knows:
 * a per-paper count would need another column on the response and the figure
 * is an ESTIMATE either way. It is named in the sentence as "about".
 */
export function estimateMinutes(count: number, pagesPerPaper: number,
                                secondsPerPage: number = SECONDS_PER_PAGE): number {
  if (count <= 0) return 0;
  const pages = Math.max(1, Math.round(pagesPerPaper));
  return Math.max(1, Math.round((count * pages * secondsPerPage) / 60));
}

/** Nothing to run is not an error; it is a reason the button does nothing. */
export function canRun(list: readonly RecheckPaper[]): boolean {
  return list.length > 0;
}

/** The two radio labels. Singular at one, because "1 papers" on a screen a
 *  panel is reading is the kind of thing that gets written down. */
export function scopeLabel(scope: RecheckScope, n: number): string {
  if (scope === "all") return `All ${n} ${n === 1 ? "paper" : "papers"}`;
  return n === 1 ? "The 1 paper you ticked" : `The ${n} papers you ticked`;
}

/** The warning, or null when there is nothing to warn about. */
export function correctionWarning(list: readonly RecheckPaper[]): string | null {
  const n = handCorrectedPapers(list);
  if (n === 0) return null;
  const all = n === list.length;
  const which = list.length === 1
    ? "This paper has"
    : all
      ? `All ${n} of these papers have`
      : `${n} of these ${list.length} papers have`;
  return `${which} answers you corrected by hand. Re-checking replaces them `
       + `with what the scanner reads this time.`;
}

/** The line under the progress bar while a run is going. */
export function progressLabel(done: number, total: number,
                              current?: string | null): string {
  const base = `${done} of ${total} done`;
  return current ? `${base} — reading ${current}` : base;
}

/** "Abad, Carlo" — the same order the table shows, for the progress line. */
export function paperLabel(p: RecheckPaper): string {
  const last = (p.last_name ?? "").trim();
  const first = (p.first_name ?? "").trim();
  if (last && first) return `${last}, ${first}`;
  return last || first || `paper ${p.paper_id}`;
}

/** What the run finished with. Partial success is NAMED, not averaged away:
 *  a run where 26 went through and 2 could not be read is neither "done" nor
 *  "failed", and the two matter more than the twenty-six. */
export function outcomeSummary(opts: {
  done: number; failed: number; review: number; stopped: boolean;
}): string {
  const bits = [`${opts.done} paper(s) re-checked`];
  if (opts.review > 0) bits.push(`${opts.review} need your review`);
  if (opts.failed > 0) bits.push(`${opts.failed} could not be read`);
  if (opts.stopped) bits.push("stopped early");
  return bits.join(" · ");
}
