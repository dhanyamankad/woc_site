import {describe,it,expect} from 'vitest';
import {planAllocation,AllocationSnapshot,AllocationParticipant} from '../../src/modules/admin/allocation.service';
const domains=['python','ai-ml','backend','system-design'].map(slug=>({id:slug,slug,name:slug,capacity:null}));
function p(id:string,year:string,prefs:string[],extra:Partial<AllocationParticipant>={}):AllocationParticipant{
 return {id,full_name:id,academic_year:year,application_status:'PENDING',archived_at:null,current_domain_id:null,revision:0,created_at:'2026-12-30T00:00:00Z',domain_preferences:prefs.map((domain_id,i)=>({domain_id,preference_rank:i+1})),...extra};
}
function snapshot(participants:AllocationParticipant[]):AllocationSnapshot{return {event:{id:'event',name:'WoC',registration_open:false},domains,participants};}
describe('preference round allocation',()=>{
 it('gives first preferences priority over earlier backup choices, then FCFS',()=>{
   const s=snapshot([p('a','SECOND',['ai-ml','backend','system-design']),p('b','SECOND',['ai-ml','backend','system-design']),p('c','FIRST',['backend','system-design','ai-ml','python'])]);
   const r=planAllocation(s,{'ai-ml':1,backend:1,'system-design':1});
   expect(r.proposals.map(x=>x.track)).toEqual(['ai-ml','system-design','backend']);
   expect(r.ranks).toEqual([2,0,1,0]);
 });
 it('reserves first choice Python, skips legacy ineligible Python, and defers Python fallback',()=>{
   const s=snapshot([p('a','FIRST',['python','ai-ml','backend','system-design']),p('b','MASTERS',['python','ai-ml','backend','system-design']),p('c','FIRST',['ai-ml','python','backend','system-design']),p('d','FIRST',['ai-ml','python','backend','system-design'])]);
   const r=planAllocation(s,{'ai-ml':0,backend:1,'system-design':1});
   expect(r.proposals.map(x=>[x.track,x.rank,x.reason])).toEqual([['python',1,'Python first choice'],['backend',3,'Preference 3'],['system-design',4,'Preference 4'],['python',2,'Python fallback']]);
 });
 it('protects existing assignments, excludes rejected/archived students, and leaves waitlist pending',()=>{
   const s=snapshot([p('existing','FIRST',['ai-ml'],{application_status:'APPROVED',current_domain_id:'ai-ml'}),p('rejected','SECOND',['backend'],{application_status:'REJECTED'}),p('archived','FIRST',['python'],{archived_at:'2026-12-30'}),p('wait','SECOND',['ai-ml'])]);
   const r=planAllocation(s,{'ai-ml':1,backend:0,'system-design':0});
   expect(r.proposals).toHaveLength(1);expect(r.wait).toBe(1);expect(r.changes).toHaveLength(0);expect(r.alreadyAllocated).toBe(1);
   expect(()=>planAllocation(s,{'ai-ml':0,backend:0,'system-design':0})).toThrow();
 });
});
