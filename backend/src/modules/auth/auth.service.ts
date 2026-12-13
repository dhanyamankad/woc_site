import { User } from '@supabase/supabase-js';
import { env } from '../../config/env';
import { createSupabaseAuthClient, supabaseAdmin } from '../../config/supabase';
import { AppRole, AuthenticatedUser, RegistrationSummary } from '../../types/auth';
import { AppError } from '../../utils/AppError';
import { assertValidGoogleIdTokenClaims, isAllowedEmail } from '../../utils/emailDomain';

export interface SessionTokens {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
}

export interface SessionResult {
  user: AuthenticatedUser | null;
  registration: RegistrationSummary | null;
  session?: SessionTokens;
}

function isMissingSchemaTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (error.message?.includes('Could not find the table') ?? false)
  );
}

function deriveUserDisplayName(user: User): string {
  const meta = user.user_metadata ?? {};
  const candidate = meta.full_name ?? meta.name ?? user.email?.split('@')[0] ?? 'Participant';
  return String(candidate).trim();
}

function deriveAvatarUrl(user: User): string | null {
  const meta = user.user_metadata ?? {};
  const url = meta.avatar_url ?? meta.picture ?? null;
  return typeof url === 'string' && url.length > 0 ? url : null;
}

async function syncProfileAndLoadContext(supabaseUser: User, includeRegistration = true): Promise<{
  user: AuthenticatedUser;
  registration: RegistrationSummary | null;
}> {
  const email = (supabaseUser.email ?? '').trim().toLowerCase();
  const fullName = deriveUserDisplayName(supabaseUser);
  const avatarUrl = deriveAvatarUrl(supabaseUser);

  const fallbackUser: AuthenticatedUser = {
    id: supabaseUser.id,
    email,
    name: fullName,
    avatarUrl,
    roles: ['PARTICIPANT']
  };

  // Ordinary authenticated API calls only need verified identity and fresh roles.
  // Full session and login endpoints retain profile synchronization and registration context.
  if (!includeRegistration) {
    const {data,error}=await supabaseAdmin.from('user_roles').select('role').eq('user_id',supabaseUser.id);
    if(error)throw new AppError('Unable to verify user roles.',503,'ROLES_LOAD_FAILED');
    const roles:AppRole[]=(data??[]).map(row=>row.role as AppRole);
    return {user:{...fallbackUser,roles:roles.length?roles:['PARTICIPANT']},registration:null};
  }
  // Upsert profile if migrations have been applied; gracefully fall back before migration.
  const { error: profileErr } = await supabaseAdmin.from('profiles').upsert(
    {
      id: supabaseUser.id,
      full_name: fullName,
      email,
      avatar_url: avatarUrl
    },
    { onConflict: 'id' }
  );

  if (profileErr) {
    if (isMissingSchemaTableError(profileErr)) {
      return { user: fallbackUser, registration: null };
    }
    throw new AppError('Failed to synchronize user profile.', 500, 'PROFILE_SYNC_FAILED');
  }

  const invite = await supabaseAdmin.rpc('claim_admin_invite', {p_user: supabaseUser.id});
  if(invite.error) throw new AppError('Unable to verify administrator invitation.',503,'INVITE_CHECK_FAILED');
  // Ensure default PARTICIPANT role exists without escalating privileges.
  const { data: roleRows, error: rolesErr } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', supabaseUser.id);

  if (rolesErr && !isMissingSchemaTableError(rolesErr)) {
    throw new AppError('Failed to load user roles.', 500, 'ROLES_LOAD_FAILED');
  }

  let roles: AppRole[] = (roleRows ?? []).map((row) => row.role as AppRole);
  if (roles.length === 0 && !rolesErr) {
    const { error: insertRoleErr } = await supabaseAdmin
      .from('user_roles')
      .upsert({ user_id: supabaseUser.id, role: 'PARTICIPANT' }, { onConflict: 'user_id,role' });
    if (!insertRoleErr) {
      roles = ['PARTICIPANT'];
    }
  }
  if (roles.length === 0) {
    roles = ['PARTICIPANT'];
  }

  // Resolve registration only for the current event.
  const activeEvent = await supabaseAdmin.from('events').select('id').eq('active',true).maybeSingle();
  if(activeEvent.error) throw new AppError('Failed to load active event.',503,'EVENT_LOAD_FAILED');
  const { data: participantRow, error: participantErr } = await supabaseAdmin
    .from('participants')
    .select('id, full_name, academic_year, archived_at, application_status, current_domain_id, created_at')
    .eq('user_id', supabaseUser.id)
    .eq('event_id', activeEvent.data?.id ?? '00000000-0000-0000-0000-000000000000')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (participantErr && !isMissingSchemaTableError(participantErr)) {
    throw new AppError('Failed to load participant registration.', 500, 'PARTICIPANT_LOAD_FAILED');
  }

  let registration: RegistrationSummary | null = null;
  if (participantRow) {
    const { data: prefRows } = await supabaseAdmin
      .from('domain_preferences')
      .select('preference_rank, domains(slug)')
      .eq('participant_id', participantRow.id)
      .order('preference_rank', { ascending: true });

    const preferences = (prefRows ?? [])
      .map((row: Record<string, unknown>) => {
        const domain = row.domains as { slug?: string } | null;
        return domain?.slug ?? '';
      })
      .filter(Boolean);

    let currentDomainName: string | null = null;
    if (!participantRow.archived_at && participantRow.application_status === 'APPROVED' && participantRow.current_domain_id) {
      const { data: domainRow, error: domainErr } = await supabaseAdmin
        .from('domains')
        .select('name')
        .eq('id', participantRow.current_domain_id)
        .maybeSingle();
      if (domainErr) throw new AppError('Failed to load assigned track.', 500, 'DOMAIN_LOAD_FAILED');
      currentDomainName = domainRow?.name ?? null;
    }

    registration = {
      currentDomainName,
      id: participantRow.id,
      fullName: participantRow.full_name,
      academicYear: participantRow.academic_year,
      applicationStatus: participantRow.archived_at ? 'REJECTED' : participantRow.application_status,
      currentDomainId: participantRow.archived_at || participantRow.application_status !== 'APPROVED' ? null : participantRow.current_domain_id,
      preferences,
      createdAt: participantRow.created_at
    };
  }

  return {
    user: {
      id: supabaseUser.id,
      email,
      name: fullName,
      avatarUrl,
      roles
    },
    registration
  };
}

function assertVerifiedAllowedSupabaseUser(user: User): void {
  const emailVerified = Boolean(user.email_confirmed_at);
  const googleIdentity = user.identities?.some(identity => identity.provider === 'google');
  if (!googleIdentity && user.app_metadata?.provider !== 'google') {
    throw new AppError('Google sign-in is required.',403,'GOOGLE_REQUIRED');
  }

  if (!emailVerified) {
    throw new AppError('Google email address is not verified.', 403, 'EMAIL_NOT_VERIFIED');
  }

  if (!isAllowedEmail(user.email, env.allowedEmailDomains)) {
    const allowedText = env.allowedEmailDomains.map((d) => `@${d}`).join(', ');
    throw new AppError(
      `Only ${allowedText} Google accounts are accepted.`,
      403,
      'EMAIL_DOMAIN_NOT_ALLOWED'
    );
  }
}

export class AuthService {
  getFrontendConfig(): { clientId: string } {
    return {
      clientId: env.googleClientId
    };
  }

  async loginWithGoogleIdToken(credential: string): Promise<{
    user: AuthenticatedUser;
    registration: RegistrationSummary | null;
    session: SessionTokens;
  }> {
    assertValidGoogleIdTokenClaims(credential, {
      allowedDomains: env.allowedEmailDomains,
      expectedClientId: env.isGoogleClientIdConfigured ? env.googleClientId : undefined
    });

    const authClient = createSupabaseAuthClient();
    const { data, error } = await authClient.auth.signInWithIdToken({
      provider: 'google',
      token: credential
    });

    if (error || !data.user || !data.session) {
      throw new AppError(
        'Google sign-in verification failed.',
        401,
        'GOOGLE_LOGIN_FAILED'
      );
    }

    try {
      assertVerifiedAllowedSupabaseUser(data.user);
    } catch (err) {
      await supabaseAdmin.auth.admin.signOut(data.session.access_token).catch(() => undefined);
      throw err;
    }

    const context = await syncProfileAndLoadContext(data.user);

    return {
      user: context.user,
      registration: context.registration,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_in: data.session.expires_in
      }
    };
  }

  async getSessionFromTokens(
    accessToken?: string,
    refreshToken?: string,
    includeRegistration = true
  ): Promise<SessionResult> {
    const authClient = createSupabaseAuthClient();

    if (accessToken) {
      const { data, error } = await authClient.auth.getUser(accessToken);
      if (!error && data.user) {
        assertVerifiedAllowedSupabaseUser(data.user);
        const context = await syncProfileAndLoadContext(data.user, includeRegistration);
        return {
          user: context.user,
          registration: context.registration
        };
      }
    }

    if (refreshToken) {
      const { data, error } = await authClient.auth.refreshSession({
        refresh_token: refreshToken
      });

      if (!error && data.user && data.session) {
        assertVerifiedAllowedSupabaseUser(data.user);
        const context = await syncProfileAndLoadContext(data.user, includeRegistration);
        return {
          user: context.user,
          registration: context.registration,
          session: {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_in: data.session.expires_in
          }
        };
      }
    }

    return { user: null, registration: null };
  }

  async refreshSession(refreshToken: string): Promise<{
    user: AuthenticatedUser;
    registration: RegistrationSummary | null;
    session: SessionTokens;
  }> {
    const authClient = createSupabaseAuthClient();
    const { data, error } = await authClient.auth.refreshSession({
      refresh_token: refreshToken
    });

    if (error || !data.user || !data.session) {
      throw new AppError('Session refresh failed. Please sign in again.', 401, 'REFRESH_FAILED');
    }

    assertVerifiedAllowedSupabaseUser(data.user);
    const context = await syncProfileAndLoadContext(data.user);

    return {
      user: context.user,
      registration: context.registration,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_in: data.session.expires_in
      }
    };
  }

  async logout(accessToken?: string): Promise<void> {
    if (!accessToken) return;
    try {
      await supabaseAdmin.auth.admin.signOut(accessToken, 'global');
    } catch {
      // Best-effort revocation; cookies are always cleared by the controller.
    }
  }
}

export const authService = new AuthService();
