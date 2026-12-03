#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-11-30_missed_mutations.py                            2026-11-30
============================================================================

Proof that measure/2026-11-30_missed_exam.mjs can FAIL.

    python measure/2026-11-30_missed_mutations.py

Each mutation breaks one decision in frontend/src/lib/missedExam.ts, runs the
bench, and expects exit 1. A mutation the bench still passes is a hole in the
bench, and this script says which one.

A crash is reported as a THIRD outcome, not as a pass. A mutation that makes
the module fail to parse proves nothing about the rules - the bench would
"fail" for a reason that has nothing to do with the behaviour under test.

The file is restored from a .mutbak taken before the first mutation, and is
restored even when this script is interrupted.
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "frontend/src/lib/missedExam.ts"
BENCH = ROOT / "measure/2026-11-30_missed_exam.mjs"
BAK = LIB.with_suffix(".ts.mutbak")

MUTATIONS = [
    # 1. Match on the id only. The id-less paper then reports its student
    #    absent - the single most expensive thing this module can get wrong.
    ("id only, name ignored",
     "    !ids.has(r.student_id) && !names.has(nameKey(r.last_name, r.first_name)));",
     "    !ids.has(r.student_id));"),

    # 2. Match on the name only. A paper whose name was corrected after it was
    #    uploaded then reports its student absent.
    ("name only, id ignored",
     "    !ids.has(r.student_id) && !names.has(nameKey(r.last_name, r.first_name)));",
     "    !names.has(nameKey(r.last_name, r.first_name)));"),

    # 3. Stop lowercasing. "dela cruz" and "Dela Cruz" become two people.
    ("norm no longer lowercases",
     '  (v ?? "").trim().replace(/\\s+/g, " ").toLowerCase();',
     '  (v ?? "").trim().replace(/\\s+/g, " ");'),

    # 4. Stop collapsing inner whitespace.
    ("norm no longer collapses spaces",
     '  (v ?? "").trim().replace(/\\s+/g, " ").toLowerCase();',
     '  (v ?? "").trim().toLowerCase();'),

    # 5. Let a blank name into the lookup. A blank-named paper then marks a
    #    blank-named roster row present.
    ("blank name keys are kept",
     "    if (k !== BLANK) names.add(k);",
     "    names.add(k);"),

    # 6. findClassList matches on subject alone - the bug that would put one
    #    section's absentees on another section's screen.
    ("class list matched on subject alone",
     "  return lists.find(l => norm(l.subject) === s && norm(l.schedule) === c) ?? null;",
     "  return lists.find(l => norm(l.subject) === s) ?? null;"),

    # 7. An exam with no section finds a list anyway.
    ("missing subject or section no longer refused",
     "  if (!s || !c) return null;",
     "  if (false) return null;"),

    # 8. Plural at one. "1 students who missed the exam".
    ("label always plural",
     '  `${n} ${n === 1 ? "student" : "students"} who missed the exam`;',
     '  `${n} students who missed the exam`;'),

    # 9. Her subtraction, implemented as a subtraction. Passes her own
    #    example and gets the transferee case wrong, which is exactly why
    #    the bench carries both.
    ("count subtraction instead of a set difference",
     "  return roster.filter(r =>\n"
     "    !ids.has(r.student_id) && !names.has(nameKey(r.last_name, r.first_name)));",
     "  return roster.slice(0, Math.max(0, roster.length - sat.length));"),

    # 10. Sort by first name first.
    ("sorted by given name first",
     '  norm(a.last_name).localeCompare(norm(b.last_name), undefined, { sensitivity: "base" }) ||\n'
     '  norm(a.first_name).localeCompare(norm(b.first_name), undefined, { sensitivity: "base" });',
     '  norm(a.first_name).localeCompare(norm(b.first_name), undefined, { sensitivity: "base" }) ||\n'
     '  norm(a.last_name).localeCompare(norm(b.last_name), undefined, { sensitivity: "base" });'),

    # 11. unlisted() ignores the id, so a roster paper is called unlisted
    #     whenever its name was corrected.
    ("unlisted ignores the id",
     "    !(p.studentId !== null && p.studentId !== undefined && ids.has(p.studentId)) &&\n"
     "    !names.has(nameKey(p.last, p.first)));",
     "    !names.has(nameKey(p.last, p.first)));"),

    # 12. missedExam mutates the roster it was handed.
    ("roster sorted in place",
     "  return roster.filter(r =>",
     "  (roster as T[]).sort(byRosterName);\n  return roster.filter(r =>"),
]


import re


VERDICT = re.compile(r"(\d+) passed, (\d+) failed")


def run_bench():
    """(verdict, output, note).

    THE PRINTED LINE WINS OVER THE EXIT CODE, and that is not laziness.
    On 3 December Grace's Node printed

        44 passed, 0 failed
        Assertion failed: !(handle->flags & UV_HANDLE_CLOSING),
          file src\\win\\async.c, line 76

    - libuv asserting during teardown, AFTER every case had run and been
    reported. The exit code that came back described the runtime's exit,
    not the measurement, and this script declared the negative control
    failed on a bench that had just passed.

    So: if the bench printed a verdict, that is the verdict, and a
    disagreeing exit code is reported beside it rather than believed. If it
    printed none, it did not get far enough to have one and the exit code
    is all there is.
    """
    r = subprocess.run(["node", str(BENCH)], cwd=str(ROOT),
                       capture_output=True, text=True)
    out = (r.stdout or "") + (r.stderr or "")
    m = VERDICT.search(out)
    if m:
        verdict = 1 if int(m.group(2)) else 0
        note = ("" if verdict == r.returncode
                else f"  [exit {r.returncode} disagreed with the printed "
                     f"verdict; the printed one is used]")
        return verdict, out, note
    return (r.returncode if r.returncode in (0, 1, 2) else 2), out, \
           "  [the bench printed no verdict line]"


def main():
    if not LIB.is_file():
        print(f"CANNOT RUN: {LIB} is not in this tree.")
        return 2
    if not BENCH.is_file():
        print(f"CANNOT RUN: {BENCH} is not in this tree.")
        return 2

    original = LIB.read_bytes()
    BAK.write_bytes(original)
    text = original.decode("utf-8")

    # Negative control FIRST. A bench that fails on the unmutated file is
    # measuring something else, and every result below it would be noise.
    code, out, note = run_bench()
    if code != 0:
        print("NEGATIVE CONTROL FAILED: the bench does not pass the "
              "unmutated file.\n")
        print(out)
        BAK.unlink(missing_ok=True)
        return 2
    print(f"negative control: bench passes the unmutated file{note}\n")

    caught = missed = crashed = 0
    try:
        for i, (name, old, new) in enumerate(MUTATIONS, 1):
            if text.count(old) != 1:
                print(f"{i:>3}. {name}\n     ANCHOR NOT UNIQUE "
                      f"({text.count(old)} matches) - mutation not applied")
                crashed += 1
                continue
            LIB.write_text(text.replace(old, new), encoding="utf-8", newline="")
            code, out, note = run_bench()
            if code == 1:
                caught += 1
                mark = "caught"
            elif code == 0:
                missed += 1
                mark = "NOT CAUGHT - the bench has a hole here"
            else:
                crashed += 1
                mark = f"crashed (exit {code}) - proves nothing"
            print(f"{i:>3}. {name}\n     {mark}")
            if code == 2 or code > 2:
                first = next((l for l in out.splitlines() if l.strip()), "")
                print(f"     {first[:100]}")
    finally:
        LIB.write_bytes(original)
        BAK.unlink(missing_ok=True)

    print(f"\n{caught} caught, {missed} not caught, {crashed} crashed, "
          f"of {len(MUTATIONS)}")
    print(f"{LIB.name} restored.")
    return 0 if missed == 0 and crashed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
