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
    function enhance(){
      observer.disconnect();
      try{
        const data=Array.isArray(window.wocCheckpointVisual)?window.wocCheckpointVisual:[];
        const selected=data.find(w=>w.id===window.wocVaultSelected);
        for(const [i,b] of [...weeks.querySelectorAll('button')].entries()){
          b.classList.toggle('is-complete',Boolean(data[i]?.completed));
          const sub=b.querySelector('small');
          if(sub)sub.textContent=data[i]?.completed?'Completed ✓':data[i]?.id===selected?.id?'Current discovery':'Available';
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
          }else{
            const empty=document.createElement('p');
            empty.className='vault-empty';
            empty.textContent='MSTC has not published the weekly link yet.';
            resources.replaceChildren(empty);
          }
          status.textContent=selected.completed?'✦ CHECKPOINT VERIFIED · YOUR LANTERN IS LIT':'CHECKPOINT COMPLETION · VERIFIED BY MSTC';
        } else {
          status.textContent='YOUR FIELD GUIDE UPDATES WHEN MSTC PUBLISHES CONTENT';
        }
      }finally{observe();}
    }
    enhance();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();