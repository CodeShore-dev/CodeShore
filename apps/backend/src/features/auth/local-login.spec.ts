import { NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthController } from './auth.controller';
import { createLocalLoginLink, getLocalLoginEmail } from './local-login';

const generateLink = vi.fn();
vi.mock('@codeshore/supabase', () => ({
  getSupabaseClient: () => ({ auth: { admin: { generateLink } } }),
}));

const ACTION_LINK = 'http://localhost:8000/auth/v1/verify?token=t&type=magiclink';

beforeEach(() => {
  generateLink.mockReset();
  generateLink.mockResolvedValue({
    data: { properties: { action_link: ACTION_LINK } },
    error: null,
  });
});

afterEach(() => {
  delete process.env['LOCAL_LOGIN_EMAIL'];
});

describe('getLocalLoginEmail', () => {
  it('is undefined when LOCAL_LOGIN_EMAIL is unset or blank', () => {
    expect(getLocalLoginEmail()).toBeUndefined();
    process.env['LOCAL_LOGIN_EMAIL'] = '   ';
    expect(getLocalLoginEmail()).toBeUndefined();
  });

  it('returns the trimmed email when set', () => {
    process.env['LOCAL_LOGIN_EMAIL'] = ' me@example.com ';
    expect(getLocalLoginEmail()).toBe('me@example.com');
  });
});

describe('createLocalLoginLink', () => {
  it('asks GoTrue for a magic link with the given http(s) redirect', async () => {
    const link = await createLocalLoginLink('me@example.com', 'http://localhost:8080/auth/callback');

    expect(link).toBe(ACTION_LINK);
    expect(generateLink).toHaveBeenCalledWith({
      type: 'magiclink',
      email: 'me@example.com',
      options: { redirectTo: 'http://localhost:8080/auth/callback' },
    });
  });

  it.each([undefined, '', 'not a url', 'javascript:alert(1)'])(
    'drops a redirect that is not an http(s) URL (%s) and lets GoTrue use SITE_URL',
    async redirectTo => {
      await createLocalLoginLink('me@example.com', redirectTo);
      expect(generateLink).toHaveBeenCalledWith(expect.objectContaining({ options: undefined }));
    },
  );

  it('throws when GoTrue returns an error or no link', async () => {
    generateLink.mockResolvedValueOnce({ data: null, error: { message: 'User not found' } });
    await expect(createLocalLoginLink('x@example.com')).rejects.toThrow(/User not found/);

    generateLink.mockResolvedValueOnce({ data: { properties: {} }, error: null });
    await expect(createLocalLoginLink('x@example.com')).rejects.toThrow(/no action_link/);
  });
});

describe('AuthController.localLogin', () => {
  const makeRes = () =>
    ({ redirect: vi.fn() }) as unknown as Response & {
      redirect: ReturnType<typeof vi.fn>;
    };

  it('answers 404 and never calls GoTrue when LOCAL_LOGIN_EMAIL is unset', async () => {
    const res = makeRes();
    await expect(new AuthController().localLogin(undefined, res)).rejects.toBeInstanceOf(NotFoundException);
    expect(generateLink).not.toHaveBeenCalled();
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it('redirects (302) to the magic link for the configured account', async () => {
    process.env['LOCAL_LOGIN_EMAIL'] = 'me@example.com';
    const res = makeRes();

    await new AuthController().localLogin('http://localhost:8080/auth/callback', res);

    expect(generateLink).toHaveBeenCalledWith(expect.objectContaining({ email: 'me@example.com' }));
    expect(res.redirect).toHaveBeenCalledWith(302, ACTION_LINK);
  });
});
