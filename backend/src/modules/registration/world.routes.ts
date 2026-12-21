import {Router,Request,Response,NextFunction} from 'express';
import {z} from 'zod';
import {authenticate} from '../../middleware/authenticate';
import {supabaseAdmin as db} from '../../config/supabase';
import {env} from '../../config/env';
import {AppError} from '../../utils/AppError';
import { getMLScope, getParticipantMLScope } from './pathways.service';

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
 const ml = track?.slug === 'ai-ml'
   ? await getMLScope(event.id,p,'ai-ml')
   : null;

 if (ml && track) {
   if (ml.pathway) {
     track = {
       ...track,
       description: ml.pathway.description,
       mentors: ml.pathway.mentors,
       projects: ml.pathway.projects,
       community_url: ml.pathway.community_url ?? track.community_url,
       pathwayId: ml.pathway.id,
       pathwayName: ml.pathway.name,
       pathwayCode: ml.pathway.code
     };
   } else {
     track = {
       ...track,
       description: 'Your Machine Learning journey begins with pathway selection.',
       mentors: [],
       projects: [],
       community_url: null
     };
   }
 }

 if(!p.archived_at&&p.application_status!=='REJECTED'){
 let q=db.from('announcements').select('id,title,body,created_at,domain_id').eq('event_id',event.id).eq('published',true);
 q=track?q.or('domain_id.is.null,domain_id.eq.'+track.id):q.is('domain_id',null);
 const a=await q.order('created_at',{ascending:false}).limit(100);check(a);announcements=a.data??[];
 }
 if (ml?.pathway) {
   const pathwayAnnouncements = await db
     .from('pathway_announcements')
     .select('id,title,body,created_at')
     .eq('pathway_id',ml.pathway.id)
     .eq('published',true)
     .order('created_at',{ascending:false})
     .limit(100);

   check(pathwayAnnouncements);

   announcements = [
     ...announcements,
     ...(pathwayAnnouncements.data ?? [])
   ].sort((a,b) =>
     String((b as {created_at:string}).created_at)
       .localeCompare(String((a as {created_at:string}).created_at))
   ).slice(0,100);
 }

 const n=await db.from('participant_notifications').select('id,message,created_at,read_at').eq('participant_id',p.id).order('created_at',{ascending:false}).limit(100);check(n);notifications=n.data??[];
 res.json({registered:true,name:p.full_name,status:p.archived_at?'ARCHIVED':p.application_status,track,
 mlPathway:ml ? {
   state:ml.state,
   selectionOpen:ml.selectionOpen,
   deadline:ml.deadline,
   deadlineStage:ml.cycle?.reminder_email_sent_at?'FINAL':'INITIAL',

   pathways:ml.options,
   selectedPathway:ml.pathway
 } : null,
 communityUrl:active?event.community_url:null,announcements,notifications});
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

worldRouter.get('/evaluations',authenticate,async(req,res,next)=>{
 try{
 res.set('Cache-Control','private, no-store');
 const {event,participant:p}=await context(req);
 if(!event||!p||p.archived_at||p.application_status!=='APPROVED'||!p.current_domain_id){res.json({eligible:false,windows:[],serverTime:new Date().toISOString()});return;}
 const ml = await getMLScope(event.id,p);

 if (ml) {
   if (!ml.pathway || !ml.cycle) {
     res.json({
       eligible:false,
       pathwayRequired:true,
       pathwayState:ml.state,
       windows:[],
       serverTime:new Date().toISOString()
     });
     return;
   }

   const [windows,submissions] = await Promise.all([
     db.from('pathway_evaluation_windows')
       .select('id,stage,instructions,opens_at,closes_at')
       .eq('pathway_id',ml.pathway.id)
       .eq('published',true),

     db.from('pathway_evaluation_submissions')
       .select('id,window_id,github_url,submitted_at')
       .eq('pathway_id',ml.pathway.id)
       .eq('cycle_id',ml.cycle.id)
   ]);

   check(windows);
   check(submissions);

   const now = Date.now();

   res.json({
     eligible:true,
     name:p.full_name,
     studentId:req.auth!.user.email.split('@')[0],
     track:ml.pathway.name,
     pathwayId:ml.pathway.id,
     serverTime:new Date(now).toISOString(),
     windows:(windows.data ?? []).map(x => ({
       ...x,
       status:
         !x.opens_at || !x.closes_at ? 'UNSCHEDULED' :
         now < Date.parse(x.opens_at) ? 'UPCOMING' :
         now >= Date.parse(x.closes_at) ? 'CLOSED' : 'OPEN',
       submission:(submissions.data ?? [])
         .find(y => y.window_id === x.id) ?? null
     }))
   });

   return;
 }

 const [d,w,s]=await Promise.all([
 db.from('domains').select('id,name').eq('event_id',event.id).eq('id',p.current_domain_id).single(),
 db.from('evaluation_windows').select('id,stage,instructions,opens_at,closes_at').eq('domain_id',p.current_domain_id).eq('published',true),
 db.from('evaluation_submissions').select('id,window_id,github_url,submitted_at').eq('participant_id',p.id).eq('domain_id',p.current_domain_id)]);
 check(d);check(w);check(s);
 const now=Date.now();
 res.json({eligible:true,name:p.full_name,studentId:req.auth!.user.email.split('@')[0],track:d.data!.name,serverTime:new Date(now).toISOString(),windows:(w.data??[]).map(x=>({...x,status:!x.opens_at||!x.closes_at?'UNSCHEDULED':now<Date.parse(x.opens_at)?'UPCOMING':now>=Date.parse(x.closes_at)?'CLOSED':'OPEN',submission:(s.data??[]).find(y=>y.window_id===x.id)??null}))});
 }catch(e){next(e);}
});
worldRouter.post('/evaluations/submit',authenticate,async(req,res,next)=>{
 try{
 if(req.get('origin')!==new URL(env.appOrigin).origin||!req.is('application/json'))throw new AppError('Invalid origin.',403,'INVALID_ORIGIN');
 const v=z.object({windowId:z.string().uuid(),githubUrl:z.string().trim().max(500).regex(/^https:\/\/github[.]com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+\/?$/)}).strict().parse(req.body);
 const ml = await getParticipantMLScope(req.auth!.user.id);

 if (ml && (!ml.pathway || !ml.cycle)) {
   throw new AppError(
     'Select your Machine Learning pathway first.',
     403,
     'PATHWAY_REQUIRED'
   );
 }

 const procedure = ml ? 'submit_ml_evaluation' : 'submit_evaluation';

 const {data,error}=await db.rpc(procedure,{p_user:req.auth!.user.id,p_window:v.windowId,p_url:v.githubUrl});
 if(error){if(error.code==='23505')throw new AppError('Already submitted. Refresh to see your receipt.',409,'ALREADY_SUBMITTED');if(error.code==='55000')throw new AppError('This evaluation is not open.',409,'WINDOW_CLOSED');if(error.code==='42501')throw new AppError('You are not eligible for this evaluation.',403,'FORBIDDEN');if(error.code==='22023')throw new AppError('Enter a GitHub repository URL.',400,'INVALID_REPOSITORY');throw new AppError('Unable to save submission. Refresh before retrying.',503,'SUBMISSION_FAILED');}
 res.set('Cache-Control','private, no-store').status(201).json({submission:data});
 }catch(e){next(e);}
});
