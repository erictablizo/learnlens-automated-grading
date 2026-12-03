#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-12-03_recheck_mutations.py                           2026-12-03
============================================================================

Proof that measure/2026-12-03_recheck_plan.mjs can FAIL.

    python measure/2026-12-03_recheck_mutations.py

Each mutation breaks one decision in frontend/src/lib/recheckPlan.ts, runs
the bench, and expects exit 1. A mutation the bench still passes is a hole,
and this names it. A crash is a third outcome, not a pass.

The file is restored from a .mutbak taken before the first mutation, and is
restored even if this is interrupted.
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "frontend/src/lib/recheckPlan.ts"
BENCH = ROOT / "measure/2026-12-03_recheck_plan.mjs"
BAK = LIB.with_suffix(".ts.mutbak")

MUTATIONS = [
    # 1. THE EXPENSIVE ONE. An empty selection quietly becomes every paper -
    #    sixteen minutes of OCR and every hand correction in the exam lost,
    #    because a tick-box did not register.
    ("an empty selection falls back to all",
     '  if (scope === "all") return [...papers];\n'
     '  const want = new Set(selectedIds);\n'
     '  return papers.filter(p => want.has(p.paper_id));',
     '  const want = new Set(selectedIds);\n'
     '  if (scope === "all" || want.size === 0) return [...papers];\n'
     '  return papers.filter(p => want.has(p.paper_id));'),

    # 2. A ticked id with no paper behind it is counted anyway, so the dialog
    #    promises five and reads four.
    ("stale ticks are counted",
     "  return papers.filter(p => want.has(p.paper_id));",
     "  return [...want].map(id =>\n"
     "    papers.find(p => p.paper_id === id) ?? { paper_id: id });"),

    # 3. `all` hands back the live array, so a caller that sorts the run
    #    reorders the table under the teacher.
    ("all returns the array itself",
     '  if (scope === "all") return [...papers];',
     '  if (scope === "all") return papers as RecheckPaper[];'),

    # 4. The warning counts ANSWERS rather than PAPERS, so "7 of these 5".
    ("the warning counts answers",
     "  return list.filter(p => (p.hand_corrected ?? 0) > 0).length;",
     "  return list.reduce((n, p) => n + (p.hand_corrected ?? 0), 0);"),

    # 5. No warning at all.
    ("the warning never fires",
     "  const n = handCorrectedPapers(list);\n  if (n === 0) return null;",
     "  const n = handCorrectedPapers(list);\n  if (n >= 0) return null;"),

    # 6. A missing hand_corrected is read as one rather than none.
    ("a missing count is treated as a correction",
     "  return list.filter(p => (p.hand_corrected ?? 0) > 0).length;",
     "  return list.filter(p => (p.hand_corrected ?? 1) > 0).length;"),

    # 7. Nothing to do reads as one minute.
    ("an empty run is costed at a minute",
     "  if (count <= 0) return 0;",
     "  if (count < 0) return 0;"),

    # 8. The measured per-page figure drifts.
    ("the per-page figure changes",
     "export const SECONDS_PER_PAGE = 40.1;",
     "export const SECONDS_PER_PAGE = 20;"),

    # 9. canRun says yes to nothing.
    ("an empty run is runnable",
     "  return list.length > 0;",
     "  return list.length >= 0;"),

    # 10. Plural at one, on both labels.
    ("labels are always plural",
     '  return n === 1 ? "The 1 paper you ticked" : `The ${n} papers you ticked`;',
     '  return `The ${n} papers you ticked`;'),

    # 11. A paper with no name at all renders as a bare comma.
    ("a nameless paper renders as a comma",
     '  if (last && first) return `${last}, ${first}`;\n'
     '  return last || first || `paper ${p.paper_id}`;',
     '  return `${last}, ${first}`;'),

    # 12. Partial success averaged away: failures dropped from the summary.
    ("failures are not reported",
     '  if (opts.failed > 0) bits.push(`${opts.failed} could not be read`);',
     '  if (false) bits.push(`${opts.failed} could not be read`);'),

    # 13. The progress line loses the paper being read.
    ("progress never names the paper",
     "  return current ? `${base} — reading ${current}` : base;",
     "  return base;"),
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
    text = original.decode("utf-8").replace("\r\n", "\n")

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
                      f"({text.count(old)} matches) - not applied")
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
            if code not in (0, 1):
                first = next((l for l in out.splitlines() if l.strip()), "")
                print(f"     {first[:110]}")
    finally:
        LIB.write_bytes(original)
        BAK.unlink(missing_ok=True)

    print(f"\n{caught} caught, {missed} not caught, {crashed} crashed, "
          f"of {len(MUTATIONS)}")
    print(f"{LIB.name} restored.")
    return 0 if missed == 0 and crashed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
