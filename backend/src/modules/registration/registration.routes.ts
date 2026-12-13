import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { supabaseAdmin } from '../../config/supabase';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';

export const registrationRouter = Router();
const domain = z.enum(['python','ai-ml','backend','system-design']);
const schema = z.object({
  name: z.string().trim().min(1).max(120),
  academicYear: z.enum(['FIRST','SECOND','THIRD','FINAL','MASTERS']),
  preferences: z.array(domain).min(3).max(4)
}).superRefine((v,ctx) => {
  const expected = v.academicYear === 'FIRST' ? 4 : 3;
  if(v.preferences.length !== expected || new Set(v.preferences).size !== expected || (v.academicYear !== 'FIRST' && v.preferences.includes('python'))) ctx.addIssue({code:'custom',path:['preferences'],message:`Choose ${expected} distinct eligible tracks.`});
});

registrationRouter.get('/registration/status', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const {data,error} = await supabaseAdmin.from('events').select('registration_open').eq('active',true).maybeSingle();
    if(error) throw new AppError('Unable to check registration status.',503,'REGISTRATION_STATUS_UNAVAILABLE');
    res.set('Cache-Control','no-store');
    res.json({open:data?.registration_open === true});
  } catch(err) { next(err); }
});

registrationRouter.post('/register', (req: Request, _res: Response, next: NextFunction) => {
  if (req.get('origin') !== new URL(env.appOrigin).origin || !req.is('application/json')) {
    next(new AppError('Invalid request origin or content type.', 403, 'INVALID_ORIGIN'));
    return;
  }
  next();
}, authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {name,preferences,academicYear} = schema.parse(req.body);
    const user = req.auth!.user;
    if (!/^[^@]+@dau\.ac\.in$/i.test(user.email)) {
      throw new AppError('Only DAU accounts are accepted.',403,'EMAIL_DOMAIN_NOT_ALLOWED');
    }
    const {data,error} = await supabaseAdmin.rpc('register_woc',{
      p_user_id:user.id,p_full_name:name,p_preferences:preferences,p_academic_year:academicYear
    });
    if(error) {
      if(error.code==='23505') throw new AppError('You are already registered.',409,'ALREADY_REGISTERED');
      if(error.message==='REGISTRATION_CLOSED') throw new AppError('Registrations are closed.',403,'REGISTRATION_CLOSED');
      if(error.code==='22023') throw new AppError('Invalid registration preferences.',400,'VALIDATION_ERROR');
      if(error.code==='42501') throw new AppError('Registration not permitted.',403,'REGISTRATION_FORBIDDEN');
      throw new AppError('Unable to save registration.',500,'REGISTRATION_FAILED');
    }
    res.status(201).json({registration:{...data,fullName:name}});
  } catch(err) { next(err); }
});

registrationRouter.get('/learning', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.set('Cache-Control','no-store');
    const {data:event,error:ee}=await supabaseAdmin.from('events').select('id').eq('active',true).maybeSingle();
    if(ee) throw new AppError('Learning unavailable.',503,'LEARNING_UNAVAILABLE');
    if(!event){res.json({assigned:false,checkpoints:[]});return;}
    const {data:p,error:pe}=await supabaseAdmin.from('participants').select('id,current_domain_id,application_status,archived_at').eq('event_id',event.id).eq('user_id',req.auth!.user.id).maybeSingle();
    if(pe) throw new AppError('Learning unavailable.',503,'LEARNING_UNAVAILABLE');
    if(!p || p.archived_at || p.application_status!=='APPROVED' || !p.current_domain_id){res.json({assigned:false,checkpoints:[]});return;}
    const {data:rows,error:ce}=await supabaseAdmin.from('checkpoints').select('id,week,title,description,due_at,checkpoint_resources(id,title,kind,url,position)').eq('domain_id',p.current_domain_id).eq('published',true).order('week');
    if(ce) throw new AppError('Learning unavailable.',503,'LEARNING_UNAVAILABLE');
    const {data:progress,error:pr}=await supabaseAdmin.from('checkpoint_progress').select('checkpoint_id').eq('participant_id',p.id).eq('domain_id',p.current_domain_id);
    if(pr) throw new AppError('Progress unavailable.',503,'LEARNING_UNAVAILABLE');
    const done=new Set((progress??[]).map(x=>x.checkpoint_id));
    res.json({assigned:true,checkpoints:(rows??[]).map(x=>({...x,completed:done.has(x.id)}))});
  } catch(err){next(err);}
});

const checkpointInput=z.object({domainId:z.string().uuid(),week:z.number().int().positive(),title:z.string().trim().min(1).max(200),description:z.string().max(20000).default(''),published:z.boolean().default(false),dueAt:z.string().datetime({offset:true}).nullable().default(null)});
const resourceInput=z.object({checkpointId:z.string().uuid(),title:z.string().trim().min(1).max(200),kind:z.enum(['PDF','VIDEO','LINK','TASK']),url:z.string().url().refine(v=>v.startsWith('https://')),position:z.number().int().nonnegative().default(0)});
const completionInput=z.object({participantId:z.string().uuid(),checkpointId:z.string().uuid(),completed:z.boolean()});
function requireLearningAdmin(req:Request,_res:Response,next:NextFunction){
  if(!req.auth?.user.roles.includes('ADMIN')){next(new AppError('Administrator access required.',403,'FORBIDDEN'));return;}
  if(req.method!=='GET'&&(req.get('origin')!==new URL(env.appOrigin).origin||!req.is('application/json'))){next(new AppError('Invalid request origin or content type.',403,'INVALID_ORIGIN'));return;}
  next();
}
registrationRouter.get('/admin/learning',authenticate,requireLearningAdmin,async(_req:Request,res:Response,next:NextFunction)=>{
  try{
    const {data,error}=await supabaseAdmin.from('domains').select('id,name,slug,event_id,checkpoints(id,week,title,description,published,due_at,checkpoint_resources(id,title,kind,url,position))');
    if(error)throw new AppError('Unable to load learning administration.',500,'LEARNING_ADMIN_FAILED');
    res.set('Cache-Control','no-store').json({domains:data??[]});
  }catch(err){next(err);}
});
registrationRouter.post('/admin/learning/checkpoints',authenticate,requireLearningAdmin,async(req:Request,res:Response,next:NextFunction)=>{
  try{
    const v=checkpointInput.parse(req.body);
    const {data,error}=await supabaseAdmin.from('checkpoints').upsert({domain_id:v.domainId,week:v.week,title:v.title,description:v.description,published:v.published,due_at:v.dueAt},{onConflict:'domain_id,week'}).select().single();
    if(error)throw new AppError('Unable to save checkpoint.',500,'LEARNING_ADMIN_FAILED');
    res.json({checkpoint:data});
  }catch(err){next(err);}
});
registrationRouter.post('/admin/learning/resources',authenticate,requireLearningAdmin,async(req:Request,res:Response,next:NextFunction)=>{
  try{
    const v=resourceInput.parse(req.body);
    const {data,error}=await supabaseAdmin.from('checkpoint_resources').insert({checkpoint_id:v.checkpointId,title:v.title,kind:v.kind,url:v.url,position:v.position}).select().single();
    if(error)throw new AppError('Unable to save resource.',500,'LEARNING_ADMIN_FAILED');
    res.status(201).json({resource:data});
  }catch(err){next(err);}
});
registrationRouter.post('/admin/learning/progress',authenticate,requireLearningAdmin,async(req:Request,res:Response,next:NextFunction)=>{
  try{
    const v=completionInput.parse(req.body);
    const {data:p,error:pe}=await supabaseAdmin.from('participants').select('id,event_id,current_domain_id,application_status').eq('id',v.participantId).maybeSingle();
    const {data:c,error:ce}=await supabaseAdmin.from('checkpoints').select('id,domain_id').eq('id',v.checkpointId).maybeSingle();
    if(pe||ce)throw new AppError('Unable to verify checkpoint.',500,'LEARNING_ADMIN_FAILED');
    if(!p||!c||p.application_status!=='APPROVED'||p.current_domain_id!==c.domain_id)throw new AppError('Checkpoint must belong to the approved participant track.',400,'TRACK_MISMATCH');
    const result=v.completed?await supabaseAdmin.from('checkpoint_progress').upsert({participant_id:p.id,checkpoint_id:c.id,event_id:p.event_id,domain_id:c.domain_id},{onConflict:'participant_id,checkpoint_id',ignoreDuplicates:true}):await supabaseAdmin.from('checkpoint_progress').delete().eq('participant_id',p.id).eq('checkpoint_id',c.id);
    if(result.error)throw new AppError('Unable to save progress.',500,'LEARNING_ADMIN_FAILED');
    res.json({ok:true});
  }catch(err){next(err);}
});

registrationRouter.get('/notifications',authenticate,async(req,res,next)=>{
 try{
 const {data:p,error:pe}=await supabaseAdmin.from('participants').select('id,events!inner(active)').eq('user_id',req.auth!.user.id).eq('events.active',true).maybeSingle();
 if(pe)throw new AppError('Unable to load notifications.',503,'NOTIFICATIONS_UNAVAILABLE');
 if(!p){res.set('Cache-Control','no-store').json({notifications:[]});return;}
 const {data,error}=await supabaseAdmin.from('participant_notifications').select('id,message,created_at,read_at').eq('participant_id',p.id).order('created_at',{ascending:false}).limit(100);
 if(error)throw new AppError('Unable to load notifications.',503,'NOTIFICATIONS_UNAVAILABLE');
 res.set('Cache-Control','no-store').json({notifications:data??[]});
 }catch(e){next(e);}
});
