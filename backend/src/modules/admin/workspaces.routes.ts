import {Router,Request,Response,NextFunction} from 'express';
import {z} from 'zod';
import {supabaseAdmin as db} from '../../config/supabase';
import {env} from '../../config/env';
import {AppError} from '../../utils/AppError';
export const workspaceRouter=Router();
const id=z.string().uuid();
const link=z.string().url().refine(s=>s.startsWith('https://')).nullable();
const short=z.string().trim().min(1).max(200);
const long=z.string().max(20000);
const date=z.string().datetime({offset:true}).nullable();
function check(r:{error:unknown;data?:unknown}){if(r.error)throw new AppError('Database operation failed.',503,'WORKSPACE_ERROR');}
async function event(){const r=await db.from('events').select('*').eq('active',true).single();check(r);return r.data!;}
async function track(domainId:string){const e=await event();const r=await db.from('domains').select('*').eq('event_id',e.id).eq('id',domainId).maybeSingle();check(r);if(!r.data)throw new AppError('Track not found.',404,'NOT_FOUND');return r.data;}
async function founder(req:Request){const r=await db.from('admin_founder').select('user_id').eq('singleton',true).maybeSingle();check(r);if(r.data?.user_id!==req.auth!.user.id)throw new AppError('Founding admin only.',403,'FORBIDDEN');}
async function log(req:Request,eventId:string,action:string,details:object){check(await db.from('admin_activity').insert({actor_id:req.auth!.user.id,event_id:eventId,action,details}));}
type Handler=(req:Request,res:Response)=>Promise<void>;
function wrap(fn:Handler){return async(req:Request,res:Response,next:NextFunction)=>{try{if(req.method!=='GET'&&(req.get('origin')!==new URL(env.appOrigin).origin||!req.is('application/json')))throw new AppError('Invalid origin.',403,'INVALID_ORIGIN');await fn(req,res);}catch(e){next(e);}};}
workspaceRouter.get('/workspace',wrap(async(req,res)=>{
 const e=await event();const d=await db.from('domains').select('*,checkpoints(*,checkpoint_resources(*)),evaluation_windows(*)').eq('event_id',e.id);check(d);
 const a=await db.from('announcements').select('*').eq('event_id',e.id).order('created_at',{ascending:false});check(a);
 res.json({event:e,domains:d.data,announcements:a.data});
}));
workspaceRouter.post('/workspace/track',wrap(async(req,res)=>{
 const v=z.object({id,description:long,community_url:link,mentors:z.array(z.object({name:short,contact:z.string().max(200),photo:link})).max(30),projects:z.array(z.object({title:short,description:long,url:link})).max(50)}).strict().parse(req.body);
 const d=await track(v.id);const {id:domainId,...fields}=v;check(await db.from('domains').update(fields).eq('id',domainId));await log(req,d.event_id,'TRACK_UPDATED',{domainId});res.json({ok:true});
}));
workspaceRouter.post('/workspace/checkpoint',wrap(async(req,res)=>{
 const v=z.object({domain_id:id,week:z.number().int().min(1).max(100),title:short,description:long,published:z.boolean(),due_at:date}).strict().parse(req.body);const d=await track(v.domain_id);
 check(await db.from('checkpoints').upsert(v,{onConflict:'domain_id,week'}));await log(req,d.event_id,'CHECKPOINT_SAVED',{domainId:d.id,week:v.week});res.json({ok:true});
}));
workspaceRouter.post('/workspace/resource',wrap(async(req,res)=>{
 const v=z.object({id:id.optional(),checkpoint_id:id,title:short,kind:z.enum(['PDF','VIDEO','LINK','TASK']),url:z.string().url().refine(s=>s.startsWith('https://')),position:z.number().int().min(0)}).strict().parse(req.body);
 const c=await db.from('checkpoints').select('domain_id').eq('id',v.checkpoint_id).single();check(c);const d=await track(c.data!.domain_id);
 if(v.id){const {id:rid,...fields}=v;const r=await db.from('checkpoint_resources').update(fields).eq('id',rid).eq('checkpoint_id',v.checkpoint_id).select('id').single();check(r);}else check(await db.from('checkpoint_resources').insert(v));
 await log(req,d.event_id,'RESOURCE_SAVED',{checkpointId:v.checkpoint_id});res.json({ok:true});
}));
workspaceRouter.post('/workspace/resource/remove',wrap(async(req,res)=>{
 const v=z.object({id,checkpoint_id:id}).strict().parse(req.body);const c=await db.from('checkpoints').select('domain_id').eq('id',v.checkpoint_id).single();check(c);const d=await track(c.data!.domain_id);check(await db.from('checkpoint_resources').delete().eq('id',v.id).eq('checkpoint_id',v.checkpoint_id));await log(req,d.event_id,'RESOURCE_REMOVED',v);res.json({ok:true});
}));
workspaceRouter.post('/workspace/announcement',wrap(async(req,res)=>{
 const v=z.object({id:id.optional(),domain_id:id.nullable(),title:short,body:long,published:z.boolean()}).strict().parse(req.body);const e=await event();if(v.domain_id)await track(v.domain_id);const {id:aid,...fields}=v;
 if(aid)check(await db.from('announcements').update(fields).eq('id',aid).eq('event_id',e.id).select('id').single());else check(await db.from('announcements').insert({...fields,event_id:e.id}));await log(req,e.id,'ANNOUNCEMENT_SAVED',{title:v.title});res.json({ok:true});
}));
workspaceRouter.post('/workspace/evaluation',wrap(async(req,res)=>{
 const v=z.object({domain_id:id,stage:z.enum(['MID','FINAL']),instructions:long,opens_at:date,closes_at:date,published:z.boolean()}).strict().parse(req.body);const d=await track(v.domain_id);check(await db.from('evaluation_windows').upsert(v,{onConflict:'domain_id,stage'}));await log(req,d.event_id,'EVALUATION_SAVED',{domainId:d.id,stage:v.stage});res.json({ok:true});
}));
workspaceRouter.get('/workspace/submissions',wrap(async(req,res)=>{
 const e=await event();const r=await db.from('evaluation_submissions').select('*,participants!inner(full_name,event_id),evaluation_windows(stage),domains: evaluation_windows(domain_id)').eq('participants.event_id',e.id).order('submitted_at',{ascending:false}).limit(1000);check(r);res.json({submissions:r.data});
}));
workspaceRouter.post('/workspace/remark',wrap(async(req,res)=>{
 const v=z.object({id,private_remark:long}).strict().parse(req.body);const e=await event();const r=await db.from('evaluation_submissions').select('id,participants!inner(event_id)').eq('id',v.id).eq('participants.event_id',e.id).single();check(r);check(await db.from('evaluation_submissions').update({private_remark:v.private_remark}).eq('id',v.id));await log(req,e.id,'EVALUATION_REMARK_SAVED',{id:v.id});res.json({ok:true});
}));
workspaceRouter.post('/workspace/settings',wrap(async(req,res)=>{
 const v=z.object({name:short,community_url:link,archive_open:z.boolean(),registration_open:z.boolean()}).strict().parse(req.body);const e=await event();check(await db.from('events').update(v).eq('id',e.id).eq('active',true));await log(req,e.id,'EVENT_SETTINGS_SAVED',{});res.json({ok:true});
}));
workspaceRouter.get('/workspace/activity',wrap(async(req,res)=>{
 const e=await event();const [a,b]=await Promise.all([db.from('admin_activity').select('*,profiles(email)').or('event_id.eq.'+e.id+',event_id.is.null').order('created_at',{ascending:false}).limit(200),db.from('participant_audit').select('*,participants!inner(full_name,event_id),profiles(email)').eq('participants.event_id',e.id).order('created_at',{ascending:false}).limit(200)]);check(a);check(b);res.json({activity:a.data,participantActivity:b.data});
}));
workspaceRouter.get('/workspace/admins',wrap(async(req,res)=>{
 await founder(req);const [a,b,c]=await Promise.all([db.from('user_roles').select('user_id,profiles(email)').eq('role','ADMIN'),db.from('admin_invites').select('email'),db.from('admin_founder').select('user_id').single()]);check(a);check(b);check(c);res.json({admins:a.data,invites:b.data,founder:c.data?.user_id});
}));
workspaceRouter.post('/workspace/admins',wrap(async(req,res)=>{
 await founder(req);const v=z.object({email:z.string().trim().toLowerCase().regex(/^[^@]+@dau[.]ac[.]in$/),add:z.boolean()}).strict().parse(req.body);check(await db.rpc('manage_admin',{p_actor:req.auth!.user.id,p_email:v.email,p_add:v.add}));res.json({ok:true});
}));
