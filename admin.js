const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
let token=sessionStorage.t||'',first=true;
async function call(url,body){const r=await fetch(url,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:token},body:body&&JSON.stringify(body)});
  if(r.status===401&&token){token=sessionStorage.t='';$('#panel').hidden=true;$('#login').hidden=false;}
  if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Request failed');return r;}
async function act(url,body){try{await call('/api/admin/'+url,body);await load();}catch(e){alert(e.message)}}
async function load(){
  if(!token)return;const d=await(await call('/api/admin/data')).json(),s=d.serving;
  $('#panel').hidden=false;$('#login').hidden=true;
  $('#chair').innerHTML=s?`<small>Chair occupied</small><b>${s.token}</b><p>${esc(s.name)}, ${esc(s.service)}</p><button data-a="complete" data-id="${s.id}">Complete service</button> <button data-a="cancel" data-id="${s.id}">Cancel booking</button>`:'<small>Chair available</small><button data-a="next">Start service</button>';
  $('#queue').innerHTML='<h2>Waiting</h2>'+(d.queue.map(x=>`<p>Token ${x.token}: ${esc(x.name)}, ${x.phone}, ${x.wait} min <button data-a="cancel" data-id="${x.id}">Cancel</button></p>`).join('')||'<p>The queue is empty.</p>');
  $('#stats').innerHTML='<h2>Business</h2>'+Object.entries(d.stats).map(([k,v])=>`<p>${k}: ${v.served} served, ₹${v.earned}, ${v.cancelled} cancelled</p>`).join('')+'<h2>Popular services</h2>'+d.popular.map(p=>`<p>${esc(p.service)}: ${p.n}</p>`).join('')+'<h2>Customers</h2>'+d.customers.map(c=>`<p>${esc(c.name)}, ${c.phone}: ${c.visits} visits, ${c.points} points</p>`).join('')+`<h2>WhatsApp</h2><p>${d.whatsapp}</p>`+d.messages.map(m=>`<p>Booking ${m.booking} ${m.kind}: ${esc(m.result)}</p>`).join('');
  $('#pause').textContent=d.settings.paused==='yes'?'Resume queue':'Pause queue';$('#pause').dataset.on=d.settings.paused;
  $('#history').innerHTML='<h2>Booking history</h2>'+d.history.map(x=>`<p>${x.day}, token ${x.token}: ${esc(x.name)}, ${esc(x.service)}, ${x.status}</p>`).join('');
  const sel=$('#walk select'),old=sel.value;sel.innerHTML=d.services.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('');if(old)sel.value=old;
  if(first||d.services.length!==document.querySelectorAll('#services form').length){first=false;const f=$('#hours');f.open.value=d.settings.open;f.close.value=d.settings.close;f.closed.checked=d.settings.closed==='yes';
    $('#services').innerHTML='<h2>Prices and minutes</h2>'+d.services.map(v=>`<form data-id="${v.id}"><label>${esc(v.name)}</label><input type="number" name="price" value="${v.price}"><input type="number" name="minutes" value="${v.minutes}"><button>Save service</button></form>`).join('');}
}
document.onclick=e=>{const d=e.target.dataset;if(d.a&&(d.a!=='cancel'||confirm('Cancel this booking?')))act(d.a,{id:d.id});};
document.onsubmit=async e=>{e.preventDefault();const f=e.target,b=Object.fromEntries(new FormData(f));
  if(f.id==='login'){try{token=sessionStorage.t=(await(await call('/api/login',b)).json()).token;f.reset();load();}catch(x){alert(x.message)}return;}
  if(f.id==='walk')return act('walkin',b);
  if(f.id==='hours')return act('settings',{...b,closed:'closed'in b});
  if(f.id==='pass'){await act('password',b);return f.reset();}
  if(f.id==='newsvc'){await act('service/new',b);return f.reset();}
  act('service',{id:+f.dataset.id,price:+b.price,minutes:+b.minutes});};
$('#pause').onclick=e=>act('pause',{paused:e.target.dataset.on!=='yes'});
$('#csv').onclick=async()=>{const a=document.createElement('a');a.href=URL.createObjectURL(await(await call('/api/admin/report')).blob());a.download='neon-cuts-report.csv';a.click();};
$('#share').onclick=()=>navigator.share?navigator.share({url:location.origin}):prompt('Booking link',location.origin);
new EventSource('/events').onmessage=load;load();
