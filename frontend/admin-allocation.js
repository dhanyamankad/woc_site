(() => {
'use strict';
const $=id=>document.getElementById(id),root=$('allocationWorkspace');
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
let data=null,selected=new Set(),preview=[],algorithmPlan=null,busy=false,generation=0;
const status=$('allocationStatus'),table=$('allocationRows'),plan=$('allocationPreview'),apply=$('applyAllocation');
async function request(path,body){const r=await fetch('/api/admin/'+path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
function invalidate(){preview=[];algorithmPlan=null;plan.replaceChildren();apply.disabled=true;}
function eligible(){return (data?.participants||[]).filter(p=>!p.archived_at&&!p.current_domain_id);}
function used(id){return data.participants.filter(p=>!p.archived_at&&p.application_status==='APPROVED'&&p.current_domain_id===id).length;}
function domainName(id){return data.domains.find(d=>d.id===id)?.name||'Unassigned';}
function render(){
 invalidate();const cap=$('capacityFields');cap.replaceChildren();
 for(const d of data.domains){const l=el('label',d.name+' · '+used(d.id)+' allocated');const input=el('input');input.type='number';input.min=String(used(d.id));input.max='100000';input.step='1';input.placeholder=d.slug==='python'?'Flexible':'Seat limit';input.value=d.slug==='python'?'':d.capacity??Math.max(70,used(d.id));input.dataset.id=d.id;input.dataset.slug=d.slug;input.disabled=d.slug==='python';input.oninput=invalidate;l.append(input);cap.append(l);}
 renderRows();
}
function renderRows(){table.replaceChildren();const q=$('allocationSearch').value.toLowerCase().trim();const candidates=eligible().filter(p=>(p.full_name+' '+(p.profiles?.email||'')).toLowerCase().includes(q));for(const p of candidates){const tr=el('tr'),td=el('td'),check=el('input');check.type='checkbox';check.checked=selected.has(p.id);check.setAttribute('aria-label','Select '+p.full_name);check.onchange=()=>{if(check.checked)selected.add(p.id);else selected.delete(p.id);if($('allocationAction').value!=='suggest')invalidate();count();};td.append(check);tr.append(td,el('td',p.full_name),el('td',p.academic_year||'Unconfirmed'),el('td',p.application_status),el('td',[...(p.domain_preferences||[])].sort((a,b)=>a.preference_rank-b.preference_rank).map(x=>domainName(x.domain_id)).join(' → ')));table.append(tr);}count();}
function count(){$('allocationCount').textContent=eligible().filter(p=>p.application_status!=='REJECTED').length+' eligible unallocated participants · '+selected.size+' selected for manual actions';}
async function load(){const g=++generation;invalidate();status.textContent='Loading allocation data…';try{const next=await request('participants');if(g!==generation)return;data=next;selected.clear();render();status.textContent=data.event?(data.event.registration_open?'Registration is open. You can preview, but must close registration before applying an allocation.':'Registration closed. Ready to preview all eligible students.'):'No active event.';}catch(e){if(g===generation)status.textContent=e.message;}}
function tablePreview(headers,rows){const t=el('table'),h=el('thead'),hr=el('tr');for(const label of headers)hr.append(el('th',label));h.append(hr);const b=el('tbody');for(const row of rows){const tr=el('tr');for(const value of row)tr.append(el('td',value));b.append(tr);}t.append(h,b);const wrap=el('div');wrap.className='table-scroll';wrap.append(t);plan.append(wrap);}
async function previewAlgorithm(custom=false){
 if(busy||!data?.event)return;
 invalidate();busy=true;const g=generation;status.textContent=custom?'Simulating entered seat limits…':'Testing balanced seat limits…';
 try{
  const body={eventId:data.event.id};
  if(custom){
    const inputs=[...$('capacityFields').querySelectorAll('input')].filter(i=>i.dataset.slug!=='python');
    if(inputs.some(i=>i.value===''||!i.checkValidity()))throw Error('Enter valid seat limits for all three non-Python tracks.');
    body.limits=Object.fromEntries(inputs.map(i=>[i.dataset.slug,Number(i.value)]));
  }
  const result=await request('allocation/plan',body);if(g!==generation)return;
  algorithmPlan=result;
  for(const i of $('capacityFields').querySelectorAll('input'))if(i.dataset.slug!=='python')i.value=result.limits[i.dataset.slug];
  const total=result.proposals.length,assigned=result.changes.length;
  plan.append(el('h3',custom?'Custom capacity preview':'Recommended balanced allocation'));
  const summary=el('p',assigned+' of '+total+' new participants allocated · '+result.wait+' waiting · '+result.alreadyAllocated+' existing allocations preserved.');summary.className='muted';plan.append(summary);
  const counts=el('div');counts.className='capacity-grid';
  for(const d of data.domains){const card=el('div');card.append(el('strong',d.name),el('p',String(result.counts[d.slug]??0)+' allocated'+(d.slug==='python'?' · flexible':' / '+result.limits[d.slug]+' seats')));counts.append(card);}
  plan.append(counts);
  const stats=el('p',result.ranks.map((n,i)=>'Preference '+(i+1)+': '+n).join(' · ')+' · Python fallbacks: '+result.fallback+' · non-Python size gap: '+result.gap+(result.tested?' · '+result.tested+' capacity combinations tested':''));stats.className='muted';plan.append(stats);
  tablePreview(['Participant','Academic year','Proposed track','Reason'],result.proposals.map(p=>[p.name,p.academicYear||'Unconfirmed',p.domainId?domainName(p.domainId):'Waitlist',p.reason]));
  apply.disabled=!result.canApply;apply.textContent='Apply confirmed allocation';
  status.textContent=result.event.registration_open?'Preview only. Close registration, refresh, and generate a new preview.':!assigned?'No new allocations to apply.':assigned>500?'More than 500 changes: review before applying.':'Preview only. Confirm the capacities and proposed allocations before applying.';
 }catch(e){if(g===generation){invalidate();status.textContent=e.message;}}finally{busy=false;}
}
function manualPreview(){
 invalidate();if(!data?.event)return;const action=$('allocationAction').value;const candidates=eligible().filter(p=>selected.has(p.id));if(!candidates.length){status.textContent='Select at least one participant.';return;}if(candidates.length>500){status.textContent='Select at most 500 participants per batch.';return;}
 const nextStatus=action==='reject'?'REJECTED':'APPROVED';
 preview=candidates.map(p=>({id:p.id,revision:p.revision,status:nextStatus,domainId:null}));
 plan.append(el('h3','Review '+preview.length+' proposed updates'));tablePreview(['Participant','Proposed action'],candidates.map(p=>[p.full_name,action==='reject'?'Reject application':'Approve without allocation']));
 apply.disabled=false;apply.textContent='Apply confirmed batch';status.textContent='Preview only — nothing saved.';
}
$('allocationSearch').oninput=renderRows;
$('allocationAction').onchange=()=>{invalidate();$('previewAllocation').textContent=$('allocationAction').value==='suggest'?'Recommend balanced allocation':'Preview selected changes';};
$('selectAllocation').onclick=()=>{const q=$('allocationSearch').value.toLowerCase().trim();for(const p of eligible().filter(p=>(p.full_name+' '+(p.profiles?.email||'')).toLowerCase().includes(q)))selected.add(p.id);if($('allocationAction').value!=='suggest')invalidate();renderRows();};
$('clearAllocation').onclick=()=>{selected.clear();if($('allocationAction').value!=='suggest')invalidate();renderRows();};
$('previewAllocation').onclick=()=>{if(busy)return;if($('allocationAction').value==='suggest')void previewAlgorithm();else manualPreview();};
$('refreshAllocation').onclick=()=>{if(!busy)void load();};
$('capacityForm').onsubmit=e=>{e.preventDefault();$('allocationAction').value='suggest';$('previewAllocation').textContent='Recommend balanced allocation';void previewAlgorithm(true);};
apply.onclick=async()=>{
 if(busy||!data?.event)return;
 const current=algorithmPlan;
 if(current){
   if(!current.canApply||!confirm('Apply '+current.changes.length+' allocations and the shown seat limits? '+current.wait+' will remain on the waiting list. Existing assignments will not change.'))return;
 }else if(!preview.length||!confirm('Apply '+preview.length+' participant updates?'))return;
 busy=true;apply.disabled=true;
 try{
   const d=current?await request('allocation/commit-plan',{eventId:data.event.id,limits:current.limits,token:current.token}):await request('allocation/apply',{eventId:data.event.id,changes:preview});
   await load();$('directoryRefresh').click();status.textContent=d.updated+' participants updated successfully.'+(current?' '+d.waitlist+' waiting. Review Allotments & Emails separately.':'');
 }catch(e){status.textContent=e.message;invalidate();}finally{busy=false;}
};
function route(){const visible=location.hash==='#allocation'&&!$('hq').hidden;root.hidden=!visible;if(visible){$('placeholder').hidden=true;void load();}}
window.addEventListener('hashchange',()=>queueMicrotask(route));const obs=new MutationObserver(()=>{if(!$('hq').hidden){obs.disconnect();route();}});if($('hq').hidden)obs.observe($('hq'),{attributes:true,attributeFilter:['hidden']});else route();
})();
