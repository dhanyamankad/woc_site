import { Router, Request } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { supabaseAdmin as db } from '../../config/supabase';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';
import {
    getParticipantMLScope,
    mapPathwayError
} from './pathways.service';

export const pathwayRouter = Router();

function checkWrite(req: Request) {
    if (
        req.get('origin') !== new URL(env.appOrigin).origin ||
        !req.is('application/json')
    ) {
        throw new AppError('Invalid origin.', 403, 'INVALID_ORIGIN');
    }
}

pathwayRouter.get('/pathways', authenticate, async (req, res, next) => {
    try {
        const scope = await getParticipantMLScope(req.auth!.user.id);
        res.set('Cache-Control', 'private, no-store');

        if (!scope) {
            res.json({ eligible: false, state: 'NOT_ML', pathways: [] });
            return;
        }

        res.json({
            eligible: true,
            state: scope.state,
            selectionOpen: scope.selectionOpen,
            deadline: scope.deadline,
            deadlineStage: scope.cycle?.reminder_email_sent_at
                ? 'FINAL'
                : 'INITIAL',
            pathways: scope.options,
            selectedPathway: scope.pathway,
            selectionSource: scope.cycle?.selection_source ?? null
        });
    } catch (error) {
        next(error);
    }
});

pathwayRouter.post('/pathways/select', authenticate, async (req, res, next) => {
    try {
        checkWrite(req);

        const body = z.object({
            pathwayId: z.string().uuid()
        }).strict().parse(req.body);

        const { data, error } = await db.rpc('select_ml_pathway', {
            p_user: req.auth!.user.id,
            p_pathway: body.pathwayId
        });

        if (error) mapPathwayError(error);

        res.set('Cache-Control', 'private, no-store')
            .json({ ok: true, cycleId: data });
    } catch (error) {
        next(error);
    }
});

pathwayRouter.post('/pathways/checkpoints/complete', authenticate, async (req, res, next) => {
    try {
        checkWrite(req);

        const body = z.object({
            checkpointId: z.string().uuid()
        }).strict().parse(req.body);

        const { data, error } = await db.rpc('complete_ml_checkpoint', {
            p_user: req.auth!.user.id,
            p_checkpoint: body.checkpointId
        });

        if (error) {
            if (error.code === '42501') {
                throw new AppError(
                    'This checkpoint is not available to you.',
                    403,
                    'FORBIDDEN'
                );
            }
            mapPathwayError(error);
        }

        res.set('Cache-Control', 'private, no-store').json(data);
    } catch (error) {
        next(error);
    }
});
