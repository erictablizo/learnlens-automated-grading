#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-11-29_class_list_update.py                           2026-11-29
============================================================================

Ms. Melanie, Recommendations page 24 requirement 2 - the Edit dialog.

    python measure/2026-11-29_class_list_update.py

THE PROPERTY THIS EXISTS FOR, and it is one line of the implementation:

    if existing is not None and existing.class_list_id != class_list_id:

`ux_class_lists_owner_subject_schedule` is unique over
(created_by, lower(trim(subject)), lower(trim(schedule))), and the row being
edited ALREADY OCCUPIES ITS OWN PLACE IN IT. A duplicate check copied from
create() finds that row, calls it a collision and refuses - so a teacher who
opens Edit, changes nothing and presses SAVE is told they already have a
list for that subject and section. They do. It is this one.

Her worked example is exactly that: Edit on "Computer Fundamentals /
MWF 1:30 pm to 3:30 pm", both boxes untouched, SAVE. Fixture 1.

IT RUNS THE REAL FUNCTIONS. `update`, `find`, `get` and `_key` are read out
of backend/app/services/class_list_service.py and executed against a real
database - sqlite through SQLAlchemy, no new dependency - with a throwaway
table of the same shape.

WHAT IS SUBSTITUTED, AND WHY IT DOES NOT WEAKEN THE MEASUREMENT.
check_subject and check_schedule come from app.schemas._text, which needs
pydantic and the rest of the app. They are replaced with identity functions.
The property under test is which ROW the duplicate check matches; a
validator that reformats its input cannot change that, and validator
behaviour is measured where it lives, in the section-rule bench.
"""
import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "backend/app/services/class_list_service.py"

try:
    from sqlalchemy import (Column, DateTime, Integer, String, create_engine,
                            func, select)
    from sqlalchemy.orm import declarative_base, Session
except ImportError:                                          # pragma: no cover
    print("  MISSING: sqlalchemy. Activate the backend venv and run again.")
    sys.exit(2)

passed = 0
failed = []


def check(label, cond, detail=""):
    global passed
    if cond:
        passed += 1
    else:
        failed.append(f"{label}: {detail}" if detail else label)


def bail(why, *extra):
    print(f"\n  CANNOT MEASURE: {why}")
    for e in extra:
        print(f"  {e}")
    print("  Nothing was checked.")
    sys.exit(2)


if not SRC.is_file():
    bail(f"{SRC} is not in this tree", "Run this from the repo root.")
src = SRC.read_text(encoding="utf-8").replace("\r\n", "\n")

if "async def update(" not in src:
    bail("class_list_service.py has no `update` - apply the page 24 "
         "requirement 2 patch first.")

# ── lift the four functions out, by name ─────────────────────────────────
tree = ast.parse(src)
want = {"_key", "find", "get", "update"}
chunks = {}
for node in tree.body:
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in want:
        chunks[node.name] = ast.get_source_segment(src, node)
missing = sorted(want - set(chunks))
if missing:
    bail(f"could not find {', '.join(missing)} in class_list_service.py")

Base = declarative_base()


class ClassList(Base):
    """The three columns the lifted functions touch."""
    __tablename__ = "class_lists"
    class_list_id = Column(Integer, primary_key=True)
    created_by = Column(Integer, nullable=False)
    subject = Column(String(255), nullable=False)
    schedule = Column(String(255), nullable=False)
    created_at = Column(DateTime)


class DuplicateClassList(Exception):
    def __init__(self, existing):
        self.existing = existing
        self.message = (f"You already have a list for {existing.subject} / "
                        f"{existing.schedule}.")
        super().__init__(self.message)


ns = {
    "ClassList": ClassList, "DuplicateClassList": DuplicateClassList,
    "select": select, "func": func, "Optional": __import__("typing").Optional,
    "AsyncSession": object,
    # See the header: identity, because which row matches is the property.
    "check_subject": lambda v: v, "check_schedule": lambda v: v,
}
for name in ("_key", "find", "get", "update"):
    exec(compile(ast.parse(chunks[name]), SRC.name, "exec"), ns)


class FakeDb:
    """Enough AsyncSession for the lifted code: execute/commit/refresh.

    The functions are `async def` and await db.execute(...), so execute
    returns an already-resolved awaitable holding the real sqlalchemy
    Result. Nothing here fakes a query - the SQL runs.
    """
    def __init__(self, session):
        self.session = session

    async def execute(self, stmt):
        return self.session.execute(stmt)

    async def commit(self):
        self.session.commit()

    async def refresh(self, row):
        self.session.refresh(row)


def run(coro):
    import asyncio
    return asyncio.run(coro)


engine = create_engine("sqlite://")
Base.metadata.create_all(engine)
session = Session(engine)
OWNER, OTHER = 1, 2
rows = {
    "cf":  ClassList(class_list_id=1, created_by=OWNER,
                     subject="Computer Fundamentals",
                     schedule="MWF 1:30 pm to 3:30 pm"),
    "eng": ClassList(class_list_id=2, created_by=OWNER,
                     subject="English 101", schedule="BSCS1B"),
    "theirs": ClassList(class_list_id=3, created_by=OTHER,
                        subject="Physics", schedule="BSCS2A"),
}
for r in rows.values():
    session.add(r)
session.commit()
db = FakeDb(session)
update = ns["update"]

# ── 1. HER EXAMPLE: open Edit, change nothing, SAVE ──────────────────────
try:
    out = run(update(db, OWNER, 1, subject="Computer Fundamentals",
                     schedule="MWF 1:30 pm to 3:30 pm"))
    check("saving a list over its own values succeeds", out is not None,
          "returned None")
    check("  ...and the colon survives - it is in the live data and in her "
          "own example", out is not None
          and out.schedule == "MWF 1:30 pm to 3:30 pm", str(out and out.schedule))
except DuplicateClassList as e:
    check("saving a list over its own values succeeds", False,
          f"refused as a duplicate of itself: {e.message}")

# ── 2. a real rename ──────────────────────────────────────────────────────
out = run(update(db, OWNER, 1, subject="Comp Fund", schedule="comsci 1"))
check("a rename is stored", out is not None and out.subject == "Comp Fund"
      and out.schedule == "comsci 1",
      f"{out and out.subject} / {out and out.schedule}")
check("  ...and the row keeps its id", out is not None and out.class_list_id == 1)

# ── 3. capitalisation only ───────────────────────────────────────────────
try:
    out = run(update(db, OWNER, 1, subject="COMP FUND", schedule="comsci 1"))
    check("changing only the capitalisation is allowed",
          out is not None and out.subject == "COMP FUND", str(out and out.subject))
except DuplicateClassList as e:
    check("changing only the capitalisation is allowed", False,
          f"refused: {e.message}")

# ── 4. colliding with ANOTHER of this teacher's lists ────────────────────
hit = None
try:
    run(update(db, OWNER, 1, subject="English 101", schedule="BSCS1B"))
except DuplicateClassList as e:
    hit = e
check("renaming onto another of their lists is refused", hit is not None,
      "it was allowed, which would break the unique index")
check("  ...and the message names the list it clashed with",
      hit is not None and "English 101" in hit.message,
      hit.message if hit else "")

# ── 5. another teacher's list is not reachable ───────────────────────────
check("another teacher's list answers None, not a 500",
      run(update(db, OWNER, 3, subject="X", schedule="Y")) is None)
check("  ...and is left alone",
      session.get(ClassList, 3).subject == "Physics")

# ── 6. a list that does not exist ────────────────────────────────────────
check("a missing list answers None",
      run(update(db, OWNER, 999, subject="X", schedule="Y")) is None)

# ── 7. the collision rule is the index's rule, not ours ──────────────────
# find() compares lower(trim(...)) on both columns; a leading space must
# therefore still collide with the other list rather than slipping past.
hit2 = None
try:
    run(update(db, OWNER, 1, subject="  english 101  ", schedule=" bscs1b "))
except DuplicateClassList as e:
    hit2 = e
check("a differently-cased, differently-spaced duplicate is still a duplicate",
      hit2 is not None,
      "lower(trim(...)) is what the unique index uses, so this must refuse")

print()
print(f"  {passed} passed, {len(failed)} failed")
if failed:
    print()
    for f in failed:
        print("  FAIL  " + f)
print()
print("  the real update(), find() and get(), against a real database.")
sys.exit(1 if failed else 0)
