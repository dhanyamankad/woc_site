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
    const {data:domains,error:de}=await supabaseAdmin.from('domains').select('id,slug,name').eq('event_id',event.id);
    if(de)throw new AppError('Unable to load tracks.',503,'ADMIN_DATA_UNAVAILABLE');
    const participants: Record<string,unknown>[]=[];
    // Explicit pagination avoids the default PostgREST 1000-row limit.
    for(let offset=0;;offset+=500){
      const {data,error}=await supabaseAdmin.from('participants')
        .select('id,full_name,academic_year,application_status,current_domain_id,created_at,profiles!participants_user_id_fkey(email),domain_preferences(preference_rank,domain_id)')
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
    res.set('Cache-Control','no-store').json({event:data});
  }catch(error){next(error);}
});
