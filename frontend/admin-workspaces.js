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
function trackPage(d){
 const s=section('Track identity & community','Published information is stored independently for this track.');let desc,community,mentors,projects;
 const f=form(s,'Save track information',()=>api('/track',{id:d.id,description:desc.value,community_url:community.value||null,mentors:mentors(),projects:projects()}));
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
 const f=form(box,'Save Week '+c.week,()=>api('/checkpoint',{domain_id:d.id,week:c.week,resource_url:url.value.trim()||null,published:pub.checked}));
 fields(f,b=>{url=field(b,'Weekly resource URL',c.resource_url||'','url');url.placeholder='https://…';url.maxLength=4000;pub=field(b,'Published',c.published,'checkbox');function sync(){url.required=pub.checked;}pub.onchange=sync;sync();});
}
function evaluation(parent,d,stage){const v=(d.evaluation_windows||[]).find(x=>x.stage===stage)||{};const box=el('details',null,'workspace-item');box.append(el('summary',d.name+' · '+stage+(v.published?' · Published':' · Draft')));parent.append(box);let ins,opens,closes,pub;const f=form(box,'Save evaluation window',()=>api('/evaluation',{domain_id:d.id,stage,instructions:ins.value,opens_at:dateValue(opens.value),closes_at:dateValue(closes.value),published:pub.checked}));fields(f,b=>{ins=field(b,'Instructions',v.instructions,'textarea');opens=field(b,'Opens (IST)',dateInput(v.opens_at),'datetime-local');closes=field(b,'Closes (IST)',dateInput(v.closes_at),'datetime-local');pub=field(b,'Published',v.published,'checkbox');});}
function announcements(){const s=section('Announcements','Save as draft or publish to a specific track or the entire event.');for(const a of [...data.announcements,{}]){let title,body,domain,pub;const box=el('details',null,'workspace-item');box.open=!a.id;box.append(el('summary',a.title||'New announcement'));s.append(box);const f=form(box,'Save announcement',()=>api('/announcement',{...(a.id?{id:a.id}:{}),title:title.value,body:body.value,domain_id:domain.value||null,published:pub.checked}));fields(f,b=>{title=field(b,'Title',a.title);title.required=true;body=field(b,'Message',a.body,'textarea');domain=field(b,'Audience',a.domain_id||'','text',[['','All participants'],...data.domains.map(d=>[d.id,d.name])]);pub=field(b,'Published',a.published,'checkbox');});}}
async function evaluations(token){
 const s=section('Evaluation schedule');for(const d of data.domains)for(const stage of ['MID','FINAL'])evaluation(s,d,stage);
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
function settings(){const s=section('Active event settings');let name,url,archive,open;const f=form(s,'Save event settings',()=>api('/settings',{name:name.value,community_url:url.value||null,archive_open:archive.checked,registration_open:open.checked}));fields(f,b=>{name=field(b,'Event name',data.event.name);url=field(b,'General community URL',data.event.community_url,'url');archive=field(b,'Unlock all four tracks for approved participants',data.event.archive_open,'checkbox');open=field(b,'Registrations open',data.event.registration_open,'checkbox');});}
async function route(){const token=++serial;key=location.hash.slice(1);const show=!$('hq').hidden&&(tracks.includes(key)||['evaluations','announcements','admins','activity','settings'].includes(key));root.hidden=!show;if(!show)return;$('placeholder').hidden=true;root.replaceChildren(el('p','Loading workspace…','muted'));try{if(key==='admins'){root.replaceChildren();await admins(token);return;}if(key==='activity'){root.replaceChildren();await activity(token);return;}const d=await api('');if(token!==serial)return;data=d;root.replaceChildren();if(tracks.includes(key)){const track=data.domains.find(d=>d.slug===key);if(track)trackPage(track);else root.append(el('p','Track unavailable.'));}else if(key==='announcements')announcements();else if(key==='evaluations')await evaluations(token);else if(key==='settings')settings();}catch(e){if(token===serial)root.replaceChildren(el('p',e.message,'muted'));}}
window.addEventListener('hashchange',()=>queueMicrotask(route));const obs=new MutationObserver(()=>{if(!$('hq').hidden){obs.disconnect();route();}});if($('hq').hidden)obs.observe($('hq'),{attributes:true,attributeFilter:['hidden']});else route();
})();