import { InternalServerErrorException } from '@nestjs/common';

import { getSupabaseClient } from '@codeshore/supabase';

/**
 * Local self-host login (infra/selfhost): signs the configured account in
 * without OAuth, through a one-time GoTrue magic link.
 *
 * Off unless `LOCAL_LOGIN_EMAIL` is set. Only infra/selfhost/docker-compose.yml
 * sets it; the AWS / Azure / GCP deploys never do, so in production the route
 * answers 404. Whoever can reach the route is signed in as this account, which
 * is why the self-host app container is bound to 127.0.0.1 only.
 */
export function getLocalLoginEmail(): string | undefined {
  const email = process.env['LOCAL_LOGIN_EMAIL']?.trim();
  return email ? email : undefined;
}

function isHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Returns GoTrue's one-time `action_link` for `email`. Opening it verifies the
 * token and redirects to `redirectTo` with the session in the URL fragment,
 * where supabase-js (`detectSessionInUrl`) picks it up.
 *
 * GoTrue still checks `redirectTo` against its own allow list and falls back
 * to SITE_URL when it does not match, so a bad value cannot send the session
 * to another site.
 */
export async function createLocalLoginLink(email: string, redirectTo?: string): Promise<string> {
  const { data, error } = await getSupabaseClient().auth.admin.generateLink({
    type: 'magiclink',
    email,
    options: isHttpUrl(redirectTo) ? { redirectTo } : undefined,
  });

  const link = data?.properties?.action_link;
  if (error || !link) {
    throw new InternalServerErrorException(`Local login failed: ${error?.message ?? 'GoTrue returned no action_link'}`);
  }
  return link;
}
