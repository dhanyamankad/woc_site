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
