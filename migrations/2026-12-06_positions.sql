-- migrations/2026-12-06_positions.sql
-- ===========================================================================
-- Ms. Melanie, Recommendations page 25 requirement 3:
--     "Insert Position Table Option ... Position Values are:
--      Instructor, Professor, Dean"
--
-- A FOURTH REFERENCE LIST, beside colleges, courses and year_levels, and
-- built the same way: `active` to retire a row, no foreign key from
-- user_profiles, which stores the text.
--
-- NO COLLEGE. Course and year_levels hang off a college; a position does
-- not - an Instructor is an Instructor in every college.
--
-- SEEDED FROM WHAT IS ALREADY THERE as well as from her three. The Position
-- box has been free text since the beginning, so real profiles hold real
-- titles; adding only Instructor/Professor/Dean would mean the next time
-- one of those teachers opened Edit Profile her own title was not on the
-- list. Nobody's title disappears on the day the box becomes a dropdown.
--
--     psql "$DATABASE_URL" -f migrations/2026-12-06_positions.sql
--
-- It is safe to run twice: the table is created IF NOT EXISTS and every
-- insert is ON CONFLICT DO NOTHING.
-- ===========================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.positions (
    position_id  SERIAL PRIMARY KEY,
    -- varchar(255) to match user_profiles.position EXACTLY. A value this
    -- table accepted and that column could not would fail at save time, on
    -- the teacher's screen, which is the wrong place to find out.
    name         VARCHAR(255) NOT NULL UNIQUE,
    description  VARCHAR(255) NOT NULL,
    sort_order   INTEGER      NOT NULL DEFAULT 0,
    active       BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Her three, first and in her order.
INSERT INTO public.positions (name, description, sort_order) VALUES
    ('Instructor', 'Instructor', 1),
    ('Professor',  'Professor',  2),
    ('Dean',       'Dean',       3)
ON CONFLICT (name) DO NOTHING;

-- Then every position already typed into a profile. sort_order 100 so they
-- sit below her three rather than interleaved with them.
INSERT INTO public.positions (name, description, sort_order)
SELECT DISTINCT btrim(p.position), btrim(p.position), 100
FROM public.user_profiles p
WHERE p.position IS NOT NULL
  AND btrim(p.position) <> ''
ON CONFLICT (name) DO NOTHING;

COMMIT;

-- What it added, to read back after running it:
--     SELECT name, description, sort_order, active FROM public.positions
--     ORDER BY sort_order, name;
--
-- TO UNDO (nothing else references this table):
--     DROP TABLE IF EXISTS public.positions;
