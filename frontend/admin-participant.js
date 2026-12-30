(() => {
'use strict';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const dialog=el('dialog',null,'participant-drawer');document.body.append(dialog);
const fmt=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
let generation=0;
async function request(url,body){const r=await fetch(url,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
function field(parent,label,control){const l=el('label',label);l.append(control);parent.append(l);return control;}
function select(options,value){const s=el('select');for(const [v,l] of options)s.append(new Option(l,v));s.value=value??'';return s;}
function historyList(parent,title,items,render){parent.append(el('h3',title));if(!items.length)parent.append(el('p','No records yet.','muted'));for(const item of items){const row=el('div',null,'history-row');render(row,item);parent.append(row);}}
window.openParticipantEditor=async(p,domains,refresh)=>{
const token=++generation,base='/api/admin/participants/'+p.id;dialog.replaceChildren();
const header=el('header');const title=el('div');title.append(el('p','PARTICIPANT MANAGEMENT','eyebrow'),el('h2',p.full_name),el('p',p.profiles?.email||'','muted'));const close=el('button','Close ×');close.onclick=()=>dialog.close();header.append(title,close);dialog.append(header);
const form=el('form');const name=field(form,'Registered name',el('input'));name.value=p.full_name;name.required=true;name.maxLength=120;
const year=field(form,'Academic year',select([['','Select year'],['FIRST','First Year'],['SECOND','Second Year'],['THIRD','Third Year'],['FINAL','Final Year'],['MASTERS','Masters']],p.academic_year));year.required=true;const idMatch=(p.profiles?.email||'').trim().match(/^([0-9]{4})([0-9])[0-9]{4}@dau[.]ac[.]in$/i);const detectedYear=idMatch?.[2]==='1'?'MASTERS':idMatch&&['0','3'].includes(idMatch[2])?({'2026':'FIRST','2025':'SECOND','2024':'THIRD','2023':'FINAL'})[idMatch[1]]||'':'';if(detectedYear){year.value=detectedYear;year.disabled=true;year.title='Verified from DAU student ID';}
const status=field(form,'Application status',select(['PENDING','APPROVED','REJECTED'].map(x=>[x,x]),p.application_status));
const choices=[['','Unassigned'],...domains.map(d=>[d.id,d.name])];const domain=field(form,'Assigned track',select(choices,p.current_domain_id));
const archived=el('input');archived.type='checkbox';archived.checked=!!p.archived_at;field(form,'Archive registration (preserve history)',archived);
const prefBox=el('div');prefBox.append(el('h3','Ranked preferences'));form.append(prefBox);const selected=[...(p.domain_preferences||[])].sort((a,b)=>a.preference_rank-b.preference_rank);
const prefs=Array.from({length:4},(_,i)=>field(prefBox,'Preference '+(i+1),select([['','None'],...domains.map(d=>[d.id,d.name])],selected[i]?.domain_id)));
const notice=el('p','','muted');notice.setAttribute('role','status');form.append(notice);
function sync(){domain.disabled=archived.checked||status.value!=='APPROVED';if(domain.disabled)domain.value='';const d=domains.find(x=>x.id===domain.value);notice.textContent=d?.slug==='python'&&year.value!=='FIRST'?'Eligibility override: Python assigned to a non-first-year participant.':'';}
status.onchange=archived.onchange=year.onchange=domain.onchange=sync;sync();
const save=el('button','Save participant changes','save-participant');save.type='submit';form.append(save);dialog.append(form);
const history=el('section');history.append(el('p','Loading participant history…','muted'));dialog.append(history);
const notes=el('form');notes.append(el('h3','Add private MSTC note'));const body=el('textarea');body.required=true;body.maxLength=4000;body.rows=4;body.placeholder='Internal note — never visible to participant';notes.append(body);const add=el('button','Add note');add.type='submit';notes.append(add);dialog.append(notes);
const msg=el('p','','muted');msg.setAttribute('role','status');dialog.append(msg);
async function loadHistory(){const d=await request(base);if(token!==generation||!dialog.open)return;history.replaceChildren();historyList(history,'Private notes',d.notes||[],(row,n)=>{row.append(el('strong',n.profiles?.email||'Admin'),el('small',fmt.format(new Date(n.created_at))),el('p',n.body));});historyList(history,'Evaluation submissions',d.evaluations||[],(row,n)=>{row.append(el('strong',(n.evaluation_windows?.stage||'Evaluation')+' · '+(domains.find(x=>x.id===n.domain_id)?.name||'Track')),el('small',fmt.format(new Date(n.submitted_at))),el('p',n.github_url));});historyList(history,'Administrative activity',d.audit||[],(row,n)=>{row.append(el('strong',n.profiles?.email||'Admin'),el('small',fmt.format(new Date(n.created_at))));const before=n.before_state||{},after=n.after_state||{};const changes=['full_name','academic_year','application_status','current_domain_id','archived_at','preferences'].filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k]));row.append(el('p',changes.length?'Changed: '+changes.join(', '):'Saved participant details'));});}
form.onsubmit=async e=>{e.preventDefault();const chosen=prefs.map(s=>s.value).filter(Boolean);if(chosen.length<3||new Set(chosen).size!==chosen.length){notice.textContent='Choose three or four distinct ranked preferences.';return;}if(domains.find(x=>x.id===domain.value)?.slug==='python'&&year.value!=='FIRST'&&!confirm('Override Python eligibility for this participant?'))return;if(!confirm('Save changes to '+p.full_name+'?'))return;save.disabled=true;try{await request(base,{revision:p.revision,name:name.value,academicYear:year.value,status:status.value,domainId:domain.value||null,preferences:chosen,archived:archived.checked});dialog.close();await refresh();}catch(err){notice.textContent=err.message;save.disabled=false;}};
notes.onsubmit=async e=>{e.preventDefault();add.disabled=true;try{await request(base+'/notes',{body:body.value});body.value='';await loadHistory();msg.textContent='Private note saved.';}catch(err){msg.textContent=err.message;}finally{add.disabled=false;}};
dialog.showModal();try{await loadHistory();}catch(err){history.replaceChildren(el('p',err.message,'muted'));}
};
dialog.addEventListener('close',()=>generation++);
})();