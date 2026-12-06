#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-12-06_positions_mutations.py                         2026-12-06
============================================================================

Proof that measure/2026-12-06_positions.py can FAIL.

    python measure/2026-12-06_positions_mutations.py

Each mutation breaks one decision in the schemas, the service or the
migration, runs the bench, and expects exit 1. A mutation the bench still
passes is a hole and this names it; a crash is a third outcome, not a pass.

The mutations that touch the migration only mean anything where the bench
could run its DATABASE section. Where it could not, the bench says SKIPPED
and those mutations are reported as NOT CAUGHT - correctly, because nothing
measured them.

Every file is restored from bytes taken before the first mutation, and in a
finally block.
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "backend/app/schemas/reference.py"
SVC = ROOT / "backend/app/services/reference_service.py"
MIG = ROOT / "migrations/2026-12-06_positions.sql"
BENCH = ROOT / "measure/2026-12-06_positions.py"

VERDICT = re.compile(r"(\d+) passed, (\d+) failed")

MUTATIONS = [
    (SCHEMA, "CollegeIn.code is required again (the 14 Nov defect)",
     "    code:        Optional[str] = None\n    name:        Optional[str] = None",
     "    code:        str\n    name:        str"),
    (SCHEMA, "CourseIn.name is required again",
     "    name:       Optional[str] = None\n    sort_order: Optional[int] = None",
     "    name:       str\n    sort_order: Optional[int] = None"),
    (SCHEMA, "YearLevelIn is required again",
     "    level:  Optional[int] = None\n    label:  Optional[str] = None",
     "    level:  int\n    label:  str"),
    (SCHEMA, "a blank position is accepted",
     '        return _clean(v, "Position", MAX_POSITION_LENGTH)',
     "        return v"),
    (SCHEMA, "the position cap no longer matches the column",
     "MAX_POSITION_LENGTH = 255", "MAX_POSITION_LENGTH = 1000"),
    (SVC, "create_position stops checking for a name",
     '    _require(data, ("name", "Position"))\n', ""),
    (SVC, "the description no longer defaults to the name",
     '    data.setdefault("description", data["name"])\n', ""),
    (SVC, "a position in use can be renamed",
     "    if new_name != row.name:\n        used = await position_in_use(db, row.name)",
     "    if False:\n        used = await position_in_use(db, row.name)"),
    (SVC, "a position in use can be deleted",
     "async def delete_position(db: AsyncSession, position_id: int) -> None:\n"
     "    row = await get_position(db, position_id)\n"
     "    used = await position_in_use(db, row.name)",
     "async def delete_position(db: AsyncSession, position_id: int) -> None:\n"
     "    row = await get_position(db, position_id)\n"
     "    used = 0"),
    (SVC, "position_in_use counts the wrong column",
     ".where(UserProfile.position == name)",
     ".where(UserProfile.course == name)"),
    (SVC, "create_college stops checking its fields",
     '    _require(data, ("code", "Code"), ("name", "Name"))\n', ""),
    (MIG, "existing positions are not seeded",
     "INSERT INTO public.positions (name, description, sort_order)\n"
     "SELECT DISTINCT btrim(p.position), btrim(p.position), 100",
     "INSERT INTO public.positions (name, description, sort_order)\n"
     "SELECT DISTINCT btrim(p.position), btrim(p.position), 100 WHERE false AND"),
    (MIG, "seeded positions keep their padding",
     "SELECT DISTINCT btrim(p.position), btrim(p.position), 100",
     "SELECT DISTINCT p.position, p.position, 100"),
    (MIG, "blank positions are seeded too",
     "  AND btrim(p.position) <> ''\n", ""),
    (MIG, "running it twice is no longer safe",
     "    ('Dean',       'Dean',       3)\nON CONFLICT (name) DO NOTHING;",
     "    ('Dean',       'Dean',       3);"),
]


def run_bench():
    r = subprocess.run([sys.executable, "-B", str(BENCH)], cwd=str(ROOT),
                       capture_output=True, text=True)
    out = (r.stdout or "") + (r.stderr or "")
    m = VERDICT.search(out)
    if m:
        verdict = 1 if int(m.group(2)) else 0
        note = ("" if verdict == r.returncode
                else f"  [exit {r.returncode} disagreed with the printed verdict]")
        return verdict, out, note
    return (r.returncode if r.returncode in (0, 1, 2) else 2), out, \
           "  [no verdict line]"


def main():
    for p in (SCHEMA, SVC, MIG, BENCH):
        if not p.is_file():
            print(f"CANNOT RUN: {p} is not in this tree.")
            return 2

    originals = {p: p.read_bytes() for p in (SCHEMA, SVC, MIG)}

    code, out, note = run_bench()
    if code != 0:
        print("NEGATIVE CONTROL FAILED: the bench does not pass the "
              "unmutated tree.\n")
        print(out)
        return 2
    db_ran = "SKIPPED" not in out
    print(f"negative control: bench passes the unmutated tree{note}")
    # NOT an f-string with a multi-line expression inside it. That is legal
    # from Python 3.12 and a SyntaxError on 3.11, which is what Grace runs -
    # and a script that will not parse is worse than one that fails, because
    # it takes the whole run with it. Every script shipped from here is
    # compiled against 3.11 before it goes.
    if db_ran:
        print("the DATABASE section ran\n")
    else:
        print("the DATABASE section was SKIPPED - the migration mutations "
              "below cannot be caught here\n")

    caught = missed = crashed = 0
    try:
        for i, (path, name, old, new) in enumerate(MUTATIONS, 1):
            text = originals[path].decode("utf-8").replace("\r\n", "\n")
            if text.count(old) != 1:
                print(f"{i:>3}. {name}\n     ANCHOR NOT UNIQUE "
                      f"({text.count(old)} matches) - not applied")
                crashed += 1
                continue
            path.write_text(text.replace(old, new), encoding="utf-8", newline="")
            code, out, note = run_bench()
            if code == 1:
                caught += 1; mark = "caught"
            elif code == 0:
                missed += 1
                mark = ("NOT CAUGHT - but the DATABASE section was skipped"
                        if path is MIG and not db_ran
                        else "NOT CAUGHT - the bench has a hole here")
            else:
                crashed += 1; mark = f"crashed (exit {code}) - proves nothing"
            print(f"{i:>3}. {name} [{path.name}]\n     {mark}{note}")
            path.write_bytes(originals[path])
    finally:
        for p, b in originals.items():
            p.write_bytes(b)

    print(f"\n{caught} caught, {missed} not caught, {crashed} crashed, "
          f"of {len(MUTATIONS)}")
    print("all three files restored.")
    return 0 if missed == 0 and crashed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
