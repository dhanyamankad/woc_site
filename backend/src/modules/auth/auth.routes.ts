import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { authenticate, extractAccessToken, extractRefreshToken } from '../../middleware/authenticate';
import { AppError } from '../../utils/AppError';
import { clearSessionCookies, setSessionCookies } from '../../utils/cookies';
import { authService } from './auth.service';

const loginBodySchema = z.object({
  credential: z.string().min(1, 'Google credential is required.')
});

const refreshBodySchema = z.object({
  refreshToken: z.string().min(1).optional()
});

/**
 * Legacy/frontend-compatible endpoints mounted directly under /api
 * to match woc_2.4.html without modifying the frontend:
 * - GET  /api/config
 * - GET  /api/session
 * - POST /api/login
 * - POST /api/logout
 */
export const frontendAuthRouter = Router();

/**
 * @openapi
 * /api/config:
 *   get:
 *     summary: Get frontend Google Identity Services configuration
 *     tags: [Auth]
 *     responses:
 *       200:
 *         description: Public Google OAuth client ID
 */
frontendAuthRouter.get('/config', (_req: Request, res: Response) => {
  res.status(200).json(authService.getFrontendConfig());
});

/**
 * @openapi
 * /api/session:
 *   get:
 *     summary: Retrieve current authenticated session from HTTP-only cookies
 *     tags: [Auth]
 *     responses:
 *       200:
 *         description: Current user and registration state (or null)
 */
frontendAuthRouter.get('/session', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const accessToken = extractAccessToken(req);
    const refreshToken = extractRefreshToken(req);

    if (!accessToken && !refreshToken) {
      res.status(200).json({ user: null, registration: null });
      return;
    }

    try {
      const result = await authService.getSessionFromTokens(accessToken, refreshToken);
      if (!result.user) {
        clearSessionCookies(res);
        res.status(200).json({ user: null, registration: null });
        return;
      }

      if (result.session) {
        setSessionCookies(res, result.session);
      }

      res.status(200).json({
        user: result.user,
        registration: result.registration
      });
    } catch (err) {
      clearSessionCookies(res);
      if (err instanceof AppError && err.statusCode === 403) {
        res.status(403).json({ error: err.message, code: err.code });
        return;
      }
      res.status(200).json({ user: null, registration: null });
    }
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/login:
 *   post:
 *     summary: Exchange a verified Google Identity Services ID token via Supabase Auth
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [credential]
 *             properties:
 *               credential:
 *                 type: string
 *     responses:
 *       200:
 *         description: Authenticated user and HTTP-only session cookies set
 *       401:
 *         description: Invalid or expired Google ID token
 *       403:
 *         description: Email not verified or domain not allowed
 */
frontendAuthRouter.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { credential } = loginBodySchema.parse(req.body);
    const result = await authService.loginWithGoogleIdToken(credential);

    setSessionCookies(res, result.session);

    res.status(200).json({
      user: result.user,
      registration: result.registration
    });
  } catch (err) {
    clearSessionCookies(res);
    next(err);
  }
});

/**
 * @openapi
 * /api/logout:
 *   post:
 *     summary: Sign out user, revoke Supabase session, and clear HTTP-only cookies
 *     tags: [Auth]
 *     responses:
 *       200:
 *         description: Logged out
 */
frontendAuthRouter.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const accessToken = extractAccessToken(req);
    await authService.logout(accessToken);
    clearSessionCookies(res);
    res.status(200).json({ ok: true });
  } catch (err) {
    clearSessionCookies(res);
    next(err);
  }
});

/**
 * Modular /api/auth endpoints for API clients & future portal views.
 */
export const authModuleRouter = Router();

authModuleRouter.get('/me', authenticate, (req: Request, res: Response) => {
  res.status(200).json({ user: req.auth!.user });
});

authModuleRouter.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = refreshBodySchema.parse(req.body ?? {});
    const refreshToken = parsed.refreshToken ?? req.cookies?.[env.refreshCookieName];

    if (!refreshToken) {
      throw new AppError('Refresh token is required.', 401, 'MISSING_REFRESH_TOKEN');
    }

    const result = await authService.refreshSession(refreshToken);
    setSessionCookies(res, result.session);

    res.status(200).json({
      user: result.user,
      registration: result.registration
    });
  } catch (err) {
    clearSessionCookies(res);
    next(err);
  }
});
