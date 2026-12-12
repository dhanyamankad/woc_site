import { describe, expect, it } from 'vitest';
import {
  assertValidGoogleIdTokenClaims,
  extractEmailDomain,
  isAllowedEmail
} from '../../src/utils/emailDomain';

function makeUnsignedJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.mock-signature`;
}

describe('emailDomain utilities', () => {
  it('extracts lowercase domains and validates allowed domains', () => {
    expect(extractEmailDomain('Student@DAU.AC.IN')).toBe('dau.ac.in');
    expect(isAllowedEmail('202401001@dau.ac.in', ['dau.ac.in'])).toBe(true);
    expect(isAllowedEmail('user@gmail.com', ['dau.ac.in'])).toBe(false);
    expect(isAllowedEmail('user@gmail.com', ['dau.ac.in', 'gmail.com'])).toBe(true);
    expect(isAllowedEmail('not-an-email', ['dau.ac.in'])).toBe(false);
  });

  it('accepts valid Google ID token claims for @dau.ac.in', () => {
    const token = makeUnsignedJwt({
      iss: 'https://accounts.google.com',
      aud: 'test-client.apps.googleusercontent.com',
      email: '202401001@dau.ac.in',
      email_verified: true,
      hd: 'dau.ac.in',
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    const payload = assertValidGoogleIdTokenClaims(token, {
      allowedDomains: ['dau.ac.in'],
      expectedClientId: 'test-client.apps.googleusercontent.com'
    });

    expect(payload.email).toBe('202401001@dau.ac.in');
  });

  it('rejects non-dau.ac.in accounts with 403', () => {
    const token = makeUnsignedJwt({
      iss: 'https://accounts.google.com',
      aud: 'test-client.apps.googleusercontent.com',
      email: 'student@gmail.com',
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    expect(() =>
      assertValidGoogleIdTokenClaims(token, {
        allowedDomains: ['dau.ac.in'],
        expectedClientId: 'test-client.apps.googleusercontent.com'
      })
    ).toThrow(/dau\.ac\.in/);
  });

  it('rejects unverified email accounts', () => {
    const token = makeUnsignedJwt({
      iss: 'https://accounts.google.com',
      aud: 'test-client.apps.googleusercontent.com',
      email: '202401001@dau.ac.in',
      email_verified: false,
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    expect(() =>
      assertValidGoogleIdTokenClaims(token, {
        allowedDomains: ['dau.ac.in']
      })
    ).toThrow(/not verified/i);
  });

  it('rejects expired tokens', () => {
    const token = makeUnsignedJwt({
      iss: 'https://accounts.google.com',
      email: '202401001@dau.ac.in',
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) - 60
    });

    expect(() =>
      assertValidGoogleIdTokenClaims(token, {
        allowedDomains: ['dau.ac.in']
      })
    ).toThrow(/expired/i);
  });

  it('rejects mismatched token audience', () => {
    const token = makeUnsignedJwt({
      iss: 'https://accounts.google.com',
      aud: 'wrong-client.apps.googleusercontent.com',
      email: '202401001@dau.ac.in',
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600
    });

    expect(() =>
      assertValidGoogleIdTokenClaims(token, {
        allowedDomains: ['dau.ac.in'],
        expectedClientId: 'expected-client.apps.googleusercontent.com'
      })
    ).toThrow(/audience/i);
  });
});
