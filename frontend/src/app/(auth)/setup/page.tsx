"use client";
/**
 * CHANGED 2026-10-05:
 *  - Continue / Skip now go to /exams. The /college screens were removed, so
 *    sending a new teacher there was a 404.
 *  - "STEP 1 OF 2" is now just "PROFILE" with one dot — there is no step 2.
 *  - Year Level added. It saves to user_profiles.year_level (migration
 *    2026-10-04_year_level.sql) and is the teacher's default year, editable
 *    later on the Edit Profile page.
 */
import { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { profileService } from "@/services/profileService";
import {
  College,
  YearLevel,   // the lists now come from useReferenceLists()
} from "@/types/profile";
import { useReferenceLists } from "@/hooks/useReferenceLists";
import { getToken, isAuthenticated } from "@/lib/auth";
import { checkPersonName, checkPosition, looksMiscased, tidyName }
  from "@/lib/personName";
// NEW 2026-11-24 — Ms. Melanie, page 18 requirement 3, which names "Set Up".
import { advanceOnEnter, makeFieldCheck } from "@/lib/formNav";

export default function ProfileSetupPage() {
  const router  = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  /* NEW 2026-11-24 — requirement 3. The walk is scoped to this card and uses
   * the DEFAULT selector, not ".form-input": this screen's boxes are
   * `.field input` and its three dropdowns are plain `<select>`s, and she
   * asks for the succeeding input box, which on this screen includes them.
   * The avatar's file input is display:none, and lib/formNav.ts skips
   * anything with no offsetParent, so Enter cannot land on it. */
  const cardRef = useRef<HTMLDivElement>(null);

  const [firstName,     setFirstName]     = useState("");
  const [lastName,      setLastName]      = useState("");
  const [college,       setCollege]       = useState<College | "">("");
  // NEW 2026-11-14 - see hooks/useReferenceLists.ts.
  const lists = useReferenceLists();
  const [course,        setCourse]        = useState("");
  const [year,          setYear]          = useState<YearLevel | "">("");   // Added 2026-10-05
  const [position,      setPosition]      = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarFile,    setAvatarFile]    = useState<File | null>(null);
  const [saving,        setSaving]        = useState(false);
  const [error,         setError]         = useState<string | null>(null);

  /* CHANGED 2026-12-06 - Ms. Melanie, Recommendations page 25 requirement 1:
     "during first login of Teacher's ID. Automatic, the name of the teacher
     'First Name' and 'Last Name' will be automatically populated".

     NOTHING NEW IS STORED FOR THIS. The administrator types both names into
     Manage Users and admin_user_service.create_user writes them into
     user_profiles in the same transaction as the account; GET /api/profile
     has returned them ever since, which is how the sidebar can show a name
     before the teacher has been anywhere. This page just never asked - it
     started both boxes empty and made her retype what the system already
     had. These are the same two lines Edit Profile has run since 1 October.

     ONLY THE TWO NAMES. Prefilling `college` from here would fire the reset
     effect below and wipe `course` on the way in; that is a bigger change
     with a trap in it, and it is not what the requirement asks for.

     `prev || ...` so a slow response cannot overwrite what the teacher has
     already started typing.

     THE CATCH IS DELIBERATELY SILENT. A profile that will not load leaves
     the boxes empty, which is precisely what they were before today. A red
     banner over a new teacher's first screen - on a form that works - would
     report a problem she does not have. */
  useEffect(() => {
    if (!isAuthenticated()) { router.replace("/login"); return; }
    const token = getToken();
    if (!token) { router.replace("/login"); return; }
    let alive = true;
    profileService.get(token)
      .then(p => {
        if (!alive) return;
        setFirstName(prev => prev || (p.first_name ?? ""));
        setLastName(prev => prev || (p.last_name ?? ""));
      })
      .catch(() => { /* see the note above: empty boxes, no banner */ });
    return () => { alive = false; };
  }, [router]);

  // Reset course and year when college changes (a CAST course and a 6th year
  // make no sense once the college is something else)
  useEffect(() => { setCourse(""); setYear(""); }, [college]);

  const courseOptions = college ? lists.coursesFor(college) : [];
  const yearOptions   = lists.yearLevelsFor(college || null);

  // Live initials from typed name
  const initials = [firstName[0], lastName[0]]
    .filter(Boolean).join("").toUpperCase() || "?";

  // FIX 2026-10-22: a HINT, never an error. LearnLens keeps the case the
  // teacher types, because auto-capitalising turns "de la Cruz" into
  // "De La Cruz" and "O'Brien" into "O'brien". See lib/personName.ts.
  const caseHint = looksMiscased(`${firstName} ${lastName}`);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (JPEG, PNG, or WebP).");
      return;
    }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
    setError(null);
  };

  const handleSave = async () => {
    setError(null);
    const fieldError =
         checkPersonName(firstName, "First name", true)
      ?? checkPersonName(lastName,  "Last name",  true)
      ?? (!college ? "Please select your college." : null)
      ?? (!course  ? "Please select your course / program." : null)
      ?? (!year ? "Please select a year level." : null)
      ?? checkPosition(position, true);
    if (fieldError) { setError(fieldError); return; }

    const token = getToken();
    if (!token) { router.replace("/login"); return; }

    setSaving(true);
    try {
      if (avatarFile) {
        await profileService.uploadAvatar(avatarFile, token);
      }
      await profileService.save({
        first_name: tidyName(firstName),
        last_name:  tidyName(lastName),
        college:    college as College,
        course,
        position:   tidyName(position) || undefined,
        year_level: year === "" ? undefined : year,     // Added 2026-10-05
      }, token);
      router.replace("/exams");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save profile. Please try again.");
    } finally { setSaving(false); }
  };

  /* NEW 2026-11-24 — requirement 3, fifth revision: Enter validates the box
   * before it moves.
   *
   * KEYED BY aria-label, not by id: this card's boxes have no ids — they are
   * `.field input` and bare `<select>`s — and makeFieldCheck falls back to
   * aria-label for exactly this screen. The keys below are the aria-label
   * strings from the markup, character for character; change one there and
   * the rule silently stops applying, which is what
   * measure/2026-11-24_setup_directions.mjs now counts.
   *
   * THE SAME RULES handleSave uses, in the same order, so Enter and Continue
   * cannot disagree. One `error` slot, because that is all this screen has. */
  const fieldCheck = useMemo(() => makeFieldCheck({
    "First name": { check: v => checkPersonName(v, "First name", true), show: setError },
    "Last name":  { check: v => checkPersonName(v, "Last name",  true), show: setError },
    "College":    { check: v => (v ? null : "Please select your college."), show: setError },
    "Course or program": {
      check: v => (v ? null : "Please select your course / program."), show: setError },
    "Year level you usually teach": {
      check: v => (v ? null : "Please select a year level."), show: setError },
    "Position or title": { check: v => checkPosition(v, true), show: setError },
  }), []);

  const handleSkip = () => router.replace("/exams");   // CHANGED 2026-10-05

  /* CHANGED 2026-11-23 — Ms. Melanie, Recommendations page 18 requirement 2:
   * the sample text italic and lighter.
   *
   * WHY THIS IS HERE AND NOT IN globals.css. The three dropdowns on this
   * screen show their prompt ("Select your college") as a disabled <option>,
   * and its colour comes from THIS inline style, not from ::placeholder.
   * The .form-input::placeholder rule in globals.css cannot reach it — it is
   * not a placeholder and these boxes are not .form-input. Two mechanisms,
   * one appearance, and this is the half that has to be written here.
   *
   * #9aa5b4 is the same value the stylesheet uses, measured at 2.50:1 on
   * white — a step lighter than the #7a8fa6 (3.33:1) these prompts had, and
   * deliberately below the 3:1 guideline. The reasoning, and what it costs,
   * is written out once at the foot of globals.css rather than twice.
   *
   * CORRECTED 2026-11-23: this comment said 3.27:1, which is the ratio of
   * #858f9e — a colour shipped for a few hours and then replaced. The hex was
   * updated here and the number beside it was not. Measured, not retyped:
   * measure/2026-11-23_placeholder_contrast.mjs computes it from the
   * stylesheet and checks that this file uses the same hex.
   *
   * The rule itself now lives at the foot of frontend/src/app/globals.css. */
  const selectStyle = (filled: boolean) => ({
    width:        "100%",
    border:       "none",
    borderBottom: "1.5px solid var(--border)",
    background:   "transparent",
    padding:      "0.7rem 0.2rem",
    fontSize:     "0.95rem",
    color:        filled ? "var(--text)" : "#9aa5b4",
    fontStyle:    filled ? "normal" : "italic",
    outline:      "none",
    marginBottom: "1rem",
  } as const);

  return (
    <div className="auth-bg">
      {/* NEW 2026-11-23 — `profile-setup` exists only so the placeholder rule
          in globals.css can reach THIS card's boxes and not the Login and
          Register cards, which share .auth-card and are not on Ms. Melanie's
          list. Widening that selector later is a one-word change; narrowing
          it after someone has seen italic placeholders on the login screen
          is a conversation. */}
      <div
        className="auth-card profile-setup"
        style={{ maxWidth: 440 }}
        ref={cardRef}
        /* NEW 2026-11-24 — requirement 3: "press enter key, it will go to the
           1st Column of the second box."  On the LAST box advanceOnEnter
           returns false and nothing happens, deliberately: Continue would
           fail on the fields below it and Enter would come to mean "show me
           an error". */
        onKeyDown={e => { advanceOnEnter(e, cardRef.current, undefined, fieldCheck); }}
      >

        {/* Progress dot — CHANGED 2026-10-05: setup is the only step now */}
        <div style={{ display: "flex", gap: 5, justifyContent: "center", marginBottom: "1rem" }}>
          <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--orange)" }} />
        </div>

        <p style={{ textAlign: "center", fontSize: "0.72rem", color: "var(--text-muted)", letterSpacing: "0.05em", marginBottom: "0.2rem" }}>
          PROFILE
        </p>
        <h1 className="auth-title" style={{ marginBottom: "0.3rem" }}>Set up your profile</h1>
        <p className="auth-subtitle">
          This helps LearnLens personalise your experience.<br />You only need to do this once.
        </p>

        {/* NEW 2026-11-23 — Ms. Melanie, page 18 requirement 1, RED circle:
            "Put directions for user because not everyone is technically
            inclined, make every form user friendly" — and she names this
            screen first: "Application is for Set Up Profile (For New Users),
            and Create Exam".

            CORRECTED 2026-11-24: this quoted her as asking for "Please put
            Reminder here as 'Please fill-up all information:'". That
            sentence is mine, not hers. See CreateExamForm.tsx.

            Above the first field, where it is read before anything is typed
            rather than after something is wrong.

            A REMINDER, NOT AN ALERT. No role="alert": this says nothing has
            gone wrong, and announcing it would talk over the real error
            banner below. The error banner keeps its own styling so the two
            are never mistaken for each other. */}
        <p style={{ fontWeight: 600, fontSize: "0.85rem", color: "var(--navy)",
                    margin: "0 0 0.5rem" }}>
          Please fill-up all information:
        </p>

        {/* NEW 2026-11-24 — the DIRECTIONS half of requirement 1, the same
            treatment Create Exam got. Her sentence names this screen FIRST:
            "Application is for Set Up Profile (For New Users), and Create
            Exam", and a new user is exactly the reader she means by "not
            everyone is technically inclined".

            STEP 1 EXISTS BECAUSE THIS SCREEN LIES ABOUT WHAT IS OPTIONAL.
            The photo is the only optional field and says so; the Year Level
            dropdown said "(optional)" while handleSave refused to continue
            without it (fixed below). Saying plainly which one field may be
            left blank is the direction that was missing.

            STEP 3 EXISTS BECAUSE THE FORM CHANGES SHAPE. Course and Year
            Level are not rendered at all until a College is chosen, so a
            teacher looking for them before that sees a form with no course
            on it and no explanation. */}
        <ol style={{ margin: "0 0 1rem", paddingLeft: "1.1rem",
                     fontSize: "0.78rem", lineHeight: 1.65,
                     color: "var(--text-muted)" }}>
          <li>Add a photo if you like &mdash; it is the only thing on this page
              you can leave blank.</li>
          {/* CHANGED 2026-12-06 - the names arrive filled in now, so telling
              her to type them describes a screen that no longer exists. */}
          <li>Your name is filled in from the account your administrator
              created. Change it here if you want it to appear differently in
              the sidebar &mdash; LearnLens keeps the capitals you type.</li>
          <li>Choose your college first; your course and year level appear once
              you have.</li>
          {/* CHANGED 2026-12-06 - it is chosen from a list now, not typed. */}
          <li>Choose your position, then press <strong>Continue &rarr;</strong>.
              You can change any of this later from <strong>Edit</strong> in the
              sidebar.</li>
        </ol>

        {error && (
          <div role="alert" aria-live="assertive" className="alert alert-error">
            {error}
          </div>
        )}

        {/* ── Avatar upload ── */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.5rem", marginBottom: "1.5rem" }}>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Upload profile photo"
            title="Click to upload a profile photo"
            style={{
              width:        80,
              height:       80,
              borderRadius: "50%",
              border:       avatarPreview
                ? "2.5px solid var(--orange)"
                : "2px dashed var(--border)",
              background:   avatarPreview ? "transparent" : "var(--bg)",
              display:      "flex",
              alignItems:   "center",
              justifyContent: "center",
              cursor:       "pointer",
              overflow:     "hidden",
              padding:      0,
              position:     "relative",
              transition:   "border-color .2s",
            }}
          >
            {avatarPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarPreview}
                alt="Avatar preview"
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              <span style={{
                fontSize:   "1.6rem",
                fontWeight: 700,
                color:      initials === "?" ? "var(--text-muted)" : "var(--navy)",
                fontFamily: "var(--font-heading)",
                userSelect: "none",
              }}>
                {initials}
              </span>
            )}

            {/* Camera overlay hint */}
            {!avatarPreview && (
              <span style={{
                position:   "absolute",
                bottom:     4,
                right:      4,
                width:      20,
                height:     20,
                borderRadius: "50%",
                background: "var(--orange)",
                display:    "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize:   11,
              }}>
                📷
              </span>
            )}
          </button>

          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={{ display: "none" }}
            onChange={handleAvatarChange}
            aria-hidden="true"
          />

          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
            {avatarPreview ? "✓ Photo selected" : "Profile photo (optional)"}
          </span>

          {avatarPreview && (
            <button
              type="button"
              onClick={() => { setAvatarPreview(null); setAvatarFile(null); }}
              style={{
                fontSize:   "0.72rem",
                color:      "var(--error)",
                background: "none",
                border:     "none",
                cursor:     "pointer",
                textDecoration: "underline",
              }}
            >
              Remove photo
            </button>
          )}
        </div>

        {/* ── Name row ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
          <div className="field">
            <input
              type="text"
              placeholder="First name"
              /* NEW 2026-11-24 — requirement 3: "automatic the cursor will
                 position on the 1st Column of the First Input Box." */
              autoFocus
              value={firstName}
              onChange={e => setFirstName(e.target.value)}
              aria-label="First name"
              aria-required="true"
              disabled={saving}
            />
          </div>
          <div className="field">
            <input
              type="text"
              placeholder="Last name"
              value={lastName}
              onChange={e => setLastName(e.target.value)}
              aria-label="Last name"
              aria-required="true"
              disabled={saving}
            />
          </div>
        </div>

        {/* ── College dropdown ── */}
        <div className="field">
          <select
            value={college}
            onChange={e => setCollege(e.target.value as College)}
            aria-label="College"
            aria-required="true"
            style={selectStyle(!!college)}
            disabled={saving}
          >
            <option value="" disabled>Select your college</option>
            {lists.collegeOptions.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        {/* ── Course — filtered by selected college ── */}
        {college && (
          <div className="field">
            <select
              value={course}
              onChange={e => setCourse(e.target.value)}
              aria-label="Course or program"
              aria-required="true"
              style={selectStyle(!!course)}
              disabled={saving}
            >
              <option value="" disabled>Select your course / program</option>
              {courseOptions.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        )}

        {/* ── Year level — Added 2026-10-05, filtered by college ──
            CORRECTED 2026-11-24: this comment and the prompt below both said
            "optional". handleSave has required it since
            apply_2026-11-16_profile_required.py added
            `?? (!year ? "Please select a year level." : null)` — so the form
            invited the teacher to skip the one field it would then refuse to
            continue without. apply_2026-11-16_profile_asterisks.py fixed the
            same contradiction on Edit Profile ("No default" became "Select
            your year level…") and could not fix it here, because this screen
            has no visible labels and the wording lives in the <option>.
            The prompt is now `disabled`, matching College and Course, so it
            cannot be chosen back once a year is picked. */}
        {college && (
          <div className="field">
            <select
              value={year === "" ? "" : String(year)}
              onChange={e => {
                const v = e.target.value;
                setYear(v === "" ? "" : (Number(v) as YearLevel));
              }}
              aria-label="Year level you usually teach"
              aria-required="true"
              style={selectStyle(year !== "")}
              disabled={saving}
            >
              <option value="" disabled>Select the year level you usually teach</option>
              {yearOptions.map(y => (
                <option key={y} value={y}>{lists.yearLabel(college || null, y)}</option>
              ))}
            </select>
          </div>
        )}

        {/* ── Position ──
            CHANGED 2026-12-06 — Ms. Melanie, Recommendations page 25
            requirement 2: "Under these fields, it should be as drop-down
            list. Values will be maintained in the admin Page."

            Disabled while the lists are still arriving, and saying so. The
            hook's own note asks for exactly that: "An empty <select> that
            looks ready is worse than one that says it is still loading." */}
        <div className="field">
          <select
            value={position}
            onChange={e => setPosition(e.target.value)}
            aria-label="Position or title"
            aria-required="true"
            style={selectStyle(!!position)}
            disabled={saving || lists.loading}
          >
            <option value="" disabled>
              {lists.loading ? "Loading positions…" : "Select your position"}
            </option>
            {lists.positionOptionsFor(position).map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        {/* Preview of sidebar display name */}
        {firstName && lastName && course && (
          <div style={{
            background:   "var(--bg)",
            borderRadius: "var(--radius-sm)",
            padding:      "0.6rem 0.9rem",
            fontSize:     "0.78rem",
            color:        "var(--text-muted)",
            marginBottom: "1rem",
            display:      "flex",
            alignItems:   "center",
            gap:          "0.5rem",
          }}>
            <span style={{ fontSize: "1rem" }}>👁</span>
            <span>
              Sidebar will show:{" "}
              <strong style={{ color: "var(--navy)" }}>
                {/* CHANGED 2026-11-24: this read `|| "Teacher"`, which previewed a
                    value that cannot be saved — checkPosition(position, true) has
                    required Position since 2026-11-16. The preview was telling the
                    teacher that leaving it blank gives "Teacher". It shows what is
                    typed, and nothing when nothing is. */}
                {tidyName(firstName)} {tidyName(lastName)}, {course}{" "}
                {tidyName(position)}
              </strong>
              {caseHint && (
                <>
                  <br />
                  <span style={{ color: "var(--text-muted)" }}>{caseHint}</span>
                </>
              )}
            </span>
          </div>
        )}

        <button
          className="btn-primary"
          onClick={handleSave}
          disabled={saving}
          aria-busy={saving}
        >
          {saving
            ? <><span className="spinner" aria-hidden="true" /> Saving…</>
            : "Continue →"}
        </button>

        <button
          type="button"
          onClick={handleSkip}
          style={{
            display:        "block",
            width:          "100%",
            background:     "none",
            border:         "none",
            cursor:         "pointer",
            textAlign:      "center",
            fontSize:       "0.82rem",
            color:          "var(--text-muted)",
            marginTop:      "0.75rem",
            textDecoration: "underline",
            textUnderlineOffset: "2px",
          }}
        >
          Skip for now
        </button>
      </div>
    </div>
  );
}