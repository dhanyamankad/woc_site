// Apply targeted changes to the locally hosted original 3D scene.
// The original desktop art direction and registration adapter remain intact.
export function upgradeMobileFrontend(html:string):string{
 const mobile="matchMedia('(max-width: 900px) and (pointer: coarse), (max-width: 760px)').matches";
 const patches:[string,string][]=[
 ["const renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});","const mobileScene="+mobile+";const renderer=new T.WebGLRenderer({antialias:!mobileScene,alpha:false,powerPreference:mobileScene?'low-power':'high-performance'});renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();document.body.classList.add('no3d');renderer.domElement.style.display='none';});"],
 ["renderer.shadowMap.enabled=true;","renderer.shadowMap.enabled=!mobileScene;"],
 ["const q='ultra';","const q=mobileScene?'mobile':'ultra';"],
 ["const budget=q==='ultra'?18000000:q==='high'?10000000:5000000;","const budget=mobileScene?200000:q==='ultra'?18000000:q==='high'?10000000:5000000;"],
 ["q==='ultra'?4:q==='high'?3:1.75","mobileScene?1:q==='ultra'?4:q==='high'?3:1.75"],
 ["t.anisotropy=renderer.capabilities.getMaxAnisotropy();","t.anisotropy=mobileScene?1:renderer.capabilities.getMaxAnisotropy();"],
 ["new T.SphereGeometry(1,36,24)","new T.SphereGeometry(1,mobileScene?12:36,mobileScene?8:24)"],
 ["new T.PlaneGeometry(150,150,115,115)","new T.PlaneGeometry(150,150,mobileScene?24:115,mobileScene?24:115)"],
 ["function frame(now){if(document.body.classList.contains('world-open'))","function frame(now){if(document.hidden||document.body.classList.contains('no3d')||document.body.classList.contains('world-open'))"],
 ["let dt=Math.min(.05,(now-last)/1000);last=now;const loc=mapScroll();","if(mobileScene&&now-last<41){requestAnimationFrame(frame);return}let dt=Math.min(.05,(now-last)/1000);last=now;const loc=mapScroll();"],
 ["} catch(e){document.body.classList.add('no3d');msg.textContent='3D graphics unavailable. You can still explore the tracks and register. '+e.message;","} catch(e){document.body.classList.add('no3d');msg.textContent='Winter tour · lightweight view. All tracks and registration remain available.';"],
 ["const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,1.35));","const mobileLodge="+mobile+";const renderer=new T.WebGLRenderer({canvas,antialias:!mobileLodge,powerPreference:mobileLodge?'low-power':'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,mobileLodge?1:1.35));canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();world.classList.add('lodge-fallback');world.classList.remove('lodge-ready');});"],
 ["build().catch(e=>console.warn('Private world unavailable',e))","build().catch(e=>{world.classList.add('lodge-fallback');console.warn('Private world unavailable')})"],
 ["const count=700,arr=new Float32Array(count*3)","const count=mobileLodge?60:700,arr=new Float32Array(count*3)"],
 ["function frame(now){requestAnimationFrame(frame);const dt=Math.min(.05,(now-last)/1000);last=now;if(world.hidden||document.hidden)return;","function frame(now){requestAnimationFrame(frame);if(world.hidden||document.hidden||world.classList.contains('lodge-fallback')){last=now;return}if(mobileLodge&&now-last<41)return;const dt=Math.min(.05,(now-last)/1000);last=now;"],
 ["if(seen||reduced.matches){showHub();return}","if(seen||reduced.matches||"+mobile+"){showHub();return}"],
 ["Every completed checkpoint lights a new lodge ornament.","Each published week lights a new lodge ornament."],
 ["published weeks complete","published weeks available"],
 ["checkpoints complete","weekly resources available"],
 ["Progress is based on recorded checkpoint completions.","Resources are unlocked when MSTC publishes them."],
 ["w.completed?' · Completed':' · Not completed'","w.completed?' · Available':' · Awaiting resources'"],
 ["w.completed?'Completed ✓':'Published'","'Available'"],
 ["w.completed?'COMPLETED':'CHECKPOINT'","'PUBLISHED'"],
 ["if(u.protocol!=='https:')continue","if(!['https:','http:'].includes(u.protocol))continue"],
 ["Mentor details and showcase are not published in this version.","Your track mentors and projects appear below."],
 ["'No published checkpoints yet'","'Winter of Code starts on 1 January 2027. Checkpoints will be published soon.'"],
 ['<button disabled class="whatsapp-badge" type="button">WhatsApp community · Coming soon</button>','<button disabled hidden style="display:none" class="whatsapp-badge" type="button">Join WhatsApp group</button>']
 ];
 for(const [from,to] of patches){if(html.includes(from))html=html.replace(from,()=>to);}
 return html;
}
