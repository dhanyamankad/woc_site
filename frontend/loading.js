(() => {
  'use strict';
  const pending = new Map();

  // Rendering engines report actual readiness here.
  let resolveScene;
  const sceneReady = new Promise(resolve => {
    resolveScene = resolve;
  });

  let sceneState = 'pending';
  let sceneMessage = 'Preparing the winter world';

  window.wocLoading = {
    stage(message) {
      sceneMessage = message;
      update();
    },
    ready() {
      sceneState = 'ready';
      resolveScene();
    },
    fallback(message) {
      sceneState = 'fallback';
      sceneMessage = message || 'Lightweight experience ready';
      resolveScene();
    }
  };

  let sequence = 0, boot = true, mounted = false, dismissed = false, timer, overlay, toast;
  const labels = {
    '/api/config':'Preparing secure sign-in…',
    '/api/session':'Checking your winter pass…',
    '/api/registration/status':'Checking registration availability…',
    '/api/login':'Verifying your DAU identity…',
    '/api/logout':'Signing out securely…',
    '/api/register':'Saving your registration…',
    '/api/learning':'Opening your winter field guide…',
    '/api/auth/refresh':'Refreshing your session…'
  };
  function label(url,method) {
    if(labels[url])return labels[url];
    if(url.startsWith('/api/admin/'))return method==='GET'?'Loading administration…':'Saving changes…';
    return null;
  }
  function update() {
    if(!mounted)return;
    const text = [...pending.values()].at(-1);
    if(boot && !dismissed) {
      overlay.hidden=false;
      overlay.querySelector('.ml-caption').textContent=sceneMessage;
      toast.hidden=true;
    } else {
      if(!overlay.hidden&&!overlay.classList.contains('mstc-exit')){
        overlay.classList.add('mstc-exit');
        setTimeout(()=>{overlay.hidden=true;},350);
      }
      toast.textContent=text||'';
      toast.hidden=!text;
    }
  }
  function mount() {
    if(mounted||!document.body)return;
    mounted=true;
    overlay=document.createElement('div');
    overlay.id='mstc-loading';
    overlay.setAttribute('role','status');
    overlay.setAttribute('aria-live','polite');
    overlay.innerHTML='<div class="ml-inner"><div class="ml-brand">MSTC · WINTER OF CODE 09</div><div class="ml-snowflake" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M32 5v54M8.6 18.5l46.8 27M8.6 45.5l46.8-27M24 11l8 8 8-8M24 53l8-8 8 8M10 27l11-3-3-11M54 37l-11 3 3 11M10 37l11 3-3 11M54 27l-11-3 3-11"/></svg></div><h2>Winter is waking.</h2><p>Preparing your journey into the world of MSTC.</p><div class="ml-track" aria-hidden="true"></div><div class="ml-caption">Preparing the winter world</div><button type="button" class="ml-skip" hidden>Continue to website</button></div>';
    toast=document.createElement('div');toast.id='mstc-request-status';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');toast.hidden=true;
    document.body.prepend(overlay,toast);
    overlay.querySelector('button').addEventListener('click',()=>location.reload());
    timer=setTimeout(()=>{
      if(!boot)return;
      overlay.querySelector('h2').textContent='Taking a little longer.';
      overlay.querySelector('p').textContent='Your device is still preparing the winter environment.';
      overlay.querySelector('button').hidden=true;
    },12000);

    setTimeout(() => {
      if (!boot) return;
      overlay.querySelector('h2').textContent =
        'The world is taking longer to prepare.';
      overlay.querySelector('p').textContent =
        'Check your connection or retry loading the expedition.';
      const retry = overlay.querySelector('button');
      retry.textContent = 'Retry loading';
      retry.hidden = false;
    },90000);

    update();
  }
  const nativeFetch=window.fetch;
  window.fetch=async function(input,init){
    let url, method, message;
    try {
      url=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);
      method=(init?.method||(typeof Request!=='undefined'&&input instanceof Request?input.method:'GET')).toUpperCase();
      if(url.origin===location.origin)message=label(url.pathname,method);
    }catch{}
    if(!message)return nativeFetch.call(this,input,init);
    const id=++sequence;
    pending.set(id,message);update();
    try{return await nativeFetch.call(this,input,init);}
    finally{pending.delete(id);update();}
  };
  async function ready(){
    // The admin dashboard does not initialize the public scene.
    if (document.querySelector('main .chapter')) {
      await sceneReady;
    }

    if (document.fonts?.ready) {
      await document.fonts.ready;
    }

    if (sceneState !== 'fallback') {
      window.wocLoading.stage('Winter expedition ready');
    }

    await new Promise(resolve =>
      requestAnimationFrame(() =>
        requestAnimationFrame(resolve)
      )
    );

    boot=false;clearTimeout(timer);update();
    const logo=document.querySelector('#lodgeLogo, #vaultLogo, header img');
    if(logo?.src&&overlay){
      const img=document.createElement('img');img.src=logo.src;img.alt='MSTC';
      overlay.querySelector('.ml-brand').prepend(img);
    }
  }
  const obs=new MutationObserver(()=>{if(document.body){mount();obs.disconnect();}});
  if(document.body)mount();else obs.observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='complete')ready();else window.addEventListener('load',ready,{once:true});
})();