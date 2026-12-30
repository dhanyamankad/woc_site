import { Router } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { env } from '../../config/env';
import { supabaseAdmin } from '../../config/supabase';
import { AppError } from '../../utils/AppError';
import { planAllocation, AllocationSnapshot, AllocationParticipant, AllocationDomain } from './allocation.service';

export const allocationRouter=Router();
const limit=z.number().int().min(0).max(100000);
const limits=z.object({'ai-ml':limit,backend:limit,'system-design':limit}).strict();
const previewSchema=z.object({eventId:z.string().uuid(),limits:limits.optional()}).strict();
const applySchema=z.object({eventId:z.string().uuid(),limits,token:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
const idSort=(a:{id:string},b:{id:string})=>a.id<b.id?-1:a.id>b.id?1:0;
async function snapshot(eventId:string):Promise<AllocationSnapshot>{
  const event=await supabaseAdmin.from('events').select('id,name,registration_open').eq('id',eventId).eq('active',true).maybeSingle();
  if(event.error)throw new AppError('Unable to read active event.',503,'ALLOCATION_UNAVAILABLE');
  if(!event.data)throw new AppError('Active event changed. Refresh.',409,'EVENT_CHANGED');
  const domains=await supabaseAdmin.from('domains').select('id,slug,name,capacity').eq('event_id',eventId).order('id');
  if(domains.error)throw new AppError('Unable to read track capacities.',503,'ALLOCATION_UNAVAILABLE');
  const participants:AllocationParticipant[]=[];
  for(let offset=0;;offset+=500){
    const {data,error}=await supabaseAdmin.from('participants')
      .select('id,full_name,academic_year,application_status,current_domain_id,created_at,archived_at,revision,domain_preferences(preference_rank,domain_id)')
      .eq('event_id',eventId).order('created_at',{ascending:true}).order('id',{ascending:true}).range(offset,offset+499);
    if(error)throw new AppError('Unable to read participants.',503,'ALLOCATION_UNAVAILABLE');
    participants.push(...(data??[]) as AllocationParticipant[]);
    if(!data||data.length<500)break;
  }
  if(new Set(participants.map(p=>p.id)).size!==participants.length)throw new AppError('Registration data changed during loading. Refresh.',409,'STALE_BATCH');
  return {event:event.data,domains:(domains.data??[]) as AllocationDomain[],participants};
}
function guard(s:AllocationSnapshot){
  return { participants:[...s.participants].sort(idSort).map(p=>({
    id:p.id,revision:p.revision,academicYear:p.academic_year,status:p.application_status,domainId:p.current_domain_id,archived:!!p.archived_at,
    preferences:[...p.domain_preferences].sort((a,b)=>a.preference_rank-b.preference_rank).map(p=>[p.preference_rank,p.domain_id])
  })),domains:[...s.domains].sort(idSort).map(d=>({id:d.id,slug:d.slug,capacity:d.capacity}))};
}
function tokenFor(s:AllocationSnapshot,p:ReturnType<typeof planAllocation>){
  return createHash('sha256').update(JSON.stringify({event:s.event.id,open:s.event.registration_open,guard:guard(s),order:s.participants.map(p=>p.id),limits:p.limits,changes:p.changes})).digest('hex');
}
function checkOrigin(req:{get(name:string):string|undefined;is(type:string):string|false|null}){
  if(req.get('origin')!==new URL(env.appOrigin).origin||!req.is('application/json'))throw new AppError('Invalid request origin or content type.',403,'INVALID_ORIGIN');
}
allocationRouter.post('/allocation/plan',async(req,res,next)=>{
  try{
    checkOrigin(req);
    const v=previewSchema.parse(req.body);const s=await snapshot(v.eventId);
    let p:ReturnType<typeof planAllocation>;
    try{p=planAllocation(s,v.limits);}catch(e){throw new AppError(e instanceof Error?e.message:'Invalid allocation configuration.',400,'ALLOCATION_INVALID');}
    res.set('Cache-Control','no-store').json({...p,token:tokenFor(s,p),event:s.event,canApply:!s.event.registration_open&&p.changes.length>0&&p.changes.length<=500});
  }catch(e){next(e);}
});
allocationRouter.post('/allocation/commit-plan',async(req,res,next)=>{
  try{
    checkOrigin(req);
    const v=applySchema.parse(req.body);const s=await snapshot(v.eventId);
    if(s.event.registration_open)throw new AppError('Close registrations before applying allocations.',409,'REGISTRATION_OPEN');
    const p=planAllocation(s,v.limits);
    if(tokenFor(s,p)!==v.token)throw new AppError('Registration, capacity or participant data changed. Refresh and preview again.',409,'STALE_BATCH');
    if(!p.changes.length||p.changes.length>500)throw new AppError('Batch must contain 1 to 500 allocations.',400,'INVALID_BATCH');
    const g=guard(s);
    const {data,error}=await supabaseAdmin.rpc('admin_apply_allocation_plan',{p_admin:req.auth!.user.id,p_event:s.event.id,p_expected_participants:g.participants,p_expected_domains:g.domains,p_capacities:p.capacities,p_changes:p.changes});
    if(error){
      if(error.code==='40001')throw new AppError('Registration, capacity or participant data changed. Nothing was saved; preview again.',409,'STALE_BATCH');
      if(error.code==='22023')throw new AppError('Invalid allocation plan. Nothing was saved.',400,'INVALID_BATCH');
      if(error.code==='PGRST202'||error.code==='42883')throw new AppError('Apply the allocation database migration before committing.',503,'ALLOCATION_MIGRATION_REQUIRED');
      throw new AppError('Unable to apply allocation plan. Refresh to confirm before retrying.',500,'BATCH_FAILED');
    }
    res.set('Cache-Control','no-store').json({updated:data,waitlist:p.wait,counts:p.counts});
  }catch(e){next(e);}
});
