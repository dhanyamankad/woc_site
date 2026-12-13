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
