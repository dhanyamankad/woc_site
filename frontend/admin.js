(() => {
const $=id=>document.getElementById(id);
const sections=[['overview','Command Center'],['participants','Participants'],['allocation','Track Allocation'],['python','Python'],['ai-ml','Machine Learning'],['backend','Backend'],['system-design','System Design'],['allotments','Allotments & Emails'],['evaluations','Evaluation Arena'],['announcements','Announcements'],['admins','Admin Management'],['activity','Activity Log'],['settings','Event Settings']];
const tracks=sections.slice(3,7);
let allowed=[];
const menu=document.createElement('button');menu.type='button';menu.className='hq-menu-toggle';menu.textContent='Menu ☰';menu.setAttribute('aria-controls','nav');menu.setAttribute('aria-expanded','false');document.querySelector('#hq > main > header').prepend(menu);
const side=document.querySelector('.sidebar');const shade=document.createElement('button');shade.type='button';shade.className='hq-menu-backdrop';shade.setAttribute('aria-label','Close navigation');document.getElementById('hq').append(shade);
function menuOpen(open){side.classList.toggle('mobile-open',open);menu.setAttribute('aria-expanded',String(open));shade.classList.toggle('mobile-open',open);}
menu.onclick=()=>menuOpen(menu.getAttribute('aria-expanded')!=='true');shade.onclick=()=>menuOpen(false);document.addEventListener('keydown',e=>{if(e.key==='Escape')menuOpen(false);});document.getElementById('nav').addEventListener('click',e=>{if(e.target.closest('a'))menuOpen(false);});
function navigate(){let key=location.hash.slice(1)||'overview';if(!allowed.some(x=>x[0]===key))key='overview';const title=allowed.find(x=>x[0]===key)[1];$('pageTitle').textContent=title;$('overview').hidden=key!=='overview';$('placeholder').hidden=true;for(const a of $('nav').children)a.setAttribute('aria-current',a.hash==='#'+key?'page':'false');}
function village(){const c=$('village'),g=c.getContext('2d');if(!g)return;const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;function draw(t){if(!document.hidden&&!$('overview').hidden){const w=c.clientWidth,h=c.clientHeight;if(w&&h){const d=Math.min(devicePixelRatio,2);if(c.width!==Math.round(w*d)||c.height!==Math.round(h*d)){c.width=Math.round(w*d);c.height=Math.round(h*d);}g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);g.save();g.translate(w/2,h*.58);const s=Math.min(w/390,h/280);g.scale(s,s);function poly(points,color){g.fillStyle=color;g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.fill();}poly([[0,-108],[174,-20],[0,83],[-174,-20]],'#a0c7bd');poly([[-174,-20],[0,83],[0,99],[-174,-4]],'#426f68');poly([[0,83],[174,-20],[174,-4],[0,99]],'#315851');for(let i=0;i<4;i++){let x=(i%2?78:-78),y=(i<2?-39:22);g.save();g.translate(x,y);poly([[-36,-8],[0,11],[0,45],[-36,26]],'#814c36');poly([[0,11],[35,-9],[35,25],[0,45]],'#553e32');poly([[-42,-8],[-20,-45],[20,-24],[0,15]],'#e0e8de');poly([[-20,-45],[16,-64],[58,-26],[20,-24]],'#a7c4bf');g.fillStyle='#ffd17b';g.globalAlpha=reduced?1:.83+.17*Math.sin(t/900+i);g.fillRect(-26,5,12,13);g.globalAlpha=1;g.fillStyle='#fff8e9';g.font='bold 10px Arial';g.textAlign='center';g.fillText(tracks[i][1],0,61);g.restore();}g.restore();}}if(!reduced)requestAnimationFrame(draw);}requestAnimationFrame(draw);}
async function init(){try{const r=await fetch('/api/admin/context',{cache:'no-store'});if(!r.ok)throw Error(r.status===403||r.status===401?'Sign in with an authorized MSTC administrator account.':'Unable to load admin configuration.');const d=await r.json();allowed=sections.filter(x=>x[0]!=='admins'||d.canManageAdmins);$('identity').textContent=d.user.email;$('role').textContent=d.canManageAdmins?'FOUNDING ADMIN':'ADMINISTRATOR';$('eventName').textContent=d.event?.name||'No active event';$('registrationState').textContent=d.event?d.event.registration_open?'REGISTRATION OPEN':'REGISTRATION CLOSED':'EVENT INACTIVE';for(const [key,title] of allowed){const a=document.createElement('a');a.href='#'+key;a.textContent=title;$('nav').append(a);}for(const [key,title] of tracks){const a=document.createElement('a');a.href='#'+key;a.textContent=title;const small=document.createElement('small');small.textContent='TRACK WORKSPACE →';a.append(small);$('tracks').append(a);}$('hq').hidden=false;window.addEventListener('hashchange',navigate);navigate();village();}catch(e){$('deniedMessage').textContent=e.message;$('denied').hidden=false;}}init();
})();

/* Secure admin sign-out */

(() => {
    const button = document.getElementById('adminSignOut');
    const status = document.getElementById('adminSignOutStatus');

    if (!button || !status) return;

    button.addEventListener('click', async () => {
        button.disabled = true;
        button.textContent = 'Signing out…';
        status.hidden = true;

        try {
            const response = await fetch('/api/logout', {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({})
            });

            if (!response.ok) {
                throw new Error('Sign-out could not be confirmed.');
            }

            try {
                window.google?.accounts?.id?.disableAutoSelect();
            } catch {}

            window.location.replace('/');

        } catch (error) {
            status.textContent =
                'Unable to confirm sign-out. Please retry.';
            status.hidden = false;

            button.disabled = false;
            button.textContent = 'Sign out ↗';
        }
    });
})();
