import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { supabaseAdmin } from '../../config/supabase';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';
import { academicYearFromEmail, requiresAcademicYearReview } from '../../utils/academicYear';

import { getMLScope } from './pathways.service';

export const registrationRouter = Router();
const domain = z.enum(['python','ai-ml','backend','system-design']);
const schema = z.object({
  name: z.string().trim().min(1).max(120),
  academicYear: z.enum(['FIRST','SECOND','THIRD','FINAL','MASTERS']).optional(),
  preferences: z.array(domain).min(3).max(4)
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
    const {name,preferences,academicYear: submittedYear} = schema.parse(req.body);
    const user = req.auth!.user;
    if (!/^[^@]+@dau\.ac\.in$/i.test(user.email)) {
      throw new AppError('Only DAU accounts are accepted.',403,'EMAIL_DOMAIN_NOT_ALLOWED');
    }
    if (requiresAcademicYearReview(user.email)) {
      throw new AppError('Your student ID needs academic year verification. Please contact MSTC before registering.',400,'ACADEMIC_YEAR_REVIEW_REQUIRED');
    }
    const academicYear = academicYearFromEmail(user.email) ?? submittedYear;
    if (!academicYear) throw new AppError('Select your academic year.',400,'VALIDATION_ERROR');
    const expected = academicYear === 'FIRST' ? 4 : 3;
    if (preferences.length !== expected || new Set(preferences).size !== expected || (academicYear !== 'FIRST' && preferences.includes('python'))) {
      throw new AppError(`Your student ID determines your eligible tracks. Choose ${expected} distinct eligible tracks.`,400,'VALIDATION_ERROR');
    }
    const {data,error} = await supabaseAdmin.rpc('register_woc',{
      p_user_id:user.id,p_full_name:name,p_preferences:preferences,p_academic_year:academicYear
    });
    if(error) {
      if(error.code==='23505') throw new AppError('You are already registered.',409,'ALREADY_REGISTERED');
      if(error.message==='REGISTRATION_CLOSED') throw new AppError('Registrations are closed.',403,'REGISTRATION_CLOSED');
      if(error.message==='ACADEMIC_YEAR_REVIEW_REQUIRED') throw new AppError('Your student ID needs academic year verification. Please contact MSTC before registering.',400,'ACADEMIC_YEAR_REVIEW_REQUIRED');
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
    const ml = await getMLScope(event.id, p);

    if (ml) {
      if (!ml.pathway || !ml.cycle) {
        res.json({
          assigned: false,
          pathwayRequired: true,
          pathwayState: ml.state,
          checkpoints: []
        });
        return;
      }

      const [weeks, progress] = await Promise.all([
        supabaseAdmin.from('pathway_checkpoints')
          .select('id,week,title,description,due_at,resource_url')
          .eq('pathway_id', ml.pathway.id)
          .eq('published', true)
          .order('week'),

        supabaseAdmin.from('pathway_checkpoint_progress')
          .select('checkpoint_id')
          .eq('cycle_id', ml.cycle.id)
          .eq('pathway_id', ml.pathway.id)
      ]);

      if (weeks.error || progress.error) {
        throw new AppError('Learning unavailable.',503,'LEARNING_UNAVAILABLE');
      }

      const completed = new Set(
        (progress.data ?? []).map(x => x.checkpoint_id)
      );

      res.json({
        assigned: true,
        pathwayId: ml.pathway.id,
        pathwayName: ml.pathway.name,
        checkpoints: (weeks.data ?? []).map(x => ({
          ...x,
          available: !!x.resource_url,
          completed: completed.has(x.id),
          checkpoint_resources: x.resource_url ? [{
            id: x.id,
            title: 'Access Weekly Resources',
            kind: 'LINK',
            url: x.resource_url,
            position: 0
          }] : []
        }))
      });

      return;
    }

    const {data:rows,error:ce}=await supabaseAdmin.from('checkpoints').select('id,week,resource_url').eq('domain_id',p.current_domain_id).eq('published',true).order('week');
    if(ce) throw new AppError('Learning unavailable.',503,'LEARNING_UNAVAILABLE');
    // Legacy scene uses completed as an illumination flag; it now means published availability, not personal progress.
    res.json({assigned:true,checkpoints:(rows??[]).map(x=>({id:x.id,week:x.week,title:'Week '+x.week,description:'',due_at:null,resource_url:x.resource_url,checkpoint_resources:x.resource_url?[{id:x.id,title:'Access Weekly Resources',kind:'LINK',url:x.resource_url,position:0}]:[],completed:!!x.resource_url}))});
  } catch(err){next(err);}
});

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
registrationRouter.get('/learning/archive',authenticate,async(req,res,next)=>{
 try{
 res.set('Cache-Control','private, no-store');
 const {data:event,error:ee}=await supabaseAdmin.from('events').select('id,archive_open').eq('active',true).maybeSingle();
 if(ee)throw new AppError('Archive unavailable.',503,'ARCHIVE_UNAVAILABLE');
 if(!event?.archive_open){res.json({open:false,tracks:[]});return;}
 const {data:p,error:pe}=await supabaseAdmin.from('participants').select('id,current_domain_id,application_status,archived_at').eq('event_id',event.id).eq('user_id',req.auth!.user.id).maybeSingle();
 if(pe)throw new AppError('Archive unavailable.',503,'ARCHIVE_UNAVAILABLE');
 if(!p||p.archived_at||p.application_status!=='APPROVED'){res.json({open:false,tracks:[]});return;}
 const ml = await getMLScope(event.id, p);

 if (ml) {
   if (!ml.pathway || !ml.cycle) {
     res.json({open:false,tracks:[],pathwayRequired:true});
     return;
   }

   const weeks = await supabaseAdmin.from('pathway_checkpoints')
     .select('id,week,resource_url')
     .eq('pathway_id',ml.pathway.id)
     .eq('published',true)
     .order('week');

   if (weeks.error) {
     throw new AppError('Archive unavailable.',503,'ARCHIVE_UNAVAILABLE');
   }

   res.json({
     open:true,
     tracks:[{
       id:ml.pathway.id,
       name:ml.pathway.name,
       slug:'ai-ml',
       weeks:(weeks.data ?? [])
         .filter(x => x.resource_url)
         .map(x => ({id:x.id,week:x.week,url:x.resource_url}))
     }]
   });

   return;
 }

 const {data:domains,error:de}=await supabaseAdmin.from('domains').select('id,name,slug,checkpoints(id,week,resource_url,published)').eq('event_id',event.id).neq('slug','ai-ml').eq('checkpoints.published',true);
 if(de)throw new AppError('Archive unavailable.',503,'ARCHIVE_UNAVAILABLE');
 res.json({open:true,tracks:(domains??[]).map(d=>({id:d.id,name:d.name,slug:d.slug,weeks:(d.checkpoints??[]).filter(c=>c.published&&c.resource_url).sort((a,b)=>a.week-b.week).map(c=>({id:c.id,week:c.week,url:c.resource_url}))}))});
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
