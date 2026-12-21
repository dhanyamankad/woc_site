(() => {
  'use strict';
  function init() {
    const page=document.getElementById('vaultPage');
    if(!page)return;
    const resources=document.getElementById('vaultResources');
    const weeks=document.getElementById('vaultWeeks');
    const notice=document.getElementById('vaultNotice');
    const state=document.getElementById('vaultState');
    if(!resources||!weeks||!notice||!state)return;
    const names={PDF:'Reading room',VIDEO:'Screening room',LINK:'Tools & references',TASK:'Checkpoint deliverables'};
    const order=['PDF','VIDEO','LINK','TASK'];
    const status=document.createElement('p');
    status.className='vault-status-line';
    status.setAttribute('role','status');
    resources.after(status);
    const observer=new MutationObserver(enhance);
    function observe(){
      for(const e of [resources,weeks,state,notice])observer.observe(e,{childList:true,subtree:true,characterData:true});
    }
    const pendingCompletions = new Set();

    function enhance(){
      observer.disconnect();
      try{
        const data=Array.isArray(window.wocCheckpointVisual)?window.wocCheckpointVisual:[];
        const selected=data.find(w=>w.id===window.wocVaultSelected);
        for(const [i,b] of [...weeks.querySelectorAll('button')].entries()){
          b.classList.remove('is-complete');
          b.classList.toggle('is-available',Boolean(data[i]));
          const sub=b.querySelector('small');
          if(sub)sub.textContent=window.wocMLPathwayId
            ? (data[i]?.completed?'Completed ✓':'Checkpoint available')
            : data[i]?.id===selected?.id?'Selected week':'Available';
        }
        const links=[...resources.querySelectorAll('a.vault-resource')];
        if(selected){
          const url=links[0]?.getAttribute('href');
          let safe=false;
          try {safe=!!url && ['https:','http:'].includes(new URL(url).protocol);} catch {}
          if(safe){
            const a=document.createElement('a');
            a.className='vault-resource vault-weekly-link';
            a.href=url;a.target='_blank';a.rel='noopener noreferrer';
            const icon=document.createElement('span');icon.textContent='✦';icon.setAttribute('aria-hidden','true');
            const text=document.createElement('span');text.textContent='Access Weekly Resources';
            const arrow=document.createElement('em');arrow.textContent='↗';
            a.append(icon,text,arrow);
            resources.replaceChildren(a);

            if(window.wocMLPathwayId){
              const checkpointId=selected.id;
              const pathwayId=window.wocMLPathwayId;
              const key=pathwayId+':'+checkpointId;
              const complete=document.createElement('button');

              complete.type='button';
              complete.className='ml-checkpoint-complete';
              complete.disabled=selected.completed||pendingCompletions.has(key);

              complete.textContent=selected.completed
                ? 'Checkpoint completed ✓'
                : pendingCompletions.has(key)
                  ? 'Saving…'
                  : 'Mark checkpoint complete';

              complete.onclick=async()=>{
                if(pendingCompletions.has(key))return;

                const reload=window.wocReloadPathwayLearning;
                pendingCompletions.add(key);
                complete.disabled=true;
                complete.textContent='Saving…';

                try{
                  const response=await fetch('/api/pathways/checkpoints/complete',{
                    method:'POST',
                    credentials:'same-origin',
                    headers:{'Content-Type':'application/json'},
                    body:JSON.stringify({checkpointId})
                  });

                  if(!response.ok){
                    const error=await response.json().catch(()=>({}));
                    throw new Error(error.error||'Unable to save progress.');
                  }

                  if(reload===window.wocReloadPathwayLearning &&
                     pathwayId===window.wocMLPathwayId){
                    await reload?.();
                  }

                }catch(error){
                  if(reload===window.wocReloadPathwayLearning){
                    complete.disabled=false;
                    complete.textContent='Mark checkpoint complete';
                    status.textContent=error.message;
                  }
                }finally{
                  pendingCompletions.delete(key);
                }
              };

              resources.append(complete);
            }
          }else{
            const empty=document.createElement('p');
            empty.className='vault-empty';
            empty.textContent='MSTC has not published the weekly link yet.';
            resources.replaceChildren(empty);
          }
          status.textContent=window.wocMLPathwayId
            ? (selected.completed
                ? 'CHECKPOINT COMPLETED'
                : 'REVIEW YOUR RESOURCES, THEN CONFIRM COMPLETION')
            : '✦ WEEKLY RESOURCES · PUBLISHED BY MSTC';
        } else {
          status.textContent='YOUR FIELD GUIDE UPDATES WHEN MSTC PUBLISHES CONTENT';
        }
      }finally{observe();}
    }
    enhance();
    const archive=document.createElement('section');archive.className='vault-archive';archive.hidden=true;
    const heading=page.querySelector('.vault-heading');(heading||weeks).after(archive);
    let currentTrack=null, archiveToken=0, account=null, signed=false;
    const native=window.fetch;
    function resetArchive(){archiveToken++;archive.hidden=true;archive.replaceChildren();currentTrack=null;}
    function make(tag,text){const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;}
    function renderArchive(data){
      archive.replaceChildren();
      archive.hidden=!data.open;
      if(!data.open)return;
      archive.append(make('h2','The Winter Archive'),make('p','Explore the published weekly resources available to you.'));
      const tabs=make('div');tabs.className='vault-archive-tabs';tabs.setAttribute('aria-label','Archive tracks');
      const list=make('div');list.className='vault-archive-list';archive.append(tabs,list);
      const tracks=data.tracks||[];
      function select(t){currentTrack=t.id;for(const b of tabs.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.track===t.id));list.replaceChildren();
        list.append(make('h3',t.name));
        if(!t.weeks.length){list.append(make('p','No published resources yet.'));return;}
        for(const week of t.weeks){let u;try{u=new URL(week.url);if(!['https:','http:'].includes(u.protocol))continue;}catch{continue;}
          const a=make('a','Week '+week.week+' · Access Weekly Resources ↗');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';list.append(a);}
      }
      for(const t of tracks){const b=make('button',t.name);b.type='button';b.dataset.track=t.id;b.onclick=()=>select(t);tabs.append(b);}
      const selected=tracks.find(t=>t.id===currentTrack)||tracks[0];if(selected)select(selected);
    }
    async function loadArchive(){if(!signed)return;const token=++archiveToken;try{const res=await native.call(window,'/api/learning/archive',{cache:'no-store'});if(token!==archiveToken)return;if(!res.ok){resetArchive();return;}const data=await res.json();if(token===archiveToken)renderArchive(data);}catch{if(token===archiveToken)resetArchive();}}
    function user(u){const id=u?.id||null;if(id!==account)resetArchive();account=id;signed=!!id;if(signed)loadArchive();}
    window.fetch=async function(input,init){const res=await native.call(this,input,init);try{const u=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);if(u.origin===location.origin){if(u.pathname==='/api/logout'){user(null);}else if(['/api/session','/api/login','/api/auth/refresh'].includes(u.pathname)){if(res.ok)res.clone().json().then(d=>user(d.user)).catch(()=>{});else if(res.status===401||res.status===403)user(null);}else if(u.pathname==='/api/learning'&&res.ok)loadArchive();}}catch{}return res;};
    native.call(window,'/api/session',{cache:'no-store'}).then(res=>res.ok?res.json():null).then(d=>user(d?.user)).catch(()=>{});
    document.getElementById('vaultOpen')?.addEventListener('click',loadArchive);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&signed)loadArchive();});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();