(() => {
'use strict';
const $=id=>document.getElementById(id), world=$('newWorld');
if(!world)return;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const fmt=v=>new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const safe=v=>{try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)?u.href:null;}catch{return null;}};
function link(text,url){const href=safe(url);if(!href)return null;const a=el('a',text,'dispatch-link');a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;}
const communityButton=world.querySelector('.whatsapp-badge');
function assignedGroup(d){
 if(!d?.registered||d.status!=='APPROVED'||!d.track)return null;
 if((d.track.slug==='ai-ml'||d.mlPathway)&&!d.mlPathway?.selectedPathway)return null;
 try{
   const u=new URL(d.track.community_url);
   return u.protocol==='https:'&&u.hostname==='chat.whatsapp.com'&&!u.username&&!u.password&&!u.port&&/^\/[A-Za-z0-9]+\/?$/.test(u.pathname)?u.href:null;
 }catch{return null;}
}
function updateCommunityButton(d){
 if(!communityButton)return;
 const href=assignedGroup(d);
 communityButton.textContent='Join WhatsApp group';
 communityButton.disabled=!href;
 communityButton.hidden=!href;
 communityButton.style.display=href?'':'none';
 communityButton.onclick=href?()=>window.open(href,'_blank','noopener,noreferrer'):null;
}
updateCommunityButton(null);
const mission=el('section',null,'world-live-panel'), lab=el('section',null,'world-live-panel');
const missionAnchor=$('worldAllocation'),labAnchor=$('worldMentor');
if(missionAnchor)missionAnchor.after(mission);else world.append(mission);
if(labAnchor)labAnchor.after(lab);else world.append(lab);
const button=el('button','Winter dispatches','world-dispatch-button');button.type='button';button.hidden=true;world.append(button);
const dialog=el('dialog',null,'world-dispatch-dialog');document.body.append(dialog);
let data=null, seq=0, signed=false, account=null, timer=null, savingRead=false;
const feedback=el('p','','world-dispatch-feedback');feedback.setAttribute('role','status');feedback.hidden=true;world.append(feedback);let feedbackTimer;
function announce(message){feedback.textContent=message;feedback.hidden=false;clearTimeout(feedbackTimer);feedbackTimer=setTimeout(()=>{feedback.hidden=true;},4500);}
function updateBadge(){const unread=(data?.notifications||[]).filter(x=>!x.read_at).length;button.textContent='✦ Winter dispatches'+(unread?' · '+unread+' unread':'');}
dialog.setAttribute('aria-label','Winter dispatches');
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();});
const native=window.fetch;
function clear(){seq++;data=null;updateCommunityButton(null);
 window.wocPathwayState=null;
 window.dispatchEvent(new CustomEvent('woc-ml-pathway',{detail:null}));savingRead=false;feedback.hidden=true;mission.replaceChildren();lab.replaceChildren();button.hidden=true;dialog.replaceChildren();if(dialog.open)dialog.close();}
function heading(parent,title,body){parent.append(el('h3',title));if(body)parent.append(el('p',body,'world-live-muted'));}
function statusText(d){
 if(d.mlPathway){
   const ml=d.mlPathway;
   if(ml.state==='AWAITING_PUBLICATION')
     return 'Machine Learning has been allotted. Pathway selection opens after publication.';
   if(ml.state==='EXPIRED')
     return 'Your selection window has closed. Your pathway will be allotted shortly.';
   if(ml.selectedPathway)
     return 'Your confirmed pathway is '+ml.selectedPathway.name+'.';
   return 'Machine Learning has been allotted. Choose your preferred learning pathway.';
 }
if(d.status==='ARCHIVED')return 'Your registration has been archived. Contact MSTC for assistance.';if(d.status==='REJECTED')return 'Your application was not approved. Learning resources are unavailable. Contact MSTC for clarification.';if(d.status==='PENDING')return 'Your application is under review. Your assigned track will appear once MSTC completes allocation.';return d.track?'You have been assigned to '+d.track.name+'. Your weekly resources are in the Knowledge Vault.':'Your application is approved. Track allocation is pending.';}
function render(){
 updateCommunityButton(data);
 mission.replaceChildren();lab.replaceChildren();if(!data?.registered){button.hidden=true;return;}
 const d=data;
 const previous=window.wocPathwayState;
 window.wocPathwayState=d.mlPathway||null;
 window.dispatchEvent(new CustomEvent('woc-ml-pathway',{
   detail:window.wocPathwayState
 }));

 if(previous &&
    previous.selectedPathway?.id!==d.mlPathway?.selectedPathway?.id){
   window.wocLearningClear?.();
   $('worldRefresh')?.click();
 }

 heading(mission,'Your expedition',statusText(d));

 if(d.mlPathway?.selectionOpen){
   const choose=el('button','Choose your ML pathway','ml-pathway-open-button');
   choose.type='button';
   choose.onclick=()=>window.dispatchEvent(
     new Event('woc-open-pathway-selection')
   );
   mission.append(choose);
 }
 const general=link('Join the WoC community ↗',d.communityUrl);if(general)mission.append(general);
 if(d.mlPathway && !d.mlPathway.selectedPathway){
   heading(lab,'Pathway resources locked',
     'Mentors, projects and learning resources unlock after your pathway is confirmed.');
 }
 else if(d.track){const t=d.track;heading(lab,t.pathwayName||t.name,t.description||'Your assigned track');const group=link('Join track community ↗',t.community_url);if(group)lab.append(group);heading(lab,'Meet your mentors');if(!(t.mentors||[]).length)lab.append(el('p','Mentor information will be published by MSTC.','world-live-muted'));for(const m of t.mentors||[]){const card=el('article',null,'world-live-card');card.append(el('strong',m.name));if(m.contact)card.append(el('p',m.contact));const photo=link('Mentor photo ↗',m.photo);if(photo)card.append(photo);lab.append(card);}heading(lab,'Project showcases');if(!(t.projects||[]).length)lab.append(el('p','Example projects will appear here when published.','world-live-muted'));for(const p of t.projects||[]){const card=el('article',null,'world-live-card');card.append(el('strong',p.title),el('p',p.description));const a=link('Explore project ↗',p.url);if(a)card.append(a);lab.append(card);}}
 else heading(lab,'Track resources locked','Mentors, projects and track community links become available after approval and allocation.');
 const unread=(d.notifications||[]).filter(x=>!x.read_at).length;button.textContent='✦ Winter dispatches'+(unread?' · '+unread+' unread':'');button.hidden=false;
}
async function refresh(){if(!signed||savingRead)return;const token=++seq;try{const r=await native.call(window,'/api/world',{cache:'no-store'});if(token!==seq)return;if(!r.ok)throw Error('Unable to refresh expedition');const d=await r.json();if(token!==seq)return;data=d;render();}catch(e){if(token!==seq)return;clear();mission.append(el('p','Unable to load live expedition details. Use Refresh to try again.','world-live-muted'));}}
function dispatches(){if(!data?.registered)return;dialog.replaceChildren();const header=el('header',null,'dispatch-header');header.append(el('h2','Winter dispatches'));const close=el('button','Close ×','dispatch-close');close.type='button';close.onclick=()=>dialog.close();header.append(close);dialog.append(header);heading(dialog,'Announcements');const a=data.announcements||[];if(!a.length)dialog.append(el('p','No announcements yet.','world-live-muted'));for(const item of a){const card=el('article',null,'world-live-card');card.append(el('strong',item.title),el('small',(item.domain_id?'Track announcement':'MSTC announcement')+' · '+fmt(item.created_at)),el('p',item.body));dialog.append(card);}heading(dialog,'Personal notifications');const ns=data.notifications||[];if(!ns.length)dialog.append(el('p','No personal notifications yet.','world-live-muted'));for(const item of ns){const card=el('article',null,'world-live-card');card.append(el('strong',item.read_at?'Track update':'New track update'),el('small',fmt(item.created_at)),el('p',item.message));dialog.append(card);}const ids=ns.filter(x=>!x.read_at).map(x=>x.id);
const footer=el('footer',null,'dispatch-footer');
const done=el('button','Done');done.type='button';done.onclick=()=>dialog.close();footer.append(done);
if(ids.length){const read=el('button','Mark as read & close','dispatch-read');read.type='button';read.disabled=savingRead;read.onclick=async()=>{
 if(savingRead)return;
 const owner=account, marked=new Set(ids), stamp=new Date().toISOString();
 savingRead=true;seq++;
 data.notifications=(data.notifications||[]).map(n=>marked.has(n.id)?{...n,read_at:stamp}:n);
 updateBadge();dialog.close();
 try{
 const r=await native.call(window,'/api/world/read',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids}),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Save failed');
 }catch{
 if(account===owner&&data){data.notifications=(data.notifications||[]).map(n=>marked.has(n.id)&&n.read_at===stamp?{...n,read_at:null}:n);updateBadge();announce('Could not confirm read status. Open dispatches to retry.');}
 }finally{if(account===owner){savingRead=false;}}
 };footer.append(read);}
 dialog.append(footer);
 if(!dialog.open){dialog.showModal();dialog.scrollTop=0;}}
button.onclick=()=>{dispatches();if(!savingRead)refresh();};
function setUser(u){const id=u?.id||null;if(id!==account)clear();account=id;signed=!!id;if(signed)refresh();}
window.fetch=async function(input,init){const r=await native.call(this,input,init);try{const u=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);if(u.origin===location.origin){if(u.pathname==='/api/logout'){setUser(null);}else if(['/api/session','/api/login','/api/auth/refresh'].includes(u.pathname)){if(r.ok)r.clone().json().then(x=>setUser(x.user)).catch(()=>{});else if(r.status===401||r.status===403)setUser(null);}else if(u.pathname==='/api/register'&&r.ok)refresh();}}catch{}return r;};
$('worldRefresh')?.addEventListener('click',()=>{setTimeout(refresh,350);});
native.call(window,'/api/session',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>setUser(d?.user)).catch(()=>{});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&signed)refresh();});
timer=setInterval(()=>{if(signed&&!document.hidden&&world.getClientRects().length)refresh();},60000);
window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
})();