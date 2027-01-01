# 最小自架 Supabase

只跑 CodeShore 用得到的 4 個元件，取代 Supabase 雲端。**應用程式碼不用改**，只換環境變數。

| 元件 | Image | 取代雲端的什麼 |
|---|---|---|
| `db` | `postgres:17-alpine` | Supabase Postgres |
| `rest` | `postgrest/postgrest` | `/rest/v1`（`.from()` / `.rpc()`） |
| `auth` | `supabase/gotrue` | `/auth/v1`（登入、`auth.getUser`） |
| `proxy` | `caddy` | Kong，只做路徑分流 |

沒有 Studio、Realtime、Storage、Edge Functions、Analytics。CodeShore 都沒有用到。

> **狀態（2026-11-24）：本機實測通過**，用的是空資料庫。Docker 29.9.3、GoTrue v2.164.0、PostgREST v12.2.3。
> 真的 backend 已經接上測過。雲端資料已經完整搬到本機（見「從雲端搬資料」的實際紀錄）。
> 還沒測的項目：瀏覽器實際登入、OAuth。見「驗證清單」。

## 啟動

```bash
cd infra/selfhost
cp .env.example .env
node gen-keys.mjs          # 把輸出的 4 行貼進 .env 上半部

docker compose up -d                           # db、auth、rest、proxy
docker compose --profile setup run --rm schema # 只在第一次：灌 supabase/schema.sql
```

`schema` 一定要在 `auth` 健康之後才跑。`schema.sql` 有 2 個 foreign key 指向 `auth.users`，
而 `auth.users` 是 GoTrue 啟動時自己的 migration 建出來的。

### `schema.sql` 不能直接重播

`scripts/sync-supabase-schema.mjs` 產生的 `schema.sql`，每個區段內按**名稱**排序，不是按相依關係。
直接 `psql -f` 會依序撞到：

1. `job_tech` 的 FK 排在 `tech` 的 PK 前面
2. materialized view 上的 index 排在 view 前面
3. `mv_job` 參照 `mv_salary_range_multiplier`，但按字母排在它前面
4. function 回傳 `SETOF mv_job`，需要 view 先存在

`init/load-schema.sh` 在灌入時重排成
`Tables → 非 FK 約束 → Views（拓撲排序）→ Indexes → Functions → FK`，整份包在一個 transaction 裡。

`sync-supabase-schema.mjs` 已經改成直接輸出這個順序（view 的相依從 `pg_depend` 讀）。
下次 `pnpm db:sync` 之後，`schema.sql` 本身就能直接重播，那時這個重排可以拿掉。
在那之前，對已經排好的檔案再重排一次也沒有副作用。

重灌前要先清掉舊資料：`docker compose down -v`，再從 `up -d` 開始。

## 前後端單體 container（推薦的日常用法）

`app` service 把 frontend + backend 包成一個 container（`Dockerfile.app`，以 `Dockerfile.aws` 為基礎），
NestJS 同時 serve 前端靜態檔與 `/api`。不用再手動帶環境變數，也不會不小心連到雲端。

```bash
cd infra/selfhost
docker compose up -d --build     # 第一次、或改了程式碼之後
docker compose up -d             # 平常
# 打開 http://localhost:8080
sh login-link.sh                 # 第一次登入（之後 session 會一直續期）
```

- 前端的 Supabase 網址與 anon key 在 **build 時**帶入（`VITE_*` 是編譯進 bundle 的）。
  改了 `.env` 的 `ANON_KEY` / `API_EXTERNAL_URL` / `ADMIN_EMAILS` 之後要 `--build`。
- `Dockerfile.app` 會在 build 前刪掉 `apps/frontend/.env`。`.dockerignore` 沒有排除它，
  不刪的話雲端的設定會被複製進 image。
- backend 在 container 裡走 compose 網路打 `http://proxy:8000`；瀏覽器打 `http://localhost:8000`。
- `.env` 的 `ADMIN_EMAILS`、`OPENROUTER_API_KEY` 從根目錄 `.env` 複製。後者只有 AI 相關的後台功能會用到。
- 預設只綁 `127.0.0.1:8080`，同網路的其他機器連不到。要從手機連，見下一節。

要改前端並即時看結果時，還是用下一節的 `nx serve` 開發模式比較快。

## 應用程式要換的環境變數（nx serve 開發模式）

根目錄 `.env`（backend、crawler、`libs/supabase`）：

```
SUPABASE_URL=http://localhost:8000
SUPABASE_SERVICE_ROLE_KEY=<infra/selfhost/.env 的 SERVICE_ROLE_KEY>
```

前端（`VITE_*`）：

```
VITE_SUPABASE_URL=http://localhost:8000
VITE_SUPABASE_ANON_KEY=<infra/selfhost/.env 的 ANON_KEY>
```

不想改 `.env` 也可以，用環境變數覆蓋。dotenv 與 Vite 都不會蓋掉已經存在的環境變數：

```bash
SR=$(grep ^SERVICE_ROLE_KEY= infra/selfhost/.env | cut -d= -f2-)
ANON=$(grep ^ANON_KEY= infra/selfhost/.env | cut -d= -f2-)
SUPABASE_URL=http://localhost:8000 SUPABASE_SERVICE_ROLE_KEY="$SR" npx nx serve backend
VITE_SUPABASE_URL=http://localhost:8000 VITE_SUPABASE_ANON_KEY="$ANON" npx nx serve frontend
```

注意：Vite 設定是 `host: 'localhost'`，在這台 Windows 上只綁到 IPv6 的 `[::1]:4200`。
如果瀏覽器把 `localhost` 解析成 `127.0.0.1` 而打不開，改用 `http://[::1]:4200`。

## 權限設計（和雲端不同的地方）

`init/00-roles.sh` 只讓 `service_role` 讀寫 `public`。`anon` 與 `authenticated` 只有 `USAGE`，
看不到任何表。

雲端 Supabase 預設讓 `anon` 也能讀寫 `public` 的表，這裡刻意收緊。原因是前端只拿 anon key
做登入，資料一律經過 backend。如果某個前端功能直接用 supabase-js 查表，它在這裡會拿到 permission
denied。目前掃過的結果是沒有這種用法。

## 驗證清單

| # | 項目 | 結果 |
|---|---|---|
| 1 | `docker compose ps` 四個 service 都在跑，`db` 與 `auth` 是 healthy | 通過 |
| 2 | `docker compose logs auth` 沒有 migration 錯誤（54 個全部套用） | 通過 |
| 3 | `curl http://localhost:8000/auth/v1/health` 回 200 | 通過 |
| 4 | 用 `SERVICE_ROLE_KEY` 打 `GET /rest/v1/company?limit=1` 回 `[]` | 通過 |
| 5 | 同一個網址改用 `ANON_KEY`，回 `permission denied for table company` | 通過 |
| 6 | 用 `SERVICE_ROLE_KEY` 打 `POST /rest/v1/rpc/refresh_mv_company` 回 204 | 通過 |
| 7 | email 註冊與登入（用 supabase-js，不是瀏覽器） | 通過 |
| 8 | `auth.getUser(token)`：合法 token 通過，亂寫的 token 被拒（與 `auth.guard.ts` 同一個呼叫） | 通過 |
| 9 | 從 `http://localhost:4200` 發 CORS preflight，`/auth/v1` 與 `/rest/v1` 都回正確的 header | 通過 |
| 10 | 真的 backend（`nx serve backend`）：公開 API 200；沒 token 與亂寫的 token 401；本機 GoTrue 發的 token 200 | 通過 |
| 11 | 瀏覽器實際登入 | **未測**（測試用的 Chrome 連不到這台的 localhost） |
| 12 | Google / GitHub OAuth 導回 `SITE_URL` | **未測**，需要 client id |
| 13 | 物件數：20 張表、13 個 materialized view、24 個 function、15 個 FK | 與 `schema.sql` 相符 |
| 14 | 新版 `sync-supabase-schema.mjs` 的輸出直接灌進空資料庫 | 通過（查詢改接本機 DB 產生） |
| 15 | `migrate`：public 資料、`auth.users` 與 `auth.identities`、依相依順序 refresh | 通過（以本機 DB 當來源） |

第 13 項：`schema.sql` 裡有 16 行含 `FOREIGN KEY`。多出來的那一行在 function 內文裡
（執行時才重建 FK），不是 schema 本身的約束。

如果 GoTrue 的 log 提到某個 role 不存在，把它補進 `init/00-roles.sh`，再 `docker compose down -v` 重來。

### CORS

雲端的 CORS 是 Kong 處理的。GoTrue 與 PostgREST 自己不會回 `Access-Control-Allow-Origin`，
少了這個 header，瀏覽器會擋下前端的登入請求。`Caddyfile` 補上了這段，行為和雲端一樣（`*`）。

## 從雲端搬資料

`init/migrate-from-cloud.sh`，**只讀雲端**。

**推薦做法：schema 也從雲端拿。** 這樣能保證欄位和雲端完全一致，不受 repo 裡 `schema.sql`
是否過期或有未 commit 改動的影響。`pg_dump --schema-only` 本身就會照相依順序排好。

```bash
# .env 填 CLOUD_DB_URL（格式見 .env.example，用 session pooler）
docker compose down -v && docker compose up -d --wait

# schema：直接從雲端 dump（只讀系統表，負擔很小）
docker run --rm --network codeshore-selfhost_default --env-file .env postgres:17-alpine sh -c '
  pg_dump "$CLOUD_DB_URL" --schema-only --schema=public --no-owner --no-privileges --no-comments \
    | grep -vE "^CREATE SCHEMA public;|^SET transaction_timeout" > /tmp/s.sql
  PGPASSWORD="$POSTGRES_PASSWORD" psql -h db -U postgres -v ON_ERROR_STOP=1 --single-transaction -q -f /tmp/s.sql
  PGPASSWORD="$POSTGRES_PASSWORD" psql -h db -U postgres -q -c "NOTIFY pgrst, '"'"'reload schema'"'"'"'

# 資料與帳號
docker compose --profile setup run --rm migrate
```

雲端連不上時，才用 `docker compose --profile setup run --rm schema` 灌 repo 裡的 `schema.sql`。

### 實際搬移紀錄（2026-11-24）

- 雲端：資料庫 58 MB，`public` 43 MB。`migrate` 跑了 13 秒。
- 20 張表與 `auth.users`、`auth.identities` 的筆數，雲端與本機逐表比對後完全相同
  （例如 `job` 613、`company` 4823、`tech` 534、`auth.users` 36）。
- 唯一沒搬的欄位是 `auth.users.confirmed_at`。它在本機是 generated column，會從 `email_confirmed_at` 自動算出。
- 13 個 materialized view 都 refresh 過，backend 的 `/api/job`、`/api/company`、`/api/keyword/group` 都有資料。

它做三件事：

1. **`public` 資料**：`pg_dump --data-only`，匯入時用 `--disable-triggers` 暫停 FK 檢查，
   整份在一個 transaction 裡。
2. **使用者帳號**：`auth.users` 與 `auth.identities`。只搬兩邊都有、而且不是 generated 的欄位，
   因為雲端的 GoTrue 通常比這裡新，欄位比較多。
   - 密碼是 bcrypt hash，直接搬，使用者不用重設密碼。
   - `user.id` 不變，所以 `ai_suggestion.reviewed_by` 與 `job_filter_subscription.user_id` 不用改。
3. 依相依順序 refresh 全部 materialized view（例如 `mv_job` 排在 `mv_salary_range_multiplier` 之後）。

target 的 `public.job` 不是空的時候，script 會直接停下。

不搬 session 與 refresh token。`JWT_SECRET` 換了，雲端發出的舊 session 本來就會失效，
所以使用者要重新登入一次。

雲端的 session pooler 在 `aws-1-ap-northeast-2`（2026-11-24 確認過，`aws-0` 找不到這個專案）。

## 本機登入（不用 OAuth）

從雲端搬過來的帳號全部是 Google / GitHub 登入，沒有密碼。本機只有自己用，所以不設 OAuth，
改用 GoTrue 的一次性登入連結（magic link）。

### 登入頁的「本機登入」按鈕（app container）

`.env` 有設 `LOCAL_LOGIN_EMAIL` 時，app container 的登入頁只會顯示一個「本機登入」按鈕。
按下去的流程：

1. 瀏覽器整頁跳到 `GET /api/auth/local-login?redirect_to=<origin>/auth/callback`
2. backend 用 service role key 呼叫 GoTrue 的 `admin/generate_link`，302 到那個一次性連結
3. GoTrue 驗證後，帶著 session 導回 `/auth/callback`，supabase-js 從網址取出 session

開關有兩個，compose 讓它們一起開、一起關：

| 開關 | 在哪裡 | 沒設定時 |
|---|---|---|
| `LOCAL_LOGIN_EMAIL`（runtime） | backend | `/api/auth/local-login` 回 404 |
| `VITE_LOCAL_LOGIN=true`（build time） | 前端 | 登入頁維持 Google / GitHub 按鈕 |

AWS / Azure / GCP 的部署都不會設這兩個值，所以正式環境不受影響。
**誰連得到這個 backend，誰就能用這個帳號登入**，所以 app container 只綁 `127.0.0.1`。

### 備用：script

不想重 build、或用 `nx serve` 開發模式時：

```bash
sh infra/selfhost/login-link.sh                    # 預設用 apps/frontend/.env 的 VITE_ADMIN_EMAILS 第一個
sh infra/selfhost/login-link.sh someone@example.com
ORIGIN=http://[::1]:4200 sh infra/selfhost/login-link.sh   # 瀏覽器要用 [::1] 開前端時
```

它用 service role key 呼叫 GoTrue 的 `admin/generate_link`，再直接用瀏覽器打開連結。連結不會印出來。
登入後是同一個帳號（同一個 `user.id`），原本的 OAuth 綁定不受影響。session 會自動續期，通常只要跑一次。

要讓連結的路徑正確（`/auth/v1/verify`），`docker-compose.yml` 設了 `GOTRUE_MAILER_URLPATHS_*`。
少了它，連結會變成 `/verify`，在 proxy 後面是 404。

## OAuth

GoTrue 的 callback 是 `${API_EXTERNAL_URL}/auth/v1/callback`。本機就是 `http://localhost:8000/auth/v1/callback`。

1. **GitHub**：Settings → Developer settings → OAuth Apps → New OAuth App。
   - Homepage URL：`http://localhost:4200`
   - Authorization callback URL：`http://localhost:8000/auth/v1/callback`
2. **Google**：Google Cloud Console → APIs & Services → Credentials → OAuth client ID（Web application）。
   - Authorized redirect URIs：`http://localhost:8000/auth/v1/callback`
3. 把 client id 與 secret 填進 `.env`，`GITHUB_ENABLED=true` / `GOOGLE_ENABLED=true`，
   再 `docker compose up -d auth`。

正式環境要另外建一組，callback 換成正式的 `API_EXTERNAL_URL`。

## 版本

`GOTRUE_VERSION` 與 `POSTGREST_VERSION` 可以在 `.env` 覆寫。預設值是寫這份設定時記得的版本，
第一次啟動前請到 Docker Hub 確認 tag 存在。
