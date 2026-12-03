"use client";
/**
 * components/papers/RecheckDialog.tsx
 * ===================================
 * NEW 2026-12-03 — Grace: "Recheck Button should have an option if it's only
 * a selected paper or all paper."
 *
 * ITS OWN DIALOG, not ConfirmDialog. That component takes `message` as a
 * STRING and renders it in one <p>; this needs two radio options whose
 * counts, time estimate and warning all change as the teacher picks between
 * them. Widening ConfirmDialog to accept children would change every one of
 * its seven call sites' contract for the benefit of one of them.
 *
 * THE ARITHMETIC IS NOT IN HERE. Which papers a scope covers, how many of
 * them carry hand-typed answers, how long it will take and how each of those
 * is worded all live in lib/recheckPlan.ts, measured by
 * measure/2026-12-03_recheck_plan.mjs. This file is the markup and the one
 * piece of state - which radio is chosen.
 *
 * WHY THE WARNING IS RECOMPUTED PER SCOPE. Re-checking overwrites every
 * answer the teacher typed by hand. "3 of these 5 papers" and "All 28 of
 * these papers" are different sentences about different runs, and a teacher
 * choosing between the two options should see the cost of each as she
 * points at it - not one warning written for whichever was chosen first.
 *
 * NO IMPORTS BUT REACT AND THE LIB, so it can be rendered on its own in a
 * bench without the exam page, its hooks or its six other modals.
 */
import { useEffect, useRef, useState } from "react";
import {
  papersInScope, canRun, correctionWarning, estimateMinutes, scopeLabel,
  staleSelection, type RecheckPaper, type RecheckScope,
} from "@/lib/recheckPlan";

interface Props {
  /** Every paper in the exam, in the order the table holds them. */
  papers:        RecheckPaper[];
  /** The ticked ones. May contain ids whose paper has since been deleted. */
  selectedIds:   number[];
  /** The exam's page count — the estimate is per page, not per paper. */
  pagesPerPaper: number;
  onConfirm:     (scope: RecheckScope) => void;
  onCancel:      () => void;
}

const btn = {
  borderRadius: "50px", padding: "0.55rem 1.5rem", fontSize: "0.875rem",
  cursor: "pointer", fontFamily: "var(--font-body)",
} as const;

export default function RecheckDialog({
  papers, selectedIds, pagesPerPaper, onConfirm, onCancel,
}: Props) {
  const ticked = papersInScope(papers, selectedIds, "selected");
  const hasTicked = ticked.length > 0;

  /* Defaults to the ticked papers when there are any. A teacher who has just
     ticked three rows and pressed the button means those three; making her
     choose again would be asking a question she has answered. */
  const [scope, setScope] = useState<RecheckScope>(hasTicked ? "selected" : "all");
  const list = papersInScope(papers, selectedIds, scope);
  const minutes = estimateMinutes(list.length, pagesPerPaper);
  const warning = correctionWarning(list);
  const stale = staleSelection(papers, selectedIds);

  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const option = (value: RecheckScope, n: number, disabled: boolean) => (
    <label style={{
      display: "flex", alignItems: "flex-start", gap: "0.5rem",
      padding: "0.5rem 0.6rem", borderRadius: "var(--radius-sm)",
      border: `1.5px solid ${scope === value ? "var(--orange)" : "var(--border)"}`,
      background: scope === value ? "var(--orange-light)" : "transparent",
      cursor: disabled ? "not-allowed" : "pointer",
      opacity: disabled ? 0.55 : 1, marginBottom: "0.5rem",
    }}>
      <input type="radio" name="recheck-scope" value={value} disabled={disabled}
             checked={scope === value}
             onChange={() => setScope(value)}
             style={{ marginTop: "0.2rem" }} />
      <span>
        <span style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--navy)" }}>
          {scopeLabel(value, n)}
        </span>
        {disabled && (
          <span style={{ display: "block", fontSize: "0.75rem", color: "var(--text-muted)" }}>
            Tick the papers in the table first.
          </span>
        )}
      </span>
    </label>
  );

  return (
    <div
      role="alertdialog" aria-modal="true" aria-labelledby="recheck-title"
      onClick={e => { if (e.target === e.currentTarget) onCancel(); }}
      style={{
        position: "fixed", inset: 0, background: "rgba(10,20,40,0.45)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1200, backdropFilter: "blur(2px)", padding: "1rem",
      }}
    >
      <div style={{
        background: "var(--surface)", borderRadius: "var(--radius)",
        padding: "1.75rem 1.75rem 1.5rem", maxWidth: 460, width: "100%",
        boxShadow: "var(--shadow-lg)",
      }}>
        <p id="recheck-title" style={{
          fontWeight: 600, fontSize: "1rem", color: "var(--navy)",
          marginBottom: "0.8rem",
        }}>
          Re-check test papers
        </p>

        {option("selected", ticked.length, !hasTicked)}
        {option("all", papers.length, papers.length === 0)}

        {/* A tick whose paper is gone. Said rather than silently corrected:
            the teacher ticked five rows and four will be read, and she
            should know which number is the real one. */}
        {stale.length > 0 && (
          <p role="status" style={{
            fontSize: "0.75rem", color: "var(--text-muted)", margin: "0 0 0.6rem",
          }}>
            {stale.length} ticked {stale.length === 1 ? "paper is" : "papers are"} no
            longer in this exam and will be skipped.
          </p>
        )}

        <p style={{
          fontSize: "0.875rem", color: "var(--text-muted)", lineHeight: 1.55,
          margin: "0 0 0.8rem",
        }}>
          {list.length === 0
            ? "Nothing is selected, so there is nothing to re-check."
            : <>This reads {list.length === 1 ? "that paper" : `those ${list.length} papers`} again
               against the current answer key. Nothing is re-uploaded — the photos are already
               saved — but the reading takes about 40 seconds a page, so it may take around{" "}
               <strong style={{ color: "var(--navy)" }}>{minutes} minute{minutes === 1 ? "" : "s"}</strong>.
               You can stop it at any time.</>}
        </p>

        {/* THE WARNING THAT MATTERS MORE THAN THE TIME, and the reason this
            dialog counts at all. Re-checking replaces paper_scores, and a
            hand-typed answer lives in student_answer - exactly what a
            re-read overwrites. See PAPER-ANSWER-OVERRIDE-2026-11-11.md. */}
        {warning && (
          <p role="alert" style={{
            fontSize: "0.8rem", lineHeight: 1.55, color: "var(--navy)",
            background: "var(--orange-light)", border: "1px solid var(--orange)",
            borderRadius: "var(--radius-sm)", padding: "0.55rem 0.7rem",
            margin: "0 0 0.8rem",
          }}>
            {warning} Untick those papers if you want to keep what you typed.
          </p>
        )}

        {/* The cheaper path, offered rather than assumed. Editing one key
            ITEM cascades across every paper with no OCR at all and KEEPS
            hand corrections. */}
        <p style={{
          fontSize: "0.75rem", color: "var(--text-muted)", lineHeight: 1.5,
          margin: "0 0 1.2rem",
        }}>
          If you only changed one answer key item, close this and edit that item
          instead — that updates every paper straight away and keeps your
          corrections.
        </p>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
          <button
            ref={confirmRef}
            onClick={() => onConfirm(scope)}
            disabled={!canRun(list)}
            style={{
              ...btn,
              background: canRun(list) ? "var(--error)" : "var(--border)",
              color: canRun(list) ? "#fff" : "var(--text-muted)",
              border: "none", fontWeight: 600,
              cursor: canRun(list) ? "pointer" : "not-allowed",
            }}
          >
            {list.length === 0
              ? "Nothing to re-check"
              : `Yes, re-check ${list.length} paper${list.length === 1 ? "" : "s"}`}
          </button>
          <button onClick={onCancel} style={{
            ...btn, background: "transparent", color: "var(--navy)",
            border: "1.5px solid var(--border)", fontWeight: 500,
          }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
