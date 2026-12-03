#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-11-30_student_number.py                              2026-11-30
============================================================================

Ms. Melanie, Recommendations page 27 requirement 2 - the Student No. column
on the Summary Report, measured on the half that is not a column.

    python measure/2026-11-30_student_number.py

TWO KINDS OF CHECK IN HERE, and they are not equally strong. The first kind
IMPORTS the real app/schemas/paper.py and exercises it: those cases run the
code. The second kind READS app/api/routes/papers.py with ast and asserts
things about the handler's source, because importing it would pull in
FastAPI, SQLAlchemy, the settings module and a database URL. A source check
cannot prove the query is right; it can only prove the two mistakes this
file already made once are not back:

    an owner filter on the student lookup   - routes/export.py's own comment
                                              records it coming back EMPTY
                                              after the global-students
                                              migration
    one query per paper                     - 36 round trips to draw one
                                              table of 35

They are labelled SOURCE CHECK in the output so nobody reads them as more
than they are.

EXIT CODES
  0  every case passed
  1  a case failed
  2  could not run
"""
import ast
import sys
from pathlib import Path
from typing import Optional, get_args, get_origin
import typing

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
SCHEMA = BACKEND / "app/schemas/paper.py"
ROUTE = BACKEND / "app/api/routes/papers.py"


def bail(msg):
    print(f"CANNOT RUN: {msg}")
    sys.exit(2)


for p in (SCHEMA, ROUTE):
    if not p.is_file():
        bail(f"{p.relative_to(ROOT)} is not in this tree.\n"
             f"  Run this from the folder that holds apply_2026-11-30_page27_req2.py.")

sys.path.insert(0, str(BACKEND))
try:
    from app.schemas.paper import PaperListResponse, PaperResponse
except ImportError as e:
    bail(f"the real schemas/paper.py would not import ({e}).\n"
         f"  This bench measures that file and will not substitute a copy.\n"
         f"  Run it from the folder that holds "
         f"apply_2026-11-30_page27_req2.py, so that\n"
         f"  backend/app/schemas/_text.py is importable beside it.\n"
         f"  If the module it names is pydantic:  pip install pydantic\n"
         f"  If it names something else, send me that line.")

passed = 0
failed = []


def eq(label, got, want):
    global passed
    if got == want:
        passed += 1
    else:
        failed.append(f"{label}\n        got  {got!r}\n        want {want!r}")


def ok(label, cond, detail=""):
    global passed
    if cond:
        passed += 1
    else:
        failed.append(f"{label}{': ' + detail if detail else ''}")


# =========================================================================
# THE SCHEMA - imported and exercised
# =========================================================================
fields = PaperListResponse.model_fields
ok("PaperListResponse has student_number", "student_number" in fields,
   "the field is not on the model, so the column has nothing to show")

if "student_number" in fields:
    f = fields["student_number"]
    eq("it defaults to None", f.default, None)
    ok("it is Optional[str]",
       get_origin(f.annotation) is typing.Union
       and set(get_args(f.annotation)) == {str, type(None)},
       f"annotation is {f.annotation!r} - a required str would 500 on every "
       f"paper typed in by name")


class FakeRow:
    """What paper_service.get_papers hands back: an ORM row, with no
    student_number attribute at all. The model must still validate it."""

    def __init__(self, pid, sid, last, first):
        from datetime import datetime
        self.paper_id = pid
        self.student_id = sid
        self.student_name = f"{last}, {first}"
        self.last_name = last
        self.first_name = first
        self.middle_name = None
        self.total_score = 20
        self.checked = True
        self.added_at = datetime(2026, 11, 30, 9, 0, 0)


row = FakeRow(1, 7, "Dela Cruz", "Jose")
try:
    m = PaperListResponse.model_validate(row)
    ok("an ORM row with no student_number still validates", True)
    eq("and comes back as None", m.student_number, None)
    eq("with the rest of the row intact", (m.paper_id, m.student_id), (1, 7))
except Exception as e:                                      # noqa: BLE001
    failed.append(f"an ORM row with no student_number still validates: {e}")
    m = None

if m is not None:
    filled = m.model_copy(update={"student_number": "2021-00123"})
    eq("model_copy fills it", filled.student_number, "2021-00123")
    eq("and changes nothing else", filled.paper_id, m.paper_id)
    ok("the original is not mutated", m.student_number is None,
       "model_copy wrote through to the model it was called on")
    dumped = filled.model_dump()
    ok("the key is serialised", "student_number" in dumped)
    eq("with the value", dumped.get("student_number"), "2021-00123")

# NEW 2026-12-03 - hand_corrected, for the re-check dialog's warning.
ok("PaperListResponse has hand_corrected", "hand_corrected" in fields,
   "the field is not on the model, so the dialog cannot count the papers "
   "whose hand-typed answers a re-check would overwrite")
if "hand_corrected" in fields:
    eq("it defaults to 0, not None", fields["hand_corrected"].default, 0)
    eq("and it is a plain int", fields["hand_corrected"].annotation, int)
    eq("an ORM row without it still validates, as 0",
       PaperListResponse.model_validate(FakeRow(3, 1, "X", "y")).hand_corrected, 0)

# A paper typed in by name - no roster student at all.
nameless = PaperListResponse.model_validate(FakeRow(2, None, "Reyes", "Ana"))
eq("a paper with no student_id serialises a null number",
   nameless.model_dump().get("student_number"), None)

# THE DOCUMENTED ASYMMETRY. PaperResponse deliberately does NOT carry it.
ok("PaperResponse is untouched",
   "student_number" not in PaperResponse.model_fields,
   "student_number was added to PaperResponse too. That is not wrong in "
   "itself, but get_paper does NOT fill it, so every single-paper response "
   "would serialise null for a paper that HAS a roster student - the "
   "exam_id type lie PAPER-SERVICE-TS-2026-11-04 found, reversed. Fill it "
   "in get_paper in the same change, then update this case.")

# =========================================================================
# THE HANDLER - SOURCE CHECK, not an import
# =========================================================================
src = ROUTE.read_text(encoding="utf-8")
tree = ast.parse(src)
handler = None
for node in ast.walk(tree):
    if isinstance(node, (ast.AsyncFunctionDef, ast.FunctionDef)) \
            and node.name == "list_papers":
        handler = node
        break

if handler is None:
    failed.append("SOURCE CHECK: routes/papers.py has no list_papers handler")
else:
    # CODE ONLY, and this is not a detail: the handler's own docstring
    # explains why there is no created_by filter, so a check run against the
    # raw source segment found the word in the explanation and reported the
    # bug it was written to catch. ast.unparse drops the docstring and every
    # comment, leaving the statements.
    stripped = ast.parse(ast.unparse(handler)).body[0]
    if (stripped.body and isinstance(stripped.body[0], ast.Expr)
            and isinstance(stripped.body[0].value, ast.Constant)
            and isinstance(stripped.body[0].value.value, str)):
        stripped.body = stripped.body[1:]
    body = ast.unparse(stripped)
    ok("SOURCE CHECK: Student is imported",
       "Student" in src.split("\n\n")[0] or "import" in src and
       any("Student" in l for l in src.splitlines()
           if l.startswith("from app.models.models import")),
       "the handler cannot name Student")
    ok("SOURCE CHECK: it looks the number up",
       "Student.student_number" in body,
       "the handler never reads student_number, so the field stays None")
    ok("SOURCE CHECK: and NO owner filter on that lookup",
       "created_by" not in body,
       "there is a created_by filter in list_papers. The roster is GLOBAL "
       "as of migrations/2026-11-17_global_students.sql - routes/export.py's "
       "comment records this exact filter returning an empty dictionary, "
       "which is the Student ID Alex could not find")

    # UPDATED 2026-12-03. This said "exactly one query" and was right when
    # the handler only looked up student numbers. The re-check dialog needs
    # a second, grouped count of hand-typed answers, so the invariant is now
    # A FIXED NUMBER OF QUERIES rather than one: what must never happen is a
    # query PER PAPER, which the loop check below is what really guards.
    # Raising a limit because the code changed is only honest if the limit
    # still forbids the thing it was written to forbid - two is a constant,
    # twenty-nine on a class of twenty-eight is not.
    executes = [n for n in ast.walk(handler)
                if isinstance(n, ast.Call)
                and isinstance(n.func, ast.Attribute)
                and n.func.attr == "execute"]
    ok("SOURCE CHECK: a fixed, small number of queries", len(executes) <= 2,
       f"{len(executes)} db.execute calls in the handler")

    in_loop = []
    for n in ast.walk(handler):
        if isinstance(n, (ast.For, ast.AsyncFor, ast.While)):
            for inner in ast.walk(n):
                if isinstance(inner, ast.Call) \
                        and isinstance(inner.func, ast.Attribute) \
                        and inner.func.attr == "execute":
                    in_loop.append(inner.lineno)
    ok("SOURCE CHECK: no query inside a loop", not in_loop,
       f"db.execute is called inside a loop (line(s) {in_loop}) - that is "
       f"one round trip per paper")

    # UPDATED 2026-12-03. Was `if not sids` - the early return for an exam
    # whose papers were all typed in by name. The handler now needs the
    # hand-corrected counts whether or not any paper has a student, so the
    # early return moved up to "no papers at all" and the student lookup is
    # guarded in place instead.
    ok("SOURCE CHECK: an exam with no papers runs no query",
       "if not rows" in body,
       "an empty exam would still run queries with empty IN () lists")
    ok("SOURCE CHECK: the student lookup is still guarded",
       "if sids" in body,
       "an exam whose papers were all typed in by name would run a student "
       "lookup with an empty IN () list")

    # NEW 2026-12-03 - the hand-corrected count the re-check dialog warns on.
    ok("SOURCE CHECK: hand-typed answers are counted",
       "ocr_confidence" in body,
       "the handler never counts hand-typed answers, so hand_corrected "
       "stays 0 and the re-check dialog warns about nothing")
    # THE DIRECTION, not just the column. ocr_confidence IS NOT NULL counts
    # the answers the SCANNER read - the exact complement - and the dialog
    # would then warn about the papers that have nothing to lose and stay
    # silent on the ones that do. Added 2026-12-03 after the mutation
    # "the count ignores who typed the answer" went through uncaught.
    ok("SOURCE CHECK: and it is IS NULL, the human marker",
       "ocr_confidence.is_(None)" in body,
       "the count is not testing `ocr_confidence IS NULL`. IS NOT NULL is "
       "the complement: the warning would then name every paper the scanner "
       "read and none of the ones a human typed over")
    ok("SOURCE CHECK: and counted GROUPED, not per paper",
       "group_by" in body,
       "no GROUP BY - the count is being gathered some other way, and the "
       "loop check above is the only thing standing between that and one "
       "query per paper")

print()
print(f"  {passed} passed, {len(failed)} failed")
if failed:
    print()
    for f in failed:
        print(f"  FAIL  {f}")
    sys.exit(1)
print("  the real schemas/paper.py was imported and exercised; the handler "
      "was read, not run.")
sys.exit(0)
