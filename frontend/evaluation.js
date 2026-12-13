(() => {
'use strict';
const world=document.getElementById('newWorld');if(!world)return;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
// Bind the original arena cards without replacing the local 3D scene.
const cards=new Map();
let selectedStage='MID';
function bindCards(){
 for(const [stage,title] of [['MID','mid evaluation'],['FINAL','final evaluation']]){
 if(cards.has(stage)&&cards.get(stage).card.isConnected)continue;
 const heading=[...world.querySelectorAll('h2,h3,h4,h5,strong,b,span,div,p')].find(n=>n.textContent.trim().toLowerCase()===title);
 if(!heading)continue;
 let card=heading.parentElement;
 while(card&&card!==world&&!([...card.querySelectorAll('*')].some(n=>n.children.length===0&&n.textContent.trim().toLowerCase()==='not announced')))card=card.parentElement;
 if(!card||card===world||card.querySelectorAll('h2,h3,h4,h5,strong,b').length>8)continue;
 const original=[...card.querySelectorAll('*')].find(n=>n.children.length===0&&n.textContent.trim().toLowerCase()==='not announced');
 if(!original)continue;
 original.hidden=true;original.style.display='none';
 const action=el('button','Not announced','evaluation-card-action');action.type='button';action.disabled=true;
 const clock=el('small','','evaluation-card-clock');clock.hidden=true;
 original.after(action,clock);card.classList.add('evaluation-live-card');
 action.onclick=e=>{e.stopPropagation();openStage(stage);};
 card.addEventListener('click',e=>{if(e.target===action||action.disabled||e.target.closest('a,button,input'))return;openStage(stage);});
 cards.set(stage,{card,action,clock,original});
 }
}
const dialog=el('dialog',null,'evaluation-dialog');dialog.setAttribute('aria-label','Evaluation Arena');document.body.append(dialog);
const fmt=v=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):'Not scheduled';
let data=null,seq=0,owner=null,offset=0,loading=false,submitting=false,clocks=[],notice='';
const native=window.fetch;
const now=()=>Date.now()+offset;
function state(w){if(w.submission)return 'SUBMITTED';if(!w.opens_at||!w.closes_at)return 'UNSCHEDULED';if(now()<Date.parse(w.opens_at))return 'UPCOMING';if(now()>=Date.parse(w.closes_at))return 'CLOSED';return 'OPEN';}
function countdown(t){const s=Math.max(0,Math.ceil((Date.parse(t)-now())/1000)),d=Math.floor(s/86400),h=Math.floor(s/3600)%24,m=Math.floor(s/60)%60;return (d?d+'d ':'')+h+'h '+m+'m '+s%60+'s';}
function button(text,fn){const b=el('button',text);b.type='button';b.onclick=fn;return b;}
function clear(){seq++;data=null;owner=null;updatePortal();dialog.replaceChildren();if(dialog.open)dialog.close();clocks=[];notice='';}
function updatePortal(){
 bindCards();
 for(const [stage,{card,action,clock}] of cards){
 const w=data?.eligible?(data.windows||[]).find(x=>x.stage===stage):null;
 const st=w?state(w):data&&!data.eligible?'LOCKED':'UNANNOUNCED';
 const labels={OPEN:'Submit evaluation ↗',SUBMITTED:'✓ Submitted · View receipt',UPCOMING:'Upcoming',CLOSED:'Closed',UNSCHEDULED:'Awaiting schedule',LOCKED:'Track allocation required',UNANNOUNCED:'Not announced'};
 if(action.textContent!==labels[st])action.textContent=labels[st];
 action.disabled=!['OPEN','SUBMITTED'].includes(st);
 card.classList.toggle('evaluation-card-open',st==='OPEN');
 card.classList.toggle('evaluation-card-submitted',st==='SUBMITTED');
 const time=st==='OPEN'?'Closes in '+countdown(w.closes_at):st==='UPCOMING'?'Opens in '+countdown(w.opens_at):'';
 clock.hidden=!time;if(clock.textContent!==time)clock.textContent=time;
 }
}
async function refresh(){if(!owner||loading||submitting)return;loading=true;const token=++seq;try{const r=await native.call(window,'/api/evaluations',{cache:'no-store'});if(token!==seq)return;if(!r.ok){if(r.status===401||r.status===403)clear();return;}const next=await r.json();if(token!==seq)return;offset=Date.parse(next.serverTime)-Date.now();data=next;updatePortal();if(!data.eligible&&dialog.open)dialog.close();}catch{}finally{loading=false;}}
function render(){dialog.replaceChildren();clocks=[];const head=el('header',null,'evaluation-header');head.append(el('h2',selectedStage==='MID'?'Mid Evaluation':'Final Evaluation'),button('Close ×',()=>dialog.close()));dialog.append(head);if(notice)dialog.append(el('p',notice,'evaluation-message'));if(!data?.eligible){dialog.append(el('p','Evaluation access requires an approved track allocation.'));return;}
const identity=el('div',null,'evaluation-identity');for(const [k,v] of [['Name',data.name],['Student ID',data.studentId],['Track',data.track]]){const x=el('div');x.append(el('small',k),el('strong',v));identity.append(x);}dialog.append(identity);
for(const stage of [selectedStage]){const w=(data.windows||[]).find(x=>x.stage===stage),card=el('section',null,'evaluation-card');card.append(el('h3',stage==='MID'?'Mid Evaluation':'Final Evaluation'));dialog.append(card);if(!w){card.append(el('p','MSTC has not published this evaluation yet.'));continue;}
const st=state(w),status=el('p',st,'evaluation-state');card.append(status);if(w.instructions)card.append(el('p',w.instructions,'evaluation-instructions'));card.append(el('small','Opens: '+fmt(w.opens_at)+' IST'),el('small','Closes: '+fmt(w.closes_at)+' IST'));
const clock=el('p','','evaluation-countdown');card.append(clock);clocks.push({w,clock,status,initial:st});
if(w.submission){const receipt=el('div',null,'evaluation-receipt');receipt.append(el('strong','✓ Submission received'),el('p',w.submission.github_url),el('small','Submitted: '+fmt(w.submission.submitted_at)+' IST'));card.append(receipt);continue;}
if(st!=='OPEN'){card.append(el('p',st==='UPCOMING'?'Your submission form unlocks when the window opens.':st==='CLOSED'?'The submission deadline has passed.':'Awaiting schedule.'));continue;}
const f=el('form'),l=el('label','GitHub repository URL'),input=el('input');input.type='url';input.required=true;input.maxLength=500;input.placeholder='https://github.com/username/repository';l.append(input);const send=el('button','Submit evaluation');send.type='submit';send.disabled=submitting;const message=el('p','','evaluation-message');message.setAttribute('role','status');f.append(l,el('small','Check your repository carefully. Submissions cannot be edited after confirmation.'),send,message);card.append(f);
f.onsubmit=async e=>{e.preventDefault();if(submitting)return;if(state(w)!=='OPEN'){message.textContent='This evaluation is no longer open.';return;}const url=input.value.trim();if(!/^https:\/\/github[.]com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+\/?$/.test(url)){message.textContent='Enter a GitHub repository URL, not a file or profile link.';return;}if(!confirm('Submit this repository? Your submission will be final.'))return;submitting=true;send.disabled=true;message.textContent='Submitting…';const session=owner;try{const r=await native.call(window,'/api/evaluations/submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({windowId:w.id,githubUrl:url}),signal:AbortSignal.timeout(20000)});const result=await r.json();if(owner!==session)return;if(!r.ok)throw Error(result.error||'Submission failed');w.submission=result.submission;notice='Submission saved successfully.';updatePortal();if(dialog.open)render();}catch(err){if(owner===session){message.textContent=err.message||'Could not confirm submission. Refresh to check your receipt.';notice='Refresh to verify whether your submission was received.';}}finally{submitting=false;if(owner===session){send.disabled=false;await refresh();}}};
}
const footer=el('footer',null,'evaluation-footer');footer.append(button('Refresh',async()=>{await refresh();if(dialog.open)render();}),button('Done',()=>dialog.close()));dialog.append(footer);tick();}
function tick(){updatePortal();if(!dialog.open)return;for(const c of clocks){const s=state(c.w);c.status.textContent=s;c.clock.textContent=s==='OPEN'?'Closes in '+countdown(c.w.closes_at):s==='UPCOMING'?'Opens in '+countdown(c.w.opens_at):'';if(s!==c.initial){c.initial=s;if(!submitting){render();return;}}}}
function openStage(stage){if(!data?.eligible)return;const w=(data.windows||[]).find(x=>x.stage===stage);if(!w||!['OPEN','SUBMITTED'].includes(state(w)))return;selectedStage=stage;notice='';render();if(!dialog.open)dialog.showModal();dialog.scrollTop=0;refresh().then(()=>{if(dialog.open&&!submitting&&!dialog.querySelector('input:focus')&&!dialog.querySelector('input')?.value)render();});}
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();});
function user(u){const id=u?.id||null;if(id!==owner){clear();owner=id;}if(owner)refresh();}
window.fetch=async function(input,init){const r=await native.call(this,input,init);try{const u=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);if(u.origin===location.origin){if(u.pathname==='/api/logout')clear();else if(['/api/session','/api/login','/api/auth/refresh'].includes(u.pathname)){if(r.ok)r.clone().json().then(d=>user(d.user)).catch(()=>{});else if(r.status===401||r.status===403)clear();}else if(u.pathname==='/api/register'&&r.ok)refresh();}}catch{}return r;};
native.call(window,'/api/session',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>user(d?.user)).catch(()=>{});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&owner)refresh();});document.getElementById('worldRefresh')?.addEventListener('click',()=>refresh());
setInterval(tick,1000);setInterval(()=>{if(owner&&!document.hidden&&world.getClientRects().length)refresh();},60000);
})();