import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * Public/anon client used for Supabase Auth token exchange (`signInWithIdToken`),
 * token verification (`auth.getUser`), and session refresh (`auth.refreshSession`).
 */
export function createSupabaseAuthClient(): SupabaseClient {
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });
}

/**
 * User-scoped client that forwards the verified user's JWT so PostgreSQL
 * Row Level Security (RLS) policies apply natively.
 */
export function createSupabaseUserClient(accessToken: string): SupabaseClient {
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });
}

/**
 * Privileged service-role client. Bypasses RLS: every call using this client
 * MUST be preceded by explicit backend authentication, email-domain, and
 * role/domain authorization checks. Never expose this client or key to the frontend.
 */
export const supabaseAdmin: SupabaseClient = createClient(
  env.supabaseUrl,
  env.supabaseServiceRoleKey,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  }
);
