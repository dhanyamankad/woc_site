(() => {
'use strict';
const $=id=>document.getElementById(id), world=$('newWorld');
if(!world)return;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const fmt=v=>new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const safe=v=>{try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)?u.href:null;}catch{return null;}};
function link(text,url){const href=safe(url);if(!href)return null;const a=el('a',text,'dispatch-link');a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;}
const mission=el('section',null,'world-live-panel'), lab=el('section',null,'world-live-panel');
const missionAnchor=$('worldAllocation'),labAnchor=$('worldMentor');
if(missionAnchor)missionAnchor.after(mission);else world.append(mission);
if(labAnchor)labAnchor.after(lab);else world.append(lab);
const button=el('button','Winter dispatches','world-dispatch-button');button.type='button';button.hidden=true;world.append(button);
const dialog=el('dialog',null,'world-dispatch-dialog');document.body.append(dialog);
let data=null, seq=0, signed=false, account=null, timer=null;
const native=window.fetch;
function clear(){seq++;data=null;mission.replaceChildren();lab.replaceChildren();button.hidden=true;dialog.replaceChildren();if(dialog.open)dialog.close();}
function heading(parent,title,body){parent.append(el('h3',title));if(body)parent.append(el('p',body,'world-live-muted'));}
function statusText(d){if(d.status==='ARCHIVED')return 'Your registration has been archived. Contact MSTC for assistance.';if(d.status==='REJECTED')return 'Your application was not approved. Learning resources are unavailable. Contact MSTC for clarification.';if(d.status==='PENDING')return 'Your application is under review. Your assigned track will appear once MSTC completes allocation.';return d.track?'You have been assigned to '+d.track.name+'. Your weekly resources are in the Knowledge Vault.':'Your application is approved. Track allocation is pending.';}
function render(){
 mission.replaceChildren();lab.replaceChildren();if(!data?.registered){button.hidden=true;return;}
 const d=data;heading(mission,'Your expedition',statusText(d));
 const general=link('Join the WoC community ↗',d.communityUrl);if(general)mission.append(general);
 if(d.track){const t=d.track;heading(lab,t.name,t.description||'Your assigned track');const group=link('Join track community ↗',t.community_url);if(group)lab.append(group);heading(lab,'Meet your mentors');if(!(t.mentors||[]).length)lab.append(el('p','Mentor information will be published by MSTC.','world-live-muted'));for(const m of t.mentors||[]){const card=el('article',null,'world-live-card');card.append(el('strong',m.name));if(m.contact)card.append(el('p',m.contact));const photo=link('Mentor photo ↗',m.photo);if(photo)card.append(photo);lab.append(card);}heading(lab,'Project showcases');if(!(t.projects||[]).length)lab.append(el('p','Example projects will appear here when published.','world-live-muted'));for(const p of t.projects||[]){const card=el('article',null,'world-live-card');card.append(el('strong',p.title),el('p',p.description));const a=link('Explore project ↗',p.url);if(a)card.append(a);lab.append(card);}}
 else heading(lab,'Track resources locked','Mentors, projects and track community links become available after approval and allocation.');
 const unread=(d.notifications||[]).filter(x=>!x.read_at).length;button.textContent='✦ Winter dispatches'+(unread?' · '+unread+' unread':'');button.hidden=false;
}
async function refresh(){if(!signed)return;const token=++seq;try{const r=await native.call(window,'/api/world',{cache:'no-store'});if(token!==seq)return;if(!r.ok)throw Error('Unable to refresh expedition');const d=await r.json();if(token!==seq)return;data=d;render();}catch(e){if(token!==seq)return;clear();mission.append(el('p','Unable to load live expedition details. Use Refresh to try again.','world-live-muted'));}}
function dispatches(){if(!data?.registered)return;dialog.replaceChildren();const header=el('header',null,'dispatch-header');header.append(el('h2','Winter dispatches'));const close=el('button','Close ×');close.type='button';close.onclick=()=>dialog.close();header.append(close);dialog.append(header);heading(dialog,'Announcements');const a=data.announcements||[];if(!a.length)dialog.append(el('p','No announcements yet.','world-live-muted'));for(const item of a){const card=el('article',null,'world-live-card');card.append(el('strong',item.title),el('small',(item.domain_id?'Track announcement':'MSTC announcement')+' · '+fmt(item.created_at)),el('p',item.body));dialog.append(card);}heading(dialog,'Personal notifications');const ns=data.notifications||[];if(!ns.length)dialog.append(el('p','No personal notifications yet.','world-live-muted'));for(const item of ns){const card=el('article',null,'world-live-card');card.append(el('strong',item.read_at?'Track update':'New track update'),el('small',fmt(item.created_at)),el('p',item.message));dialog.append(card);}const ids=ns.filter(x=>!x.read_at).map(x=>x.id);if(ids.length){const read=el('button','Mark notifications as read');read.type='button';read.onclick=async()=>{read.disabled=true;try{const r=await native.call(window,'/api/world/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});if(!r.ok)throw Error();await refresh();if(dialog.open)dispatches();}catch{read.textContent='Could not save — retry';read.disabled=false;}};dialog.append(read);}if(!dialog.open)dialog.showModal();}
button.onclick=async()=>{await refresh();dispatches();};
function setUser(u){const id=u?.id||null;if(id!==account)clear();account=id;signed=!!id;if(signed)refresh();}
window.fetch=async function(input,init){const r=await native.call(this,input,init);try{const u=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);if(u.origin===location.origin){if(u.pathname==='/api/logout'){setUser(null);}else if(['/api/session','/api/login','/api/auth/refresh'].includes(u.pathname)){if(r.ok)r.clone().json().then(x=>setUser(x.user)).catch(()=>{});else if(r.status===401||r.status===403)setUser(null);}else if(u.pathname==='/api/register'&&r.ok)refresh();}}catch{}return r;};
$('worldRefresh')?.addEventListener('click',()=>{setTimeout(refresh,350);});
native.call(window,'/api/session',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>setUser(d?.user)).catch(()=>{});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&signed)refresh();});
timer=setInterval(()=>{if(signed&&!document.hidden&&world.getClientRects().length)refresh();},60000);
window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
})();