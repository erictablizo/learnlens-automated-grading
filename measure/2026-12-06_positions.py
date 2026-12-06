#!/usr/bin/env python3
# -*- coding: utf-8 -*-
r"""
measure/2026-12-06_positions.py                                   2026-12-06
============================================================================

Ms. Melanie, Recommendations page 25 requirement 3 - the Position table.

    python measure/2026-12-06_positions.py

THREE KINDS OF CHECK, and they are not equally strong. Each says which it
is in its own heading, so nothing here reads as more than it proves.

  IMPORTED   app/schemas/reference.py is imported and exercised. These run
             the real code. They include the five operations that were
             answering 422 before today - the partial-update defect this
             change fixes - so a regression there fails here.

  SOURCE     app/services/reference_service.py is read with ast, not
             imported: importing it would pull in FastAPI, SQLAlchemy and a
             database URL. A source check cannot prove the queries are
             right; it proves the guards exist and are called.

  DATABASE   migrations/2026-12-06_positions.sql is RUN, against a throwaway
             PostgreSQL started for the purpose, with a user_profiles table
             holding realistic positions. This is the strong one: it proves
             the seed actually seeds, that whitespace is trimmed, that a
             position held by two teachers becomes one row, and that running
             it twice changes nothing. SKIPPED, not failed, where no local
             PostgreSQL exists - the migration still runs on the VPS.

EXIT CODES
  0  every case passed     1  a case failed     2  could not run
"""
import ast
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Optional, get_args, get_origin
import typing

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:                                            # noqa: BLE001
    pass

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
SCHEMA = BACKEND / "app/schemas/reference.py"
SVC = BACKEND / "app/services/reference_service.py"
MIG = ROOT / "migrations/2026-12-06_positions.sql"

passed = 0
failed = []
skipped = []


def ok(label, cond, detail=""):
    global passed
    if cond:
        passed += 1
    else:
        failed.append(f"{label}{': ' + detail if detail else ''}")


def eq(label, got, want):
    global passed
    if got == want:
        passed += 1
    else:
        failed.append(f"{label}\n        got  {got!r}\n        want {want!r}")


def bail(msg):
    print(f"CANNOT RUN: {msg}")
    sys.exit(2)


for p in (SCHEMA, SVC, MIG):
    if not p.is_file():
        bail(f"{p.relative_to(ROOT)} is not in this tree.\n"
             f"  Apply apply_2026-12-06_page25_req3.py first, and run this "
             f"from the folder that holds it.")

sys.path.insert(0, str(BACKEND))
try:
    from app.schemas.reference import (CollegeIn, CourseIn, PositionIn,
                                       PositionOut, YearLevelIn)
except ImportError as e:
    bail(f"the real schemas/reference.py would not import ({e}).\n"
         f"  If the module it names is pydantic:  pip install pydantic")

# =========================================================================
print("IMPORTED - the schemas, exercised")
# =========================================================================

# THE REGRESSION THIS CHANGE FIXES. Every one of these is what
# ReferenceLists.tsx actually sends, and every one answered 422 before today.
for label, model, body in [
    ("the College Active switch",  CollegeIn,   {"active": False}),
    ("the College rename",         CollegeIn,   {"name": "College of X"}),
    ("the Course Active switch",   CourseIn,    {"active": False}),
    ("the Year Level Active switch", YearLevelIn, {"active": False}),
    ("the Year Level label edit",  YearLevelIn, {"label": "4th Year"}),
    ("the Position Active switch", PositionIn,  {"active": False}),
    ("a Position description edit", PositionIn, {"description": "Dean of CAST"}),
]:
    try:
        model(**body)
        ok(f"{label} is accepted", True)
    except Exception as e:                                   # noqa: BLE001
        ok(f"{label} is accepted", False,
           f"still refused - {str(e).splitlines()[1].strip() if len(str(e).splitlines()) > 1 else e}")

# A create still carries its fields, and the add form still sends them.
try:
    CollegeIn(code="CCJE", name="College of Criminal Justice", sort_order=5)
    ok("Add college still validates", True)
except Exception as e:                                       # noqa: BLE001
    ok("Add college still validates", False, str(e))

# ---- PositionIn ---------------------------------------------------------
p = PositionIn(name="  Assoc.   Prof.  ")
eq("whitespace is trimmed and collapsed", p.name, "Assoc. Prof.")
eq("description left out stays None here", p.description, None)

for bad, why in [("", "blank"), ("   ", "only spaces")]:
    try:
        PositionIn(name=bad)
        ok(f"a {why} position is refused", False, "it was accepted")
    except Exception:                                        # noqa: BLE001
        ok(f"a {why} position is refused", True)

try:
    PositionIn(name="x" * 256)
    ok("a position longer than the column is refused", False, "it was accepted")
except Exception:                                            # noqa: BLE001
    ok("a position longer than the column is refused", True)
try:
    PositionIn(name="x" * 255)
    ok("and 255 characters is allowed", True)
except Exception as e:                                       # noqa: BLE001
    ok("and 255 characters is allowed", False, str(e))

f = PositionOut.model_fields
ok("PositionOut carries both of her columns",
   "name" in f and "description" in f)
ok("in_use is optional and defaults to None",
   f["in_use"].default is None)
eq("in_use is Optional[int]",
   set(get_args(f["in_use"].annotation)), {int, type(None)})


class FakeRow:
    position_id, name, description = 7, "Dean", "Dean"
    sort_order, active = 3, True


m = PositionOut.model_validate(FakeRow())
eq("an ORM row validates", (m.name, m.description, m.active), ("Dean", "Dean", True))
eq("with no count attached", m.in_use, None)

# =========================================================================
print("SOURCE   - the service, read rather than run")
# =========================================================================
src = SVC.read_text(encoding="utf-8")
tree = ast.parse(src)
funcs = {n.name: n for n in ast.walk(tree)
         if isinstance(n, (ast.AsyncFunctionDef, ast.FunctionDef))}

for name in ("list_positions", "get_position", "position_by_name",
             "position_in_use", "create_position", "update_position",
             "delete_position", "_require"):
    ok(f"SOURCE: {name} exists", name in funcs,
       "the service does not define it")

def body_of(name):
    n = funcs.get(name)
    return ast.unparse(n) if n else ""

ok("SOURCE: create_position refuses a missing name",
   "_require(" in body_of("create_position"))
ok("SOURCE: and defaults the description to the name",
   "setdefault('description'" in body_of("create_position").replace('"', "'"),
   "her two columns start identical; this is the only place that is decided")
def guard_is_live(fn_name, callee):
    """Is the call to `callee` inside an `if` that TESTS something?

    `"position_in_use" in body` was the first version of this and it passed
    a mutation that changed the guard to `if False:` - the call was still
    there, in a branch that could never run. Caught by the mutation script,
    which is what it is for. This looks at the node instead of the text.
    """
    n = funcs.get(fn_name)
    if n is None:
        return False
    for node in ast.walk(n):
        if not isinstance(node, ast.If):
            continue
        if isinstance(node.test, ast.Constant):      # if False: / if True:
            continue
        if any(isinstance(c, ast.Call)
               and getattr(c.func, "id", getattr(c.func, "attr", None)) == callee
               for c in ast.walk(node))\
           or any(isinstance(c, ast.Call)
                  and getattr(c.func, "id", "") == callee
                  for c in ast.walk(node)):
            return True
    return False


ok("SOURCE: update_position refuses a rename that is in use",
   "position_in_use" in body_of("update_position")
   and guard_is_live("update_position", "position_in_use"),
   "renaming a position a profile holds would orphan that profile - the "
   "count is either not taken, or taken inside a branch that cannot run")
ok("SOURCE: delete_position refuses a row in use",
   "position_in_use" in body_of("delete_position"))
ok("SOURCE: position_in_use counts UserProfile.position",
   "UserProfile.position" in body_of("position_in_use"))

# The create guards added with the schema fix.
for fn in ("create_college", "create_course", "create_year_level"):
    ok(f"SOURCE: {fn} checks its own required fields",
       "_require(" in body_of(fn),
       "the schemas are optional now, so the create path has to")

# =========================================================================
print("DATABASE - the migration, actually run")
# =========================================================================
PGBIN = next((p for p in ("/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/15/bin",
                          "/usr/lib/postgresql/14/bin")
              if Path(p, "initdb").is_file()), None)
if not PGBIN or not shutil.which("psql"):
    skipped.append("no local PostgreSQL (initdb/psql), so the migration was "
                   "not run here. It still runs on the VPS.")
else:
    import pwd
    as_user = "postgres" if os.geteuid() == 0 else None
    if as_user:
        try:
            pwd.getpwnam("postgres")
        except KeyError:
            as_user = None
            skipped.append("running as root with no postgres user, and "
                           "PostgreSQL will not start as root.")
    if as_user is not None or os.geteuid() != 0:
        tmp = tempfile.mkdtemp(prefix="llpos-")
        sql = Path(tmp, "m.sql")
        sql.write_text(MIG.read_text(encoding="utf-8"), encoding="utf-8")
        os.chmod(tmp, 0o777); os.chmod(sql, 0o666)
        port = "55432"

        def sh(script):
            cmd = (["su", as_user, "-c", script] if as_user
                   else ["bash", "-lc", script])
            return subprocess.run(cmd, capture_output=True, text=True)

        env = f"export PATH={PGBIN}:$PATH; "
        boot = (f"{env}initdb -D {tmp}/data -U t --auth=trust >/dev/null 2>&1 && "
                f"pg_ctl -D {tmp}/data -o '-k {tmp} -h \"\" -p {port}' "
                f"-l {tmp}/log start >/dev/null 2>&1 && sleep 1 && "
                f"psql -h {tmp} -p {port} -U t -d postgres -q -c 'CREATE DATABASE ll;'")
        if sh(boot).returncode != 0:
            skipped.append("a throwaway PostgreSQL would not start here.")
        else:
            seed = (f"{env}psql -h {tmp} -p {port} -U t -d ll -q -c "
                    f"\"CREATE TABLE public.user_profiles (profile_id serial primary key, "
                    f"position varchar(255));\" && "
                    f"psql -h {tmp} -p {port} -U t -d ll -q -c "
                    f"\"INSERT INTO public.user_profiles (position) VALUES "
                    f"('Professor'),('Professor'),('Instructor II'),"
                    f"('  Assoc. Prof.  '),(NULL),('');\"")
            sh(seed)
            r1 = sh(f"{env}psql -h {tmp} -p {port} -U t -d ll -q -v ON_ERROR_STOP=1 -f {sql}")
            ok("DATABASE: the migration runs", r1.returncode == 0,
               (r1.stderr or "").strip()[:200])

            def rows():
                q = ("SELECT sort_order||'|'||name||'|'||description||'|'||active "
                     "FROM public.positions ORDER BY sort_order, name;")
                out = sh(f'{env}psql -h {tmp} -p {port} -U t -d ll -At -c "{q}"')
                return [l for l in out.stdout.splitlines() if l.strip()]

            got = rows()
            eq("DATABASE: her three, in her order, then the seeded ones", got, [
                "1|Instructor|Instructor|true",
                "2|Professor|Professor|true",
                "3|Dean|Dean|true",
                "100|Assoc. Prof.|Assoc. Prof.|true",
                "100|Instructor II|Instructor II|true",
            ])
            ok("DATABASE: a padded position is trimmed",
               any("Assoc. Prof.|" in r for r in got),
               "'  Assoc. Prof.  ' was seeded with its spaces")
            ok("DATABASE: a position two teachers share is ONE row",
               sum(1 for r in got if "|Professor|" in r) == 1)
            ok("DATABASE: NULL and blank positions seed nothing",
               len(got) == 5, f"{len(got)} rows, expected 5")

            # ON_ERROR_STOP on the SECOND run too. Without it psql exits 0
            # even when a statement failed, and the mutation that removes
            # ON CONFLICT went uncaught: the insert blew up, the whole
            # BEGIN/COMMIT rolled back, the row count was unchanged and the
            # bench called it idempotent.
            r2 = sh(f"{env}psql -h {tmp} -p {port} -U t -d ll -q "
                    f"-v ON_ERROR_STOP=1 -f {sql}")
            ok("DATABASE: running it twice is safe", r2.returncode == 0)
            eq("DATABASE: and adds nothing the second time", rows(), got)

            sh(f"{env}pg_ctl -D {tmp}/data stop >/dev/null 2>&1")
        shutil.rmtree(tmp, ignore_errors=True)

print()
print(f"  {passed} passed, {len(failed)} failed"
      + (f", {len(skipped)} skipped" if skipped else ""))
for s in skipped:
    print(f"  SKIPPED  {s}")
if failed:
    print()
    for f_ in failed:
        print(f"  FAIL  {f_}")
    sys.exit(1)
print("  the real schemas were exercised; the migration was run on a real "
      "database." if not skipped else
      "  the real schemas were exercised.")
sys.exit(0)
