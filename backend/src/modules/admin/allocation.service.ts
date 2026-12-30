// Pure, deterministic allocation policy. Input participants must be in database FCFS order
// (created_at ascending, then UUID ascending). No writes are performed here.
export const regularTracks = ['ai-ml','backend','system-design'] as const;
export type RegularTrack = typeof regularTracks[number];
export type Track = RegularTrack | 'python';
export type Limits = Record<RegularTrack,number>;
export interface AllocationParticipant {
  id:string; full_name:string; academic_year:string|null; application_status:string;
  archived_at:string|null; current_domain_id:string|null; revision:number; created_at:string;
  domain_preferences:{preference_rank:number;domain_id:string}[];
}
export interface AllocationDomain {id:string;slug:string;name:string;capacity:number|null}
export interface AllocationSnapshot {
  event:{id:string;name:string;registration_open:boolean};
  domains:AllocationDomain[]; participants:AllocationParticipant[];
}
export interface Proposal {id:string;revision:number;name:string;academicYear:string|null;domainId:string|null;track:string|null;rank:number|null;reason:string}
type Prepared={candidates:{p:AllocationParticipant;prefs:Map<number,Track>}[]; used:Record<Track,number>; domains:Map<Track,AllocationDomain>};
const validTracks:Track[]=['python',...regularTracks];
function prepare(s:AllocationSnapshot):Prepared{
  const domains=new Map<Track,AllocationDomain>();
  for(const t of validTracks){
    const d=s.domains.find(x=>x.slug===t);
    if(!d)throw Error('The four required tracks are not configured.');
    domains.set(t,d);
  }
  if(s.domains.length!==4)throw Error('Unexpected track configuration.');
  const byId=new Map([...domains].map(([t,d])=>[d.id,t]));
  const used:Record<Track,number>={python:0,'ai-ml':0,backend:0,'system-design':0};
  const candidates:Prepared['candidates']=[];
  for(const p of s.participants){
    if(p.archived_at)continue;
    if(p.current_domain_id){
      if(p.application_status!=='APPROVED'||!byId.has(p.current_domain_id))throw Error('An existing assignment needs manual review.');
      used[byId.get(p.current_domain_id)!]++;continue;
    }
    if(p.application_status==='REJECTED')continue;
    const prefs=new Map<number,Track>();
    for(const pref of p.domain_preferences){
      const t=byId.get(pref.domain_id);
      if(t&&pref.preference_rank>=1&&pref.preference_rank<=4)prefs.set(pref.preference_rank,t);
    }
    candidates.push({p,prefs});
  }
  return {candidates,used,domains};
}
function run(prepared:Prepared,limits:Limits){
  for(const t of regularTracks)if(!Number.isInteger(limits[t])||limits[t]<prepared.used[t])throw Error('Seat limit cannot be smaller than existing allocations.');
  const rem={...limits};for(const t of regularTracks)rem[t]-=prepared.used[t];
  const decisions=new Map<string,{track:Track;rank:number;reason:string}>();
  const counts={...prepared.used};
  const ranks=[0,0,0,0];let fallback=0;
  const assign=(p:AllocationParticipant,track:Track,rank:number,reason:string)=>{
    decisions.set(p.id,{track,rank,reason});counts[track]++;ranks[rank-1]++;
    if(track!=='python')rem[track]--;
    if(reason==='Python fallback')fallback++;
  };
  for(const {p,prefs} of prepared.candidates)
    if(p.academic_year==='FIRST'&&prefs.get(1)==='python')assign(p,'python',1,'Python first choice');
  for(let rank=1;rank<=4;rank++){
    for(const {p,prefs} of prepared.candidates){
      if(decisions.has(p.id))continue;
      const t=prefs.get(rank);
      if(t&&t!=='python'&&rem[t]>0)assign(p,t,rank,'Preference '+rank);
    }
  }
  for(const {p,prefs} of prepared.candidates){
    if(decisions.has(p.id)||p.academic_year!=='FIRST')continue;
    for(let rank=2;rank<=4;rank++)if(prefs.get(rank)==='python'){assign(p,'python',rank,'Python fallback');break;}
  }
  const wait=prepared.candidates.length-decisions.size;
  const gap=Math.max(...regularTracks.map(t=>counts[t]))-Math.min(...regularTracks.map(t=>counts[t]));
  return {decisions,counts,ranks,wait,gap,fallback};
}
function compare(a:number[],b:number[]){for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i];return 0;}
export function planAllocation(snapshot:AllocationSnapshot,requested?:Limits){
  const prepared=prepare(snapshot);
  let limits=requested;
  let tested=0;
  if(!limits){
    // Exact search range and tie-break priorities used by the approved simulation.
    const values=(t:RegularTrack)=>Array.from({length:21},(_,i)=>i+55).filter(x=>x>=prepared.used[t]).concat(prepared.used[t]>75?[prepared.used[t]]:[]);
    let best:number[]|undefined;
    for(const ml of values('ai-ml'))for(const be of values('backend'))for(const sd of values('system-design')){
      const cap:Limits={'ai-ml':ml,backend:be,'system-design':sd};
      const s=run(prepared,cap);tested++;
      const score=[s.wait,s.fallback,s.gap,-s.ranks[0],-(s.ranks[0]+s.ranks[1]),regularTracks.reduce((n,t)=>n+Math.abs(cap[t]-s.counts[t]),0),regularTracks.reduce((n,t)=>n+Math.abs(cap[t]-70),0)];
      if(!best||compare(score,best)<0){best=score;limits=cap;}
    }
  }
  if(!limits)throw Error('No valid seat limits.');
  const result=run(prepared,limits);
  const proposals:Proposal[]=prepared.candidates.map(({p})=>{
    const v=result.decisions.get(p.id);
    return {id:p.id,revision:p.revision,name:p.full_name,academicYear:p.academic_year,domainId:v?prepared.domains.get(v.track)!.id:null,track:v?.track??null,rank:v?.rank??null,reason:v?.reason??'Waitlist: no eligible ranked track has a seat'};
  });
  const capacities=validTracks.map(t=>({id:prepared.domains.get(t)!.id,capacity:t==='python'?null:limits![t]}));
  const changes=proposals.filter(p=>p.domainId!==null).map(p=>({id:p.id,revision:p.revision,status:'APPROVED',domainId:p.domainId}));
  return {limits,capacities,changes,proposals,counts:result.counts,ranks:result.ranks,wait:result.wait,gap:result.gap,fallback:result.fallback,alreadyAllocated:Object.values(prepared.used).reduce((a,b)=>a+b,0),tested};
}
