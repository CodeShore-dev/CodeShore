#!/bin/sh
# 把 supabase/schema.sql 灌進 public。
#
# schema.sql 由 scripts/sync-supabase-schema.mjs 產生，區段順序是
#   Tables → Constraints → Indexes → Views → Functions
# 每個區段內按名稱排序，不是按相依關係。所以不能直接重播：
#   - FK 可能排在被參照表的 PK 之前（例如 job_tech -> tech）
#   - 有 index 建在 materialized view 上，但 view 排在 index 後面
#   - view 之間互相參照（例如 mv_job -> mv_salary_range_multiplier）
#   - function 的回傳型別是 view（例如 SETOF mv_job）
# 這裡重排成可重播的順序：
#   Tables → 非 FK 約束 → Views（拓撲排序）→ Indexes → Functions → FK
# 整份在一個 transaction 裡，任何一句失敗就全部 rollback。
set -eu

awk '
  # 名稱 name 是否以「完整單字」出現在 s 裡（mv_tech 不能誤中 mv_tech_tags）
  function uses(s, name,    i, rest, after) {
    rest = s
    while ((i = index(rest, name)) > 0) {
      after = substr(rest, i + length(name), 1)
      before = (i > 1) ? substr(rest, i - 1, 1) : ""
      if (after !~ /[a-z0-9_]/ && before !~ /[a-z0-9_]/) return 1
      rest = substr(rest, i + length(name))
    }
    return 0
  }
  function visit(v,    j) {
    if (state[v] == 2) return
    if (state[v] == 1) { print "view dependency cycle at " v > "/dev/stderr"; exit 1 }
    state[v] = 1
    for (j = 1; j <= nv; j++)
      if (vname[j] != v && uses(vbody[v], vname[j])) visit(vname[j])
    state[v] = 2
    sorted = sorted vbody[v]
  }

  /^-- =+ .* =+$/ {
    sec = $0
    sub(/^-- =+ /, "", sec); sub(/ =+$/, "", sec)
    next
  }
  sec == "Constraints" && /FOREIGN KEY/ { fk = fk $0 "\n"; next }
  sec == "Views" && /^CREATE (MATERIALIZED )?VIEW / {
    cur = $0
    sub(/^CREATE (MATERIALIZED )?VIEW (public\.)?"?/, "", cur)
    sub(/"? .*$/, "", cur)
    vname[++nv] = cur
  }
  sec == "Views" { if (cur != "") vbody[cur] = vbody[cur] $0 "\n"; else buf["Views"] = buf["Views"] $0 "\n"; next }
  { buf[sec] = buf[sec] $0 "\n" }

  END {
    for (k = 1; k <= nv; k++) visit(vname[k])
    buf["Views"] = buf["Views"] sorted

    printf "%s", buf[""]
    n = split("Tables Constraints Views Indexes Functions", order, " ")
    for (i = 1; i <= n; i++) {
      print "-- ============ " order[i] " ============"
      printf "%s", buf[order[i]]
      delete buf[order[i]]
    }
    delete buf[""]
    for (s in buf) {
      print "-- ============ " s " (unrecognised section, kept at end) ============"
      printf "%s", buf[s]
    }
    print "-- ============ Foreign keys ============"
    printf "%s", fk
  }
' /schema.sql > /tmp/schema.ordered.sql

psql -h db -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction -q \
  -f /tmp/schema.ordered.sql

# 讓 PostgREST 重新讀 schema，新的表與 function 才查得到
psql -h db -U postgres -d postgres -q -c "NOTIFY pgrst, 'reload schema'"

echo "schema loaded"
