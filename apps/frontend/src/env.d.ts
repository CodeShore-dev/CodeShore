/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_ADMIN_EMAILS?: string;
  readonly VITE_GA_MEASUREMENT_ID?: string;
  readonly VITE_LOCAL_LOGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
