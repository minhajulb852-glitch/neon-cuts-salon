const crypto=require('crypto');
const fail=(m,c=400)=>Object.assign(new Error(m),{status:c});
// minutes each waiting booking has until the single chair is free for it
function waits(rows,now=Date.now()){
  const s=rows.find(r=>r.status==='serving');
  let t=s?Math.max(1,Math.ceil(s.minutes-(now-new Date(s.started))/60000)):0;
  return rows.filter(r=>r.status==='waiting').map((r,i)=>{const w={...r,position:i+1,wait:t};t+=r.minutes;return w;});
}
const phone=p=>{const d=String(p||'').replace(/\D/g,'').slice(-10);if(!/^[6-9]\d{9}$/.test(d))throw fail('Enter a valid 10-digit mobile number');return d;};
const hash=(p,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+crypto.scryptSync(p,salt,32).toString('hex');
const same=(a,b)=>a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const verify=(p,h)=>same(hash(String(p),h.split(':')[0]),h);
const sign=(key,ms=8*36e5)=>{const e=String(Date.now()+ms);return e+'.'+crypto.createHmac('sha256',key).update(e).digest('hex');};
const check=(tok,key)=>{const[e,s]=String(tok).split('.');return +e>Date.now()&&!!s&&same(s,crypto.createHmac('sha256',key).update(e).digest('hex'));};
module.exports={fail,waits,phone,hash,verify,sign,check,same};
