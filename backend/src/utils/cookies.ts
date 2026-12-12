import { CookieOptions, Response } from 'express';
import { env } from '../config/env';

function baseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/'
  };
}

export function setSessionCookies(
  res: Response,
  session: { access_token: string; refresh_token: string; expires_in?: number }
): void {
  const accessMaxAgeMs = (session.expires_in ?? 3600) * 1000;
  const refreshMaxAgeMs = 30 * 24 * 60 * 60 * 1000;

  res.cookie(env.accessCookieName, session.access_token, {
    ...baseCookieOptions(),
    maxAge: accessMaxAgeMs
  });

  res.cookie(env.refreshCookieName, session.refresh_token, {
    ...baseCookieOptions(),
    maxAge: refreshMaxAgeMs
  });
}

export function clearSessionCookies(res: Response): void {
  const opts = baseCookieOptions();
  res.clearCookie(env.accessCookieName, opts);
  res.clearCookie(env.refreshCookieName, opts);
}
