#!/bin/sh
# 從雲端 Supabase 把資料搬進本機自架版。只讀雲端，不會改雲端任何東西。
#
#   docker compose --profile setup run --rm migrate
#
# 前提：本機已經跑過 `schema`（public 的表都在、而且是空的），auth 已經 healthy。
#
# 搬什麼：
#   1. public 的全部資料（pg_dump --data-only）
#   2. auth.users 與 auth.identities（只搬兩邊都有、而且不是 generated 的欄位，
#      因為雲端的 GoTrue 版本通常比本機新，欄位比較多）
#   3. 搬完依相依順序 refresh 全部 materialized view
# 不搬：session、refresh token。JWT_SECRET 換了，舊 session 本來就會失效。
set -eu

: "${CLOUD_DB_URL:?CLOUD_DB_URL is required}"
TARGET="host=db user=postgres dbname=${TARGET_DB:-postgres}"
export PGPASSWORD="$POSTGRES_PASSWORD"

echo "== check target is empty"
rows=$(psql "$TARGET" -tAc "select count(*) from public.job")
if [ "$rows" != "0" ]; then
  echo "public.job is not empty ($rows rows). Run 'docker compose down -v' and load the schema again." >&2
  exit 1
fi

echo "== 1/3 public data"
# --disable-triggers：匯入時暫停 FK 檢查，資料順序不必符合 FK 順序（target 端要 superuser）
pg_dump "$CLOUD_DB_URL" --data-only --schema=public --disable-triggers --no-owner --no-privileges \
  | psql "$TARGET" -v ON_ERROR_STOP=1 --single-transaction -q

echo "== 2/3 auth users"
for t in users identities; do
  # 本機這張表可寫入的欄位（排除 generated column）
  cols=$(psql "$TARGET" -tAc "
    select string_agg(quote_ident(attname), ',' order by attnum)
    from pg_attribute
    where attrelid = 'auth.$t'::regclass and attnum > 0 and not attisdropped and attgenerated = ''")
  # 再跟雲端取交集
  cols=$(psql "$CLOUD_DB_URL" -tAc "
    select string_agg(quote_ident(attname), ',' order by attnum)
    from pg_attribute
    where attrelid = 'auth.$t'::regclass and attnum > 0 and not attisdropped
      and quote_ident(attname) = any (string_to_array('$cols', ','))")
  echo "   auth.$t: $(echo "$cols" | tr ',' '\n' | wc -l) columns"
  psql "$CLOUD_DB_URL" -c "\copy (select $cols from auth.$t) to stdout" \
    | psql "$TARGET" -v ON_ERROR_STOP=1 -c "\copy auth.$t ($cols) from stdin"
done

echo "== 3/3 refresh materialized views (dependency order)"
psql "$TARGET" -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    WITH RECURSIVE deps AS (
      SELECT DISTINCT v.oid AS view_oid, ref.oid AS dep_oid
      FROM pg_depend d
      JOIN pg_rewrite rw ON rw.oid = d.objid
      JOIN pg_class v ON v.oid = rw.ev_class
      JOIN pg_class ref ON ref.oid = d.refobjid
      WHERE v.relkind = 'm' AND ref.relkind = 'm' AND v.oid <> ref.oid
    ), depth AS (
      SELECT c.oid, 0 AS lvl FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'm'
      UNION ALL
      SELECT d.view_oid, depth.lvl + 1 FROM deps d JOIN depth ON depth.oid = d.dep_oid
    )
    SELECT c.oid::regclass AS mv, max(lvl) AS lvl
    FROM depth JOIN pg_class c ON c.oid = depth.oid
    GROUP BY c.oid ORDER BY 2, 1::text
  LOOP
    RAISE NOTICE 'refresh % (level %)', r.mv, r.lvl;
    EXECUTE format('REFRESH MATERIALIZED VIEW %s', r.mv);
  END LOOP;
END $$;
SQL

echo "== done"
psql "$TARGET" -tAc "select 'public rows: ' || sum(n_live_tup) from pg_stat_user_tables where schemaname = 'public'"
psql "$TARGET" -tAc "select 'auth users: ' || count(*) from auth.users"
