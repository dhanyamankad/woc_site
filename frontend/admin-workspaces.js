(() => {
'use strict';
const $=id=>document.getElementById(id), root=$('remainingWorkspace');
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
let serial=0, data, key;
const tracks=['python','ai-ml','backend','system-design'];
const fmt=v=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—';
async function api(path,body){const r=await fetch('/api/admin/workspace'+path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
function section(title,desc){const n=el('section',null,'workspace-section');n.append(el('h3',title));if(desc)n.append(el('p',desc,'muted'));root.append(n);return n;}
function field(parent,label,value='',type='text',options){const l=el('label',label);let n;if(options){n=el('select');for(const [v,t] of options)n.append(new Option(t,v));n.value=value??'';}else if(type==='textarea'){n=el('textarea');n.value=value??'';n.rows=3;}else{n=el('input');n.type=type;if(type==='checkbox')n.checked=!!value;else n.value=value??'';}l.append(n);parent.append(l);return n;}
function form(parent,button,save){const f=el('form',null,'workspace-form');parent.append(f);const submit=el('button',button,'workspace-save');submit.type='submit';const msg=el('p','','muted');msg.setAttribute('role','status');f.append(submit,msg);f.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await save();msg.textContent='Saved successfully.';await route();}catch(err){msg.textContent=err.message;}finally{submit.disabled=false;}};return f;}
function fields(f,build){const body=el('div',null,'workspace-fields');f.prepend(body);build(body);return body;}
function button(parent,label,fn){const b=el('button',label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){alert(e.message);}finally{b.disabled=false;}};parent.append(b);return b;}
function dateInput(v){if(!v)return '';return new Date(new Date(v).getTime()+19800000).toISOString().slice(0,16);}
function dateValue(v){return v?new Date(v+':00+05:30').toISOString():null;}
function table(parent,headers,rows){const wrap=el('div',null,'table-scroll'),t=el('table'),head=el('thead'),h=el('tr');headers.forEach(x=>h.append(el('th',x)));head.append(h);const body=el('tbody');rows.forEach(row=>{const tr=el('tr');row.forEach(x=>{const td=el('td');if(x instanceof Node)td.append(x);else td.textContent=x??'—';tr.append(td);});body.append(tr);});t.append(head,body);wrap.append(t);parent.append(wrap);if(!rows.length)parent.append(el('p','No records yet.','muted'));}
function collection(parent,title,items,spec){const group=el('div',null,'workspace-collection');group.append(el('h4',title));parent.append(group);const list=el('div');group.append(list);const entries=[];function add(item={}){const row=el('div',null,'workspace-form');const controls={};for(const [key,label,type] of spec){controls[key]=field(row,label,item[key]??'',type);if(key==='name'||key==='title')controls[key].required=true;}const record={row,controls};entries.push(record);button(row,'Remove',()=>{entries.splice(entries.indexOf(record),1);row.remove();});list.append(row);}items.forEach(add);button(group,'Add '+(title==='Mentors'?'mentor':'project'),()=>add());return()=>entries.map(({controls})=>Object.fromEntries(spec.map(([key,,type])=>[key,type==='url'?controls[key].value||null:controls[key].value])));}
async function pathApi(path,body){
 const r=await fetch('/api/admin/pathways'+path,body===undefined
   ? {cache:'no-store'}
   : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const d=await r.json();
 if(!r.ok)throw Error(d.error||'Request failed');
 return d;
}

function saveTrack(d,path,body){
 if(!d.isPathway)return api(path,body);

 const {id,domain_id,...fields}=body;

 if(path==='/track'){
   return pathApi('/settings',{pathwayId:d.id,...fields});
 }

 return pathApi(path,{pathway_id:d.id,...fields});
}

function trackPage(d){
 const s=section('Track identity & community','Published information is stored independently for this track.');let desc,community,mentors,projects;
 const f=form(s,'Save track information',()=>saveTrack(d,'/track',{id:d.id,description:desc.value,community_url:community.value||null,mentors:mentors(),projects:projects()}));
 fields(f,b=>{desc=field(b,'Description',d.description,'textarea');community=field(b,'Community URL',d.community_url,'url');mentors=collection(b,'Mentors',d.mentors||[],[['name','Name','text'],['contact','Contact','text'],['photo','Photo URL','url']]);projects=collection(b,'Project showcases',d.projects||[],[['title','Title','text'],['description','Description','textarea'],['url','Project URL','url']]);});
 const c=section('Weekly checkpoints','Publish one resource link for each week.');
 for(const cp of [...(d.checkpoints||[])].sort((a,b)=>a.week-b.week))checkpoint(c,d,cp);
 checkpoint(c,d,{week:Math.max(0,...(d.checkpoints||[]).map(x=>x.week))+1});
 const ev=section('Evaluation windows','Separate mid and final evaluation settings. Times are IST.');
 for(const stage of ['MID','FINAL'])evaluation(ev,d,stage);
}
function checkpoint(parent,d,c){
 const box=el('details',null,'workspace-item');box.open=!c.id;
 box.append(el('summary','Week '+c.week+(c.id?(c.published?' · Published':' · Draft'):' · Add weekly link')));parent.append(box);
 let url,pub;
 const f=form(box,'Save Week '+c.week,()=>saveTrack(d,'/checkpoint',{domain_id:d.id,week:c.week,resource_url:url.value.trim()||null,published:pub.checked}));
 fields(f,b=>{url=field(b,'Weekly resource URL',c.resource_url||'','url');url.placeholder='https://…';url.maxLength=4000;pub=field(b,'Published',c.published,'checkbox');function sync(){url.required=pub.checked;}pub.onchange=sync;sync();});
}
function evaluation(parent,d,stage){const v=(d.evaluation_windows||[]).find(x=>x.stage===stage)||{};const box=el('details',null,'workspace-item');box.append(el('summary',d.name+' · '+stage+(v.published?' · Published':' · Draft')));parent.append(box);let ins,opens,closes,pub;const f=form(box,'Save evaluation window',()=>saveTrack(d,'/evaluation',{domain_id:d.id,stage,instructions:ins.value,opens_at:dateValue(opens.value),closes_at:dateValue(closes.value),published:pub.checked}));fields(f,b=>{ins=field(b,'Instructions',v.instructions,'textarea');opens=field(b,'Opens (IST)',dateInput(v.opens_at),'datetime-local');closes=field(b,'Closes (IST)',dateInput(v.closes_at),'datetime-local');pub=field(b,'Published',v.published,'checkbox');});}
function announcements(){const s=section('Announcements','Save as draft or publish to a specific track or the entire event.');for(const a of [...data.announcements,{}]){let title,body,domain,pub;const box=el('details',null,'workspace-item');box.open=!a.id;box.append(el('summary',a.title||'New announcement'));s.append(box);const f=form(box,'Save announcement',()=>api('/announcement',{...(a.id?{id:a.id}:{}),title:title.value,body:body.value,domain_id:domain.value||null,published:pub.checked}));fields(f,b=>{title=field(b,'Title',a.title);title.required=true;body=field(b,'Message',a.body,'textarea');domain=field(b,'Audience',a.domain_id||'','text',[['','All participants'],...data.domains.map(d=>[d.id,d.name])]);pub=field(b,'Published',a.published,'checkbox');});}}
async function evaluations(token){
 const s=section('Evaluation schedule');for(const d of data.domains.filter(d=>d.slug!=='ai-ml'))
 for(const stage of ['MID','FINAL'])evaluation(s,d,stage);
 const mlLink=el('a','Manage ML pathway evaluations →');
 mlLink.href='#ai-ml';
 s.append(mlLink);
 const d=await api('/submissions');if(token!==serial)return;
 const list=section('Submission review','Filter or export the matching receipts. Private remarks remain restricted to administrators and are excluded from exports.');
 const controls=el('div',null,'workspace-fields');list.append(controls);
 const filter=field(controls,'Track','','text',[['','All tracks'],...data.domains.map(x=>[x.id,x.name])]);
 const stage=field(controls,'Stage','','text',[['','All stages'],['MID','Mid'],['FINAL','Final']]);
 const search=field(controls,'Search participant / email / repository','','search');
 const count=el('p','','muted');list.append(count);
 const toolbar=el('div',null,'data-toolbar');list.append(toolbar);
 let filtered=[];let page=0;const size=25;
 function exportRows(type){window.wocExport[type]('woc-evaluations',[['Name','DAU email','Student ID','Track','Stage','GitHub URL','Submitted (IST)'],...filtered.map(x=>{const email=x.participants?.profiles?.email||'';return[x.participants?.full_name,email,email.split('@')[0],data.domains.find(y=>y.id===x.domain_id)?.name,x.evaluation_windows?.stage,x.github_url,fmt(x.submitted_at)];})]);}
 const csv=button(toolbar,'Export filtered CSV',()=>exportRows('csv')),xlsx=button(toolbar,'Export filtered Excel',()=>exportRows('xlsx'));
 const target=el('div');list.append(target);
 const nav=el('div',null,'data-toolbar');list.append(nav);
 const prev=button(nav,'← Previous',()=>{page--;render();}),info=el('span');nav.append(info);const next=button(nav,'Next →',()=>{page++;render();});
 function render(){
 const q=search.value.toLowerCase().trim();
 filtered=d.submissions.filter(x=>(!filter.value||x.domain_id===filter.value)&&(!stage.value||x.evaluation_windows?.stage===stage.value)&&(!q||[x.participants?.full_name,x.participants?.profiles?.email,x.github_url].join(' ').toLowerCase().includes(q)));
 const pages=Math.max(1,Math.ceil(filtered.length/size));page=Math.max(0,Math.min(page,pages-1));count.textContent=filtered.length+' matching receipts · '+d.submissions.length+' total';csv.disabled=xlsx.disabled=!filtered.length;
 target.replaceChildren();table(target,['Participant','Track','Stage','Repository','Submitted','Private remark'],filtered.slice(page*size,(page+1)*size).map(x=>{
 const box=el('div'),input=el('textarea');input.value=x.private_remark||'';input.setAttribute('aria-label','Private remark');box.append(input);const status=el('small');button(box,'Save',async()=>{await api('/remark',{id:x.id,private_remark:input.value});x.private_remark=input.value;status.textContent='Saved ✓';});box.append(status);
 const repo=el('a',x.github_url);if(/^https:\/\/github[.]com\//.test(x.github_url)){repo.href=x.github_url;repo.target='_blank';repo.rel='noopener noreferrer';}
 const person=el('div');person.append(el('strong',x.participants?.full_name),el('small',x.participants?.profiles?.email));
 return[person,data.domains.find(y=>y.id===x.domain_id)?.name,x.evaluation_windows?.stage,repo,fmt(x.submitted_at),box];}));
 info.textContent='Page '+(page+1)+' of '+pages;prev.disabled=page===0;next.disabled=page>=pages-1;
 }
 filter.onchange=stage.onchange=search.oninput=()=>{page=0;render();};render();
}
async function admins(token){const d=await api('/admins');if(token!==serial)return;const s=section('Administrator access','Only the founding administrator can grant or revoke access. Invitations activate after verified DAU sign-in.');let email;const f=form(s,'Grant admin access',()=>api('/admins',{email:email.value,add:true}));fields(f,b=>{email=field(b,'DAU email','','email');email.required=true;});const active=new Set(d.admins.map(x=>x.profiles?.email));table(s,['Email','Status','Action'],[...d.admins.map(x=>{const box=el('div');if(x.user_id!==d.founder)button(box,'Revoke',async()=>{if(confirm('Revoke access?')){await api('/admins',{email:x.profiles.email,add:false});await route();}});return[x.profiles?.email,x.user_id===d.founder?'Founder':'Active',box];}),...d.invites.filter(x=>!active.has(x.email)).map(x=>{const box=el('div');button(box,'Cancel invite',async()=>{await api('/admins',{email:x.email,add:false});await route();});return[x.email,'Awaiting sign-in',box];})]);}
async function activity(token){const d=await api('/activity');if(token!==serial)return;const s=section('Recent administrative activity','Latest 200 entries per log.');const q=field(s,'Search activity','','search');const target=el('div');s.append(target);function render(){target.replaceChildren();table(target,['Time (IST)','Administrator','Action','Details'],[...d.activity.map(x=>[x.created_at,x.profiles?.email,x.action,JSON.stringify(x.details)]),...d.participantActivity.map(x=>[x.created_at,x.profiles?.email,'PARTICIPANT_UPDATED',x.participants?.full_name])].sort((a,b)=>b[0].localeCompare(a[0])).filter(x=>x.join(' ').toLowerCase().includes(q.value.toLowerCase().trim())).map(x=>[fmt(x[0]),...x.slice(1)]));}q.oninput=render;render();}
function settings(){const s=section('Active event settings');let name,url,archive,open;const f=form(s,'Save event settings',()=>api('/settings',{name:name.value,community_url:url.value||null,archive_open:archive.checked,registration_open:open.checked}));fields(f,b=>{name=field(b,'Event name',data.event.name);url=field(b,'General community URL',data.event.community_url,'url');archive=field(b,'Open the published archive for eligible participants',data.event.archive_open,'checkbox');open=field(b,'Registrations open',data.event.registration_open,'checkbox');});}

let mlTab='overview';

function mlDeadlineValue(c){
 return c?.final_selection_deadline ? Date.parse(c.final_selection_deadline):
   c?.initial_email_sent_at ? Date.parse(c.initial_email_sent_at)+86400000:null;
}
function mlOverdue(c){
 const deadline=mlDeadlineValue(c);
 return !!(c&&!c.pathway_id&&deadline!==null&&Date.now()>=deadline);
}
function mlDeadline(c){
 if(!c)return 'Not published';
 if(c.pathway_id)return 'Selection completed';
 const deadline=mlDeadlineValue(c);
 if(deadline===null)return 'Awaiting initial email';
 return mlOverdue(c)?'Expired — admin assignment needed':fmt(new Date(deadline));
}
function mlReminder(c){
 return (c?.email_outbox||[]).find(e=>e.kind==='ML_REMINDER'&&e.dedupe_key==='ml-final-reminder:'+c.id);
}
function mlCanRemind(c){
 return !!(c&&!c.pathway_id&&!c.archived_at&&!mlReminder(c));
}
function mlEmail(c){
 return (c?.email_outbox||[]).find(e=>e.kind==='ML_PATHWAY_CHANGED'||e.kind==='ML_DEFAULT_ASSIGNED');
}

function showPathwayHistory(participant){
 const modal=el('dialog',null,'participant-drawer');
 document.body.append(modal);

 const header=el('header');
 header.append(el('h2',participant.full_name+' — Pathway history'));
 button(header,'Close ×',()=>modal.close());
 modal.append(header,el('p','Loading history…','muted'));

 modal.addEventListener('close',()=>modal.remove(),{once:true});
 modal.showModal();

 pathApi('/history/'+participant.id).then(result=>{
   if(!modal.open)return;
   modal.replaceChildren(header);

   if(!result.history.length){
     modal.append(el('p','No pathway assignment history.','muted'));
   }

   for(const c of result.history){
     const row=el('section',null,'workspace-section');
     row.append(
       el('h3',c.pathways?.name||'Awaiting selection'),
       el('p',c.archived_at?'Archived assignment':'Active assignment'),
       el('p','Selection source: '+(c.selection_source||'Pending')),
       el('p','Selected: '+fmt(c.selected_at)),
       el('p','Completed checkpoints: '+(c.pathway_checkpoint_progress||[]).length),
       el('p','Evaluation submissions: '+(c.pathway_evaluation_submissions||[]).length)
     );

     if(c.archived_at){
       row.append(el('p','Archived: '+fmt(c.archived_at)));
     }

     for(const submission of c.pathway_evaluation_submissions||[]){
       row.append(el('p',submission.github_url,'muted'));
     }

     modal.append(row);
   }
 }).catch(e=>modal.append(el('p',e.message,'muted')));
}

function mlOverview(d){
 const cycles=new Map(d.cycles.map(c=>[c.participant_id,c]));
 const counts=d.pathways.map(p=>[
   'Track '+p.code,
   d.cycles.filter(c=>c.pathway_id===p.id).length
 ]);

 const waiting=d.cycles.filter(c=>!c.pathway_id).length;
 const unpublished=d.participants.filter(p=>!cycles.has(p.id)).length;
 const overdue=d.cycles.filter(mlOverdue).length;

 const metrics=el('div',null,'metrics ml-overview-metrics');

 for(const [label,value] of [
   ['Total ML participants',d.participants.length],
   ...counts,
   ['Awaiting selection',waiting],
   ['Not published',unpublished],
   ['Overdue — needs assignment',overdue]
 ]){
   const card=el('article',null,'metric');
   card.append(el('span',label),el('strong',String(value)));
   metrics.append(card);
 }

 root.append(metrics);

 const links=section('Pathway WhatsApp groups','Confirmation emails use only the selected pathway’s configured group link.');
 for(const p of d.pathways){
   const configured=/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+\/?(?:\?[^\s]*)?$/.test(p.community_url||'');
   const row=el('div',null,'data-toolbar');
   row.append(el('strong','Track '+p.code+' — '+p.name),el('span',configured?'Group link configured':'Missing or invalid group link'));
   button(row,'Edit Track '+p.code+' settings',async()=>{mlTab=p.id;await route();});
   links.append(row);
 }
 const list=section(
   'Pathway assignments',
   'After the selection deadline, assign overdue participants to Track A manually. Assignments and email notifications are separate actions. Reassignment archives the previous progress.'
 );

 list.classList.add('ml-assignment-section');
 const controls=el('div',null,'workspace-fields');
 list.append(controls);

 const search=field(controls,'Search participant','','search');

 const filter=field(
   controls,'Selection status','','text',
   [
     ['','All ML participants'],
     ['unpublished','Not published'],
     ['pending','Awaiting selection'],
     ['overdue','Overdue — no selection'],
     ['unsent','Assigned — email not queued'],
     ...d.pathways.map(p=>[p.id,'Track '+p.code])
   ]
 );

 const selected=new Set();
 const toolbar=el('div',null,'data-toolbar ml-assignment-toolbar');
 list.append(toolbar);
 const selectedCount=el('span');
 toolbar.append(selectedCount);
 button(toolbar,'Select all pending',()=>{selected.clear();for(const c of d.cycles.filter(c=>!c.pathway_id))selected.add(c.participant_id);render();});
 button(toolbar,'Select all overdue',()=>{selected.clear();for(const c of d.cycles.filter(mlOverdue))selected.add(c.participant_id);render();});
 button(toolbar,'Select all assigned without email',()=>{selected.clear();for(const c of d.cycles.filter(c=>c.pathway_id&&!mlEmail(c)))selected.add(c.participant_id);render();});
 button(toolbar,'Clear selection',()=>{selected.clear();render();});
 const bulkTrack=field(toolbar,'Assign selected to','','text',[['','Choose track'],...d.pathways.map(p=>[p.id,'Track '+p.code])]);
 function row(c,overdueOnly=false){return {participantId:c.participant_id,cycleId:c.id,expectedPathwayId:c.pathway_id??null,overdueOnly};}
 const bulkAssign=button(toolbar,'Assign selected',async()=>{
   const rows=d.cycles.filter(c=>selected.has(c.participant_id)&&c.pathway_id!==bulkTrack.value);
   if(!bulkTrack.value||!rows.length)return;
   if(!confirm('Assign '+rows.length+' participant(s) to the selected track? No emails will be sent. Prior progress will be archived on reassignment.'))return;
   await pathApi('/assign-batch',{pathwayId:bulkTrack.value,rows:rows.map(c=>row(c))});
   await route();
 });
 const defaultAssign=button(toolbar,'Assign selected overdue to Track A',async()=>{
   const rows=d.cycles.filter(c=>selected.has(c.participant_id)&&mlOverdue(c));
   const a=d.pathways.find(p=>p.code==='A');
   if(!a||!rows.length)return;
   if(!confirm('Assign Track A to '+rows.length+' overdue participants? Emails will not be sent yet.'))return;
   await pathApi('/assign-batch',{pathwayId:a.id,rows:rows.map(c=>row(c,true))});
   await route();
 });
 const bulkEmail=button(toolbar,'Queue selected confirmation emails',async()=>{
   const rows=d.cycles.filter(c=>selected.has(c.participant_id)&&c.pathway_id&&!mlEmail(c));
   if(!rows.length)return;
   if(!confirm('Queue '+rows.length+' confirmation emails using each current pathway’s WhatsApp link?'))return;
   const result=await pathApi('/queue-emails',{cycleIds:rows.map(c=>c.id)});
   alert(result.queued+' confirmation email(s) queued.');
   await route();
 });
 bulkTrack.onchange=()=>render();

 const reminderBox=el('div',null,'workspace-form');
 list.append(reminderBox);
 reminderBox.append(el('h4','Final ML subtrack reminder'));
 reminderBox.append(el('p','Email pending students only. The selected recipients can choose a subtrack until 11:59 PM IST on the reminder date. No track is assigned by this action.','muted'));
 const reminderToolbar=el('div',null,'data-toolbar ml-assignment-toolbar');
 reminderBox.append(reminderToolbar);
 const reminderDate=field(reminderToolbar,'Reminder deadline date (IST)',dateInput(new Date()).slice(0,10),'date');
 reminderDate.min=dateInput(new Date()).slice(0,10);
 const reminderCount=el('span');
 reminderToolbar.append(reminderCount);
 function remindable(onlySelected){
   return d.cycles.filter(c=>mlCanRemind(c)&&(!onlySelected||selected.has(c.participant_id)));
 }
 async function queueReminders(onlySelected){
   const rows=remindable(onlySelected);
   if(!rows.length)return;
   if(!reminderDate.value)throw Error('Choose a deadline date.');
   const deadline=dateValue(reminderDate.value+'T23:59');
   if(!deadline||Date.parse(deadline)<=Date.now())throw Error('Choose a future deadline.');
   const label=fmt(deadline)+' IST';
   if(!confirm('Queue final reminders for '+rows.length+' pending student(s)?\\n\\nDeadline: '+label+'\\n\\nThe email states that students who do not select a subtrack by this deadline will be allotted Track A. No contact line is included. This action does not allot a track.'))return;
   const result=await pathApi('/queue-reminders',{cycleIds:rows.map(c=>c.id),deadline});
   alert(result.queued+' reminder(s) queued; '+result.skipped+' skipped (already queued or no longer pending).');
   await route();
 }
 const remindSelected=button(reminderToolbar,'Send reminder to selected pending',()=>queueReminders(true));
 const remindAll=button(reminderToolbar,'Send reminder to all pending',()=>queueReminders(false));

 const target=el('div',null,'ml-assignment-table');
 const nav=el('div',null,'data-toolbar ml-assignment-pagination');
 const count=el('span');
 list.append(target,nav);

 let page=0;
 const size=25;

 const prev=button(nav,'← Previous',()=>{page--;render();});
 nav.append(count);
 const next=button(nav,'Next →',()=>{page++;render();});

 function render(){
   const q=search.value.trim().toLowerCase();

   const matches=d.participants.filter(p=>{
     const c=cycles.get(p.id);
     const status=c?(c.pathway_id||'pending'):'unpublished';

     return p.full_name.toLowerCase().includes(q)
       &&(!filter.value||filter.value===status||filter.value==='overdue'&&mlOverdue(c)||filter.value==='unsent'&&c?.pathway_id&&!mlEmail(c));
   });

   const pages=Math.max(1,Math.ceil(matches.length/size));
   page=Math.max(0,Math.min(page,pages-1));

   target.replaceChildren();
   selectedCount.textContent=selected.size+' selected';
   bulkAssign.disabled=!bulkTrack.value||!selected.size;
   defaultAssign.disabled=!d.cycles.some(c=>selected.has(c.participant_id)&&mlOverdue(c));
   bulkEmail.disabled=!d.cycles.some(c=>selected.has(c.participant_id)&&c.pathway_id&&!mlEmail(c));
   const allPending=remindable(false).length, selectedPending=remindable(true).length;
   reminderCount.textContent=allPending+' eligible · '+selectedPending+' selected';
   remindAll.disabled=!allPending;
   remindSelected.disabled=!selectedPending;

   table(target,
     ['Select','Participant','Pathway','Deadline (IST)','Source','Reminder / confirmation email','Actions'],
     matches.slice(page*size,(page+1)*size).map(p=>{
       const c=cycles.get(p.id);
       const pathway=d.pathways.find(x=>x.id===c?.pathway_id);

       const actions=el('div',null,'ml-admin-actions');

       const chooser=el('select');
       chooser.setAttribute('aria-label','Pathway for '+p.full_name);
       chooser.append(new Option('Choose pathway',''));

       for(const item of d.pathways){
         chooser.append(new Option('Track '+item.code,item.id));
       }

       chooser.value=c?.pathway_id||'';
       chooser.disabled=!c;

       actions.append(chooser);

       const assign=button(actions,'Assign',async()=>{
         if(!chooser.value||!c)return;

         if(!confirm(
           'Assign this pathway to '+p.full_name+'? Previous pathway progress will be archived if changed.'
         ))return;

         await pathApi('/assign-batch',{
           pathwayId:chooser.value,rows:[row(c)]
         });

         await route();
       });

       function sync(){
         assign.disabled=!c||!chooser.value||chooser.value===c.pathway_id;
       }

       chooser.onchange=sync;
       sync();

       button(actions,'History',()=>showPathwayHistory(p));

       const check=el('input');
       check.type='checkbox';check.checked=selected.has(p.id);check.disabled=!c;
       check.setAttribute('aria-label','Select '+p.full_name);
       check.onchange=()=>{if(check.checked)selected.add(p.id);else selected.delete(p.id);render();};
       const email=el('div',null,'allocation-email-status');
       const job=c?.pathway_id?mlEmail(c):mlReminder(c);
       email.append(el('span',job?(c?.pathway_id?'':'Reminder: ')+job.status:c?.pathway_id?'Not queued':c?'Reminder not queued':'—'));
       if(job?.sent_at)email.append(el('small',fmt(job.sent_at)));
       if(job?.status==='FAILED'){
         email.append(el('small',job.last_error||'Delivery failed'));
         if(c.pathway_id||!mlOverdue(c))button(email,'Retry email',async()=>{
           if(!confirm('Retry this email?'))return;
           await allotmentApi('allotments/email/retry',{emailId:job.id});await route();
         });
       }else if(job?.status==='UNCERTAIN'){
         email.append(el('small','Check sender mailbox; no automatic resend.'));
       }else if(c?.pathway_id&&!job){
         button(email,'Send confirmation',async()=>{
           if(!confirm('Queue confirmation email for '+p.full_name+'?'))return;
           await pathApi('/queue-emails',{cycleIds:[c.id]});await route();
         });
       }
       return [
         check,p.full_name,
         pathway?'Track '+pathway.code:c?'Awaiting selection':'Not published',
         mlDeadline(c),
         c?.selection_source||'—',email,
         actions
       ];
     })
   );

   const headers=['Select','Participant','Pathway','Deadline (IST)','Source','Reminder / confirmation email','Actions'];
   target.querySelectorAll('tbody tr').forEach(tr=>[...tr.cells].forEach((td,i)=>{td.dataset.label=headers[i];}));
   count.textContent=matches.length+' participants · Page '+(page+1)+' of '+pages;
   prev.disabled=page===0;
   next.disabled=page>=pages-1;
 }

 search.oninput=filter.onchange=()=>{page=0;render();};
 render();
}

function pathwayAnnouncements(d){
 const list=section('Pathway announcements',
   'These announcements are visible only within this pathway.');

 for(const a of [...(d.pathway_announcements||[]),{}]){
   const box=el('details',null,'workspace-item');
   box.open=!a.id;
   box.append(el('summary',a.title||'New announcement'));
   list.append(box);

   let title,body,published;

   const f=form(box,'Save announcement',()=>pathApi('/announcement',{
     ...(a.id?{id:a.id}:{}),
     pathway_id:d.id,
     title:title.value,
     body:body.value,
     published:published.checked
   }));

   fields(f,b=>{
     title=field(b,'Title',a.title||'');
     title.required=true;
     body=field(b,'Message',a.body||'','textarea');
     published=field(b,'Published',a.published,'checkbox');
   });
 }
}

async function pathwaySubmissions(d,token){
 const result=await pathApi('/submissions');
 if(token!==serial)return;

 const list=section('Evaluation submissions',
   'Receipts and private evaluation feedback for Track '+d.code+'.');

 const rows=result.submissions.filter(x=>x.pathway_id===d.id);

 const search=field(list,'Search participant or repository','','search');
 const target=el('div');
 list.append(target);

 function render(){
   const q=search.value.trim().toLowerCase();

   const matching=rows.filter(x=>[
     x.participant_pathway_cycles?.participants?.full_name,
     x.github_url
   ].join(' ').toLowerCase().includes(q));

   target.replaceChildren();

   table(target,
     ['Participant','Stage','Repository','Submitted (IST)','Private feedback'],
     matching.map(x=>{
       const box=el('div');
       const remark=el('textarea');
       remark.value=x.private_remark||'';
       remark.setAttribute('aria-label','Private evaluation feedback');
       box.append(remark);

       button(box,'Save',async()=>{
         await pathApi('/remark',{
           submissionId:x.id,
           pathwayId:d.id,
           private_remark:remark.value
         });

         x.private_remark=remark.value;
         alert('Feedback saved.');
       });

       const person=x.participant_pathway_cycles?.participants;
       const repo=el('a',x.github_url);

       if(String(x.github_url || "").startsWith("https://github.com/")){
         repo.href=x.github_url;
         repo.target='_blank';
         repo.rel='noopener noreferrer';
       }

       return [
         (person?.full_name||'Participant')+
           (x.participant_pathway_cycles?.archived_at?' (Archived)':''),
         x.pathway_evaluation_windows?.stage,
         repo,
         fmt(x.submitted_at),
         box
       ];
     })
   );
 }

 search.oninput=render;
 render();
}

async function machineLearning(token){
 const d=await pathApi('');
 if(token!==serial)return;

 root.replaceChildren();

 const tabs=el('div',null,'ml-admin-tabs');

 for(const [value,label] of [
   ['overview','ML Overview'],
   ...d.pathways.map(p=>[p.id,'Track '+p.code+' · '+p.name])
 ]){
   const b=button(tabs,label,async()=>{
     mlTab=value;
     await route();
   });

   b.setAttribute('aria-pressed',String(mlTab===value));
 }

 root.append(tabs);

 const path=d.pathways.find(p=>p.id===mlTab);

 if(!path){
   mlOverview(d);
   return;
 }

 root.append(el('h2',path.name));

 trackPage({
   ...path,
   isPathway:true,
   checkpoints:path.pathway_checkpoints||[],
   evaluation_windows:path.pathway_evaluation_windows||[]
 });

 pathwayAnnouncements(path);
 await pathwaySubmissions(path,token);
}


async function allotmentApi(path,body){
 const r=await fetch('/api/admin/'+path,
   body===undefined
     ? {cache:'no-store'}
     : {
         method:'POST',
         headers:{'Content-Type':'application/json'},
         body:JSON.stringify(body)
       });

 const result=await r.json();
 if(!r.ok)throw Error(result.error||'Request failed');
 return result;
}

async function allotmentManagement(token){
 const [directory,delivery]=await Promise.all([
   allotmentApi('participants'),
   allotmentApi('allotments')
 ]);

 if(token!==serial)return;

 root.replaceChildren();

 if(!directory.event){
   root.append(el('p','No active event.','muted'));
   return;
 }

 const participants=directory.participants.filter(p=>
   !p.archived_at &&
   p.application_status==='APPROVED' &&
   p.current_domain_id
 );

 const publications=new Map(delivery.publications.map(p=>[
   p.participant_id,p
 ]));

 const domains=new Map(directory.domains.map(d=>[d.id,d]));
 const selected=new Set();

 const emails=delivery.publications.flatMap(p=>p.email_outbox||[]);

 const metrics=el('div',null,'metrics');

 for(const [label,value] of [
   ['Confirmed allocations',participants.length],
   ['Published',publications.size],
   ['Unpublished',participants.filter(p=>!publications.has(p.id)).length],
   ['Emails queued',emails.filter(e=>e.status==='QUEUED').length],
   ['Emails sent',emails.filter(e=>e.status==='SENT').length],
   ['Failed / uncertain',emails.filter(e=>
     ['FAILED','UNCERTAIN'].includes(e.status)).length]
 ]){
   const card=el('article',null,'metric');
   card.append(el('span',label),el('strong',String(value)));
   metrics.append(card);
 }

 root.append(metrics);

 const list=section(
   'Publish confirmed category allotments',
   'Allocations remain drafts until published here. Publication queues a personalised email for each selected participant.'
 );

 const toolbar=el('div',null,'workspace-fields');
 list.append(toolbar);

 const search=field(toolbar,'Search participant or email','','search');

 const category=field(toolbar,'Category','','text',[
   ['','All categories'],
   ...directory.domains.map(d=>[d.id,d.name])
 ]);

 const status=field(toolbar,'Publication status','unpublished','text',[
   ['','All allocations'],
   ['unpublished','Not published'],
   ['published','Published'],
   ['failed','Failed or uncertain email']
 ]);

 const controls=el('div',null,'data-toolbar');
 list.append(controls);

 const selection=el('p','','muted');
 list.append(selection);

 const target=el('div');
 const nav=el('div',null,'data-toolbar');
 const pageInfo=el('span');

 list.append(target,nav);

 let page=0;
 const size=25;

 function matching(){
   const q=search.value.trim().toLowerCase();

   return participants.filter(p=>{
     const pub=publications.get(p.id);
     const hasFailure=pub?.email_outbox?.some(
       e=>['FAILED','UNCERTAIN'].includes(e.status)
     );

     return [p.full_name,p.profiles?.email].join(' ').toLowerCase().includes(q)
       &&(!category.value||p.current_domain_id===category.value)
       &&(
         !status.value||
         (status.value==='unpublished'&&!pub)||
         (status.value==='published'&&!!pub)||
         (status.value==='failed'&&hasFailure)
       );
   });
 }

 button(controls,'Select matching unpublished',()=>{
   for(const p of matching()){
     if(!publications.has(p.id)&&selected.size<500)selected.add(p.id);
   }
   render();
 });

 button(controls,'Clear selection',()=>{
   selected.clear();
   render();
 });

 const review=button(controls,'Review & publish selected',()=>preview());

 const prev=button(nav,'← Previous',()=>{page--;render();});
 nav.append(pageInfo);
 const next=button(nav,'Next →',()=>{page++;render();});

 function render(){
   const matches=matching();
   const pages=Math.max(1,Math.ceil(matches.length/size));

   page=Math.max(0,Math.min(page,pages-1));
   target.replaceChildren();

   table(target,
     ['Select','Participant','Category','Publication','Email status'],
     matches.slice(page*size,(page+1)*size).map(p=>{
       const pub=publications.get(p.id);
       const tick=el('input');

       tick.type='checkbox';
       tick.checked=selected.has(p.id);
       tick.disabled=!!pub;
       tick.setAttribute('aria-label','Select '+p.full_name);

       tick.onchange=()=>{
         if(tick.checked){
           if(selected.size>=500){tick.checked=false;return;}
           selected.add(p.id);
         } else selected.delete(p.id);
         render();
       };

       const person=el('div');
       person.append(
         el('strong',p.full_name),
         el('small',p.profiles?.email||'')
       );

       const delivery=el('div',null,'allocation-email-status');

       if(!pub){
         delivery.append(el('span','Not queued','muted'));
       }else{
         const jobs=[...(pub.email_outbox||[])]
           .sort((a,b)=>b.created_at.localeCompare(a.created_at));

         for(const job of jobs){
           const row=el('div',null,'email-status-row');
           row.append(
             el('strong',job.kind.replaceAll('_',' ')),
             el('span',job.status,'email-state email-state-'+job.status.toLowerCase())
           );

           if(job.sent_at){
             row.append(el('small','Sent '+fmt(job.sent_at)));
           }

           if(job.status==='FAILED'){
             button(row,'Retry email',async()=>{
               if(!confirm('Queue another delivery attempt?'))return;
               await allotmentApi('allotments/email/retry',{emailId:job.id});
               await route();
             });
           }

           if(job.status==='UNCERTAIN'){
             row.append(el('small','Check sender mailbox before retrying.','muted'));
           }

           delivery.append(row);
         }
       }

       return [
         tick,
         person,
         domains.get(p.current_domain_id)?.name||'—',
         pub?'Published · '+fmt(pub.published_at):'Not published',
         delivery
       ];
     })
   );

   selection.textContent=selected.size+' selected · Maximum 500 per publication';
   review.disabled=!selected.size;
   pageInfo.textContent='Page '+(page+1)+' of '+pages;
   prev.disabled=page===0;
   next.disabled=page>=pages-1;
 }

 function preview(){
   const chosen=participants.filter(p=>
     selected.has(p.id)&&!publications.has(p.id)
   );

   if(!chosen.length)return;

   const modal=el('dialog',null,'participant-drawer');
   document.body.append(modal);

   const head=el('header');
   head.append(el('h2','Review '+chosen.length+' allotments'));
   button(head,'Close ×',()=>modal.close());
   modal.append(head);

   modal.append(el(
     'p',
     'Publishing confirms these categories and queues individual notifications. ML recipients will be invited to choose a pathway.',
     'muted'
   ));

   table(modal,['Participant','Recipient','Confirmed category'],
     chosen.map(p=>[
       p.full_name,
       p.profiles?.email,
       domains.get(p.current_domain_id)?.name
     ])
   );

   const example=el('section',null,'workspace-section');
   const recipient=field(
     example,
     'Preview notification for',
     chosen[0].id,
     'text',
     chosen.map(p=>[p.id,p.full_name])
   );

   const previewText=el('div');
   example.append(previewText);
   modal.append(example);

   function emailPreview(){
     const p=chosen.find(x=>x.id===recipient.value)||chosen[0];
     const d=domains.get(p.current_domain_id);

     previewText.replaceChildren(
       el('h3',d.slug==='ai-ml'
         ? "You're In! Choose Your Machine Learning Pathway"
         : 'Your Winter of Code 9.0 Category Allotment is Confirmed!'),
       el('p','Hey '+p.full_name.split(' ')[0]+','),
       el('p','You have been allotted '+d.name+'.')
     );

     if(d.slug==='ai-ml'){
       previewText.append(
         el('p','Track A — Machine Learning Foundations'),
         el('p','Track B — Neural Networks'),
         el('p','Both pathways hold equal importance. Choose your preferred pathway within 24 hours of receiving your notification.'),
         el('p','After 24 hours, Team MSTC will manually allot Track A to non-selecting students. The separate pathway confirmation email will include the group link.')
       );
     }

     previewText.append(
       el('p','Visit your WoC dashboard to begin your learning journey.'),
       el('p','For any queries, contact: Dhanya Mankad - +91 6355875545'),
       el('p','Team MSTC')
     );
   }

   recipient.onchange=emailPreview;
   emailPreview();

   const notice=el('p','','muted');
   notice.setAttribute('role','status');
   modal.append(notice);

   button(modal,'Confirm publication & queue emails',async()=>{
     try{
       const result=await allotmentApi('allotments/publish-confirmed',{
         eventId:directory.event.id,
         allocations:chosen.map(p=>({
           participantId:p.id,
           domainId:p.current_domain_id,
           revision:p.revision
         }))
       });

       modal.close();
       await route();

       root.prepend(el(
         'p',
         result.published+' allotments published and queued successfully.',
         'muted'
       ));

     }catch(error){
       notice.textContent=error.message;
     }
   });

   modal.addEventListener('close',()=>modal.remove(),{once:true});
   modal.showModal();
 }

 search.oninput=category.onchange=status.onchange=()=>{
   page=0;
   render();
 };

 render();
}

async function route(){const token=++serial;key=location.hash.slice(1);const show=!$('hq').hidden&&(tracks.includes(key)||['allotments','evaluations','announcements','admins','activity','settings'].includes(key));root.hidden=!show;if(!show)return;$('placeholder').hidden=true;root.replaceChildren(el('p','Loading workspace…','muted'));try{if(key==='allotments'){await allotmentManagement(token);return;}if(key==='ai-ml'){await machineLearning(token);return;}if(key==='admins'){root.replaceChildren();await admins(token);return;}if(key==='activity'){root.replaceChildren();await activity(token);return;}const d=await api('');if(token!==serial)return;data=d;root.replaceChildren();if(tracks.includes(key)){const track=data.domains.find(d=>d.slug===key);if(track)trackPage(track);else root.append(el('p','Track unavailable.'));}else if(key==='announcements')announcements();else if(key==='evaluations')await evaluations(token);else if(key==='settings')settings();}catch(e){if(token===serial)root.replaceChildren(el('p',e.message,'muted'));}}
window.addEventListener('hashchange',()=>queueMicrotask(route));const obs=new MutationObserver(()=>{if(!$('hq').hidden){obs.disconnect();route();}});if($('hq').hidden)obs.observe($('hq'),{attributes:true,attributeFilter:['hidden']});else route();
})();
