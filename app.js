const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
async function api(url,opt={}){const r=await fetch(url,{...opt,headers:{'Content-Type':'application/json',...opt.headers}}),d=await r.json();if(!r.ok)throw Error(d.error);return d;}
// device keeps only booking keys; records live in PostgreSQL
const keys=()=>{try{return JSON.parse(localStorage.nc||'[]')}catch{return[]}};
async function load(){
  const s=await api('/api/state');
  $('#status').textContent=`${s.open?'Open now':'Closed'}, ${s.hours}. Chair ${s.chair.toLowerCase()}.`;
  $('#serving').textContent=s.serving??'–';
  $('#info').textContent=`Next token: ${s.next??'none'}. ${s.queue.length} waiting. New booking wait: about ${s.newWait} min.`;
  const sel=$('select'),old=sel.value;
  sel.innerHTML=s.services.map(v=>`<option value="${v.id}">${esc(v.name)}, ₹${v.price}, ${v.minutes} min</option>`).join('');if(old)sel.value=old;
  const list=await Promise.all(keys().slice(0,10).map(k=>api('/api/booking/'+k.id,{headers:{'x-secret':k.secret}}).then(b=>({...b,secret:k.secret})).catch(()=>null)));
  $('#mine').innerHTML='<h2>My bookings</h2>'+(list.filter(Boolean).map(b=>{const w=b.status==='waiting'&&s.queue.find(x=>x.token===b.token);
    return`<p>Token ${b.token}, ${esc(b.service)}, ${b.day}: ${b.status}${w?`. Position ${w.position}, about ${w.wait} min <button data-id="${b.id}" data-key="${b.secret}">Cancel booking</button>`:''}</p>`}).join('')||'<p>Book below to get your token.</p>')+(list.find(Boolean)?`<p>Loyalty points: ${list.find(Boolean).points}</p>`:'');
}
$('#mine').onclick=async e=>{const d=e.target.dataset;if(!d.id)return;try{await api(`/api/booking/${d.id}/cancel`,{method:'POST',headers:{'x-secret':d.key}});}catch(x){alert(x.message)}load();};
$('#f').onsubmit=async e=>{e.preventDefault();const f=e.target,body=Object.fromEntries(new FormData(f));body.whatsapp=f.whatsapp.checked;
  try{const b=await api('/api/book',{method:'POST',body:JSON.stringify(body)});try{localStorage.nc=JSON.stringify([b,...keys()])}catch{}alert('Your token is '+b.token);f.reset();load();}catch(x){alert(x.message)}};
new EventSource('/events').onmessage=load;load();setInterval(load,60000);
