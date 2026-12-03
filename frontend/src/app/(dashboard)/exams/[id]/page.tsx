"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Navbar from "@/components/ui/Navbar";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import PapersTable from "@/components/papers/PapersTable";
// NEW 2026-12-03 - Grace: the Re-check button asks which papers first, and
// shows a bar while it reads them. The dialog is its own component because
// ConfirmDialog takes a string; the arithmetic behind both is in the lib,
// measured by measure/2026-12-03_recheck_plan.mjs.
import RecheckDialog from "@/components/papers/RecheckDialog";
import {
  papersInScope, canRun, paperLabel, progressLabel, outcomeSummary,
  type RecheckScope,
} from "@/lib/recheckPlan";
import AddEditPaperModal from "@/components/papers/AddEditPaperModal";
import EditPaperModal from "@/components/papers/EditPaperModal";
import { examService } from "@/services/examService";
import QuestionTypeModal from "@/components/exams/QuestionTypeModal";
// NEW 2026-11-11 — Alex Passion / Julius Bancud, post-UAT page 2:
// "Can override or edit scanned answer in Answer Key (Column)". The panel
// owns the grid, the inline edit and both button states; this page owns
// the reload and the toast.
import AnswerKeyPanel from "@/components/exams/AnswerKeyPanel";
// NEW 2026-11-11 — the student's answers become editable in the right-hand
// slot, mirroring what AnswerKeyPanel did for the key on the left. This is
// where the panel's "override on one Test Paper" lives: ViewPaperModal is NOT
// mounted on this page, so a table inside it would never be seen from here.
import AnswerTable from "@/components/papers/AnswerTable";
// NEW 2026-11-12 — "Batch upload -> of Exam" (Alex Passion / Julius Bancud,
// page 2 item 7). Lives here rather than on the Students page because a batch
// belongs to ONE exam, and this screen already knows which.
import BatchUploadModal from "@/components/papers/BatchUploadModal";
import type { PaperAnswerResult } from "@/types/paperAnswer";
import { scoreFromGrade, formatScore, formatPercent } from "@/lib/scoreLabel";
import { paperService } from "@/services/paperService";
import { Exam, QuestionType } from "@/types/exam";
import { Paper } from "@/types/paper";
import { AnswerKeyUpdateResult } from "@/types/answerKey";
import { usePapers } from "@/hooks/usePapers";
import { getToken, isAuthenticated } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { downloadExamXlsx, downloadErrorMessage } from "@/services/exportService";
import type { KeyImageApplyResult } from "@/types/keyImage";
// NEW 2026-11-23 - Ms. Melanie, Recommendations page 18, requirement 7a.
import { analyticsHref } from "@/lib/analyticsLink";

// ── icons ─────────────────────────────────────────────────────────────────────
const IconBack = () => (
  <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
  </svg>
);
const IconLeft = () => (
  <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
  </svg>
);
const IconRight = () => (
  <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
  </svg>
);

// ── helpers ───────────────────────────────────────────────────────────────────
const API_BASE    = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";
const STATIC_BASE = API_BASE.replace("/api", "");

function imgUrl(path: string): string {
  return `${STATIC_BASE}/${path.replace(/\\/g, "/").replace(/^\//, "")}`;
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ msg, type, onDone }: { msg: string; type: "success" | "error"; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 4000); return () => clearTimeout(t); }, [onDone]);
  return (
    <div
      role={type === "error" ? "alert" : "status"}
      aria-live={type === "error" ? "assertive" : "polite"}
      style={{
        position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
        background: type === "success" ? "var(--success-bg)" : "var(--error-bg)",
        border: `1px solid ${type === "success" ? "#b2dfb2" : "#feb2b2"}`,
        color: type === "success" ? "var(--success)" : "var(--error)",
        borderRadius: "var(--radius-sm)", padding: "0.6rem 1.25rem",
        fontSize: "0.875rem", fontWeight: 500, zIndex: 9999,
        boxShadow: "var(--shadow)", display: "flex", alignItems: "center",
        gap: "0.5rem", whiteSpace: "nowrap",
      }}
    >
      {type === "success" ? "✓" : "⚠"} {msg}
    </div>
  );
}

// ── Page pager ────────────────────────────────────────────────────────────────
// NEW 2026-11-24 — Ms. Melanie, Recommendations page 18 requirement 10. Her
// requirement is a photograph with a large < and > drawn UNDER the answer-key
// card; this screen's pager was only above it, and on a two-page exam the
// teacher reading answer 15 has scrolled it off the top.
//
// EXTRACTED rather than copied. Two hand-written pagers are two places for
// "Page 1 of 2" to be computed, and the top one has already been wrong once —
// see the 2026-11-01 note on sorting below, where it printed pageIdx + 1 and
// disagreed with every other number on the screen.
//
// `where` only reaches the aria-labels. Two buttons with the identical
// accessible name on one page is not an error, but "Previous page, bottom"
// is what lets somebody listening tell which one they have landed on.
function PageNav({ examPages, pageIdx, totalPages, goPage, studentName, where,
                   what }: {
  examPages:   { page_number: number }[];
  pageIdx:     number;
  totalPages:  number;
  goPage:      (dir: 1 | -1) => void;
  studentName: string | null;
  where:       "top" | "bottom";
  /** NEW 2026-11-24 - what this pager moves. The sixth revision of
   *  requirement 10 gives the two pagers DIFFERENT jobs, so "Page 1 of 2"
   *  twice on one screen now names two different things. Omitted on the
   *  top pager, which moves the pictures and sits under them. */
  what?:       string;
}) {
  const at = where === "top" ? "" : ", bottom";
  return (
    <div className="page-nav">
      <button className="btn-icon" onClick={() => goPage(-1)} disabled={pageIdx === 0}
              aria-label={`Previous page${at}`}><IconLeft /></button>
      {/* the page's OWN number, not its position in the array - see the
          sort in the page body. They agree once sorted, and this stays
          correct if a page is ever missing from the middle. */}
      <span>{what ? `${what} page ` : "Page "}
            {examPages[pageIdx]?.page_number ?? pageIdx + 1} of {totalPages}</span>
      <button className="btn-icon" onClick={() => goPage(1)} disabled={pageIdx >= examPages.length - 1}
              aria-label={`Next page${at}`}><IconRight /></button>
      {studentName && (
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginLeft: "0.5rem" }}>
          {studentName}
        </span>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function ViewExamPage() {
  const params  = useParams();
  const router  = useRouter();
  const examId  = Number(params?.id ?? params?.exam_id ?? 0);

  // Exam
  const [exam,          setExam]          = useState<Exam | null>(null);
  const [loading,       setLoading]       = useState(true);
  const [loadError,     setLoadError]     = useState<string | null>(null);

  // Commented on 2026-09-4:
  // const [generatingKey, setGeneratingKey] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [showQuestionTypeModal, setShowQuestionTypeModal] = useState(false);
  // CHANGED 2026-11-01. Widened from "true_false" | "encircled". Since the
  // 2026-10-22 button removal the modal only ever sends "mixed", which that
  // union excluded - the type described a dialog that no longer exists.
  const [selectedQuestionType, setSelectedQuestionType] = useState<QuestionType | null>(null);

  // Page viewer
  const [pageIdx,     setPageIdx]     = useState(0);
  /* NEW 2026-11-24 - Ms. Melanie, requirement 10, SIXTH revision:
   *   "Previous and Next above the answer key, should only be applied on
   *    uploaded answer key and exam test paper pictures"
   *   "Previous and next below the answer key, should applicable on
   *    answer key"
   * So the two pagers move DIFFERENT things and need two indices. They
   * start together and drift only when she moves one. */
  const [keyPageIdx,  setKeyPageIdx]  = useState(0);
  const [examImgErr,  setExamImgErr]  = useState(false);
  const [paperImgErr, setPaperImgErr] = useState(false);

  // Selected paper
  const [selectedPaper,     setSelectedPaper]     = useState<Paper | null>(null);
  const [selectedPaperFull, setSelectedPaperFull] = useState<Paper | null>(null);
  const [loadingPaper,      setLoadingPaper]       = useState(false);

  // Grading
  const [checking, setChecking] = useState(false);

  /* NEW 2026-11-24 — Sir Alex Passion, 8:09 AM: "can you place a button that
   * will update (re-check) ALL test paper?"
   *
   * `recheckStop` is a REF, not state. The loop below reads it between
   * papers, and a state read inside a running async loop would see the
   * value captured when the loop started — the Stop button would do
   * nothing until the whole run finished, which is the opposite of a
   * Stop button. */
  const [recheckAsk,  setRecheckAsk]  = useState(false);
  const [recheckBusy, setRecheckBusy] = useState(false);
  const [recheckDone, setRecheckDone] = useState(0);
  const recheckStop = useRef(false);

  /* NEW 2026-12-03 - Grace: "an option if it's only a selected paper or all
     paper, then apply progress bar".

     `recheckIds` is the TICK-BOX state and nothing else. It is deliberately
     not `selectedPaper`, which is the paper open in the viewer on the right:
     those are two different kinds of selection on one screen, and conflating
     them would mean opening a paper to read it silently enlists it in the
     next re-check.

     A Set, always REPLACED rather than mutated - React compares by identity
     and a mutated Set would not re-render the ticks.

     `recheckTotal` is a snapshot taken when the run starts, not
     `papers.length`: the run covers the papers chosen at that moment, and a
     denominator that moved when a paper was added mid-run would make the bar
     go backwards. */
  const [recheckIds,     setRecheckIds]     = useState<Set<number>>(new Set());
  const [recheckTotal,   setRecheckTotal]   = useState(0);
  const [recheckCurrent, setRecheckCurrent] = useState<string | null>(null);

  // Delete confirm dialog
  const [deletingPaper, setDeletingPaper] = useState<Paper | null>(null);
  const [deleting,      setDeleting]      = useState(false);

  // Modals
  const [showAddPaper, setShowAddPaper] = useState(false);
  const [showBatchUpload, setShowBatchUpload] = useState(false);   // NEW 2026-11-12
  const [editingPaper, setEditingPaper] = useState<Paper | null>(null);

  // NEW 2026-11-12 — Excel export (Alex & Bancud, page 2 item 6)
  const [downloading,   setDownloading]   = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);

  const { papers, fetchPapers, deletePaper } = usePapers(examId);


  // ── Load exam ─────────────────────────────────────────────────────────────
  const loadExam = useCallback(async () => {
    if (!examId) return;
    const token = getToken();
    if (!token) { router.replace("/login"); return; }
    setLoading(true); setLoadError(null);
    try {
      const data = await examService.get(examId, token);
      setExam(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { router.replace("/login"); return; }
      setLoadError("Could not load exam. Create one from Manage Exams, and its answer key and test papers will appear here.");
    } finally { setLoading(false); }
  }, [examId, router]);

  useEffect(() => {
    if (!isAuthenticated()) { router.replace("/login"); return; }
    loadExam();
    fetchPapers();
  }, [loadExam, fetchPapers, router]);

  // ── Load full paper detail ────────────────────────────────────────────────
  const loadPaperDetail = useCallback(async (paper: Paper) => {
    setLoadingPaper(true); setPaperImgErr(false);
    const token = getToken();
    if (!token) { setLoadingPaper(false); return; }
    try {
      const full = await paperService.get(examId, paper.paper_id, token);
      setSelectedPaperFull(full);
    } catch {
      setSelectedPaperFull(null);
    } finally { setLoadingPaper(false); }
  }, [examId]);

  // ── Select paper row ──────────────────────────────────────────────────────
  const handleSelectPaper = useCallback(async (paper: Paper) => {
    if (selectedPaper?.paper_id === paper.paper_id) {
      setSelectedPaper(null); setSelectedPaperFull(null); return;
    }
    setSelectedPaper(paper); setSelectedPaperFull(null); setPageIdx(0);
    await loadPaperDetail(paper);
  }, [selectedPaper, loadPaperDetail]);

  // ── Edit paper ────────────────────────────────────────────────────────────
  const handleEditPaper = useCallback(async (paper: Paper) => {
    const token = getToken();
    if (!token) return;
    try {
      const full = await paperService.get(examId, paper.paper_id, token);
      setEditingPaper(full);
    } catch {
      setEditingPaper(paper);
    }
  }, [examId]);

  const handleEditSuccess = useCallback(async (msg: string) => {
    setEditingPaper(null);
    await fetchPapers();
    if (selectedPaper) {
      const token = getToken();
      if (token) {
        try {
          const updated = await paperService.get(examId, selectedPaper.paper_id, token);
          setSelectedPaper(updated); setSelectedPaperFull(updated);
        } catch {}
      }
    }
    setToast({ msg, type: "success" });
  }, [fetchPapers, selectedPaper, examId]);

  // ── Download the results as .xlsx ─────────────────────────────────────────
  // NEW 2026-11-12 (Alex & Bancud, page 2 item 6: "Results: Export -> to
  // Excel"). The workbook is built server-side, so this only has to carry the
  // token, hand the Blob to a synthetic anchor and say what went wrong.
  //
  // `finally`, not the end of `try`: an error must also clear the flag, or a
  // failed download leaves the button disabled and reading "Preparing…"
  // forever, with no way back except a page reload.
  const handleDownloadExcel = async () => {
    setDownloadError(null);
    setDownloading(true);
    try {
      await downloadExamXlsx(examId);
    } catch (e) {
      setDownloadError(downloadErrorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  // ── Delete paper — step 1: show confirm dialog ────────────────────────────
  const handleDeleteRequest = useCallback((paper: Paper) => {
    setDeletingPaper(paper);
  }, []);

  // ── Delete paper — step 2: confirmed ─────────────────────────────────────
  const handleDeleteConfirmed = async () => {
    if (!deletingPaper) return;
    setDeleting(true);
    try {
      await deletePaper(deletingPaper.paper_id);
      if (selectedPaper?.paper_id === deletingPaper.paper_id) {
        setSelectedPaper(null); setSelectedPaperFull(null);
      }
      setDeletingPaper(null);
      setToast({ msg: "Paper deleted successfully.", type: "success" });
    } catch {
      setDeletingPaper(null);
      setToast({ msg: "Something went wrong while deleting the paper. Please try again.", type: "error" });
    } finally { setDeleting(false); }
  };

  // ── Check / grade paper ───────────────────────────────────────────────────
  const handleCheckPaper = async () => {
    if (!selectedPaper) return;
    const token = getToken();
    if (!token) return;
    setChecking(true);
    try {
      const result = await paperService.grade(examId, selectedPaper.paper_id, token);
      await fetchPapers();
      const full = await paperService.get(examId, selectedPaper.paper_id, token);
      setSelectedPaper(full); setSelectedPaperFull(full);
      // Commented on 2026-09-23:
      // setToast({ msg: `Graded: ${result.correct} / ${result.total_items} (${result.score_percent}%)`, type: "success" });
      //
      // CHANGED 2026-11-11. `${result.correct} / ${result.total_items}` is the
      // FLOOR on a paper with items under review, announced as if it were the
      // result. MEASURED on the 2026-10-24 paper: it said "Graded: 11 / 19
      // (57.9%)" for a paper whose true score was 15, with four items pending
      // and nothing on screen to say so. GradeResponse has carried
      // max_possible / needs_review / is_final since that same day.
      const r = scoreFromGrade(result);
      const pct = formatPercent(r);
      setToast({
        msg: `Graded: ${formatScore(r)}${pct ? ` (${pct})` : ""}`
             + (r.isFinal ? "" : ` — ${r.needsReview} item(s) need your review`)
             + (result.warning ? ` — ${result.warning}` : ""),
        type: (result.warning || !r.isFinal) ? "error" : "success",
      });
    } catch (e: unknown) {
      setToast({ msg: e instanceof Error ? e.message : "Something went wrong while checking the paper. Please try again.", type: "error" });
    } finally { setChecking(false); }
  };

  /* ── Re-check EVERY paper ────────────────────────────────────────────────
   * NEW 2026-11-24 — Sir Alex Passion, Messenger, 8:09 AM:
   *
   *   "when the answer key was updated, how can u update the rest of the
   *    test paper at once without re-uploading each students paper? can you
   *    place a button that will update (re-check) ALL test paper?"
   *
   * NOT FOR THE CASCADE PATHS. Editing one key item, and importing a key
   * from an image, already re-check every paper from the STORED answers
   * with no OCR at all — see handleKeySaved and handleKeyImported above.
   * This is for the third path: Generate Answer Key calls
   * exam_service.reset_exam_paper_scores(), which DELETES the PaperScore
   * rows. student_answer goes with them, so no cascade is possible and
   * each paper has to be read again.
   *
   * SEQUENTIAL, NOT Promise.all. Each grade is an OCR run on the server;
   * firing twelve at once would queue them there anyway and the page would
   * have no honest progress to show. One at a time means `recheckDone` is
   * a fact rather than an estimate — the same distinction AddEditPaperModal
   * draws between its two bars.
   *
   * A FAILURE DOES NOT STOP THE RUN. One unreadable paper should not leave
   * the other eleven unchecked; it is counted and named at the end. */
  /* CHANGED 2026-12-03 - it takes a SCOPE now. Everything above still holds:
     sequential rather than Promise.all, and one failure does not stop the
     run.

     `papersInScope` rather than a filter written here. It drops ticked ids
     whose paper is gone, refuses to turn an empty selection into every
     paper, and is measured - see lib/recheckPlan.ts, which says why each of
     those matters more than it looks. */
  const handleRecheck = async (scope: RecheckScope) => {
    const token = getToken();
    if (!token) { router.replace("/login"); return; }
    const run = papersInScope(papers, recheckIds, scope);
    setRecheckAsk(false);
    /* Not an error and not a toast: the dialog's confirm button is disabled
       in this state, so arriving here means something changed underneath it
       - the one paper ticked was deleted in another tab while the dialog was
       open. Doing nothing is the right answer. */
    if (!canRun(run)) return;

    recheckStop.current = false;
    setRecheckBusy(true);
    setRecheckDone(0);
    setRecheckTotal(run.length);
    setRecheckCurrent(null);

    let done = 0, failed = 0, review = 0;
    for (const p of run) {
      if (recheckStop.current) break;
      /* Set BEFORE the await, so the bar names the paper being read rather
         than the one just finished. */
      setRecheckCurrent(paperLabel(p));
      try {
        const r = await paperService.grade(examId, p.paper_id, token);
        done++;
        if (!r.is_final) review++;
      } catch {
        failed++;
      }
      setRecheckDone(n => n + 1);
    }

    await fetchPapers();
    if (selectedPaper) {
      try {
        const updated = await paperService.get(examId, selectedPaper.paper_id, token);
        setSelectedPaper(updated); setSelectedPaperFull(updated);
      } catch {}
    }
    setRecheckBusy(false);
    setRecheckCurrent(null);

    setToast({
      msg: outcomeSummary({ done, failed, review, stopped: recheckStop.current }),
      type: (failed > 0 || review > 0 || recheckStop.current) ? "error" : "success",
    });
  };

  // ── Paper added ───────────────────────────────────────────────────────────
  const handlePaperAdded = async () => {
    await fetchPapers();
    setToast({ msg: "Paper added successfully.", type: "success" });
  };

  // ── A whole class uploaded ────────────────────────────────────────────────
  // NEW 2026-11-12. The modal has already reported per student in its own
  // table; this only reloads the list and repeats the one-line summary.
  //
  // `clean` is false when ANY paper failed or landed with only some of its
  // pages - a half-uploaded paper is counted as a problem even though its row
  // exists, because grading it would score against missing pages and report a
  // wrong number rather than an error.
  const handleBatchFinished = useCallback(async (summary: string, clean: boolean) => {
    await fetchPapers();
    setToast({ msg: summary, type: clean ? "success" : "error" });
  }, [fetchPapers]);

  // ── Answer key item corrected ─────────────────────────────────────────────
  // NEW 2026-11-11. The server has ALREADY re-checked every paper against the
  // new answer and re-totalled the affected students - that cascade is the
  // whole recommendation. Nothing is recomputed here; the scores on screen are
  // simply stale, so they are reloaded, and then what happened is SAID. A
  // silent recount is the thing both reviewers were complaining about.
  const handleKeySaved = useCallback(async (result: AnswerKeyUpdateResult) => {
    await loadExam();
    await fetchPapers();

    // The open paper's score may have moved too.
    if (selectedPaper) {
      const token = getToken();
      if (token) {
        try {
          const updated = await paperService.get(examId, selectedPaper.paper_id, token);
          setSelectedPaper(updated); setSelectedPaperFull(updated);
        } catch {}
      }
    }

    const bits: string[] = [`Item ${result.question_number} is now "${result.correct_answer}".`];
    if (result.papers_affected === 0) {
      bits.push("No papers have been checked against it yet.");
    } else {
      bits.push(`${result.papers_affected} paper(s) re-checked`);
      if (result.items_flipped > 0)      bits.push(`${result.items_flipped} answer(s) changed`);
      if (result.papers_rescored.length) bits.push(`${result.papers_rescored.length} score(s) updated`);
    }
    // A corrected key can push an item back INTO the review band - that is the
    // point of three-state grading - and a paper that was finished is then
    // unfinished again. Never let that happen quietly.
    const backToReview = result.papers_rescored.filter(p => p.was_checked && !p.now_checked).length;
    if (backToReview > 0) bits.push(`${backToReview} paper(s) need your review again`);

    setToast({ msg: bits.join(" · "), type: backToReview > 0 ? "error" : "success" });
  }, [loadExam, fetchPapers, selectedPaper, examId]);

    // ── A key rebuilt from an image ───────────────────────────────────────────
  // NEW 2026-11-12 (Alex, page 3). The server ran the SAME cascade as
  // handleKeySaved, once per item the teacher confirmed, so this reloads and
  // reports on exactly the same rules - including a paper going back to
  // needing review, which must never happen quietly.
  const handleKeyImported = useCallback(async (result: KeyImageApplyResult) => {
    await loadExam();
    await fetchPapers();

    if (selectedPaper) {
      const token = getToken();
      if (token) {
        try {
          const updated = await paperService.get(examId, selectedPaper.paper_id, token);
          setSelectedPaper(updated); setSelectedPaperFull(updated);
        } catch {}
      }
    }

    if (result.items_updated === 0) {
      setToast({ msg: "Nothing changed — the key already matched that image.", type: "success" });
      return;
    }

    const bits: string[] = [`${result.items_updated} answer(s) updated from the image.`];
    if (result.items_flipped > 0)   bits.push(`${result.items_flipped} marking(s) changed`);
    if (result.papers_rescored > 0) bits.push(`${result.papers_rescored} paper(s) re-scored`);
    if (result.skipped.length)      bits.push(`${result.skipped.length} item(s) skipped`);

    const backToReview = result.updated
      .flatMap(u => u.papers_rescored)
      .filter(p => p.was_checked && !p.now_checked).length;
    if (backToReview > 0) bits.push(`${backToReview} paper(s) need your review again`);

    setToast({ msg: bits.join(" · "), type: backToReview > 0 ? "error" : "success" });
  }, [loadExam, fetchPapers, selectedPaper, examId]);

  // ── One answer on ONE paper corrected ─────────────────────────────────────
  // NEW 2026-11-11. The mirror of handleKeySaved above, and the other half of
  // the same recommendation: that one cascades across every paper, this one
  // touches nothing but the paper in front of her.
  //
  // The server has ALREADY re-graded the item and re-totalled this paper, so
  // nothing is recomputed here - the numbers on screen are stale, they get
  // reloaded, and then what happened is SAID. `result.message` is used rather
  // than a sentence composed here, because the service already decides whether
  // the paper went back to unfinished and that must not be worded twice.
  const handleAnswerChanged = useCallback(async (result: PaperAnswerResult) => {
    await fetchPapers();
    const token = getToken();
    if (token && selectedPaper) {
      try {
        const updated = await paperService.get(examId, selectedPaper.paper_id, token);
        setSelectedPaper(updated); setSelectedPaperFull(updated);
      } catch {}
    }
    // An override CAN send a finished paper back to unfinished - correcting an
    // identification answer into the 0.40-1.0 band does exactly that - so the
    // toast goes red when it does. Same rule as handleKeySaved.
    setToast({ msg: result.message, type: result.is_final ? "success" : "error" });
  }, [fetchPapers, selectedPaper, examId]);

  // Commented on 2026-09-4:
  // ── Generate answer key ───────────────────────────────────────────────────
  // const handleGenerateKey = async () => {
  //   const currentExamPage = examPages[pageIdx];
  //   if (!currentExamPage) return;
  //   const token = getToken();
  //   if (!token) return;
  //   setGeneratingKey(true);
  //   try {
  //     await examService.generateAnswerKey(examId, currentExamPage.page_id, token);
  //     await loadExam();
  //     setToast({ msg: "The exam key has been successfully generated.", type: "success" });
  //   } catch {
  //     setToast({ msg: "We couldn't generate the exam key. Please try again.", type: "error" });
  //   } finally { setGeneratingKey(false); }
  // };
  // ── Generate answer key (open modal) ───────────────────────────────────
  const handleGenerateKey = () => {
    setShowQuestionTypeModal(true);
  };

  // ── Generate answer key with selected type ────────────────────────────
  // Commented on 2026-09-23:
  // const handleGenerateKeyWithType = async (questionType: "true_false" | "encircled") => {
  //   setShowQuestionTypeModal(false);
  //   const currentExamPage = examPages[pageIdx];
  //   if (!currentExamPage) return;
  //   const token = getToken();
  //   if (!token) return;
  //   setGeneratingKey(true);
  //   setSelectedQuestionType(questionType);
  //   try {
  //     await examService.generateAnswerKey(examId, currentExamPage.page_id, token, questionType);
  //     await loadExam();
  //     setToast({ msg: "The exam key has been successfully generated.", type: "success" });
  //   } catch {
  //     setToast({ msg: "We couldn't generate the exam key. Please try again.", type: "error" });
  //   } finally {
  //     setGeneratingKey(false);
  //     setSelectedQuestionType(null);
  //   }
  // };
     const handleGenerateKeyWithType = async (
      questionType: QuestionType,
      expectedItems: number | null = null,
      pointRanges: string[] = [],             // CHANGED 2026-11-21 — Alex page 13
    ) => {
      // CHANGED 2026-11-24 - the key pager's page, matching the card this
      // button lives in. See the note on AnswerKeyPanel's props.
      const currentPage = examPages[keyPageIdx];
      if (!currentPage) { setShowQuestionTypeModal(false); return; }
      const token = getToken();
      if (!token) { router.replace("/login"); return; }
      setGeneratingKey(true);
      setSelectedQuestionType(questionType);
      try {
        const res = await examService.generateAnswerKey(
          examId, currentPage.page_id, token, questionType, expectedItems, pointRanges);
        await loadExam();
        await fetchPapers();   // checked papers are reset when the key changes
        setToast({
          msg: res.warning ? `${res.message} ${res.warning}` : res.message,
          type: res.warning ? "error" : "success",
        });
      } catch (e: unknown) {
        setToast({ msg: e instanceof Error ? e.message : "We couldn't generate the exam key. Please try again.", type: "error" });
      } finally {
        setGeneratingKey(false);
        setSelectedQuestionType(null);
        setShowQuestionTypeModal(false);   // close AFTER it finishes, so the spinner shows
      }
    };

  // ── Page nav ──────────────────────────────────────────────────────────────
  // FIX 2026-11-01. The API does not promise an order for these, and on exam
  // 18 it returned page_number 2 first. Everything else on this screen reads
  // examPages[pageIdx].page_number - the image, the Generate dialog, the
  // "answer(s) on page N" footer - so those three agreed with each other and
  // the pager below, which printed pageIdx + 1, did not. The label read
  // "Page 1 of 2" above the sheet holding items 21-40.
  //
  // paper_pages is sorted for the same reason: currentPaperPage is taken at
  // the SAME pageIdx, so an unsorted paper would put the student's page 2
  // beside the exam's page 1.
  const examPages  = (exam?.pages ?? [])
    .slice().sort((a, b) => a.page_number - b.page_number);
  const paperPages = (selectedPaperFull?.paper_pages ?? [])
    .slice().sort((a, b) => a.page_number - b.page_number);
  const totalPages = Math.max(examPages.length, 1);

  /* NEW 2026-11-24 - the BOTTOM pager. No image-error reset: this one moves
   * no pictures, so there is no <img> whose onError flag could be stale. */
  const goKeyPage = (dir: 1 | -1) => {
    setKeyPageIdx(i => Math.min(Math.max(0, i + dir), examPages.length - 1));
  };

  const goPage = (dir: 1 | -1) => {
    setPageIdx(i => Math.min(Math.max(0, i + dir), examPages.length - 1));
    setExamImgErr(false); setPaperImgErr(false);
  };

  const currentExamPage  = examPages[pageIdx];
  /* NEW 2026-11-24 - requirement 10, sixth revision. The page whose ANSWER
   * KEY is listed, which is no longer the page whose picture is shown. */
  const currentKeyPage   = examPages[keyPageIdx];
  const currentPaperPage = paperPages[pageIdx];

  // FIX 2026-09-22: show only the answers of the page being viewed
  const currentPageKeys = (exam?.answer_keys ?? [])
    /* CHANGED 2026-11-24 - was currentExamPage. The grid is what the BOTTOM
       pager moves now; the pictures above it move on their own. */
    .filter(ak => !currentKeyPage || ak.page_id == null || ak.page_id === currentKeyPage.page_id)
    .slice()
    .sort((a, b) => a.question_number - b.question_number);

  // ── Loading / error ───────────────────────────────────────────────────────
  if (loading) return (
    <div className="dashboard-layout">
      <Navbar />
      <main className="main-content" style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
        <span className="spinner spinner-dark" />
        <span style={{ color: "var(--text-muted)" }}>Loading exam…</span>
      </main>
    </div>
  );

  if (loadError || !exam) return (
    <div className="dashboard-layout">
      <Navbar />
      <main className="main-content">
        <div className="alert alert-error" role="alert">{loadError ?? "Exam not found."}</div>
        <Button variant="secondary" onClick={() => router.push("/exams")}>← Back to Exams</Button>
      </main>
    </div>
  );

  return (
    <div className="dashboard-layout">
      <Navbar />
      <main className="main-content">

        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginBottom: "1rem" }}>
          <button className="btn-icon" onClick={() => router.push("/exams")} aria-label="Back" style={{ color: "var(--navy)" }}>
            <IconBack />
          </button>
          <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "1.5rem", fontWeight: 700, color: "var(--navy)", flex: 1, textAlign: "center" }}>
            {exam.exam_name}
          </h1>
        </div>

        {/* NEW 2026-11-04 (Doc Rubrica, consultation): Subject and Schedule, her
            "2 additional Fields in Exam Info Table".

            Both rows are ALWAYS shown, with an em dash when the value is null.
            Hiding the block when both are empty - which is what a `(exam.subject
            || exam.schedule) &&` guard does - is wrong here: the 7 exams created
            before the migration have NULL in both, so the teacher would see no
            Subject anywhere on this screen, click Edit Exam to change something
            else, and be stopped by "Subject is required." on a field they never
            knew the exam had. The dash is what tells them it exists and is not
            filled in yet. */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem 2rem",
                      marginBottom: "1rem", fontSize: "0.85rem" }}>
          <span>
            <span style={{ color: "var(--text-muted)" }}>Subject: </span>
            <span style={{ color: "var(--navy)", fontWeight: 600 }}>{exam.subject ?? "—"}</span>
          </span>
          <span>
            {/* CHANGED 2026-11-23 - "Section", not "Schedule".

                BEYOND Ms. Melanie's page 18, which names List of Students and
                Data Analytics and not this screen. It is here because Create
                Exam's box was relabelled Section this morning (requirement 1)
                and Data Analytics' row was relabelled this afternoon
                (requirement 8) - leaving this one saying Schedule means the
                teacher types a Section and reads it back as a Schedule two
                clicks later. Drop this edit if you would rather change only
                the screens she listed.

                THE LABEL CHANGES; THE FIELD DOES NOT. Still `exam.schedule`. */}
            <span style={{ color: "var(--text-muted)" }}>Section: </span>
            <span style={{ color: "var(--navy)", fontWeight: 600 }}>{exam.schedule ?? "—"}</span>
          </span>
        </div>

        {exam.description && (
          <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", marginBottom: "1.5rem", lineHeight: 1.6 }}>
            {exam.description}
          </p>
        )}

        {/* ── Exam section ── */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
          <p className="section-title" style={{ marginBottom: 0 }}>Exam</p>
          <Button variant="secondary" onClick={() => router.push(`/exams/${examId}/edit`)} style={{ fontSize: "0.82rem", padding: "0.4rem 0.9rem" }}>
            Edit Exam
          </Button>
        </div>

        {/* Side-by-side viewer */}
        <div className="page-viewer">
          <div className="page-viewer-slot">
            {currentExamPage && !examImgErr ? (
              <img src={imgUrl(currentExamPage.image_path)} alt={`Exam page ${currentExamPage.page_number}`}
                onError={() => setExamImgErr(true)}
                style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
            ) : (
              <span style={{ color: "var(--text-muted)", fontSize: "0.875rem" }}>
                {examPages.length === 0 ? "No pages uploaded" : "Page unavailable"}
              </span>
            )}
          </div>
          <div className="page-viewer-slot" style={{ flexDirection: "column", gap: "0.5rem" }}>
            {loadingPaper ? (
              <span className="spinner spinner-dark" aria-label="Loading paper…" />
            ) : selectedPaperFull && currentPaperPage && !paperImgErr ? (
              <>
                <img src={imgUrl(currentPaperPage.image_path)} alt={`Paper page ${currentPaperPage.page_number}`}
                  onError={() => setPaperImgErr(true)}
                  style={{ maxWidth: "100%", maxHeight: "90%", objectFit: "contain" }} />
                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{selectedPaper?.student_name}</span>
              </>
            ) : selectedPaper ? (
              <span style={{ fontSize: "0.875rem", color: "var(--text-muted)", textAlign: "center", padding: "0.5rem" }}>
                {paperImgErr ? "Image unavailable" : "No pages for this paper"}<br />
                <span style={{ fontSize: "0.78rem" }}>{selectedPaper.student_name}</span>
              </span>
            ) : (
              <span style={{ color: "var(--text-muted)", fontSize: "0.875rem" }}>Select test paper to check</span>
            )}
          </div>
        </div>

        {/* Page nav */}
        <PageNav examPages={examPages} pageIdx={pageIdx} totalPages={totalPages}
                 goPage={goPage} studentName={selectedPaper?.student_name ?? null}
                 where="top" />

        {/* ── Answer Key section ── */}
        <p className="section-title">Answer Key</p>
        <div className="page-viewer" style={{ marginBottom: "1.5rem" }}>
            <div className="page-viewer-slot" style={{ alignItems: currentPageKeys.length ? "flex-start" : "center", padding: currentPageKeys.length ? "1rem" : 0, overflowY: "auto" }}>
            {/* CHANGED 2026-11-11. The grid, the "N answer(s) on page N" line,
                Regenerate and the Generate fallback all moved into
                AnswerKeyPanel, which adds the inline edit. Nothing about this
                slot's layout changed - the panel renders the same two shapes
                this block did. */}
            <AnswerKeyPanel
              examId={examId}
              keys={currentPageKeys}
              /* CHANGED 2026-11-24 - the card shows the KEY pager's page, and
                 so does its Generate button. Decided with Grace: the button
                 is inside this card, so it regenerates the key in front of
                 her, even when the photograph above shows another page. */
              pageNumber={currentKeyPage?.page_number ?? 1}
              pageId={currentKeyPage?.page_id ?? 0}
              canGenerate={!!currentExamPage}
              generating={generatingKey}
              onGenerate={handleGenerateKey}
              onSaved={handleKeySaved}
              onImported={handleKeyImported}
              onError={msg => setToast({ msg, type: "error" })}
              /* NEW 2026-11-26 — Ms. Melanie, page 21 requirement 1: the
                 pager moves from below both cards to inside this one. It is
                 passed in rather than moved, because it reads keyPageIdx and
                 calls goKeyPage, which live here. */
              footer={examPages.length > 1 ? (
                <>
                  <PageNav examPages={examPages} pageIdx={keyPageIdx}
                           totalPages={totalPages} goPage={goKeyPage}
                           studentName={null} where="bottom"
                           what="Answer key" />
                  {/* The cost of decoupling the two pagers, said out loud.
                      The grid can list page 1 while the photographs show
                      page 2 — what she asked for on 2026-11-24, and also a
                      way to misread the screen. Shown only on drift. */}
                  {keyPageIdx !== pageIdx && (
                    <p role="status" style={{ fontSize: "0.75rem",
                                              color: "var(--text-muted)",
                                              textAlign: "center",
                                              margin: "0.3rem 0 0" }}>
                      The pictures above are showing page{" "}
                      {examPages[pageIdx]?.page_number ?? pageIdx + 1}.
                    </p>
                  )}
                </>
              ) : null}
            />
          </div>
          {/* <div className="page-viewer-slot" style={{ flexDirection: "column", gap: "0.75rem" }}>
            {selectedPaperFull && (selectedPaperFull.paper_scores ?? []).length > 0 ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "0.1rem 2rem", width: "100%", padding: "1rem", overflowY: "auto" }}>
                {(selectedPaperFull.paper_scores ?? []).slice().sort((a, b) => a.question_number - b.question_number).map(s => (
                  <div key={s.score_id} style={{ fontSize: "0.82rem", padding: "0.1rem 0", display: "flex", alignItems: "center", gap: "0.35rem" }}>
                    <span style={{ color: "var(--text-muted)", minWidth: 24 }}>{s.question_number}.</span>
                    <span style={{ fontWeight: 600, color: s.is_correct ? "var(--success)" : "var(--error)" }}>
                      {s.student_answer}
                    </span>
                  </div>
                ))}
              </div> */}
            <div className="page-viewer-slot" style={{ alignItems: selectedPaperFull && (selectedPaperFull.paper_scores ?? []).length > 0 ? "flex-start" : "center", padding: selectedPaperFull && (selectedPaperFull.paper_scores ?? []).length > 0 ? "1rem" : 0, overflowY: "auto" }}>
            {selectedPaperFull && (selectedPaperFull.paper_scores ?? []).length > 0 ? (
              /* CHANGED 2026-11-11. Two things this grid got wrong:
                   1. the colour came from `s.is_correct`, which is FALSE for an
                      item under REVIEW - so a pending item was painted the same
                      red as a wrong one, and the teacher had no way to tell
                      "the scanner is unsure" from "the student got it wrong";
                   2. nothing here was editable, so a letter item the scanner
                      read confidently and wrongly could not be corrected by
                      anybody - the 2026-10-24 "silent lost mark".
                 AnswerTable's grid layout renders the same two columns, the
                 same gap and the same numbering; the answer is now a button
                 and the colour comes from `verdict`. */
              <AnswerTable
                examId={examId}
                paperId={selectedPaperFull.paper_id}
                scores={selectedPaperFull.paper_scores ?? []}
                onChanged={handleAnswerChanged}
                layout="grid"
              />
            ) : selectedPaper ? (
              <Button variant="primary" onClick={handleCheckPaper} loading={checking} disabled={checking} style={{ width: "auto", padding: "0.65rem 1.5rem" }}>
                {checking ? "Checking…" : "Check Paper"}
              </Button>
            ) : (
              <span style={{ color: "var(--text-muted)", fontSize: "0.875rem" }}>Select test paper to check</span>
            )}
          </div>
        </div>


        {/* ── Test Papers section ── */}
        {/* RESTORED 2026-11-12. The heading and this outer row were lost when
            the Download button was pasted in: the inner button div replaced
            the whole block, taking `<p>Test Papers</p>` and the
            `justifyContent: "space-between"` with it, which is why the buttons
            sat on the LEFT with no title above the table. */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
          <p className="section-title" style={{ marginBottom: 0 }}>Test Papers</p>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            {downloadError && (
              <span role="alert" style={{ fontSize: "0.75rem", color: "var(--error)", maxWidth: 280, lineHeight: 1.25 }}>
                {downloadError}
              </span>
            )}
            {/* NEW 2026-11-23 - Ms. Melanie, page 18 requirement 7: "Add
                'Data Analytics' Option but no need to input info because the
                system should automatically get info of the exam under the
                Manage Exam currently viewing."

                MOVED HERE 2026-11-24, from beside Edit Exam. Her screenshot
                for this requirement is this screen with a red circle around
                an EMPTY SLOT in this row, immediately left of Download
                Excel. The first attempt put it beside Edit Exam and carried
                a comment arguing that this row was already too crowded for a
                fourth button - an argument about a row she had just drawn a
                circle in. The circle wins.

                It also reads better here than it did there: Download Excel
                and Data Analytics are both "what came out of this exam",
                while Edit Exam is "change this exam".

                The href is built by lib/analyticsLink.ts rather than written
                here, so the link and the code that reads it cannot disagree
                about the parameter's name. */}
            <Button variant="secondary" onClick={() => router.push(analyticsHref(examId))}
                    style={{ fontSize: "0.82rem", padding: "0.4rem 0.9rem" }}>
              Data Analytics
            </Button>
            {/* NEW 2026-11-12 (Alex & Bancud, page 2 item 6: "Results: Export ->
                to Excel"). SECONDARY so the two paper-adding buttons keep
                their order and "Add paper" keeps the rightmost, orange,
                most-reached-for slot it has today. */}
            {/* NEW 2026-11-24 — Sir Alex Passion, 8:09 AM. Only useful once there
                are papers, so it is hidden rather than disabled when there are
                none: a greyed button on an empty exam invites a click that can
                never do anything.

                WHILE RUNNING IT BECOMES THE STOP BUTTON, showing real progress.
                A separate Stop would be a fifth control in a row that already
                holds four, and the thing a teacher wants to click while a
                sixteen-minute job runs is the thing that started it. */}
            {papers.length > 0 && (
              <Button variant="secondary"
                      onClick={() => { if (recheckBusy) recheckStop.current = true;
                                      else setRecheckAsk(true); }}
                      style={{ fontSize: "0.82rem", padding: "0.4rem 0.9rem" }}>
                {/* CHANGED 2026-12-03. It no longer says "all", because it no
                    longer only does all; once rows are ticked it says how
                    many, so the count is visible before the dialog opens.
                    While running it is still the Stop button, and the
                    denominator is now the RUN's size rather than the exam's -
                    "Stop - 3 of 5" for a run of five. */}
                {recheckBusy
                  ? `Stop — ${recheckDone} of ${recheckTotal}`
                  : recheckIds.size > 0
                    ? `Re-check ${recheckIds.size} paper${recheckIds.size === 1 ? "" : "s"}`
                    : "Re-check papers"}
              </Button>
            )}
            <Button variant="secondary" onClick={handleDownloadExcel} disabled={downloading}
                    style={{ fontSize: "0.82rem", padding: "0.4rem 0.9rem" }}>
              {downloading ? "Preparing…" : "Download Excel"}
            </Button>
            {/* NEW 2026-11-12 (Alex & Bancud, page 2 item 7). SECONDARY styling
                and placed FIRST, so "Add paper" keeps the emphasis it has
                today: the batch is the faster path for a whole section, but
                adding one paper is still what a teacher reaches for most. */}
            <Button variant="secondary" onClick={() => setShowBatchUpload(true)} style={{ fontSize: "0.82rem", padding: "0.4rem 0.9rem" }}>
              Upload class papers
            </Button>
            <Button variant="secondary" onClick={() => setShowAddPaper(true)} style={{ fontSize: "0.82rem", padding: "0.4rem 0.9rem", borderColor: "var(--orange)", color: "var(--orange)" }}>
              Add paper
            </Button>
          </div>
        </div>

        {/* CHANGED 2026-11-11 - `totalItems` is the denominator for "score as
            X/Y"; the alphabetical sort is on by default inside the table.
            `exam` is non-null here: the `if (loadError || !exam)` guard above
            returns before this point. */}
        {/* NEW 2026-12-03 - Grace: "apply progress bar for rechecking as well
            like just like when you're uploading". The same bar as
            BatchUploadModal's, down to the 8px height and the orange fill,
            because they report the same thing at the same speed and two
            different-looking bars for one 40-seconds-a-page wait would read
            as two different kinds of progress.

            ABOVE THE TABLE rather than inside the dialog: the dialog closes
            when the run starts, and a sixteen-minute job needs somewhere to
            live that is not a modal. */}
        {recheckBusy && (
          <div style={{ marginBottom: "0.6rem" }}>
            <div role="progressbar" aria-valuemin={0} aria-valuemax={recheckTotal}
                 aria-valuenow={recheckDone} aria-label="Papers re-checked"
                 style={{ height: 8, borderRadius: 4, background: "var(--border)",
                          overflow: "hidden", margin: "0 0 0.4rem" }}>
              <div style={{
                height: "100%",
                width: `${recheckTotal ? (recheckDone / recheckTotal) * 100 : 0}%`,
                background: "var(--orange)", transition: "width 0.3s",
              }} />
            </div>
            <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: 0 }}>
              {progressLabel(recheckDone, recheckTotal, recheckCurrent)}
              <span style={{ color: "var(--orange)" }}> (about 40s a page)</span>
            </p>
          </div>
        )}

        <PapersTable
          papers={papers}
          selectedPaperId={selectedPaper?.paper_id ?? null}
          onSelect={handleSelectPaper}
          onEdit={handleEditPaper}
          onDelete={handleDeleteRequest}
          totalItems={exam.answer_keys?.reduce((n, k) => n + (k.points ?? 1), 0) || null}
          /* NEW 2026-12-03 - the tick-boxes. A new Set every time rather than
             a mutation, because React compares by identity. */
          selectedIds={recheckIds}
          onToggle={(id) => setRecheckIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
          })}
          onToggleAll={(on) => setRecheckIds(
            on ? new Set(papers.map(p => p.paper_id)) : new Set())}
        />

        {/* NEW 2026-11-24 — Sir Alex Passion, 8:09 AM.

            TWO THINGS THE TEACHER MUST KNOW BEFORE PRESSING YES, and the
            second matters more than the first.

            THE TIME is 40.1 s per page (THROUGHPUT-2026-10-23) — the same
            measured figure the class upload and the Add Paper estimate
            already quote. Nothing is re-uploaded; the photographs are
            already on the server. It is the READING that is redone.

            THE LOSS is that re-checking re-reads the paper, so it replaces
            paper_scores — including any answer corrected by hand through the
            answer table. Those corrections live in `student_answer`, which
            is exactly what a re-read overwrites. Editing a key ITEM instead
            cascades and preserves them; see PAPER-ANSWER-OVERRIDE-2026-11-11.
            A teacher who has corrected OCR errors by hand should be told
            that before, not after. */}
        {recheckAsk && (
          <RecheckDialog
            papers={papers}
            /* An array, not the Set: the component takes a plain list so it
               can be rendered in a bench without constructing one. */
            selectedIds={[...recheckIds]}
            pagesPerPaper={totalPages}
            onConfirm={handleRecheck}
            onCancel={() => setRecheckAsk(false)}
          />
        )}

        {/* ── Delete confirm dialog ── */}
        {deletingPaper && (
          <ConfirmDialog
            title="Delete Test Paper"
            message={`You are about to delete test paper "${deletingPaper.student_name}". Are you sure you want to continue?`}
            confirmLabel={deleting ? "Deleting…" : "Yes"}
            cancelLabel="No"
            onConfirm={handleDeleteConfirmed}
            onCancel={() => setDeletingPaper(null)}
            dangerous
          />
        )}

        {/* ── Modals ── */}
        {showAddPaper && (
          <AddEditPaperModal
            examId={examId}
            examPages={examPages.length || 1}
            onClose={() => setShowAddPaper(false)}
            onSuccess={handlePaperAdded}
          />
        )}

        {/* NEW 2026-11-12. Mounted only while open, so the roster and the
            exam's paper list are fetched fresh each time rather than going
            stale behind a hidden dialog. */}
        {showBatchUpload && (
          <BatchUploadModal
            examId={examId}
            onClose={() => setShowBatchUpload(false)}
            onFinished={handleBatchFinished}
          />
        )}

        {editingPaper && (
          <EditPaperModal
            paper={editingPaper}
            examId={examId}
            examPages={examPages.length || 1}
            onClose={() => setEditingPaper(null)}
            onSuccess={handleEditSuccess}
          />
        )}
        {/* Commented on 2026-09-23 */}
        {/* Question Type Modal
        <QuestionTypeModal
          isOpen={showQuestionTypeModal}
          onClose={() => setShowQuestionTypeModal(false)}
          onSelect={handleGenerateKeyWithType}
          loading={generatingKey}
        /> */}
        <QuestionTypeModal
          isOpen={showQuestionTypeModal}
          pageNumber={examPages[keyPageIdx]?.page_number}
          onClose={() => { if (!generatingKey) setShowQuestionTypeModal(false); }}
          onSelect={handleGenerateKeyWithType}
          loading={generatingKey}
        />
        {/* Toast */}
        {toast && <Toast msg={toast.msg} type={toast.type} onDone={() => setToast(null)} />}
      </main>
    </div>
  );
}