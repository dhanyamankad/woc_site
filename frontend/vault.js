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
          const frag=document.createDocumentFragment();
          const grouped=new Map();
          for(const a of links){
            const k=a.querySelector('b')?.textContent?.trim()||'LINK';
            if(!grouped.has(k))grouped.set(k,[]);
            grouped.get(k).push(a);
          }
          for(const k of [...new Set([...order,...grouped.keys()])]){
            const list=grouped.get(k);
            if(!list?.length)continue;
            const section=document.createElement('section');
            const h=document.createElement('h3');
            h.className='vault-group-title';
            h.textContent=names[k]||'Other resources';
            const n=document.createElement('span');
            n.className='vault-resource-count';
            n.textContent=list.length+' '+(list.length===1?'material':'materials');
            h.append(n);section.append(h,...list);frag.append(section);
          }
          if(!links.length){
            const empty=document.createElement('p');
            empty.className='vault-empty';
            empty.textContent='MSTC has not published resources for this checkpoint yet.';
            frag.append(empty);
          }
          resources.replaceChildren(frag);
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