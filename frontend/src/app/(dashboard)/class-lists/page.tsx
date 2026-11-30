"use client";
/**
 * app/(dashboard)/class-lists/page.tsx
 * ====================================
 * NEW 2026-11-17 — Recommendations page 7, "List of Students".
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Navbar from "@/components/ui/Navbar";
import Button from "@/components/ui/Button";
import ClassListPickerModal from "@/components/students/ClassListPickerModal";
// NEW 2026-11-29 — Ms. Melanie, page 24 requirement 2: Edit and Delete on
// a list that already exists. listLabel comes with them so the heading and
// the delete confirmation name the list with the same sentence.
import {
  ClassListEditModal, ClassListDeleteModal, listLabel,
} from "@/components/students/ClassListEditModal";
import { classListService } from "@/services/classListService";
import { studentService } from "@/services/studentService";
import type { ClassList } from "@/types/classList";
import type { Student } from "@/types/student";
import { getToken, isAuthenticated } from "@/lib/auth";
import Link from "next/link";
// NEW 2026-11-22 — Alex, Recommendations page 15. One module so this screen
// and the student record cannot disagree about the parameter they pass.
import {
  readParam, pickList, studentHref, backToListHref, LIST_PARAM,
} from "@/lib/classListReturn";
// NEW 2026-11-24 — Ms. Melanie, page 18 requirement 3, which names "List of
// Students in Manage Exam".
import { advanceOnEnter } from "@/lib/formNav";
// NEW 2026-11-24 — Ms. Melanie, page 18 requirement 3, fourth revision:
// "Application (with Existing Blank Validations, and Special Characters)".
// Add Paper already checks this exact field with this exact function;
// this screen typed it straight into a lookup.
import { checkStudentNumber } from "@/lib/textField";

const IconTrash = () => (
  <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
  </svg>
);

/** How long after the last keystroke the number is looked up. */
const LOOKUP_DELAY_MS = 400;

export default function ClassListsPage() {
  const router = useRouter();

  const [lists, setLists] = useState<ClassList[]>([]);
  const [listsLoading, setListsLoading] = useState(true);
  const [active, setActive] = useState<ClassList | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [members, setMembers] = useState<Student[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [query, setQuery] = useState("");

  /* NEW 2026-11-30 — Ms. Melanie, Recommendations page 27 requirement 1:
     "Total Number of Students: <Total Number>".

     NOT members.length. That array is whatever the SEARCH BOX left behind -
     type three letters and it drops to two - and a total that falls as you
     type is not a total. This is fetched unfiltered, once per list, and
     refreshed after an add or a remove. */
  const [total, setTotal] = useState<number | null>(null);

  const [number, setNumber] = useState("");
  const [found, setFound] = useState<Student | null>(null);
  const [lookupMsg, setLookupMsg] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* NEW 2026-11-29 — page 24 requirement 2. One busy flag and one error
     slot for both dialogs: only one can be open at a time, and a second
     pair would be two things to remember to clear. */
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const seq = useRef(0);

  /* NEW 2026-11-24 — requirement 3, and the interesting case on this screen.
   *
   * The Add-a-student row has ONE typable box, Student No.; the four beside
   * it are read-only and filled from the roster. lib/formNav.ts skips
   * read-only targets, so advanceOnEnter finds nothing to move to and returns
   * false — and Enter still Adds, exactly as it did before.
   *
   * It is wired anyway, scoped to THIS ROW, for two reasons. The row is
   * where her rule applies if a typable box is ever added beside the number,
   * and scoping it here keeps Enter from jumping to the Search box further
   * down the page, which is what an unscoped walk would do. */
  const addRowRef = useRef<HTMLDivElement>(null);

  /* NEW 2026-11-22 — Alex, Recommendations page 15.
   *
   *   "After clicking this 'Back to List of Students', can it go back to the
   *    previous screen accessed ... Not this screen [the empty picker]"
   *
   * `active` lives in component state, and opening a student record unmounts
   * this page — so coming back always started over at the picker. The back
   * button now returns to /class-lists?list=N and this reads it.
   *
   * ONCE PER MOUNT, guarded by the ref. Without the guard, "Change subject /
   * section" would set `active` to null and this effect would put the same
   * list straight back. (That button was relabelled from "schedule" to
   * "section" on 2026-11-23 — Melanie page 18 requirement 5 — and this
   * sentence quotes it, so it moved too.) */
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current || listsLoading || lists.length === 0) return;
    restored.current = true;
    const want = pickList(readParam(window.location.search, LIST_PARAM), lists);
    if (want) setActive(want);
  }, [lists, listsLoading]);

  useEffect(() => {
    if (!isAuthenticated()) { router.replace("/login"); return; }
    const token = getToken();
    if (!token) { router.replace("/login"); return; }
    let alive = true;
    classListService.list(token)
      .then(rows => { if (alive) setLists(rows); })
      .catch(() => { if (alive) setError("Could not load your lists."); })
      .finally(() => { if (alive) setListsLoading(false); });
    return () => { alive = false; };
  }, [router]);

  /* The unfiltered count. A second small request rather than reusing
     loadMembers' result, because that one carries the query - and a count
     derived from a filtered list is the bug this exists to avoid. */
  const loadTotal = useCallback(async (listId: number) => {
    const token = getToken();
    if (!token) return;
    try {
      const detail = await classListService.get(listId, token);
      setTotal(detail.students.length);
    } catch {
      // The roster below reports its own failure; a missing total must not
      // put a second error banner on the screen for one cause.
      setTotal(null);
    }
  }, []);

  useEffect(() => {
    if (!active) { setTotal(null); return; }
    void loadTotal(active.class_list_id);
  }, [active, loadTotal]);

  const loadMembers = useCallback(async (listId: number, q: string) => {
    const token = getToken();
    if (!token) return;
    setMembersLoading(true);
    try {
      const detail = await classListService.get(listId, token, q || undefined);
      setMembers(detail.students);
    } catch {
      setError("Could not load that list.");
    } finally { setMembersLoading(false); }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadMembers(active.class_list_id, query);
  }, [active, query, loadMembers]);

  /* Page 7's auto-fill. */
  useEffect(() => {
    const raw = number.trim();
    if (!raw) { setFound(null); setLookupMsg(null); return; }

    /* NEW 2026-11-24 — requirement 3, fourth revision: "with Existing Blank
       Validations, and Special Characters".

       This box had NO character check. Whatever was typed went straight to
       studentService.lookup() 400ms later, so "@@@" was a network round trip
       that came back "No student with that number has been added yet." — a
       wrong answer to the wrong question, when the real answer is that it is
       not a student number at all.

       checkStudentNumber is the SAME function AddEditPaperModal.tsx already
       uses on the same field. The two screens disagreeing about what a valid
       student number looks like was the defect; one function is the fix. */
    const badNumber = checkStudentNumber(raw);
    if (badNumber) {
      setFound(null); setLookupMsg(badNumber); setLookingUp(false);
      return;
    }

    const mine = ++seq.current;
    setLookingUp(true);
    const t = setTimeout(async () => {
      const token = getToken();
      if (!token) return;
      try {
        const s = await studentService.lookup(raw, token);
        if (mine !== seq.current) return;
        setFound(s); setLookupMsg(null);
      } catch (e: unknown) {
        if (mine !== seq.current) return;
        setFound(null);
        setLookupMsg(e instanceof Error ? e.message
          : "No student with that number has been added yet.");
      } finally {
        if (mine === seq.current) setLookingUp(false);
      }
    }, LOOKUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [number]);

  const handleCreate = async (subject: string, schedule: string) => {
    const token = getToken();
    if (!token) return;
    setCreating(true); setPickerError(null);
    try {
      const row = await classListService.create({ subject, schedule }, token);
      setLists(prev => [...prev, row]);
      setActive(row);
      router.replace(backToListHref(row.class_list_id));   // NEW 2026-11-22
    } catch (e: unknown) {
      setPickerError(e instanceof Error ? e.message : "Could not create that list.");
    } finally { setCreating(false); }
  };

  const handleAdd = async () => {
    if (!active) return;

    /* NEW 2026-11-24 — requirement 3, fourth revision: "with Existing Blank
       Validations". Add used to `return` on an empty box and say NOTHING, so
       pressing it — or pressing Enter, which this row routes to Add — looked
       like a broken button. Every other screen on her list names the field
       it wants; this one now does too. */
    const raw = number.trim();
    if (!raw) {
      setLookupMsg("Please enter a student number.");
      return;
    }

    /* Belt and braces: `found` is already null for anything the lookup
       effect's check rejected, so this cannot currently fire. It is here
       because that guard lives in a DEBOUNCED effect, and an Add pressed
       inside the 400ms window would otherwise post an unchecked value. */
    const badNumber = checkStudentNumber(raw);
    if (badNumber) { setLookupMsg(badNumber); return; }

    if (!found) {
      setLookupMsg(lookingUp
        ? "Still looking that number up — try again in a moment."
        : "No student with that number has been added yet.");
      return;
    }
    const token = getToken();
    if (!token) return;
    setAdding(true); setError(null);
    try {
      const r = await classListService.addStudent(
        active.class_list_id, number.trim(), token);
      setNotice(r.message);
      setNumber(""); setFound(null); setLookupMsg(null);
      await loadMembers(active.class_list_id, query);
      void loadTotal(active.class_list_id);          // NEW 2026-11-30
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not add that student.");
    } finally { setAdding(false); }
  };

  const handleRemove = async (s: Student) => {
    if (!active) return;
    const token = getToken();
    if (!token) return;
    setError(null);
    try {
      const r = await classListService.removeStudent(
        active.class_list_id, s.student_id, token);
      setNotice(r.message);
      await loadMembers(active.class_list_id, query);
      void loadTotal(active.class_list_id);          // NEW 2026-11-30
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not remove that student.");
    }
  };

  /* NEW 2026-11-29 — page 24 requirement 2, Edit.
   *
   * `setActive(row)` as well as updating `lists`: the heading, the delete
   * confirmation and the picker all read the subject and section, and
   * leaving `active` on the old values would rename the dropdown while the
   * page above it still said the old name. */
  const handleEditSave = async (subject: string, schedule: string) => {
    if (!active) return;
    const token = getToken();
    if (!token) return;
    setActionBusy(true); setActionError(null);
    try {
      const row = await classListService.update(
        active.class_list_id, { subject, schedule }, token);
      setLists(prev => prev.map(l =>
        l.class_list_id === row.class_list_id ? row : l));
      setActive(row);
      setEditing(false);
      setNotice(`Renamed to ${row.subject} / ${row.schedule}.`);
    } catch (e: unknown) {
      // 409 when the new values collide with ANOTHER of their lists. The
      // server's sentence names the one it clashed with, so it is shown as
      // it came rather than replaced with a generic failure.
      setActionError(e instanceof Error ? e.message
        : "Could not save those changes.");
    } finally { setActionBusy(false); }
  };

  /* NEW 2026-11-29 — page 24 requirement 2, Delete.
   *
   * Afterwards `active` is null, which is what puts the picker back up -
   * the same state "Change subject / section" leaves the page in. The URL
   * parameter goes with it, because a refresh must not try to restore a
   * list that is no longer there. */
  const handleDelete = async () => {
    if (!active) return;
    const token = getToken();
    if (!token) return;
    setActionBusy(true); setActionError(null);
    try {
      const r = await classListService.remove(active.class_list_id, token);
      const gone = active.class_list_id;
      setLists(prev => prev.filter(l => l.class_list_id !== gone));
      setDeleting(false);
      setActive(null);
      setMembers([]);
      setQuery("");
      setNotice(r.message);
      router.replace("/class-lists");
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message
        : "Could not delete that list.");
    } finally { setActionBusy(false); }
  };

  /* CHANGED 2026-11-23 — Ms. Melanie, page 18 requirement 5: the heading
   * reads Section, not Schedule. `active.schedule` is still the field it
   * reads from — see the note in ClassListPickerModal.tsx.
   *
   * WHAT THIS DOES NOT FIX, and should be said out loud: rows created BEFORE
   * today hold a schedule in that column ("THS - 1:30pm to 3:30pm"), so this
   * heading will read "List of Students under Computer Fundamentals /
   * THS - 1:30pm to 3:30pm" until someone edits the list. Renaming a column
   * does not rewrite what is in it. Ms. Melanie may want those rows retyped
   * before the defence; that is a decision, not a migration. */
  const title = active ? listLabel(active) : "List of Students";

  return (
    <div className="dashboard-layout">
      <Navbar />
      <main className="main-content">
        {/* NEW 2026-11-29 — page 24 requirement 2. Top right of the
            heading, which is where she circled them: Edit in red, Delete in
            blue. Only once a list is open, because there is nothing to edit
            or delete until one is. The same size and variant as Data
            Analytics' own header actions. */}
        <div style={{ display: "flex", justifyContent: "space-between",
                      alignItems: "flex-start", gap: "1rem" }}>
          <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "1.5rem",
                       fontWeight: 700, color: "var(--navy)", marginBottom: "0.25rem" }}>
            {title}
          </h1>
          {active && (
            <div style={{ display: "flex", gap: "0.5rem", flexShrink: 0 }}>
              <Button variant="secondary"
                      onClick={() => { setEditing(true); setActionError(null); }}
                      style={{ width: "auto", fontSize: "0.82rem",
                               padding: "0.4rem 0.9rem" }}>
                Edit
              </Button>
              <Button variant="secondary"
                      onClick={() => { setDeleting(true); setActionError(null); }}
                      style={{ width: "auto", fontSize: "0.82rem",
                               padding: "0.4rem 0.9rem", color: "#b42318" }}>
                Delete
              </Button>
            </div>
          )}
        </div>
        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "1.25rem" }}>
          The student number is what links a test paper to a student — write it
          on the paper and name the photo after it.
        </p>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: "1rem" }}>
            {error}
          </div>
        )}
        {notice && (
          <div className="alert alert-success" role="status" style={{ marginBottom: "1rem" }}>
            {notice}
          </div>
        )}

        {active && (
          <>
            {/* NEW 2026-11-30 — page 27 requirement 1, where the red
                arrow points: above "Add a student", below the subtitle. */}
            <p style={{ fontSize: "0.9rem", color: "var(--navy)",
                        margin: "0 0 1rem" }}>
              Total Number of Students:{" "}
              <strong>{total === null ? "—" : total}</strong>
            </p>

            <p className="section-title">Add a student</p>
            <div ref={addRowRef}
                 /* NEW 2026-11-24 — requirement 3. Returns false on the only
                    typable box, so this reads as "Enter adds the student",
                    which is what it did before and what a teacher expects. */
                 onKeyDown={e => { if (!advanceOnEnter(e, addRowRef.current)) {
                   if (e.key === "Enter") { e.preventDefault(); void handleAdd(); }
                 } }}
                 style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap",
                          alignItems: "flex-start", marginBottom: "1.5rem" }}>
              <div style={{ flex: "0 1 180px" }}>
                <label className="form-label" htmlFor="cl-number">
                  Student No.
                  <span aria-hidden="true" style={{ color: "var(--error)" }}> *</span>
                </label>
                <input
                  id="cl-number"
                  className="form-input"
                  /* NEW 2026-11-24 — requirement 3: the cursor starts here. */
                  autoFocus
                  value={number}
                  placeholder="2021-00000123"
                  aria-required="true"
                  aria-invalid={!!lookupMsg}
                  style={lookupMsg ? { borderBottomColor: "var(--error)" } : undefined}
                  onChange={e => setNumber(e.target.value)}
                  /* The Enter handler moved to the row above on 2026-11-24, so
                     there is ONE rule for this row rather than one per box. */
                />
              </div>

              {/* READ-ONLY, always. This screen cannot create a student. */}
              {([
                ["Last Name", found?.last_name],
                ["First Name", found?.first_name],
                ["Middle Name", found?.middle_name],
                ["Section", found?.section],
              ] as const).map(([label, value]) => (
                <div key={label} style={{ flex: "0 1 160px" }}>
                  <label className="form-label">{label}</label>
                  <input
                    className="form-input"
                    value={value ?? ""}
                    readOnly
                    disabled
                    aria-label={`${label}, filled in from the school roster`}
                    placeholder={lookingUp ? "…" : "—"}
                  />
                </div>
              ))}

              <div style={{ display: "flex", gap: "0.5rem", marginTop: "1.6rem" }}>
                <Button variant="primary" onClick={handleAdd}
                        loading={adding} disabled={adding || !found}
                        style={{ width: "auto", padding: "0.55rem 1.2rem" }}>
                  Add
                </Button>
              </div>
            </div>

            {lookupMsg && (
              <p role="alert" style={{ color: "var(--error)", fontSize: "0.78rem",
                                       marginTop: "-1.1rem", marginBottom: "1.2rem" }}>
                {lookupMsg}
              </p>
            )}

            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap",
                          marginBottom: "0.6rem" }}>
              <input className="form-input" value={query} style={{ flex: "1 1 220px" }}
                     onChange={e => setQuery(e.target.value)}
                     placeholder="Search name or number"
                     aria-label="Search this list" />
            </div>

            <div className="table-wrapper">
              <table aria-label="Students on this list">
                <thead>
                  <tr>
                    <th style={{ width: 160 }}>Student No.</th>
                    <th>Last Name</th>
                    <th>First Name</th>
                    <th style={{ width: 130 }}>Middle Name</th>
                    <th style={{ width: 140 }}>Section</th>
                    <th style={{ width: 70 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {membersLoading ? (
                    <tr><td colSpan={6} style={{ textAlign: "center", padding: "2rem",
                                                 color: "var(--text-muted)" }}>Loading…</td></tr>
                  ) : members.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: "center", padding: "2rem",
                                                 color: "var(--text-muted)" }}>
                      {query ? "No students match that."
                             : "Nobody on this list yet. Add one by student number above."}
                    </td></tr>
                  ) : members.map(s => (
                    <tr key={s.student_id}>
                      {/* NEW 2026-11-17 — Recommendations page 11: clicking the
                      Student No. opens that student's exam record. */}
                      <td style={{ fontWeight: 600 }}>
                        {/* CHANGED 2026-11-22 — Alex page 15: the link says
                            which list it was opened from, so the record's
                            back button can return to it. */}
                        <Link href={studentHref(s.student_id, active?.class_list_id ?? null)}
                              style={{ color: "var(--navy)", textDecoration: "underline" }}>
                          {s.student_number}
                        </Link>
                      </td>
                      <td>{s.last_name}</td>
                      <td>{s.first_name}</td>
                      <td style={{ color: "var(--text-muted)" }}>{s.middle_name ?? "—"}</td>
                      <td style={{ color: "var(--text-muted)" }}>{s.section ?? "—"}</td>
                      <td>
                        <Button variant="danger-icon" onClick={() => handleRemove(s)}
                                aria-label={`Remove ${s.last_name}, ${s.first_name} from this list`}
                                title="Remove from this list only">
                          <IconTrash />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {members.length > 0 && (
              <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "0.5rem" }}>
                {members.length} student{members.length === 1 ? "" : "s"} on this list.
                Removing one here leaves them on the school roster.
              </p>
            )}
          </>
        )}

        {/* "Add also back button at the bottom (Back to Manage Exams)" —
            page 7, and the same button Data Analytics already has. */}
        <div style={{ marginTop: "1.5rem", display: "flex", gap: "0.5rem" }}>
          <Button variant="secondary" onClick={() => router.push("/exams")}>
            ← Back to Manage Exams
          </Button>
          {active && (
            /* CHANGED 2026-11-22 — Alex page 15. router.replace as well as
               setActive: the parameter has to go too, or a refresh would
               restore the list the teacher has just cleared. replace, not
               push, so this does not become a history entry that Back walks
               into. */
            <Button variant="secondary"
                    onClick={() => { setActive(null); setNotice(null); router.replace("/class-lists"); }}
                    style={{ width: "auto" }}>
              Change subject / section
            </Button>
          )}
        </div>

        {active && editing && (
          <ClassListEditModal
            list={active}
            busy={actionBusy}
            error={actionError}
            onSave={handleEditSave}
            onCancel={() => { setEditing(false); setActionError(null); }}
          />
        )}

        {active && deleting && (
          <ClassListDeleteModal
            list={active}
            busy={actionBusy}
            error={actionError}
            onConfirm={handleDelete}
            onCancel={() => { setDeleting(false); setActionError(null); }}
          />
        )}

        {active === null && (
          <ClassListPickerModal
            lists={lists}
            loading={listsLoading}
            busy={creating}
            error={pickerError}
            onCancel={() => router.push("/exams")}
            onPickExisting={l => {
              // CHANGED 2026-11-22 — Alex page 15. Put the choice in the URL
              // as soon as it is made, so a refresh keeps the roster and the
              // address bar always says which list is on screen.
              setActive(l); setPickerError(null);
              router.replace(backToListHref(l.class_list_id));
            }}
            onCreate={handleCreate}
          />
        )}
      </main>
    </div>
  );
}