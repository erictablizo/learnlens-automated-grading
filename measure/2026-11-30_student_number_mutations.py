#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-11-30_student_number_mutations.py                    2026-11-30
============================================================================

Proof that measure/2026-11-30_student_number.py can FAIL.

    python measure/2026-11-30_student_number_mutations.py

Each mutation breaks one decision in the real files, runs the bench, and
expects exit 1. A mutation the bench still passes is a hole, and this script
names it. A mutation that makes a file unparseable is reported as CRASHED,
not as caught: the bench would then be failing for a reason that has nothing
to do with the behaviour under test.

Both files are restored from .mutbak copies taken before the first mutation,
and are restored even if this is interrupted.
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "backend/app/schemas/paper.py"
ROUTE = ROOT / "backend/app/api/routes/papers.py"
BENCH = ROOT / "measure/2026-11-30_student_number.py"

MUTATIONS = [
    (SCHEMA, "the field is gone",
     "    student_number: Optional[str] = None\n", ""),
    (SCHEMA, "the field is required",
     "    student_number: Optional[str] = None",
     "    student_number: str"),
    (SCHEMA, "it defaults to a string instead of None",
     "    student_number: Optional[str] = None",
     '    student_number: Optional[str] = ""'),
    (ROUTE, "an owner filter is back on the student lookup",
     "        .where(Student.student_id.in_(sids))",
     "        .where(Student.student_id.in_(sids), Student.created_by == uid)"),
    (ROUTE, "one query per paper",
     """    numbers = {sid: num for sid, num in (await db.execute(
        select(Student.student_id, Student.student_number)
        .where(Student.student_id.in_(sids))
    )).all()}""",
     """    numbers = {}
    for _sid in sids:
        numbers[_sid] = (await db.execute(
            select(Student.student_number)
            .where(Student.student_id == _sid)
        )).scalar_one_or_none()"""),
    (ROUTE, "the number is never looked up",
     "        select(Student.student_id, Student.student_number)",
     "        select(Student.student_id, Student.student_id)"),
    (ROUTE, "the empty case runs a query anyway",
     "    if not sids:", "    if False:"),
]


def run_bench():
    r = subprocess.run([sys.executable, "-B", str(BENCH)], cwd=str(ROOT),
                       capture_output=True, text=True)
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def main():
    for p in (SCHEMA, ROUTE, BENCH):
        if not p.is_file():
            print(f"CANNOT RUN: {p} is not in this tree.")
            return 2

    originals = {p: p.read_bytes() for p in (SCHEMA, ROUTE)}
    for p, b in originals.items():
        p.with_suffix(p.suffix + ".mutbak").write_bytes(b)

    code, out = run_bench()
    if code != 0:
        print("NEGATIVE CONTROL FAILED: the bench does not pass the "
              "unmutated tree.\n")
        print(out)
        for p in originals:
            p.with_suffix(p.suffix + ".mutbak").unlink(missing_ok=True)
        return 2
    print("negative control: bench passes the unmutated tree\n")

    caught = missed = crashed = 0
    try:
        for i, (path, name, old, new) in enumerate(MUTATIONS, 1):
            # LF, because these files are stored with CRLF and an
            # anchor ending in "\n" would match nothing. The mutated
            # copy is written with LF for the few seconds it exists;
            # the original bytes, endings and all, are restored from
            # `originals` afterwards and in the finally block.
            text = originals[path].decode("utf-8").replace("\r\n", "\n")
            if text.count(old) != 1:
                print(f"{i:>3}. {name}\n     ANCHOR NOT UNIQUE "
                      f"({text.count(old)} matches) - not applied")
                crashed += 1
                continue
            path.write_text(text.replace(old, new), encoding="utf-8",
                            newline="")
            code, out = run_bench()
            if code == 1:
                caught += 1
                mark = "caught"
            elif code == 0:
                missed += 1
                mark = "NOT CAUGHT - the bench has a hole here"
            else:
                crashed += 1
                mark = f"crashed (exit {code}) - proves nothing"
            print(f"{i:>3}. {name} [{path.name}]\n     {mark}")
            if code not in (0, 1):
                first = next((l for l in out.splitlines() if l.strip()), "")
                print(f"     {first[:110]}")
            path.write_bytes(originals[path])
    finally:
        for p, b in originals.items():
            p.write_bytes(b)
            p.with_suffix(p.suffix + ".mutbak").unlink(missing_ok=True)

    print(f"\n{caught} caught, {missed} not caught, {crashed} crashed, "
          f"of {len(MUTATIONS)}")
    print("paper.py and papers.py restored.")
    return 0 if missed == 0 and crashed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
