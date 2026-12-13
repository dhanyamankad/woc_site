// Adapter for the stable V3.9 scene entry. Fail closed if the expected form code changes.
export function upgradeRegistrationFrontend(html: string): string {
  if (!html.includes("const selects=ids.map") || !html.includes('id="regForm"')) return html;
  const changes: [string,string][] = [
    ['const selects=ids.map', `const yearField=document.createElement('div');yearField.className='academic-year-field';const yearLabel=document.createElement('label');yearLabel.htmlFor='academicYear';yearLabel.textContent='Academic year';const year=document.createElement('select');year.id='academicYear';year.name='academicYear';year.required=true;year.append(new Option('Select your academic year',''));[['FIRST','First Year'],['SECOND','Second Year'],['THIRD','Third Year'],['FINAL','Final Year'],['MASTERS','Masters']].forEach(([value,label])=>year.append(new Option(label,value)));const yearHint=document.createElement('p');yearHint.className='auth-note';yearHint.setAttribute('aria-live','polite');yearField.append(yearLabel,year,yearHint);pref.before(yearField);let detectedEmail='';function detectYear(){const email=user?.email||'';if(email===detectedEmail)return;detectedEmail=email;const m=email.match(/^([0-9]{4})[0-9]{5}@dau[.]ac[.]in$/i);year.value=({'2026':'FIRST','2025':'SECOND','2024':'THIRD','2023':'FINAL'})[m?.[1]]||'';}const selects=ids.map`],
    ['function refresh(){const v=selects.map(s=>s.value);selects.forEach((s,i)=>[...s.options].forEach(o=>o.disabled=!!o.value&&v.some((x,j)=>i!==j&&x===o.value)));submit.disabled=busy||registrationOpen!==true||!user||!form.elements.namedItem(\'name\').value.trim()||v.some(x=>!x)||new Set(v).size!==4}', `function activeSelects(){return selects.slice(0,year.value==='FIRST'?4:3)}function refresh(){detectYear();const first=year.value==='FIRST',active=activeSelects();selects.forEach((s,i)=>{const visible=i<active.length;s.parentElement.hidden=!visible;s.disabled=!visible;s.required=visible;if(!visible||(!first&&s.value==='python'))s.value='';const python=[...s.options].find(o=>o.value==='python');if(python)python.hidden=!first;});const v=active.map(s=>s.value);active.forEach((s,i)=>[...s.options].forEach(o=>o.disabled=(!first&&o.value==='python')||(!!o.value&&v.some((x,j)=>i!==j&&x===o.value))));yearHint.textContent=first?'If you belong to a Master’s degree, choose Masters from the dropdown.':'Check your academic year before submitting. Registration cannot be edited afterwards.';yearHint.classList.toggle('year-alert',first);submit.disabled=busy||registrationOpen!==true||!user||!year.value||!form.elements.namedItem('name').value.trim()||v.some(x=>!x)||new Set(v).size!==active.length}`],
    ["Rank all four tracks in order of preference.", "Confirm your academic year and rank your eligible tracks."],
    ['preferences:selects.map(s=>s.value)', 'academicYear:year.value,preferences:activeSelects().map(s=>s.value)']
  ];
  let updated=html;
  for(const [before,after] of changes){
    if(!updated.includes(before))throw new Error('Registration frontend adapter: expected markup not found.');
    updated=updated.replace(before,()=>after);
  }
  return updated;
}
