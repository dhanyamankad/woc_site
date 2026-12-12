import { AppError } from './AppError';

export interface GoogleIdTokenPayload {
  iss?: string;
  aud?: string | string[];
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  hd?: string;
  name?: string;
  picture?: string;
  exp?: number;
}

export function extractEmailDomain(email: string): string {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === normalized.length - 1) {
    return '';
  }
  return normalized.slice(atIndex + 1);
}

export function isAllowedEmail(email: string | undefined | null, allowedDomains: string[]): boolean {
  if (!email) return false;
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  return allowedDomains.some((allowed) => allowed.toLowerCase() === domain);
}

export function decodeJwtPayload(token: string): GoogleIdTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AppError('Invalid Google credential format.', 400, 'INVALID_ID_TOKEN');
  }

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as GoogleIdTokenPayload;
  } catch {
    throw new AppError('Invalid Google credential payload.', 400, 'INVALID_ID_TOKEN');
  }
}

export function assertValidGoogleIdTokenClaims(
  token: string,
  options: { allowedDomains: string[]; expectedClientId?: string }
): GoogleIdTokenPayload {
  const payload = decodeJwtPayload(token);

  const validIssuers = new Set(['https://accounts.google.com', 'accounts.google.com']);
  if (!payload.iss || !validIssuers.has(payload.iss)) {
    throw new AppError('Invalid Google token issuer.', 401, 'INVALID_TOKEN_ISSUER');
  }

  if (options.expectedClientId) {
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.includes(options.expectedClientId)) {
      throw new AppError(
        'Google token audience does not match configured client.',
        401,
        'INVALID_TOKEN_AUDIENCE'
      );
    }
  }

  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
    throw new AppError('Google sign-in credential has expired. Please try again.', 401, 'TOKEN_EXPIRED');
  }

  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!emailVerified) {
    throw new AppError('Google email address is not verified.', 403, 'EMAIL_NOT_VERIFIED');
  }

  if (!payload.email || !isAllowedEmail(payload.email, options.allowedDomains)) {
    const allowedText = options.allowedDomains.map((d) => `@${d}`).join(', ');
    throw new AppError(
      `Only ${allowedText} Google accounts are accepted.`,
      403,
      'EMAIL_DOMAIN_NOT_ALLOWED'
    );
  }

  if (payload.hd && !options.allowedDomains.includes(payload.hd.trim().toLowerCase())) {
    const allowedText = options.allowedDomains.map((d) => `@${d}`).join(', ');
    throw new AppError(
      `Only ${allowedText} Google accounts are accepted.`,
      403,
      'HOSTED_DOMAIN_NOT_ALLOWED'
    );
  }

  return payload;
}
