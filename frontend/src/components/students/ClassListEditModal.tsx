"use client";
/**
 * components/students/ClassListEditModal.tsx
 * ==========================================
 * NEW 2026-11-29 — Ms. Melanie, Recommendations page 24 requirement 2.
 *
 *   "Please add options to Edit and Delete ..."
 *   "If you click the Edit Option, a New Window will pop-up to edit the info
 *    of Subject and Section Name. It will allow you to override the OLD
 *    Values with NEW Values. Then if you click the SAVE button. The new
 *    values will be SAVED. If you click CANCEL it will go back to the
 *    previous Page."
 *   "If you click the Delete Option, it will pop-up a message to the user
 *    'Are you sure you want to delete <List of Students under Computer
 *    Fundamentals / MWF 1:30 pm to 3:30 pm>?'"
 *
 * TWO DIALOGS IN ONE FILE because they are one feature: the pair of actions
 * on a list that already exists. ClassListPickerModal is the other half -
 * choosing or creating one - and the two are deliberately not merged, for
 * the reason its own header gives about SectionPickerModal.
 *
 * ────────────────────────────────────────────────────────────────────────
 * WHICH RULE THE SECTION BOX USES, AND WHY IT IS NOT THE PICKER'S
 * ────────────────────────────────────────────────────────────────────────
 * The picker validates Section with `checkSection`, which REFUSES A COLON.
 * This dialog uses `checkSchedule`, which allows one. That is a deliberate
 * difference and the reason is not style:
 *
 *   * the SERVER accepts a colon. schemas/class_list.py validates this
 *     field with check_schedule and says so in its header - "Schedule keeps
 *     its colon - _SCHEDULE_STRICT_MARKS adds ':' precisely so
 *     'MWF 7:30AM to 9:30AM' is expressible."
 *   * rows containing one EXIST. learnlens.tech holds "Computer
 *     Fundamentals / MWF 1:30 pm to 3:30 pm" today, and it is the list
 *     Ms. Melanie used for her own worked example of this dialog.
 *
 * So a Section box here validating the picker's way would refuse to save a
 * list that the database already holds and the API would have accepted -
 * the teacher opens Edit, changes nothing, presses SAVE, and is told no.
 * A browser rule stricter than the server's turns an existing row into one
 * nobody can touch.
 *
 * CREATE STEERING TOWARD BLOCK CODES AND EDIT ACCEPTING WHAT EXISTS is a
 * coherent pair: page 18 requirement 4 asked for sections like "comsci 1"
 * on NEW lists, and nothing asked for the old ones to become uneditable.
 *
 * TO MAKE EDIT MATCH THE PICKER INSTEAD, change SECTION_RULE below to
 *     (v: string) => checkSection(v, true)
 * and nothing else. It is one line, named, and on its own so that it can be.
 */
import { useMemo, useRef, useState } from "react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import type { ClassList } from "@/types/classList";
import { checkSchedule, checkSubject } from "@/lib/textField";
import { advanceOnEnter, makeFieldCheck } from "@/lib/formNav";

/** See the header. One line, deliberately. */
const SECTION_RULE = checkSchedule;

/** The screen's own sentence for a list, used in both dialogs and in the
 *  page heading. One spelling of it, so the confirmation names the list the
 *  same way the title above it does. */
export const listLabel = (l: ClassList): string =>
  `List of Students under ${l.subject} / ${l.schedule}`;

/** The rules collapse whitespace, so "English 101  " and "English 101" must
 *  not become two lists. Same tidy the picker applies before onCreate. */
const tidy = (v: string) => v.replace(/\s+/g, " ").trim();

interface EditProps {
  list:    ClassList;
  busy:    boolean;
  /** From the server — a 409 for a collision with another of their lists. */
  error:   string | null;
  onSave:  (subject: string, schedule: string) => void;
  onCancel: () => void;
}

export function ClassListEditModal(
  { list, busy, error, onSave, onCancel }: EditProps,
) {
  const [subject, setSubject]   = useState(list.subject);
  const [schedule, setSchedule] = useState(list.schedule);
  const [local, setLocal]       = useState<string | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);

  const save = () => {
    const s = checkSubject(subject);
    if (s) { setLocal(s); return; }
    const t = SECTION_RULE(schedule);
    if (t) { setLocal(t); return; }
    setLocal(null);
    onSave(tidy(subject), tidy(schedule));
  };

  /* The picker's rule, for the same reason and with the same two functions:
     Enter in a filled Subject moves to Section rather than running the whole
     dialog and complaining about the box below. Page 18 requirement 3. */
  const fieldCheck = useMemo(() => makeFieldCheck({
    "cle-subject": { check: checkSubject, show: setLocal },
    "cle-section": { check: SECTION_RULE, show: setLocal },
  }), []);

  const shown = local ?? error;

  return (
    <Modal title="Edit subject and section" onClose={busy ? () => {} : onCancel}>
      <p style={{ fontSize: "0.82rem", color: "var(--text-muted)",
                  margin: "0 0 1rem", lineHeight: 1.5 }}>
        {listLabel(list)}
        {typeof list.student_count === "number" && (
          <> — {list.student_count} student{list.student_count === 1 ? "" : "s"}.</>
        )}{" "}
        Renaming changes the heading only; nobody is added or removed.
      </p>

      {shown && (
        <div role="alert" className="alert alert-error"
             style={{ marginBottom: "0.9rem" }}>
          {shown}
        </div>
      )}

      <div
        ref={rowRef}
        /* ONE handler for the block, not one per box: advanceOnEnter needs
           to see both to know where the cursor goes next. */
        onKeyDown={e => {
          if (!advanceOnEnter(e, rowRef.current, ".form-input", fieldCheck)) {
            if (e.key === "Enter" && !busy) { e.preventDefault(); save(); }
          }
        }}
      >
        <label className="form-label" htmlFor="cle-subject">Edit Subject</label>
        <input
          id="cle-subject"
          className="form-input"
          autoFocus
          value={subject}
          disabled={busy}
          onChange={e => { setSubject(e.target.value); setLocal(null); }}
        />

        <label className="form-label" htmlFor="cle-section"
               style={{ marginTop: "0.7rem" }}>
          Edit Section
        </label>
        <input
          id="cle-section"
          className="form-input"
          value={schedule}
          disabled={busy}
          onChange={e => { setSchedule(e.target.value); setLocal(null); }}
        />
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end",
                    gap: "0.5rem", marginTop: "1.2rem" }}>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        {/* NOT disabled when nothing has changed. SAVE on an untouched
            dialog is the case her example walks through, it is harmless,
            and a greyed-out button with no explanation reads as a fault.
            The service excludes this row from its duplicate check precisely
            so this succeeds. */}
        <Button variant="primary" onClick={save} loading={busy} disabled={busy}>
          Save
        </Button>
      </div>
    </Modal>
  );
}

interface DeleteProps {
  list:      ClassList;
  busy:      boolean;
  error:     string | null;
  onConfirm: () => void;
  onCancel:  () => void;
}

export function ClassListDeleteModal(
  { list, busy, error, onConfirm, onCancel }: DeleteProps,
) {
  const n = list.student_count;
  return (
    <Modal title="Delete this list?" onClose={busy ? () => {} : onCancel}>
      {error && (
        <div role="alert" className="alert alert-error"
             style={{ marginBottom: "0.9rem" }}>
          {error}
        </div>
      )}

      {/* HER SENTENCE, with the list named in it rather than referred to.
          "Are you sure?" over a dialog that does not say what it is about is
          how the wrong list gets deleted. */}
      <p style={{ fontSize: "0.92rem", color: "var(--navy)", lineHeight: 1.55,
                  margin: "0 0 0.7rem" }}>
        Are you sure you want to delete{" "}
        <strong>{listLabel(list)}</strong>?
      </p>

      {/* The one thing a teacher will be afraid of, answered before they
          ask. It is the same promise the table footer on this screen
          already makes about removing one student, and the same words the
          server replies with. */}
      <p style={{ fontSize: "0.8rem", color: "var(--text-muted)",
                  lineHeight: 1.5, margin: "0 0 1.2rem" }}>
        {typeof n === "number" && n > 0
          ? `The ${n} student${n === 1 ? "" : "s"} on it stay on the school `
            + "roster, and their test papers and scores are untouched. Only "
            + "the list itself goes."
          : "The students stay on the school roster, and their test papers "
            + "and scores are untouched. Only the list itself goes."}
      </p>

      <div style={{ display: "flex", justifyContent: "flex-end",
                    gap: "0.5rem" }}>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          No
        </Button>
        <Button variant="primary" onClick={onConfirm}
                loading={busy} disabled={busy}
                style={{ background: "#b42318", borderColor: "#b42318" }}>
          Yes, delete
        </Button>
      </div>
    </Modal>
  );
}
