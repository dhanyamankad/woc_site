import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { supabaseAdmin as db } from '../../config/supabase';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';
import { mapPathwayError } from '../registration/pathways.service';

export const adminPathwayRouter = Router();

const id = z.string().uuid();
const short = z.string().trim().min(1).max(200);
const long = z.string().max(20000);
const link = z.string().url().refine(x => x.startsWith('https://')).nullable();
const date = z.string().datetime({offset:true}).nullable();

function check(r: {error: unknown}) {
    if (r.error) {
        throw new AppError(
            'Database operation failed.',503,'PATHWAY_ADMIN_ERROR'
        );
    }
}

async function activeEvent() {
    const r = await db.from('events')
        .select('id,name')
        .eq('active',true)
        .single();
    check(r);
    return r.data!;
}

async function activePathway(pathwayId: string) {
    const event = await activeEvent();

    const r = await db.from('pathways')
        .select('id,event_id,domain_id')
        .eq('event_id',event.id)
        .eq('id',pathwayId)
        .maybeSingle();

    check(r);

    if (!r.data) {
        throw new AppError('Pathway not found.',404,'NOT_FOUND');
    }

    return r.data;
}

async function audit(
    req: Request,
    eventId: string,
    action: string,
    details: object
) {
    check(await db.from('admin_activity').insert({
        actor_id:req.auth!.user.id,
        event_id:eventId,
        action,
        details
    }));
}

type Handler = (req: Request, res: Response) => Promise<void>;

function wrap(fn: Handler) {
    return async (req: Request,res: Response,next: NextFunction) => {
        try {
            if (!req.auth?.user.roles.includes('ADMIN')) {
                throw new AppError('Administrator required.',403,'FORBIDDEN');
            }

            if (
                req.method !== 'GET' &&
                (
                    req.get('origin') !== new URL(env.appOrigin).origin ||
                    !req.is('application/json')
                )
            ) {
                throw new AppError('Invalid request origin.',403,'INVALID_ORIGIN');
            }

            res.set('Cache-Control','private, no-store');
            await fn(req,res);
        } catch (error) {
            next(error);
        }
    };
}

async function paginate(
    query: (offset: number) => PromiseLike<{
        data: any[] | null;
        error: unknown;
    }>
) {
    const rows: any[] = [];

    for(let offset=0;;offset+=500) {
        const result = await query(offset);
        check(result);
        rows.push(...(result.data ?? []));
        if ((result.data ?? []).length < 500) break;
    }

    return rows;
}


// Publish category allotments

adminPathwayRouter.post('/allotments/publish',wrap(async(req,res)=>{
    const body = z.object({
        eventId:id,
        participantIds:z.array(id).min(1).max(500)
    }).strict().parse(req.body);

    if (new Set(body.participantIds).size !== body.participantIds.length) {
        throw new AppError('Duplicate participants.',400,'INVALID_BATCH');
    }

    const result = await db.rpc('publish_allotments',{
        p_admin:req.auth!.user.id,
        p_event:body.eventId,
        p_ids:body.participantIds
    });

    if (result.error) {
        const invalid = [
            'INVALID_BATCH',
            'DUPLICATE_PARTICIPANT',
            'INVALID_PARTICIPANT',
            'PARTICIPANT_NOT_ELIGIBLE',
            'EVENT_INACTIVE'
        ];

        if (invalid.includes(result.error.message)) {
            throw new AppError(
                'Invalid or outdated allotments. Refresh and try again.',
                409,
                result.error.message
            );
        }

        mapPathwayError(result.error);
    }

    await audit(req,body.eventId,'ALLOTMENTS_PUBLISHED',{
        count:result.data
    });

    res.json({published:result.data});
}));


// Active publications and email statuses

adminPathwayRouter.get('/allotments',wrap(async(_req,res)=>{
    const event = await activeEvent();

    const publications = await paginate(offset =>
        db.from('allotment_publications')
            .select(`
                id,participant_id,domain_id,published_at,
                email_outbox(id,kind,status,attempts,sent_at,created_at)
            `)
            .eq('event_id',event.id)
            .is('revoked_at',null)
            .order('published_at',{ascending:false})
            .order('id')
            .range(offset,offset+499)
    );

    res.json({event,publications});
}));


// ML pathway overview

adminPathwayRouter.get('/pathways',wrap(async(_req,res)=>{
    const event = await activeEvent();

    const domain = await db.from('domains')
        .select('id,name,community_url')
        .eq('event_id',event.id)
        .eq('slug','ai-ml')
        .single();

    check(domain);

    const [pathways,participants,cycles] = await Promise.all([
        db.from('pathways')
            .select(`
                *,
                pathway_checkpoints(*),
                pathway_evaluation_windows(*),
                pathway_announcements(*)
            `)
            .eq('event_id',event.id)
            .order('code'),

        paginate(offset =>
            db.from('participants')
                .select('id,full_name,academic_year,revision')
                .eq('event_id',event.id)
                .eq('current_domain_id',domain.data!.id)
                .eq('application_status','APPROVED')
                .is('archived_at',null)
                .order('id')
                .range(offset,offset+499)
        ),

        paginate(offset =>
            db.from('participant_pathway_cycles')
                .select('*,email_outbox(id,kind,status,attempts,sent_at,created_at,last_error,dedupe_key)')
                .eq('event_id',event.id)
                .is('archived_at',null)
                .order('id')
                .range(offset,offset+499)
        )
    ]);

    check(pathways);

    res.json({
        event,
        domain:domain.data,
        pathways:pathways.data ?? [],
        participants,
        cycles
    });
}));


// Manual pathway assignment

adminPathwayRouter.post('/pathways/assign',wrap(async(req,res)=>{
    const body = z.object({
        participantId:id,
        pathwayId:id
    }).strict().parse(req.body);

    await activePathway(body.pathwayId);

    const result = await db.rpc('admin_set_ml_pathway',{
        p_admin:req.auth!.user.id,
        p_participant:body.participantId,
        p_pathway:body.pathwayId
    });

    if(result.error) mapPathwayError(result.error);

    res.json({ok:true,cycleId:result.data});
}));


// Review and assign one or many current cycles atomically; email sending is separate.
adminPathwayRouter.post('/pathways/assign-batch',wrap(async(req,res)=>{
    const body=z.object({
        pathwayId:id,
        rows:z.array(z.object({
            participantId:id,cycleId:id,expectedPathwayId:id.nullable(),
            overdueOnly:z.boolean()
        }).strict()).min(1).max(500)
    }).strict().parse(req.body);
    if(new Set(body.rows.map(r=>r.participantId)).size!==body.rows.length){
        throw new AppError('Duplicate participants.',400,'INVALID_BATCH');
    }
    await activePathway(body.pathwayId);
    const result=await db.rpc('admin_assign_ml_pathways',{
        p_admin:req.auth!.user.id,p_pathway:body.pathwayId,p_rows:body.rows
    });
    if(result.error)mapPathwayError(result.error);
    res.json({updated:result.data});
}));

adminPathwayRouter.post('/pathways/queue-emails',wrap(async(req,res)=>{
    const body=z.object({cycleIds:z.array(id).min(1).max(500)}).strict().parse(req.body);
    if(new Set(body.cycleIds).size!==body.cycleIds.length){
        throw new AppError('Duplicate cycles.',400,'INVALID_BATCH');
    }
    const result=await db.rpc('admin_queue_ml_pathway_emails',{
        p_admin:req.auth!.user.id,p_cycles:body.cycleIds
    });
    if(result.error)mapPathwayError(result.error);
    res.json({queued:result.data});
}));

// Final ML reminders are manual and independent of confirmation emails.
adminPathwayRouter.post('/pathways/queue-reminders',wrap(async(req,res)=>{
    const body=z.object({
        cycleIds:z.array(id).min(1).max(500),
        deadline:z.string().datetime({offset:true})
    }).strict().parse(req.body);
    if(new Set(body.cycleIds).size!==body.cycleIds.length){
        throw new AppError('Duplicate cycles.',400,'INVALID_BATCH');
    }
    if(Date.parse(body.deadline)<=Date.now()){
        throw new AppError('The reminder deadline must be in the future.',400,'INVALID_REMINDER_DEADLINE');
    }
    const result=await db.rpc('admin_queue_ml_reminders',{
        p_admin:req.auth!.user.id,p_cycles:body.cycleIds,p_deadline:body.deadline
    });
    if(result.error){
        if(result.error.message==='INVALID_REMINDER_DEADLINE'){
            throw new AppError('Choose a future date with a deadline of 11:59 PM IST.',400,'INVALID_REMINDER_DEADLINE');
        }
        mapPathwayError(result.error);
    }
    res.json({queued:result.data,skipped:body.cycleIds.length-Number(result.data)});
}));

// Independent pathway mentors, projects and community links

adminPathwayRouter.post('/pathways/settings',wrap(async(req,res)=>{
    const body = z.object({
        pathwayId:id,
        description:long,
        community_url:link,
        mentors:z.array(z.object({
            name:short,
            contact:z.string().max(200),
            photo:link
        })).max(30),
        projects:z.array(z.object({
            title:short,
            description:long,
            url:link
        })).max(50)
    }).strict().parse(req.body);

    const {pathwayId,...fields} = body;
    const pathway = await activePathway(pathwayId);

    check(await db.from('pathways')
        .update(fields).eq('id',pathwayId));

    await audit(req,pathway.event_id,'PATHWAY_SETTINGS_UPDATED',{pathwayId});

    res.json({ok:true});
}));


// Independent weekwise resources

adminPathwayRouter.post('/pathways/checkpoint',wrap(async(req,res)=>{
    const body = z.object({
        pathway_id:id,
        week:z.number().int().min(1).max(100),
        resource_url:z.string().trim().max(4000)
            .url().refine(x => /^https?:\/\//.test(x)).nullable(),
        published:z.boolean()
    }).strict().parse(req.body);

    if (body.published && !body.resource_url) {
        throw new AppError('Resource link required.',400,'LINK_REQUIRED');
    }

    const pathway = await activePathway(body.pathway_id);

    check(await db.from('pathway_checkpoints').upsert({
        ...body,
        title:'Week '+body.week,
        description:'',
        due_at:null
    },{
        onConflict:'pathway_id,week'
    }));

    await audit(req,pathway.event_id,'PATHWAY_CHECKPOINT_SAVED',body);

    res.json({ok:true});
}));


// Independent evaluation windows

adminPathwayRouter.post('/pathways/evaluation',wrap(async(req,res)=>{
    const body = z.object({
        pathway_id:id,
        stage:z.enum(['MID','FINAL']),
        instructions:long,
        opens_at:date,
        closes_at:date,
        published:z.boolean()
    }).strict().parse(req.body);

    if (
        body.published &&
        (
            !body.opens_at ||
            !body.closes_at ||
            Date.parse(body.opens_at) >= Date.parse(body.closes_at)
        )
    ) {
        throw new AppError('Invalid evaluation window.',400,'INVALID_WINDOW');
    }

    const pathway = await activePathway(body.pathway_id);

    check(await db.from('pathway_evaluation_windows')
        .upsert(body,{onConflict:'pathway_id,stage'}));

    await audit(req,pathway.event_id,'PATHWAY_EVALUATION_SAVED',{
        pathwayId:body.pathway_id,
        stage:body.stage
    });

    res.json({ok:true});
}));


// Pathway announcements

adminPathwayRouter.post('/pathways/announcement',wrap(async(req,res)=>{
    const body = z.object({
        id:id.optional(),
        pathway_id:id,
        title:short,
        body:long,
        published:z.boolean()
    }).strict().parse(req.body);

    const pathway = await activePathway(body.pathway_id);
    const {id:announcementId,...fields} = body;

    if (announcementId) {
        check(await db.from('pathway_announcements')
            .update(fields)
            .eq('id',announcementId)
            .eq('pathway_id',body.pathway_id)
            .select('id')
            .single());
    } else {
        check(await db.from('pathway_announcements').insert(fields));
    }

    await audit(req,pathway.event_id,'PATHWAY_ANNOUNCEMENT_SAVED',{
        pathwayId:body.pathway_id
    });

    res.json({ok:true});
}));


// Archived assignment history

adminPathwayRouter.get('/pathways/history/:participantId',wrap(async(req,res)=>{
    const participantId = id.parse(req.params.participantId);
    const event = await activeEvent();

    const result = await db.from('participant_pathway_cycles')
        .select(`
            *,
            pathways(code,name),
            pathway_checkpoint_progress(*),
            pathway_evaluation_submissions(*)
        `)
        .eq('participant_id',participantId)
        .eq('event_id',event.id)
        .order('created_at',{ascending:false});

    check(result);

    res.json({history:result.data ?? []});
}));


// Evaluation submissions for both pathways

adminPathwayRouter.get('/pathways/submissions',wrap(async(_req,res)=>{
    const event = await activeEvent();

    const pathways = await db.from('pathways')
        .select('id')
        .eq('event_id',event.id);

    check(pathways);

    const ids = (pathways.data ?? []).map(p => p.id);

    if (!ids.length) {
        res.json({submissions:[]});
        return;
    }

    const submissions = await paginate(offset =>
        db.from('pathway_evaluation_submissions')
            .select(`
                *,
                participant_pathway_cycles(
                    participant_id,
                    archived_at,
                    participants(full_name,profiles(email))
                ),
                pathway_evaluation_windows(stage)
            `)
            .in('pathway_id',ids)
            .order('submitted_at',{ascending:false})
            .order('id')
            .range(offset,offset+499)
    );

    res.json({submissions});
}));


// Private evaluation remarks

adminPathwayRouter.post('/pathways/remark',wrap(async(req,res)=>{
    const body = z.object({
        submissionId:id,
        pathwayId:id,
        private_remark:long
    }).strict().parse(req.body);

    const pathway = await activePathway(body.pathwayId);

    check(await db.from('pathway_evaluation_submissions')
        .update({private_remark:body.private_remark})
        .eq('id',body.submissionId)
        .eq('pathway_id',body.pathwayId)
        .select('id')
        .single());

    await audit(req,pathway.event_id,'PATHWAY_EVALUATION_REMARK_SAVED',{
        submissionId:body.submissionId
    });

    res.json({ok:true});
}));


// Retry definitively failed emails

adminPathwayRouter.post('/allotments/email/retry',wrap(async(req,res)=>{
    const body = z.object({emailId:id}).strict().parse(req.body);
    const event = await activeEvent();

    const result = await db.from('email_outbox')
        .select(`
            id,attempts,
            allotment_publications!inner(event_id,revoked_at)
        `)
        .eq('id',body.emailId)
        .eq('status','FAILED')
        .eq('allotment_publications.event_id',event.id)
        .is('allotment_publications.revoked_at',null)
        .maybeSingle();

    check(result);

    if (!result.data) {
        throw new AppError('Email cannot be retried.',409,'RETRY_UNAVAILABLE');
    }

    const updated = await db.from('email_outbox')
        .update({
            status:'QUEUED',
            attempts:0,
            available_at:new Date().toISOString(),
            lease_until:null,
            last_error:null
        })
        .eq('id',body.emailId)
        .eq('status','FAILED')
        .select('id')
        .maybeSingle();

    check(updated);

    if (!updated.data) {
        throw new AppError('Email status changed.',409,'RETRY_UNAVAILABLE');
    }

    await audit(req,event.id,'EMAIL_RETRY_QUEUED',{
        emailId:body.emailId,
        previousAttempts:result.data.attempts
    });

    res.json({ok:true});
}));

// Shared ML community link (pathways may override it).

adminPathwayRouter.post('/pathways/community',wrap(async(req,res)=>{
    const body=z.object({
        community_url:link
    }).strict().parse(req.body);

    const event=await activeEvent();

    check(await db.from('domains')
        .update({community_url:body.community_url})
        .eq('event_id',event.id)
        .eq('slug','ai-ml')
        .select('id')
        .single());

    await audit(req,event.id,'ML_COMMUNITY_UPDATED',{});

    res.json({ok:true});
}));

// Publish the exact allocations reviewed by an administrator.

adminPathwayRouter.post('/allotments/publish-confirmed',wrap(async(req,res)=>{
    const body=z.object({
        eventId:id,
        allocations:z.array(z.object({
            participantId:id,
            domainId:id,
            revision:z.number().int().nonnegative()
        }).strict()).min(1).max(500)
    }).strict().parse(req.body);

    const result=await db.rpc('publish_checked_allotments',{
        p_admin:req.auth!.user.id,
        p_event:body.eventId,
        p_allocations:body.allocations
    });

    if(result.error){
        if(result.error.code==='40001'){
            throw new AppError(
                'An allotment changed after your preview. Refresh and review the allocations again.',
                409,
                'STALE_ALLOTMENT'
            );
        }
        mapPathwayError(result.error);
    }

    await audit(req,body.eventId,'CONFIRMED_ALLOTMENTS_PUBLISHED',{
        count:result.data
    });

    res.json({published:result.data});
}));

