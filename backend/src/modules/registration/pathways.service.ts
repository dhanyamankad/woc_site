import { supabaseAdmin as db } from '../../config/supabase';
import { AppError } from '../../utils/AppError';

export interface PathwayParticipant {
  id: string;
  current_domain_id: string | null;
  application_status: string;
  archived_at: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function checkPathwayResult(result: { error: unknown }) {
  if (result.error) {
    throw new AppError(
      'Pathway information is temporarily unavailable.',
      503,
      'PATHWAY_UNAVAILABLE'
    );
  }
}

export async function getMLScope(
  eventId: string,
  participant: PathwayParticipant,
  knownSlug?: string
) {
  if (
    participant.archived_at ||
    participant.application_status !== 'APPROVED' ||
    !participant.current_domain_id
  ) {
    return null;
  }

  let slug = knownSlug;

  if (!slug) {
    const domain = await db
      .from('domains')
      .select('slug')
      .eq('event_id', eventId)
      .eq('id', participant.current_domain_id)
      .single();

    checkPathwayResult(domain);
    slug = domain.data?.slug;
  }

  if (slug !== 'ai-ml') return null;

  const cycle = await db
    .from('participant_pathway_cycles')
    .select(`
      *,
      allotment_publications!inner(revoked_at)
    `)
    .eq('participant_id', participant.id)
    .eq('event_id', eventId)
    .eq('domain_id', participant.current_domain_id)
    .is('archived_at', null)
    .is('allotment_publications.revoked_at', null)
    .maybeSingle();

  checkPathwayResult(cycle);

  if (!cycle.data) {
    return {
      cycle: null,
      pathway: null,
      options: [],
      state: 'AWAITING_PUBLICATION',
      deadline: null,
      selectionOpen: false
    };
  }

  const current = cycle.data;

  if (current.pathway_id) {
    const selected = await db
      .from('pathways')
      .select('*')
      .eq('id', current.pathway_id)
      .eq('event_id', eventId)
      .eq('domain_id', participant.current_domain_id)
      .single();

    checkPathwayResult(selected);

    return {
      cycle: current,
      pathway: selected.data,
      options: [],
      state: 'SELECTED',
      deadline: null,
      selectionOpen: false
    };
  }

  const options = await db
    .from('pathways')
    .select('id,code,name,description,topics')
    .eq('event_id', eventId)
    .eq('domain_id', participant.current_domain_id)
    .order('code');

  checkPathwayResult(options);

  const initialSentAt = current.initial_email_sent_at;

  const deadline = current.final_selection_deadline ?? (initialSentAt
      ? new Date(Date.parse(initialSentAt) + DAY_MS).toISOString()
      : null);

  const expired = Boolean(deadline && Date.now() >= Date.parse(deadline));

  return {
    cycle: current,
    pathway: null,
    options: options.data ?? [],
    state: expired ? 'EXPIRED' : 'AWAITING_SELECTION',
    deadline,
    selectionOpen: !expired
  };
}

export async function getParticipantMLScope(userId: string) {
  const event = await db
    .from('events')
    .select('id')
    .eq('active', true)
    .maybeSingle();

  checkPathwayResult(event);

  if (!event.data) return null;

  const participant = await db
    .from('participants')
    .select('id,current_domain_id,application_status,archived_at')
    .eq('event_id', event.data.id)
    .eq('user_id', userId)
    .maybeSingle();

  checkPathwayResult(participant);

  if (!participant.data) return null;

  return getMLScope(event.data.id, participant.data);
}

export function mapPathwayError(
  error: { message: string; code?: string }
): never {
  switch (error.message) {
    case 'PATHWAY_EMAIL_IN_FLIGHT':
      throw new AppError('A pathway email is currently being sent. Please retry shortly.',409,'PATHWAY_EMAIL_IN_FLIGHT');
    case 'STALE_PATHWAY':
      throw new AppError('A pathway changed after review. Refresh and try again.',409,'STALE_PATHWAY');
    case 'PATHWAY_LINK_MISSING':
      throw new AppError('Configure a valid WhatsApp link for the selected pathway first.',409,'PATHWAY_LINK_MISSING');
    case 'PATHWAY_ALREADY_SELECTED':
      throw new AppError(
        'Your pathway is already confirmed. Contact MSTC to request a change.',
        409,
        'PATHWAY_ALREADY_SELECTED'
      );

    case 'SELECTION_DEADLINE_EXPIRED':
      throw new AppError(
        'Your pathway selection deadline has expired.',
        409,
        'SELECTION_DEADLINE_EXPIRED'
      );

    case 'ALLOTMENT_NOT_PUBLISHED':
      throw new AppError(
        'Your category allotment has not been published yet.',
        403,
        'ALLOTMENT_NOT_PUBLISHED'
      );

    case 'INVALID_PATHWAY':
      throw new AppError(
        'Please select a valid pathway.',
        400,
        'INVALID_PATHWAY'
      );

    case 'NOT_ELIGIBLE':
    case 'FORBIDDEN':
    case 'EVENT_INACTIVE':
      throw new AppError(
        'You are not eligible for this operation.',
        403,
        'FORBIDDEN'
      );

    default:
      throw new AppError(
        'Unable to complete the pathway operation.',
        503,
        'PATHWAY_OPERATION_FAILED'
      );
  }
}

