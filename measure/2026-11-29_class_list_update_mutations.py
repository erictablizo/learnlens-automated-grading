#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-11-29_class_list_update_mutations.py                 2026-11-29

Breaks class_list_service.update() on purpose and requires
measure/2026-11-29_class_list_update.py to FAIL on each.

    python measure/2026-11-29_class_list_update_mutations.py

M1 IS THE ONE THAT MATTERS. It removes the self-exclusion from the duplicate
check - the single line that lets a teacher open Edit, change nothing and
press SAVE. Without it her own worked example is refused as a duplicate of
itself, and the dialog looks broken on the first thing anybody will try.
"""
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT   = Path(__file__).resolve().parent.parent
TARGET = ROOT / "backend/app/services/class_list_service.py"
BENCH  = ROOT / "measure/2026-11-29_class_list_update.py"
BAK    = TARGET.with_suffix(TARGET.suffix + ".mutbak")
COUNT_RE = re.compile(r"(\d+) passed, (\d+) failed")

MUTATIONS = [
    ("M1 the self-exclusion goes, so saving a list over its own values is "
     "refused as a duplicate of itself",
     "    if existing is not None and existing.class_list_id != class_list_id:",
     "    if existing is not None:"),

    ("M2 the duplicate check goes entirely, so a rename can collide with "
     "another of the teacher's lists and break the unique index",
     # TWO LINES, not one: create() opens its check with the same `existing
     # = await find(...)` line, so a one-line anchor matched twice and the
     # mutation was reported as not applied rather than as a gap.
     "    existing = await find(db, owner_id, subj, sched)\n"
     "    if existing is not None and existing.class_list_id != class_list_id:\n"
     "        raise DuplicateClassList(existing)\n",
     "    pass\n"),

    ("M3 the ownership scope goes, so one teacher can rename another's list",
     # THREE LINES, not one. delete_list() opens with the same
     # `row = await get(db, owner_id, class_list_id)` line, so a one-line
     # anchor matched twice on Grace's tree and the mutation was reported as
     # not applied rather than as a gap - the second time in two days that a
     # too-short anchor hid a mutation. `return None` is update()'s; delete_list
     # returns False.
     "    row = await get(db, owner_id, class_list_id)\n"
     "    if not row:\n        return None\n",
     "    row = await get(db, None, class_list_id)\n"
     "    if not row:\n        return None\n"),

    ("M4 only the subject is written, so editing the section silently does "
     "nothing",
     "    row.schedule = sched\n", ""),

    ("M5 the exclusion compares the wrong thing, which passes the "
     "unchanged case and then allows a real collision",
     "existing.class_list_id != class_list_id",
     "existing.created_by != owner_id"),
]


def run_bench():
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    r = subprocess.run([sys.executable, "-B", str(BENCH)],
                       capture_output=True, text=True, env=env, cwd=str(ROOT))
    m = None
    for line in r.stdout.splitlines():
        hit = COUNT_RE.search(line)
        if hit:
            m = hit
    if m is None:
        last = (r.stdout.strip().splitlines() or [""])[-1]
        err = (r.stderr.strip().splitlines() or ["no stderr"])[-1]
        return "crashed", f"no count line; last: {(last or err)[:110]}"
    npass, nfail = int(m.group(1)), int(m.group(2))
    named = [l.strip() for l in r.stdout.splitlines() if l.strip().startswith("FAIL")]
    if r.returncode == 0 and nfail == 0:
        return "clean", f"{npass} passed, 0 failed"
    if nfail == 0:
        return "crashed", f"{npass} passed, 0 failed but exit {r.returncode}"
    return "failed", f"{nfail} failed: {named[0][6:] if named else '(unnamed)'}"


def main():
    for f in (TARGET, BENCH):
        if not f.is_file():
            print(f"  MISSING: {f.relative_to(ROOT)}")
            sys.exit(2)
    if BAK.is_file():
        print("  recovered a .mutbak left by an earlier run")
        shutil.copy2(BAK, TARGET); BAK.unlink()

    original = TARGET.read_bytes()
    src = original.decode("utf-8")

    verdict, detail = run_bench()
    if verdict != "clean":
        print(f"REFUSING TO RUN: the bench {verdict} on the unmutated service.")
        print(f"  {detail}")
        sys.exit(2)
    print(f"  baseline clean  ({detail})")
    print(f"  {len(MUTATIONS)} mutations")

    shutil.copy2(TARGET, BAK)
    survived, crashed = [], []
    try:
        for why, old, new in MUTATIONS:
            label = " ".join(why.split())
            text = src.replace("\r\n", "\n")
            if text.count(old) != 1:
                survived.append(f"{label}\n      [DID NOT APPLY: anchor found "
                                f"{text.count(old)} times]")
                continue
            mutated = text.replace(old, new, 1)
            if "\r\n" in src:
                mutated = mutated.replace("\n", "\r\n")
            TARGET.write_bytes(mutated.encode("utf-8"))
            verdict, detail = run_bench()
            if verdict == "failed":
                print(f"  caught: {label}\n            -> {detail[:140]}")
            elif verdict == "crashed":
                crashed.append(f"{label}\n      [CRASHED: {detail}]")
            else:
                survived.append(f"{label}\n      [SURVIVED: {detail}]")
            TARGET.write_bytes(original)
    finally:
        TARGET.write_bytes(original)
        if BAK.is_file():
            BAK.unlink()

    print("\n=== restored ===")
    verdict, detail = run_bench()
    print(f"  {detail}")
    if verdict != "clean":
        print("  THE RESTORE DID NOT TAKE. Do not trust the tree.")
        sys.exit(1)
    for title, rows in (("CRASHED THE BENCH", crashed),
                        ("THE BENCH DID NOT CATCH", survived)):
        if rows:
            print(f"\n{len(rows)} MUTATION(S) {title}:")
            for s in rows:
                print(f"  - {s}")
    if survived or crashed:
        sys.exit(1)
    print(f"\n  all {len(MUTATIONS)} mutations caught; service restored "
          f"and verified")


if __name__ == "__main__":
    main()
