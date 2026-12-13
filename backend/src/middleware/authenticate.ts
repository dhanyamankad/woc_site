import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { authService } from '../modules/auth/auth.service';
import { AppError } from '../utils/AppError';
import { clearSessionCookies, setSessionCookies } from '../utils/cookies';

function extractAccessToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookieToken = req.cookies?.[env.accessCookieName];
  return typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : undefined;
}

function extractRefreshToken(req: Request): string | undefined {
  const refreshCookie = req.cookies?.[env.refreshCookieName];
  return typeof refreshCookie === 'string' && refreshCookie.length > 0 ? refreshCookie : undefined;
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  // The global admin guard and route guards share this verified request context.
  if (req.auth) { next(); return; }
  try {
    const accessToken = extractAccessToken(req);
    const refreshToken = extractRefreshToken(req);

    if (!accessToken && !refreshToken) {
      throw new AppError('Authentication required.', 401, 'UNAUTHENTICATED');
    }

    const result = await authService.getSessionFromTokens(accessToken, refreshToken, false);
    if (!result.user) {
      clearSessionCookies(res);
      throw new AppError('Invalid or expired session.', 401, 'INVALID_SESSION');
    }

    if (result.session) {
      setSessionCookies(res, result.session);
    }

    req.auth = {
      user: result.user,
      accessToken: result.session?.access_token ?? accessToken ?? ''
    };

    next();
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 403) {
      clearSessionCookies(res);
    }
    next(err);
  }
}

export { extractAccessToken, extractRefreshToken };
