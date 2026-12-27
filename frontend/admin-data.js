(() => {
'use strict';
const $=id=>document.getElementById(id);
const years={FIRST:'First Year',SECOND:'Second Year',THIRD:'Third Year',FINAL:'Final Year',MASTERS:'Masters',UNKNOWN:'Unconfirmed'};
let event=null, domains=[], rows=[], page=0, busy=false;
const size=25;
const dateFmt=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const name=id=>domains.find(d=>d.id===id)?.name||'Unassigned';
const prefs=p=>[...(p.domain_preferences||[])].sort((a,b)=>a.preference_rank-b.preference_rank);
const email=p=>p.profiles?.email||'';
function node(tag,txt,cls){const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;}
function options(id,all,values){const e=$(id),old=e.value;e.replaceChildren(new Option(all,''),...values.map(([v,l])=>new Option(l,v)));if([...e.options].some(o=>o.value===old))e.value=old;}
function bars(id,items){const e=$(id);e.replaceChildren();if(!items.length){e.append(node('p','No data yet.','muted'));return;}const max=Math.max(1,...items.map(x=>x[1]));for(const [label,value,detail] of items){const r=node('div',undefined,'bar-row');const head=node('div',undefined,'bar-label');head.append(node('span',label),node('strong',String(value)));const track=node('div',undefined,'bar-track');const fill=node('div',undefined,'bar-fill');fill.style.width=(value/max*100)+'%';track.append(fill);r.append(head,track);if(detail)r.append(node('small',detail));e.append(r);}}
function analytics(){const allRows=rows;rows=rows.filter(p=>!p.archived_at);const counts={PENDING:0,APPROVED:0,REJECTED:0};const y={};const days=new Map();for(const p of rows){counts[p.application_status]=(counts[p.application_status]||0)+1;const k=p.academic_year||'UNKNOWN';y[k]=(y[k]||0)+1;const date=new Date(p.created_at);if(!isNaN(date)){const key=dayFmt.format(date);days.set(key,(days.get(key)||0)+1);}}
$('metrics').replaceChildren(...[['Total registrations',rows.length],['Pending',counts.PENDING],['Approved',counts.APPROVED],['Rejected',counts.REJECTED],['Allocated',rows.filter(p=>p.application_status==='APPROVED'&&p.current_domain_id).length]].map(([l,v])=>{const e=node('div',undefined,'metric');e.append(node('span',l),node('strong',String(v)));return e;}));
bars('trendChart',[...days.entries()].sort((a,b)=>a[0].localeCompare(b[0])));
bars('yearChart',Object.entries(years).map(([k,l])=>[l,y[k]||0]));
bars('demandChart',domains.map(d=>{const rank=[1,2,3,4].map(i=>rows.filter(p=>prefs(p).some(x=>x.domain_id===d.id&&x.preference_rank===i)).length);return[d.name,rank[0],rank.map((n,i)=>'P'+(i+1)+': '+n).join(' · ')];}));
bars('allocationChart',domains.map(d=>[d.name,rows.filter(p=>p.application_status==='APPROVED'&&p.current_domain_id===d.id).length]));
for(const a of $('tracks').querySelectorAll('a')){const d=domains.find(d=>'#'+d.slug===a.hash);if(d)a.querySelector('small').textContent=rows.filter(p=>p.application_status==='APPROVED'&&p.current_domain_id===d.id).length+' allocated →';}rows=allRows;}
let filteredRows=[];let fresh=false;let pdfExportBusy=false;
function directory(){const q=$('participantSearch').value.trim().toLowerCase(),y=$('yearFilter').value,s=$('statusFilter').value,t=$('trackFilter').value;
const rank=$('preferenceRankFilter').value;
$('preferenceRankFilter').disabled=!t;
const filtered=rows.filter(p=>(!q||(p.full_name+' '+email(p)).toLowerCase().includes(q))&&(!y||(p.academic_year||'UNKNOWN')===y)&&(!s||(p.archived_at?'ARCHIVED':p.application_status)===s)&&(!t||prefs(p).some(x=>x.domain_id===t&&(!rank||Number(x.preference_rank)===Number(rank)))));const assigned=$('assignedFilter').value;filteredRows=filtered.filter(p=>!assigned||(assigned==='NONE'?!p.current_domain_id:p.current_domain_id===assigned));const sort=$('sortParticipants').value;filteredRows.sort((a,b)=>sort==='name'?a.full_name.localeCompare(b.full_name):sort==='oldest'?a.created_at.localeCompare(b.created_at):b.created_at.localeCompare(a.created_at));const pages=Math.max(1,Math.ceil(filteredRows.length/size));page=Math.min(page,pages-1);$('participantRows').replaceChildren();for(const p of filteredRows.slice(page*size,(page+1)*size)){const tr=node('tr');const who=node('td');const open=node('button',p.full_name,'participant-open');open.type='button';open.onclick=()=>window.openParticipantEditor(p,domains,load);who.append(open,node('small',email(p)));tr.append(who,node('td',years[p.academic_year||'UNKNOWN']||'Unconfirmed'),node('td',prefs(p).map(x=>x.preference_rank+'. '+name(x.domain_id)).join(' · ')),node('td',name(p.current_domain_id)));const status=node('td');status.append(node('span',p.archived_at?'ARCHIVED':p.application_status,'status-badge '+(p.archived_at?'archived':p.application_status.toLowerCase())));tr.append(status,node('td',dateFmt.format(new Date(p.created_at))));$('participantRows').append(tr);}$('directoryStatus').textContent=filteredRows.length+' of '+rows.length+' participants'+(!filteredRows.length?' · No matching records':'');$('pageInfo').textContent='Page '+(page+1)+' of '+pages;$('prevPage').disabled=page===0;$('nextPage').disabled=page>=pages-1;for(const id of ['exportParticipantsCsv','exportParticipantsXlsx','exportParticipantsPdf'])$(id).disabled=!fresh||!filteredRows.length||(id==='exportParticipantsPdf'&&pdfExportBusy);}
function updateEvent(){ $('registrationState').textContent=event?event.registration_open?'REGISTRATION OPEN':'REGISTRATION CLOSED':'EVENT INACTIVE';$('registrationToggle').textContent=event?.registration_open?'Close registrations':'Open registrations';$('registrationToggle').disabled=busy||!event;$('registrationToggle').classList.toggle('danger',!!event?.registration_open);}
function setBusy(v){busy=v;$('refreshData').disabled=v;$('directoryRefresh').disabled=v;updateEvent();}
async function load(){if(busy)return;setBusy(true);$('dataStatus').textContent='Loading live data…';$('directoryStatus').textContent='Loading participants…';try{const r=await fetch('/api/admin/participants',{cache:'no-store'});if(!r.ok)throw Error('Unable to load participant data ('+r.status+').');const d=await r.json();event=d.event;domains=d.domains;rows=d.participants;fresh=true;options('trackFilter','All preferences',domains.map(d=>[d.id,d.name]));options('assignedFilter','All allocations',[['NONE','Unassigned'],...domains.map(d=>[d.id,d.name])]);analytics();directory();loadEvaluationAnalytics();$('dataStatus').textContent='Updated '+dateFmt.format(new Date());}catch(e){fresh=false;rows=[];directory();$('dataStatus').textContent=e.message;$('directoryStatus').textContent=e.message+' Refresh to retry.';}finally{setBusy(false);}}
async function toggle(){if(busy||!event)return;const open=!event.registration_open;if(!confirm((open?'Open':'Close')+' registrations for '+event.name+'?'))return;setBusy(true);try{const r=await fetch('/api/admin/registration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventId:event.id,open})});if(!r.ok)throw Error('Registration update failed ('+r.status+').');event=(await r.json()).event;$('dataStatus').textContent='Registration status saved.';}catch(e){$('dataStatus').textContent=e.message;}finally{setBusy(false);}}
function exportRows(type){if(!fresh||!filteredRows.length)return;const header=['Name','DAU email','Student ID','Academic year','Status','Allocated track','Preference 1','Preference 2','Preference 3','Preference 4','Registered (IST)'];return window.wocExport[type]('woc-participants',[header,...filteredRows.map(p=>[p.full_name,email(p),email(p).split('@')[0],years[p.academic_year||'UNKNOWN'],p.archived_at?'ARCHIVED':p.application_status,name(p.current_domain_id),...Array.from({length:4},(_,i)=>{const x=prefs(p).find(x=>x.preference_rank===i+1);return x?name(x.domain_id):'';}),dateFmt.format(new Date(p.created_at))])]);}
$('exportParticipantsCsv').onclick=()=>exportRows('csv');$('exportParticipantsXlsx').onclick=()=>exportRows('xlsx');

$('exportParticipantsPdf').onclick=async()=>{
    if(pdfExportBusy||!fresh||!filteredRows.length)return;

    const button=$('exportParticipantsPdf');
    const status=$('pdfExportStatus');
    const count=filteredRows.length;

    pdfExportBusy=true;
    button.disabled=true;
    button.setAttribute('aria-busy','true');
    button.textContent='Generating PDF…';

    status.dataset.state='busy';
    status.textContent='Preparing PDF for '+count+' participants…';

    try{
        await exportRows('pdf');

        status.dataset.state='success';
        status.textContent='PDF download started.';
    }catch(error){
        console.error('PDF export failed',error);
        status.dataset.state='error';
        status.textContent='PDF generation failed. Please try again.';
    }finally{
        pdfExportBusy=false;
        button.removeAttribute('aria-busy');
        button.textContent='Export filtered PDF';
        button.disabled=!fresh||!filteredRows.length;
    }
};

async function loadEvaluationAnalytics(){const target=$('evaluationAnalytics'),status=$('evaluationAnalyticsStatus');status.textContent='Loading evaluation statistics…';try{const r=await fetch('/api/admin/workspace/submissions',{cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();target.replaceChildren();for(const track of domains){const box=node('section');box.append(node('h3',track.name));const eligible=rows.filter(p=>!p.archived_at&&p.application_status==='APPROVED'&&p.current_domain_id===track.id);for(const stage of ['MID','FINAL']){const all=d.submissions.filter(s=>s.domain_id===track.id&&s.evaluation_windows?.stage===stage);const done=new Set(all.map(s=>s.participant_id));const count=eligible.filter(p=>done.has(p.id)).length;box.append(node('p',stage+' · '+count+' / '+eligible.length+' currently allocated · '+all.length+' total receipts'));}target.append(box);}status.textContent='Submission counts, not weekly completion.';}catch{target.replaceChildren();status.textContent='Evaluation statistics unavailable.';}}
function route(){const visible=location.hash==='#participants'&&!$('hq').hidden;$('directory').hidden=!visible;if(visible)$('placeholder').hidden=true;}
options('yearFilter','All years',Object.entries(years));options('statusFilter','All statuses',['PENDING','APPROVED','REJECTED','ARCHIVED'].map(x=>[x,x]));for(const id of ['participantSearch','yearFilter','statusFilter','trackFilter','preferenceRankFilter','assignedFilter','sortParticipants'])$(id).addEventListener(id==='participantSearch'?'input':'change',()=>{page=0;directory();});
$('prevPage').onclick=()=>{page--;directory();};$('nextPage').onclick=()=>{page++;directory();};$('refreshData').onclick=load;$('directoryRefresh').onclick=load;$('registrationToggle').onclick=toggle;
window.addEventListener('hashchange',()=>queueMicrotask(route));const obs=new MutationObserver(()=>{if(!$('hq').hidden){obs.disconnect();route();load();}});if($('hq').hidden)obs.observe($('hq'),{attributes:true,attributeFilter:['hidden']});else{route();load();}
})();