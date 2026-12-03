import os, shutil
from typing import List
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.config import settings
# CHANGED 2026-11-04: PaperUpdate is imported now. It already existed in
# schemas/paper.py and this file never imported it - the PUT below used a local
# PaperNameUpdate(BaseModel) with NO validators instead, so the entire
# character-rule programme of 2026-10-22/23 was bypassable on that endpoint.
# MEASURED: it accepted "@@@", "", "   ", "123", "<script>alert(1)</script>"
# and 300 characters (the last reaching varchar(255) as a 500, not a 422).
from app.schemas.paper import (
    PaperCreate, PaperUpdate, PaperResponse, PaperListResponse, GradeResponse,
    # NEW 2026-10-24 — review queue (add these to app/schemas/paper.py)
    ReviewItemResponse, ReviewResolveRequest, ReviewResolveResponse,
    # NEW 2026-11-11 — per-paper answer override
    PaperAnswerUpdate, PaperAnswerUpdateResponse,
    # NEW 2026-11-12 — batch upload, by student number
    PaperForStudentCreate, PaperForStudentResponse,
)
from app.services import paper_service
from app.services import paper_answer_service          # NEW 2026-11-11
from app.services import batch_paper_service           # NEW 2026-11-12
from app.services import student_service               # NEW 2026-11-12
from app.services.ocr_service import resolve_review
from app.services.auth_service import get_current_user
# CHANGED 2026-11-11: Exam is imported now. _owned_paper() below joins through
# it, because ownership of a paper is ownership of the exam it belongs to.
from app.models.models import TestPaper, PaperPage, PaperScore, Exam, Student
from sqlalchemy import select, delete, func

router = APIRouter(prefix="/exams/{exam_id}/papers", tags=["papers"])
bearer = HTTPBearer()


async def _uid(
    credentials: HTTPAuthorizationCredentials = Depends(bearer),
    db: AsyncSession = Depends(get_db),
) -> int:
    user = await get_current_user(db, credentials.credentials)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user.user_id


async def _owned_paper(db: AsyncSession, paper_id: int, uid: int) -> TestPaper:
    """This paper, or 404 - ownership is ownership of the exam it belongs to.

    THE GUARD FOR EVERY ENDPOINT BELOW THAT TAKES A paper_id.

    CHANGED 2026-11-12. Written on 2026-11-11 for the override endpoint alone,
    with a note saying the 2026-11-05 `_owned` should replace it. It is now the
    other way round: this IS the fix, applied as EDITS rather than as a file.
    The 2026-11-05 version was delivered as a complete replacement, was never
    installed, and the 2026-11-09 duplicate work then landed on the unfixed
    base - so replacing the whole file now would delete that work and the
    override endpoint with it. See PAPERS-AUTHZ-REGRESSION-2026-11-11.md.

    MEASURED with two teachers, every handler body copied from this file. Bob
    is a legitimate authenticated teacher who owns nothing of Alice's:

        WITHOUT   Bob reads her paper              200
                  Bob lists her review queue       200  -> uploads/papers/alice_ben_p1.jpg
                  Bob deletes her scanned page     200  file removed from disk
                  Bob wipes her marking            200  score 12 -> None, 0 score rows
                  Bob deletes her paper            200  gone
        WITH      all five                         404
                  her paper afterwards    score=12 checked=True 1 page 1 row
                  Alice's own access      unchanged

    `paper.exam_id != exam_id` is NOT an access check - it tests that the URL
    agrees with itself, and both ids are small sequential integers. Where it
    already exists it is KEPT, because it catches a different mistake.

    404 and not 403: a teacher who does not own this paper should not learn
    whether the id exists.
    """
    paper = (await db.execute(
        select(TestPaper)
        .join(Exam, Exam.exam_id == TestPaper.exam_id)
        .where(TestPaper.paper_id == paper_id, Exam.created_by == uid)
    )).scalars().first()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    return paper


# REMOVED 2026-11-04 — class PaperNameUpdate(BaseModel): student_name: str
#
# It had no validators of any kind, and schemas/paper.py already held a
# validated PaperUpdate that this file did not import. Validation for the
# rename now comes from the schema, where the rest of this project keeps it.


@router.get("", response_model=List[PaperListResponse])
async def list_papers(exam_id: int, uid: int = Depends(_uid), db: AsyncSession = Depends(get_db)):
    """CHANGED 2026-11-30 - Ms. Melanie, page 27 requirement 2: the papers now
    carry their student's NUMBER, so the Summary Report can show it.

    THE SAME SHAPE routes/export.py ALREADY USES, deliberately. That file
    builds exactly this dictionary for the Excel export and its comment
    records what went wrong the first time: an earlier version filtered
    `Student.created_by == uid` and came back EMPTY after the global-students
    migration, because the rows belong to the administrator. "That is the
    Student ID Alex could not find." There is no owner filter here for that
    reason, and adding one would reproduce the bug - the papers are already
    scoped to this teacher's exam by get_papers, which is where the
    authorisation belongs.

    ONE QUERY for the whole list, not one per paper. A 35-student exam would
    otherwise be 36 round trips to draw one table.

    THE NUMBER IS NOT STORED ON THE PAPER. It is read through student_id at
    request time, so a student number corrected on the roster screen is
    corrected here too, on every paper, at once.

    model_validate then model_copy, rather than re-spelling the model field
    by field: paper_service.get_papers returns ORM rows and this file should
    not have to know every column on them. A field added to
    PaperListResponse tomorrow keeps working without touching this handler.
    """
    rows = await paper_service.get_papers(db, exam_id, uid)
    if not rows:
        return rows

    # The student numbers. Page 27 requirement 2.
    sids = {p.student_id for p in rows
            if getattr(p, "student_id", None) is not None}
    numbers: dict[int, str] = {}
    if sids:
        numbers = {sid: num for sid, num in (await db.execute(
            select(Student.student_id, Student.student_number)
            .where(Student.student_id.in_(sids))
        )).all()}

    # NEW 2026-12-03 - how many answers on each paper a HUMAN typed, for the
    # re-check dialog's warning. ocr_confidence IS NULL is the marker
    # teacher_correction_service.py already counts by.
    #
    # GROUPED, one query for the whole list, the same shape as the numbers
    # above. A paper with no corrections simply does not come back and keeps
    # the model default of 0 - the alternative, a LEFT JOIN with COALESCE,
    # would be one query too but would also multiply the paper rows by their
    # score rows, which is the mistake exams_for_student's comment records.
    pids = [p.paper_id for p in rows]
    corrected = {pid: n for pid, n in (await db.execute(
        select(PaperScore.paper_id, func.count())
        .where(PaperScore.paper_id.in_(pids),
               PaperScore.ocr_confidence.is_(None))
        .group_by(PaperScore.paper_id)
    )).all()}

    out: List[PaperListResponse] = []
    for p in rows:
        model = PaperListResponse.model_validate(p)
        update: dict = {}
        if model.student_id is not None and model.student_id in numbers:
            update["student_number"] = numbers[model.student_id]
        n = corrected.get(model.paper_id, 0)
        if n:
            update["hand_corrected"] = n
        if update:
            model = model.model_copy(update=update)
        out.append(model)
    return out


@router.post("", response_model=PaperListResponse, status_code=201)
async def create_paper(exam_id: int, data: PaperCreate, uid: int = Depends(_uid), db: AsyncSession = Depends(get_db)):
    # FIX 2026-11-04 (Doc Rubrica, consultation, page 4): this line named
    # student_name one argument at a time, so the two new fields were validated
    # by PaperCreate and then dropped on the floor - the same bug as the
    # year_level route and the subject route, third occurrence.
    # MEASURED: the service received {'student_name': None} and nothing else.
    #
    # student_name is NOT passed from here. paper_service composes it from the
    # two parts, so exactly one place in the codebase knows the "Last, First"
    # format.
    #
    # CHANGED 2026-11-04 (second pass): `uid` is passed and the result is
    # checked. paper_service.create_paper takes user_id as of the same day -
    # MEASURED with two teachers, without it ANY teacher could inject a paper
    # into ANY exam by id - and it returns None when the exam is not this
    # teacher's, which `return await ...` would hand to a PaperListResponse
    # response_model as a 500.
    #
    # CHANGED 2026-11-09: DuplicatePaper -> 409. MEASURED 2026-11-09, four
    # submissions of the same Last/First produced four rows, all answered 201,
    # indistinguishable in the list except by paper_id, and the Summary Report
    # counted them as four students; the migration creates CREATE INDEX, not
    # CREATE UNIQUE INDEX, so nothing refused them.
    #
    # 409 and not 422: the request is well-formed and every field is valid. It
    # is the server's existing state that refuses it, and 422 would tell the
    # teacher she typed something wrong when she did not.
    #
    # detail is a plain STRING, like every other validation message here, so
    # api.ts's `body.detail ?? message` puts it on ApiError.message and the Add
    # Paper modal shows it with NO frontend change.
    try:
        paper = await paper_service.create_paper(
            db, exam_id, uid,
            last_name=data.last_name,
            first_name=data.first_name,
            # NEW 2026-11-14. create_paper has taken middle_name since
            # apply_2026-11-14_middle_name.py; until this line it was never given one, so
            # a paper typed in by name could not have a middle initial at all.
            middle_name=data.middle_name,
        )
    except paper_service.DuplicatePaper as dup:
        raise HTTPException(status_code=409, detail=dup.message)
    if not paper:
        raise HTTPException(status_code=404, detail="Exam not found")
    return paper


@router.get("/{paper_id}", response_model=PaperResponse)
async def get_paper(exam_id: int, paper_id: int, uid: int = Depends(_uid), db: AsyncSession = Depends(get_db)):
    # GUARD 2026-11-12. `uid` was in this signature and used by NOTHING.
    # MEASURED: without this line another teacher reads this paper by id, 200.
    await _owned_paper(db, paper_id, uid)
    # FIX: look up by paper_id only — don't check exam_id here to avoid
    # false 404s when exam_id in URL doesn't exactly match DB value. The guard
    # above does NOT constrain exam_id, so that behaviour is unchanged; what
    # changed is that the paper must be yours.
    paper = await paper_service.get_paper(db, paper_id)
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    return paper

# ---------------------------------------------------------------------------
# NEW 2026-11-12 — batch upload (Alex Passion / Julius Bancud, page 2 item 7)
#
# "ID Student # -> file of Test Exam". The browser names each photo after the
# student number, matches it against the roster, and calls this once per
# student. The upload loop is in the BROWSER, one student at a time: 35 files
# at ~2 MB is a 70 MB request, and a per-student loop gives progress and keeps
# one failure from losing the other 34.
# ---------------------------------------------------------------------------

@router.post("/by-student", response_model=PaperForStudentResponse, status_code=201)
async def create_paper_for_student(
    exam_id: int,
    data: PaperForStudentCreate,
    uid: int = Depends(_uid),
    db: AsyncSession = Depends(get_db),
):
    """Create this exam's paper for a student already on the roster.

    The NAMES come from the roster, not from the request - that is what makes
    the batch upload possible without typing 35 names.

    404 on an unknown number, and the SAME 404 for another teacher's student,
    so the endpoint cannot be used to discover whether a number exists on
    somebody else's roster. 409 when that student already has a paper here.
    """
    student = await student_service.by_number(db, uid, data.student_number)
    if not student:
        raise HTTPException(status_code=404, detail=(
            f"No student with number {data.student_number} is on your roster. "
            "Add them on the Students page first."))

    try:
        paper = await batch_paper_service.create_for_student(db, exam_id, uid, student)
    except batch_paper_service.PaperExistsForStudent as dup:
        raise HTTPException(status_code=409, detail=dup.message)
    if not paper:
        raise HTTPException(status_code=404, detail="Exam not found")
    return paper

@router.put("/{paper_id}", response_model=PaperListResponse)
async def update_paper_name(exam_id: int, paper_id: int, data: PaperUpdate, uid: int = Depends(_uid), db: AsyncSession = Depends(get_db)):
    # CHANGED 2026-11-04. Two things:
    #
    #  1. PaperUpdate replaces the inline, unvalidated PaperNameUpdate - see
    #     the import comment above for what that model accepted.
    #
    #  2. This is the HAND-SPLIT endpoint. The teacher opens Edit Paper on one
    #     of the 18 papers that predate the migration, the Last name / First
    #     name boxes arrive pre-filled from a best-effort split of
    #     student_name, she corrects them, and student_name is rewritten from
    #     the parts so every existing read site stays correct.
    #
    # The select / setattr / commit body moved into paper_service.rename_paper:
    # recomposing student_name is logic, this would otherwise be the second
    # place that knows the format, and the service is where an ownership check
    # belongs. The 404 shape matches delete_paper and grade_paper below.
    # CHANGED 2026-11-04 (second pass): `uid`, same reason as create_paper.
    #
    # CHANGED 2026-11-09: the duplicate guard applies here too, or Edit Paper
    # is a way round the Add Paper validation - renaming paper B onto paper A's
    # name is the same collision by another route. The service excludes this
    # paper_id, so re-saving a paper under its own name, or changing only its
    # capitalisation, is not a duplicate.
    #
    # The service checks ownership, then fetches the paper, then looks for the
    # duplicate, so a 404 ("no such paper in this exam") still beats the 409.
    try:
        paper = await paper_service.rename_paper(
            db, paper_id, exam_id, uid,
            last_name=data.last_name,
            first_name=data.first_name,
            # NEW 2026-11-14 - AND THIS IS A FIX, not a feature. rename_paper writes
            # paper.middle_name = middle_name unconditionally, so every rename since
            # apply_2026-11-14_middle_name.py ran has been setting the column to NULL and
            # recomposing student_name without the initial. Edit Paper was erasing it.
            middle_name=data.middle_name,
        )
    except paper_service.DuplicatePaper as dup:
        raise HTTPException(status_code=409, detail=dup.message)
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    return paper


@router.delete("/{paper_id}", status_code=204)
async def delete_paper(exam_id: int, paper_id: int, uid: int = Depends(_uid), db: AsyncSession = Depends(get_db)):
    # GUARD 2026-11-12. MEASURED: without it another teacher DELETES this
    # paper by id and gets 204.
    await _owned_paper(db, paper_id, uid)
    ok = await paper_service.delete_paper(db, paper_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Paper not found")


@router.post("/{paper_id}/pages", status_code=201)
async def upload_paper_page(
    exam_id:     int,
    paper_id:    int,
    page_number: int        = Form(...),
    file:        UploadFile = File(...),
    uid: int = Depends(_uid),
    db: AsyncSession = Depends(get_db),
):
    # GUARD 2026-11-12, FIRST - before the file is even inspected, so an
    # unauthorised caller learns nothing from the error it gets back.
    await _owned_paper(db, paper_id, uid)

    # FIX: Accept image/jpg and application/octet-stream (Windows browsers)
    ALLOWED_TYPES = {
        "image/jpeg", "image/jpg", "image/png",
        "image/webp", "image/tiff", "application/octet-stream",
    }
    ALLOWED_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".tiff", ".tif"}
    filename = file.filename or ""
    ext      = os.path.splitext(filename)[1].lower()
    ct       = (file.content_type or "").lower()
    if ct not in ALLOWED_TYPES and ext not in ALLOWED_EXTS:
        raise HTTPException(status_code=400, detail=f"Only image files are allowed (got '{ct}').")

    page = await paper_service.add_paper_page(db, paper_id, page_number, file)
    return {"paper_page_id": page.paper_page_id, "page_number": page.page_number, "image_path": page.image_path}


@router.delete("/{paper_id}/pages/{page_id}", status_code=204)
async def delete_paper_page(exam_id: int, paper_id: int, page_id: int, uid: int = Depends(_uid), db: AsyncSession = Depends(get_db)):
    # GUARD 2026-11-12. page_id + paper_id only tested that the URL agrees
    # with itself. MEASURED: another teacher deletes this scanned page, 204,
    # and the image file is removed from disk - unrecoverable.
    await _owned_paper(db, paper_id, uid)
    result = await db.execute(
        select(PaperPage).where(PaperPage.paper_page_id == page_id, PaperPage.paper_id == paper_id)
    )
    page = result.scalar_one_or_none()
    if not page:
        raise HTTPException(status_code=404, detail="Page not found")
    if os.path.exists(page.image_path):
        try:
            os.remove(page.image_path)
        except OSError:
            pass
    await db.delete(page)
    await db.commit()


@router.post("/{paper_id}/reset", status_code=200)
async def reset_paper_score(exam_id: int, paper_id: int, uid: int = Depends(_uid), db: AsyncSession = Depends(get_db)):
    # GUARD 2026-11-12. The select below fetched the paper by id alone and
    # 404'd only if it did not exist. MEASURED: another teacher wipes this
    # paper's marking - score 12 becomes None, checked becomes False, every
    # PaperScore row deleted - and gets 200. _owned_paper raises the same 404
    # and returns the row, so this is one query instead of two.
    paper = await _owned_paper(db, paper_id, uid)
    await db.execute(delete(PaperScore).where(PaperScore.paper_id == paper_id))
    paper.total_score = None
    paper.checked     = False
    await db.commit()
    return {"message": "Score reset. Re-grade when ready."}


@router.post("/{paper_id}/grade", response_model=GradeResponse)
async def grade_paper(
    exam_id:  int,
    paper_id: int,
    uid: int = Depends(_uid),
    db: AsyncSession = Depends(get_db),
):
    # GUARD 2026-11-12. Grading REWRITES every PaperScore row on the paper
    # and its total, so an unguarded caller could re-grade a stranger's paper.
    await _owned_paper(db, paper_id, uid)
    # FIX: look up paper by paper_id only — the exam_id mismatch check
    # caused false 404s when the URL exam_id differed from the stored value.
    # The check below is KEPT: it is not an access test (both ids are small
    # sequential integers) but it does catch a URL that disagrees with itself.
    paper = await paper_service.get_paper(db, paper_id)
    if not paper or paper.exam_id != exam_id:
        raise HTTPException(status_code=404, detail="Paper not found")

    # Use the exam_id stored on the paper itself for grading
    result = await paper_service.grade_and_update(db, paper_id, paper.exam_id)
    if not result.get("success"):
        raise HTTPException(status_code=422, detail=result.get("reason", "Grading failed"))
    return result


# ---------------------------------------------------------------------------
# NEW 2026-10-24 — the review queue (Doc Rubrica's sixth comment, Part IV)
#
# Identification answers are words, and grading them is not safe to automate:
# similarity('UBSECT','SUBJECT') and similarity('OBJECT','SUBJECT') are both
# 0.714 - a correct answer read badly and a wrong answer read perfectly score
# the same, so no threshold separates them (see app/ml/ocr_identification.py).
#
# So those items come back marked `review`, and `grade_paper` leaves the paper
# `checked = False` while any remain: the score is a FLOOR, not a result. These
# two endpoints are what closes them. WITHOUT THEM a paper with an
# identification part stays unchecked for ever.
# ---------------------------------------------------------------------------

@router.get("/{paper_id}/review", response_model=List[ReviewItemResponse])
async def list_review_items(
    exam_id:  int,
    paper_id: int,
    uid: int = Depends(_uid),
    db: AsyncSession = Depends(get_db),
):
    """The items on this paper still waiting for a human decision.

    `image_path` is the page the item was read from, so the queue can show the
    teacher the handwriting instead of asking her to judge a string she cannot
    check. That is the whole point of the review state.
    """
    # GUARD 2026-11-12. THE WORST OF THE EIGHT: this response carries
    # `image_path` for every item, so without the guard another teacher reads
    # the filesystem path to a stranger's student's scanned handwriting.
    # MEASURED: 200, returning 'uploads/papers/alice_ben_p1.jpg'.
    paper = await _owned_paper(db, paper_id, uid)
    if paper.exam_id != exam_id:
        raise HTTPException(status_code=404, detail="Paper not found")

    rows = (await db.execute(
        select(PaperScore, PaperPage.page_number, PaperPage.image_path)
        .join(PaperPage, PaperPage.paper_page_id == PaperScore.paper_page_id)
        .where(PaperScore.paper_id == paper_id, PaperScore.verdict == "review")
        .order_by(PaperScore.question_number)
    )).all()
    return [
        {
            "question_number": s.question_number,
            "student_answer":  s.student_answer,
            "correct_answer":  s.correct_answer,
            "ocr_confidence":  float(s.ocr_confidence) if s.ocr_confidence is not None else 0.0,
            "page_number":     page_no,
            "image_path":      image_path,
        }
        for s, page_no, image_path in rows
    ]


@router.post("/{paper_id}/review/{question_number}", response_model=ReviewResolveResponse)
async def resolve_review_item(
    exam_id:         int,
    paper_id:        int,
    question_number: int,
    data: ReviewResolveRequest,
    uid: int = Depends(_uid),
    db: AsyncSession = Depends(get_db),
):
    """Mark one reviewed item correct or wrong, and re-total the paper.

    The paper becomes `checked` once nothing is left under review. 422 when
    the item is not under review (already decided, or never was), because the
    client asked for something the current state does not allow - the same
    code the grade endpoint uses for that.
    """
    # GUARD 2026-11-12. This WRITES - it decides an item correct or wrong and
    # re-totals the paper.
    paper = await _owned_paper(db, paper_id, uid)
    if paper.exam_id != exam_id:
        raise HTTPException(status_code=404, detail="Paper not found")

    result = await resolve_review(db, paper_id, question_number, data.is_correct)
    if not result.get("success"):
        raise HTTPException(status_code=422, detail=result.get("reason", "Could not resolve this item."))
    return result


# ---------------------------------------------------------------------------
# NEW 2026-11-11 — per-paper answer override (Alex Passion / Julius Bancud)
#
#     "Create an option to override the answers in each number to handle
#      corrections on the OCR Reading" - on one Test Paper, that paper only.
#
# This is the gap resolve_review CANNOT cover. From the 2026-10-24 full-path
# run (OCR-SERVICE-WIRED-2026-10-24.md):
#
#     Item 16 is the one OCR error (she wrote E, the detector read C) - and it
#     is a *letter* item, which has no review state, so it is a silent lost
#     mark.
#
#     resolve_review on a non-review item is refused:
#        "Item 12 is not under review (it is marked correct)."
#
# Only identification items ever reach verdict='review'. A letter item that
# Tesseract read confidently and wrongly was FINAL and uncorrectable by
# anybody. This was the last place in the system where a score could be wrong
# with no way to fix it.
# ---------------------------------------------------------------------------

@router.put("/{paper_id}/answers/{question_number}", response_model=PaperAnswerUpdateResponse)
async def override_paper_answer(
    exam_id:         int,
    paper_id:        int,
    question_number: int,
    data: PaperAnswerUpdate,
    uid: int = Depends(_uid),
    db: AsyncSession = Depends(get_db),
):
    """Correct what ONE student wrote for ONE item. No other paper is touched.

    The teacher types the ANSWER, not a verdict. A corrected answer survives a
    later change to the answer key; a stamped verdict does not - MEASURED, see
    PAPER-ANSWER-OVERRIDE-2026-11-11.md property 5.

    422, not 404, when the item has no row on this paper: the paper exists and
    the caller owns it, but the state does not allow the operation. The same
    code resolve_review_item and grade_paper use for that.

    The review queue is NOT replaced. It still handles the items OCR flags,
    with the cropped handwriting beside them; this covers any item on the
    paper, reviewed or not.
    """
    paper = await _owned_paper(db, paper_id, uid)

    result = await paper_answer_service.override_answer(
        db, paper, question_number, data.student_answer,
        corrected_by=uid,          # NEW 2026-11-19
    )
    if not result.get("success"):
        raise HTTPException(status_code=422, detail=result.get("reason", "Could not correct this answer."))
    return result