-- Adds `job.remote_type` (遠端工作型態) and exposes it through `mv_job`.
--
-- Column: `remote_type text NULL`, CHECK in ('full', 'partial', 'none').
--   - 'full'    = 完全遠端 (104「完全遠端」, Cake「100% 遠端工作」)
--   - 'partial' = 部分遠端 (104「部分遠端」, Cake「部分遠端工作」)
--   - 'none'    = 無遠端   (the detail page shows no remote option)
--   - NULL      = unknown: the job was not crawled since this column was
--                 added. The crawler fills new jobs on `crawl` and back-fills
--                 existing jobs on `re-crawl` (apps/crawler/src/staleness-sync.ts).
--                 The back-fill does not move `updated_at`: a NULL -> value
--                 write is not a content change.
-- The values MUST stay in sync with `JobRemoteType` in
-- `libs/data-types/src/lib/supabase.@types.ts`.
--
-- `mv_job` drop/rebuild follows `20260804000000_alter_mv_job_add_crawled_at.sql`:
-- materialized views have no `CREATE OR REPLACE`, and `get_unreviewed_jobs`
-- (`RETURNS SETOF mv_job`) depends on the mv_job rowtype. `remote_type` is
-- appended as the LAST mv_job column so every existing column keeps its
-- position.
--
-- `get_jobs_by_preference` returns `j.*` of mv_job under an explicit
-- `RETURNS TABLE`, so the new mv_job column must also go into that column
-- list (after `crawled_at`, before `preference_updated_at`). Otherwise the
-- function fails at call time with "return type mismatch". Its RETURNS TABLE
-- changes, so it is dropped and recreated.
--
-- DROP/CREATE resets ACLs, so every grant is restored below (same roles as
-- `20260917000000_mv_salary_range_multiplier_use_median.sql` and
-- `20260924000000_alter_job_preference_add_reason.sql`).
--
-- Rollback: recreate mv_job / get_unreviewed_jobs from
-- `20260917000000_mv_salary_range_multiplier_use_median.sql`, recreate
-- get_jobs_by_preference from `20260924000000_alter_job_preference_add_reason.sql`,
-- then `ALTER TABLE public.job DROP COLUMN remote_type`.

BEGIN;

-- ── 1. Column + value rule ────────────────────────────────────────────────
ALTER TABLE public."job"
  ADD COLUMN "remote_type" text NULL;

ALTER TABLE public."job"
  ADD CONSTRAINT "job_remote_type_check"
  CHECK (remote_type IS NULL OR remote_type = ANY (ARRAY['full'::text, 'partial'::text, 'none'::text]));

-- ── 2. Drop mv_job and its dependents ─────────────────────────────────────
DROP FUNCTION IF EXISTS public.get_unreviewed_jobs(uuid);
DROP FUNCTION IF EXISTS public.get_jobs_by_preference(uuid, text);
DROP MATERIALIZED VIEW IF EXISTS public.mv_job;

-- ── 3. mv_job (+ remote_type as the last column) ──────────────────────────
CREATE MATERIALIZED VIEW public."mv_job" AS
 SELECT j.id,
    j.title,
    COALESCE(lg.id, j.location) AS location,
    j.detail_link,
    j.salary,
    j.salary_type,
    j.min_salary,
    j.max_salary,
        CASE
            WHEN j.min_salary > 0 AND j.max_salary < 9999999 THEN round((j.min_salary + j.max_salary)::numeric / 2.0, 0)
            WHEN j.min_salary > 0 AND j.max_salary = 9999999 THEN round(j.min_salary::numeric * (1.0 + mv.ratio) / 2.0, 0)
            ELSE NULL::numeric
        END AS avg_salary,
    j.created_at,
    j.updated_at,
    j.description,
    c.id AS company_id,
    c.name AS company_name,
    c.link AS company_link,
    c.type AS company_type,
    array_agg(jkg.tech) FILTER (WHERE jkg.tech IS NOT NULL) AS techs,
    array_agg((jkg.tech || ':'::text) || jkg.keywords) FILTER (WHERE jkg.tech IS NOT NULL) AS tech_mappings,
    j.closed,
    jk.description_ch_en_ratio,
    jk.keyword_groups,
    j.crawled_at,
    j.remote_type
   FROM job j
     JOIN job_keyword jk ON jk.id = j.id
     JOIN company c ON j.company_id = c.id
     LEFT JOIN job_tech jkg ON jkg.job_id = j.id
     LEFT JOIN location_group_location lgl ON j.location = lgl.location
     LEFT JOIN location_group lg ON lgl.location_group = lg.id
     LEFT JOIN mv_salary_range_multiplier mv ON j.salary_type = mv.salary_type
  WHERE j.closed = false
  GROUP BY j.id, j.title, (COALESCE(lg.id, j.location)), j.detail_link, j.salary, j.salary_type, j.min_salary, j.max_salary, j.created_at, j.updated_at, j.description, c.id, c.name, c.link, c.type, jk.description_ch_en_ratio, j.closed, mv.ratio, jk.keyword_groups, j.crawled_at, j.remote_type
  ORDER BY j.min_salary DESC, j.max_salary DESC, j.updated_at DESC;

CREATE UNIQUE INDEX mv_job_id_idx ON public.mv_job USING btree (id);
CREATE INDEX ix_mv_job_company_id ON public.mv_job USING btree (company_id);
CREATE INDEX ix_mv_job_crawled_at ON public.mv_job USING btree (crawled_at DESC);
CREATE INDEX ix_mv_job_max_salary ON public.mv_job USING btree (max_salary DESC);
CREATE INDEX ix_mv_job_min_salary ON public.mv_job USING btree (min_salary DESC);
CREATE INDEX ix_mv_job_remote_type ON public.mv_job USING btree (remote_type);
CREATE INDEX ix_mv_job_salary_type ON public.mv_job USING btree (salary_type);
CREATE INDEX ix_mv_job_techs ON public.mv_job USING gin (techs);
CREATE INDEX ix_mv_job_updated_at ON public.mv_job USING btree (updated_at DESC);
CREATE INDEX mv_job_location_idx ON public.mv_job USING btree (location);

GRANT ALL ON public.mv_job TO anon, authenticated, service_role;

-- ── 4. get_unreviewed_jobs (RETURNS SETOF mv_job, unchanged body) ─────────
CREATE OR REPLACE FUNCTION public.get_unreviewed_jobs(p_user_id uuid)
 RETURNS SETOF mv_job
 LANGUAGE sql
 STABLE
AS $function$
   SELECT j.*
   FROM mv_job j
   WHERE NOT EXISTS (
     SELECT 1 FROM job_preference jp
     WHERE jp.job_id = j.id
       AND jp.user_id = p_user_id
   );
 $function$;

GRANT EXECUTE ON FUNCTION public.get_unreviewed_jobs(uuid) TO anon, authenticated, service_role;

-- ── 5. get_jobs_by_preference (+ remote_type after crawled_at) ────────────
CREATE OR REPLACE FUNCTION public.get_jobs_by_preference(p_user_id uuid, p_preference text)
 RETURNS TABLE(id text, title text, location text, detail_link text, salary text, salary_type text, min_salary integer, max_salary integer, avg_salary numeric, created_at timestamp with time zone, updated_at timestamp with time zone, description text, company_id text, company_name text, company_link text, company_type text, techs text[], tech_mappings text[], closed boolean, description_ch_en_ratio numeric, keyword_groups jsonb, crawled_at timestamp with time zone, remote_type text, preference_updated_at timestamp with time zone, preference_reason text)
 LANGUAGE sql
 STABLE
AS $function$
  SELECT j.*, jp.updated_at AS preference_updated_at, jp.reason AS preference_reason
  FROM mv_job j
  JOIN job_preference jp
    ON jp.job_id = j.id
   AND jp.user_id = p_user_id
   AND jp.preference = p_preference;
$function$;

GRANT EXECUTE ON FUNCTION public.get_jobs_by_preference(uuid, text) TO anon, authenticated, service_role;

COMMIT;
