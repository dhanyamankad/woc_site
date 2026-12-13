import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ORIGIN: z.string().url().default('http://localhost:3000'),
  FRONTEND_HTML_PATH: z.string().default('../woc_2.4.html'),

  SUPABASE_URL: z.string().url().default('https://placeholder.supabase.co'),
  SUPABASE_ANON_KEY: z.string().min(1).default('placeholder-anon-key'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).default('placeholder-service-role-key'),
  SUPABASE_STORAGE_BUCKET: z.string().min(1).default('checkpoint-resources'),

  GOOGLE_CLIENT_ID: z.string().default(''),
  ALLOWED_EMAIL_DOMAINS: z.string().default('dau.ac.in'),

  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  ACCESS_COOKIE_NAME: z.string().min(1).default('woc_access_token'),
  REFRESH_COOKIE_NAME: z.string().min(1).default('woc_refresh_token'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(200),
  MAX_PDF_UPLOAD_MB: z.coerce.number().int().positive().default(15)
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  trustProxyHops: number;
  appOrigin: string;
  frontendHtmlPath: string;
  supabaseUrl: string;
  supabaseUrlHadPath: boolean;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  supabaseStorageBucket: string;
  googleClientId: string;
  isGoogleClientIdConfigured: boolean;
  allowedEmailDomains: string[];
  cookieSecure: boolean;
  cookieSameSite: 'lax' | 'strict' | 'none';
  accessCookieName: string;
  refreshCookieName: string;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  maxPdfUploadBytes: number;
}

export function loadConfig(rawEnv: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(rawEnv);
  const parsedSupabaseUrl = new URL(parsed.SUPABASE_URL);
  const supabaseUrlHadPath = parsedSupabaseUrl.pathname !== '/' && parsedSupabaseUrl.pathname !== '';

  const allowedEmailDomains = parsed.ALLOWED_EMAIL_DOMAINS.split(',')
    .map((domain) => domain.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);

  if (allowedEmailDomains.length === 0) {
    throw new Error('ALLOWED_EMAIL_DOMAINS must contain at least one domain.');
  }

  const trimmedGoogleClientId = parsed.GOOGLE_CLIENT_ID.trim();
  const isGoogleClientIdConfigured =
    trimmedGoogleClientId.length > 0 && !trimmedGoogleClientId.startsWith('your-');

  if(parsed.NODE_ENV==='production'){
    if(new URL(parsed.APP_ORIGIN).protocol!=='https:')throw new Error('Production APP_ORIGIN must use HTTPS.');
    if(parsed.COOKIE_SECURE===false)throw new Error('Production cookies must be secure.');
    if(parsed.SUPABASE_ANON_KEY.startsWith('placeholder')||parsed.SUPABASE_SERVICE_ROLE_KEY.startsWith('placeholder')||!isGoogleClientIdConfigured)throw new Error('Production credentials must be configured.');
  }
  if(parsed.COOKIE_SAME_SITE==='none'&&!(parsed.COOKIE_SECURE??parsed.NODE_ENV==='production'))throw new Error('SameSite=None requires secure cookies.');
  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    trustProxyHops: parsed.TRUST_PROXY_HOPS,
    appOrigin: parsed.APP_ORIGIN,
    frontendHtmlPath: path.resolve(process.cwd(), parsed.FRONTEND_HTML_PATH),
    supabaseUrl: parsedSupabaseUrl.origin,
    supabaseUrlHadPath,
    supabaseAnonKey: parsed.SUPABASE_ANON_KEY,
    supabaseServiceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY,
    supabaseStorageBucket: parsed.SUPABASE_STORAGE_BUCKET,
    googleClientId: isGoogleClientIdConfigured ? trimmedGoogleClientId : '',
    isGoogleClientIdConfigured,
    allowedEmailDomains,
    cookieSecure: parsed.COOKIE_SECURE ?? parsed.NODE_ENV === 'production',
    cookieSameSite: parsed.COOKIE_SAME_SITE,
    accessCookieName: parsed.ACCESS_COOKIE_NAME,
    refreshCookieName: parsed.REFRESH_COOKIE_NAME,
    rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
    rateLimitMaxRequests: parsed.RATE_LIMIT_MAX_REQUESTS,
    maxPdfUploadBytes: parsed.MAX_PDF_UPLOAD_MB * 1024 * 1024
  };
}

export const env = loadConfig();
