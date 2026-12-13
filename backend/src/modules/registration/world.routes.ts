import {Router,Request,Response,NextFunction} from 'express';
import {z} from 'zod';
import {authenticate} from '../../middleware/authenticate';
import {supabaseAdmin as db} from '../../config/supabase';
import {env} from '../../config/env';
import {AppError} from '../../utils/AppError';
export const worldRouter=Router();
function check(r:{error:unknown}){if(r.error)throw new AppError('Winter world temporarily unavailable.',503,'WORLD_UNAVAILABLE');}
async function context(req:Request){
 const e=await db.from('events').select('id,name,community_url').eq('active',true).maybeSingle();check(e);
 if(!e.data)return {event:null,participant:null};
 const p=await db.from('participants').select('id,full_name,academic_year,application_status,current_domain_id,archived_at').eq('event_id',e.data.id).eq('user_id',req.auth!.user.id).maybeSingle();check(p);
 return {event:e.data,participant:p.data};
}
worldRouter.get('/world',authenticate,async(req,res,next)=>{
 try{
 res.set('Cache-Control','private, no-store');
 const {event,participant:p}=await context(req);
 if(!event||!p){res.json({registered:false});return;}
 const active=!p.archived_at&&p.application_status==='APPROVED';
 const domainId=active?p.current_domain_id:null;
 let track=null;let announcements:unknown[]=[];let notifications:unknown[]=[];
 if(domainId){
 const d=await db.from('domains').select('id,name,slug,description,community_url,mentors,projects').eq('event_id',event.id).eq('id',domainId).maybeSingle();check(d);track=d.data;
 }
 if(!p.archived_at&&p.application_status!=='REJECTED'){
 let q=db.from('announcements').select('id,title,body,created_at,domain_id').eq('event_id',event.id).eq('published',true);
 q=track?q.or('domain_id.is.null,domain_id.eq.'+track.id):q.is('domain_id',null);
 const a=await q.order('created_at',{ascending:false}).limit(100);check(a);announcements=a.data??[];
 }
 const n=await db.from('participant_notifications').select('id,message,created_at,read_at').eq('participant_id',p.id).order('created_at',{ascending:false}).limit(100);check(n);notifications=n.data??[];
 res.json({registered:true,name:p.full_name,status:p.archived_at?'ARCHIVED':p.application_status,track,communityUrl:active?event.community_url:null,announcements,notifications});
 }catch(e){next(e);}
});
worldRouter.post('/world/read',authenticate,async(req,res,next)=>{
 try{
 if(req.get('origin')!==new URL(env.appOrigin).origin||!req.is('application/json'))throw new AppError('Invalid origin.',403,'INVALID_ORIGIN');
 const v=z.object({ids:z.array(z.string().uuid()).min(1).max(100)}).strict().parse(req.body);
 const {participant:p}=await context(req);if(!p)throw new AppError('Registration required.',403,'FORBIDDEN');
 check(await db.from('participant_notifications').update({read_at:new Date().toISOString()}).eq('participant_id',p.id).in('id',v.ids).is('read_at',null));
 res.set('Cache-Control','private, no-store').json({ok:true});
 }catch(e){next(e);}
});
