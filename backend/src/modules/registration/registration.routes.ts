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
  preferences: z.array(domain).length(4).refine(v => new Set(v).size === 4, 'Choose four distinct preferences.')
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
    const {name,preferences} = schema.parse(req.body);
    const user = req.auth!.user;
    if (!/^[^@]+@dau\.ac\.in$/i.test(user.email)) {
      throw new AppError('Only DAU accounts are accepted.',403,'EMAIL_DOMAIN_NOT_ALLOWED');
    }
    const {data,error} = await supabaseAdmin.rpc('register_woc',{
      p_user_id:user.id,p_full_name:name,p_preferences:preferences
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
    const {data:p,error:pe}=await supabaseAdmin.from('participants').select('id,current_domain_id,application_status').eq('event_id',event.id).eq('user_id',req.auth!.user.id).maybeSingle();
    if(pe) throw new AppError('Learning unavailable.',503,'LEARNING_UNAVAILABLE');
    if(!p || p.application_status!=='APPROVED' || !p.current_domain_id){res.json({assigned:false,checkpoints:[]});return;}
    const {data:rows,error:ce}=await supabaseAdmin.from('checkpoints').select('id,week,title,description,due_at,checkpoint_resources(id,title,kind,url,position)').eq('domain_id',p.current_domain_id).eq('published',true).order('week');
    if(ce) throw new AppError('Learning unavailable.',503,'LEARNING_UNAVAILABLE');
    const {data:progress,error:pr}=await supabaseAdmin.from('checkpoint_progress').select('checkpoint_id').eq('participant_id',p.id).eq('domain_id',p.current_domain_id);
    if(pr) throw new AppError('Progress unavailable.',503,'LEARNING_UNAVAILABLE');
    const done=new Set((progress??[]).map(x=>x.checkpoint_id));
    res.json({assigned:true,checkpoints:(rows??[]).map(x=>({...x,completed:done.has(x.id)}))});
  } catch(err){next(err);}
});
