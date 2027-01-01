import { Provider } from '@supabase/supabase-js';

import { baseURL } from '../../httpClient/constants';
import { supabase } from '../../lib/supabase';

const REDIRECT_URL = `${window.location.origin}/auth/callback`;

// Self-host only (env.localLogin): a full-page navigation, not an XHR, because
// the backend answers with a redirect chain (backend -> GoTrue -> /auth/callback)
// that has to end in the browser's address bar for supabase-js to read the
// session from the URL fragment.
export const localLoginUrl = (): string =>
  `${baseURL}/api/auth/local-login?redirect_to=${encodeURIComponent(REDIRECT_URL)}`;

export const signInLocally = (): void => {
  window.location.assign(localLoginUrl());
};

export const signInWithProvider = (provider: Provider) =>
  supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: REDIRECT_URL },
  });

export const signInWithEmail = (email: string, password: string) =>
  supabase.auth.signInWithPassword({ email, password });

export const signOut = () => supabase.auth.signOut();
