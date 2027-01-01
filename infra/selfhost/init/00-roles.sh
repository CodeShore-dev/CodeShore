#!/bin/sh
# 建立 PostgREST 與 GoTrue 需要的角色，只在 db volume 第一次初始化時執行。
# 角色名稱跟 Supabase 雲端一致，supabase-js 與 schema.sql 都不用改。
set -eu

psql -v ON_ERROR_STOP=1 -U postgres -d postgres -v pw="$ROLE_PASSWORD" <<'SQL'
-- PostgREST 依 JWT 的 role claim 切換到這三個角色
CREATE ROLE anon NOLOGIN NOINHERIT;
CREATE ROLE authenticated NOLOGIN NOINHERIT;
CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;

-- PostgREST 用這個角色登入，再 SET ROLE 成上面三個之一
CREATE ROLE authenticator LOGIN NOINHERIT PASSWORD :'pw';
GRANT anon, authenticated, service_role TO authenticator;

-- GoTrue 用這個角色登入，並擁有 auth schema（它自己跑 migration）
CREATE ROLE supabase_auth_admin LOGIN NOINHERIT CREATEROLE PASSWORD :'pw';
CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;
GRANT CREATE ON DATABASE postgres TO supabase_auth_admin;
ALTER ROLE supabase_auth_admin SET search_path = auth;
GRANT USAGE ON SCHEMA auth TO postgres, service_role;

-- public：只有 service_role（backend）能讀寫。
-- 前端只拿 anon key 做登入，不直接查資料，所以 anon / authenticated 只給 USAGE。
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO service_role;
SQL
