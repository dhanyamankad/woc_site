import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env';

describe('loadConfig', () => {
  it('parses comma-separated allowed email domains normalized to lowercase', () => {
    const config = loadConfig({
      ALLOWED_EMAIL_DOMAINS: ' Gmail.com , @DAU.AC.IN '
    } as NodeJS.ProcessEnv);

    expect(config.allowedEmailDomains).toEqual(['gmail.com', 'dau.ac.in']);
  });

  it('defaults allowedEmailDomains to dau.ac.in, port to 3000, and cookieSecure to false in development', () => {
    const config = loadConfig({
      NODE_ENV: 'development'
    } as NodeJS.ProcessEnv);

    expect(config.allowedEmailDomains).toEqual(['dau.ac.in']);
    expect(config.port).toBe(3000);
    expect(config.cookieSecure).toBe(false);
  });

  it('defaults cookieSecure to true in production unless explicitly overridden', () => {
    const config = loadConfig({
      NODE_ENV: 'production'
    } as NodeJS.ProcessEnv);

    expect(config.cookieSecure).toBe(true);
  });

  it('normalizes SUPABASE_URL to origin and flags if a path was present', () => {
    const config = loadConfig({
      SUPABASE_URL: 'https://example-ref.supabase.co/rest/v1/'
    } as NodeJS.ProcessEnv);

    expect(config.supabaseUrl).toBe('https://example-ref.supabase.co');
    expect(config.supabaseUrlHadPath).toBe(true);
  });
});
