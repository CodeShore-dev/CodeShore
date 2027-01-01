#!/bin/sh
# 本機自架版專用：不經過 OAuth，直接用一次性登入連結（magic link）登入。
#
#   sh infra/selfhost/login-link.sh                 # 用 apps/frontend/.env 的 VITE_ADMIN_EMAILS 第一個
#   sh infra/selfhost/login-link.sh you@example.com # 指定帳號
#   ORIGIN=http://[::1]:4200 sh infra/selfhost/login-link.sh
#
# 用 service role key 呼叫 GoTrue 的 admin API 產生連結，再直接用瀏覽器打開。
# 連結不印出來：它等同一次性的登入憑證。
# 帳號必須已經存在（不會建立新帳號）。
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
API=${API:-http://localhost:8000}
envv() { grep -E "^$1=" "$HERE/.env" | head -1 | cut -d= -f2- | tr -d '\r"'; }
# 預設導回 SITE_URL（app container 是 http://localhost:8080）
ORIGIN=${ORIGIN:-$(envv SITE_URL)}
ORIGIN=${ORIGIN:-http://localhost:8080}

SR=$(envv SERVICE_ROLE_KEY)
EMAIL=${1:-$(envv ADMIN_EMAILS | cut -d, -f1)}
EMAIL=${EMAIL:-$(grep -E '^VITE_ADMIN_EMAILS=' "$ROOT/apps/frontend/.env" 2>/dev/null | cut -d= -f2- | tr -d '\r"' | cut -d, -f1)}
[ -n "$SR" ] || { echo "SERVICE_ROLE_KEY not found in $HERE/.env" >&2; exit 1; }
[ -n "$EMAIL" ] || { echo "No email given and VITE_ADMIN_EMAILS is empty" >&2; exit 1; }

BODY=$(node -e 'process.stdout.write(JSON.stringify({type:"magiclink",email:process.argv[1],redirect_to:process.argv[2]}))' \
  "$EMAIL" "$ORIGIN/auth/callback")

LINK=$(curl -sf -X POST "$API/auth/v1/admin/generate_link" \
  -H "apikey: $SR" -H "Authorization: Bearer $SR" -H "Content-Type: application/json" \
  -d "$BODY" | node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
      const j = JSON.parse(s); const l = j.action_link || j.properties?.action_link;
      if (!l) { console.error("no action_link in response"); process.exit(1); }
      process.stdout.write(l);
    })') || { echo "generate_link failed (is the account $EMAIL present? is auth up?)" >&2; exit 1; }

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) powershell.exe -NoProfile -Command "Start-Process '$LINK'" ;;
  Darwin) open "$LINK" ;;
  *) xdg-open "$LINK" ;;
esac
echo "Opened a one-time login link for $EMAIL in the browser (redirect: $ORIGIN/auth/callback)."
