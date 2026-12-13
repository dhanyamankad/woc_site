import { z } from 'zod';
import { env } from '../../config/env';
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { supabaseAdmin } from '../../config/supabase';
import { AppError } from '../../utils/AppError';

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth?.user.roles.includes('ADMIN')) {
    next(new AppError('Administrator access required.', 403, 'FORBIDDEN'));
    return;
  }
  next();
}

export const adminRouter = Router();
adminRouter.get('/context', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const {data: founder,error: founderError} = await supabaseAdmin.from('admin_founder').select('user_id').eq('singleton',true).maybeSingle();
    if (founderError) throw new AppError('Unable to verify administrator configuration.',503,'ADMIN_CONFIGURATION_UNAVAILABLE');
    const {data: event,error: eventError} = await supabaseAdmin.from('events').select('id,name,registration_open').eq('active',true).maybeSingle();
    if (eventError) throw new AppError('Unable to load active event.',503,'ADMIN_EVENT_UNAVAILABLE');
    const user=req.auth!.user;
    res.set('Cache-Control','no-store').json({user:{id:user.id,name:user.name,email:user.email},canManageAdmins:founder?.user_id===user.id,event});
  } catch (error) { next(error); }
});

adminRouter.get('/participants', authenticate, requireAdmin, async (_req,res,next) => {
  try {
    const {data:event,error:ee}=await supabaseAdmin.from('events').select('id,name,registration_open').eq('active',true).maybeSingle();
    if(ee)throw new AppError('Unable to load active event.',503,'ADMIN_EVENT_UNAVAILABLE');
    if(!event){res.set('Cache-Control','no-store').json({event:null,domains:[],participants:[]});return;}
    const {data:domains,error:de}=await supabaseAdmin.from('domains').select('id,slug,name,capacity').eq('event_id',event.id);
    if(de)throw new AppError('Unable to load tracks.',503,'ADMIN_DATA_UNAVAILABLE');
    const participants: Record<string,unknown>[]=[];
    // Explicit pagination avoids the default PostgREST 1000-row limit.
    for(let offset=0;;offset+=500){
      const {data,error}=await supabaseAdmin.from('participants')
        .select('id,full_name,academic_year,application_status,current_domain_id,created_at,archived_at,revision,profiles!participants_user_id_fkey(email),domain_preferences(preference_rank,domain_id)')
        .eq('event_id',event.id).order('created_at',{ascending:false}).order('id').range(offset,offset+499);
      if(error)throw new AppError('Unable to load participant directory.',503,'ADMIN_DATA_UNAVAILABLE');
      participants.push(...(data??[]));
      if(!data||data.length<500)break;
    }
    res.set('Cache-Control','no-store').json({event,domains:domains??[],participants});
  }catch(error){next(error);}
});

adminRouter.post('/registration', authenticate, requireAdmin, async(req,res,next)=>{
  try{
    if(req.get('origin')!==new URL(env.appOrigin).origin||!req.is('application/json'))
      throw new AppError('Invalid request origin or content type.',403,'INVALID_ORIGIN');
    const body=z.object({eventId:z.string().uuid(),open:z.boolean()}).strict().parse(req.body);
    const {data,error}=await supabaseAdmin.from('events').update({registration_open:body.open}).eq('id',body.eventId).eq('active',true).select('id,name,registration_open').maybeSingle();
    if(error)throw new AppError('Unable to change registration status.',503,'ADMIN_EVENT_UNAVAILABLE');
    if(!data)throw new AppError('Active event changed. Refresh and try again.',409,'EVENT_CHANGED');
    const audit=await supabaseAdmin.from('admin_activity').insert({actor_id:req.auth!.user.id,event_id:body.eventId,action:'REGISTRATION_STATUS_CHANGED',details:{open:body.open}});if(audit.error)console.error('Registration audit insert failed',audit.error.code);
    res.set('Cache-Control','no-store').json({event:data});
  }catch(error){next(error);}
});

const participantEdit=z.object({revision:z.number().int().nonnegative(),name:z.string().trim().min(1).max(120),academicYear:z.enum(['FIRST','SECOND','THIRD','FINAL','MASTERS']),status:z.enum(['PENDING','APPROVED','REJECTED']),domainId:z.string().uuid().nullable(),preferences:z.array(z.string().uuid()).min(3).max(4),archived:z.boolean()}).strict();
function checkWrite(req:Request){if(req.get('origin')!==new URL(env.appOrigin).origin||!req.is('application/json'))throw new AppError('Invalid request origin or content type.',403,'INVALID_ORIGIN');}
async function activeParticipant(id:string){
 const {data,error}=await supabaseAdmin.from('participants').select('id,events!inner(active)').eq('id',id).eq('events.active',true).maybeSingle();
 if(error)throw new AppError('Unable to verify participant.',503,'ADMIN_DATA_UNAVAILABLE');
 if(!data)throw new AppError('Participant not found.',404,'NOT_FOUND');
}
adminRouter.get('/participants/:id',async(req,res,next)=>{
 try{
 const id=z.string().uuid().parse(req.params.id);await activeParticipant(id);
 const [notes,audit,evaluations]=await Promise.all([
 supabaseAdmin.from('participant_notes').select('id,body,created_at,profiles!participant_notes_admin_id_fkey(email)').eq('participant_id',id).order('created_at',{ascending:false}),
 supabaseAdmin.from('participant_audit').select('id,created_at,before_state,after_state,profiles!participant_audit_admin_id_fkey(email)').eq('participant_id',id).order('created_at',{ascending:false}),
 supabaseAdmin.from('evaluation_submissions').select('id,domain_id,github_url,submitted_at,evaluation_windows(stage)').eq('participant_id',id).order('submitted_at',{ascending:false})]);
 if(notes.error||audit.error||evaluations.error)throw new AppError('Unable to load participant history.',503,'ADMIN_DATA_UNAVAILABLE');
 res.json({notes:notes.data,audit:audit.data,evaluations:evaluations.data});
 }catch(e){next(e);}
});
adminRouter.post('/participants/:id',async(req,res,next)=>{
 try{checkWrite(req);const id=z.string().uuid().parse(req.params.id),v=participantEdit.parse(req.body);
 const {data,error}=await supabaseAdmin.rpc('admin_update_participant',{p_admin:req.auth!.user.id,p_id:id,p_revision:v.revision,p_name:v.name,p_year:v.academicYear,p_status:v.status,p_domain:v.domainId,p_preferences:v.preferences,p_archive:v.archived});
 if(error){if(error.code==='40001')throw new AppError('Participant changed. Refresh before saving.',409,'STALE_REVISION');if(error.code==='22023')throw new AppError('Invalid participant details or allocation.',400,'VALIDATION_ERROR');if(error.code==='42501')throw new AppError('Administrator access required.',403,'FORBIDDEN');if(error.code==='P0002')throw new AppError('Participant not found.',404,'NOT_FOUND');throw new AppError('Unable to save participant.',500,'ADMIN_SAVE_FAILED');}res.json({participant:data});
 }catch(e){next(e);}
});
adminRouter.post('/participants/:id/notes',async(req,res,next)=>{
 try{checkWrite(req);const id=z.string().uuid().parse(req.params.id),v=z.object({body:z.string().trim().min(1).max(4000)}).strict().parse(req.body);await activeParticipant(id);
 const {error}=await supabaseAdmin.from('participant_notes').insert({participant_id:id,admin_id:req.auth!.user.id,body:v.body});if(error)throw new AppError('Unable to save note.',500,'ADMIN_SAVE_FAILED');const audit=await supabaseAdmin.from('admin_activity').insert({actor_id:req.auth!.user.id,action:'PARTICIPANT_NOTE_ADDED',details:{participantId:id}});if(audit.error)console.error('Note audit insert failed',audit.error.code);res.status(201).json({ok:true});
 }catch(e){next(e);}
});

const bulkRow=z.object({id:z.string().uuid(),revision:z.number().int().nonnegative(),status:z.enum(['APPROVED','PENDING','REJECTED']),domainId:z.string().uuid().nullable()}).strict();
adminRouter.post('/allocation/capacities',async(req,res,next)=>{
 try{checkWrite(req);const v=z.object({eventId:z.string().uuid(),capacities:z.array(z.object({id:z.string().uuid(),capacity:z.number().int().min(0).max(100000).nullable()}).strict()).min(1).max(4)}).strict().parse(req.body);
 if(new Set(v.capacities.map(x=>x.id)).size!==v.capacities.length)throw new AppError('Duplicate track.',400,'VALIDATION_ERROR');
 const {error}=await supabaseAdmin.rpc('admin_set_capacities',{p_admin:req.auth!.user.id,p_event:v.eventId,p_capacities:v.capacities});if(error)throw new AppError('Unable to save capacities. Refresh and try again.',error.code==='40001'?409:400,'CAPACITY_SAVE_FAILED');const audit=await supabaseAdmin.from('admin_activity').insert({actor_id:req.auth!.user.id,event_id:v.eventId,action:'TRACK_CAPACITIES_CHANGED',details:{capacities:v.capacities}});if(audit.error)console.error('Capacity audit insert failed',audit.error.code);res.json({ok:true});
 }catch(e){next(e);}
});
adminRouter.post('/allocation/apply',async(req,res,next)=>{
 try{checkWrite(req);const v=z.object({eventId:z.string().uuid(),changes:z.array(bulkRow).min(1).max(500)}).strict().parse(req.body);
 const {data,error}=await supabaseAdmin.rpc('admin_bulk_participants',{p_admin:req.auth!.user.id,p_event:v.eventId,p_changes:v.changes});
 if(error){if(error.code==='40001')throw new AppError('Capacity or participant data changed. Nothing was saved; refresh and preview again.',409,'STALE_BATCH');if(error.code==='22023')throw new AppError('Batch contains an invalid allocation or existing assignment. Nothing was saved.',400,'INVALID_BATCH');throw new AppError('Unable to apply batch.',500,'BATCH_FAILED');}res.json({updated:data});
 }catch(e){next(e);}
});
