const express=require('express'),fs=require('fs'),path=require('path'),crypto=require('crypto'),QR=require('qrcode');
const rate=require('express-rate-limit'),{Pool}=require('pg');
const L=require('./logic');
const E=process.env,TZ=E.SALON_TZ||'Asia/Kolkata';
if(!E.DATABASE_URL||String(E.SESSION_SECRET).length<24)throw new Error('Set DATABASE_URL and SESSION_SECRET (24+ characters)');
const pool=new Pool({connectionString:E.DATABASE_URL});
const q=async(s,p,c=pool)=>(await c.query(s,p)).rows;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:TZ}).format(new Date());
const clock=()=>new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).format(new Date());
async function tx(fn){const c=await pool.connect();try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(1)');const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
const settings=async()=>Object.fromEntries((await q('SELECT * FROM settings')).map(r=>[r.key,r.value]));
const active=()=>q(`SELECT b.*,c.name FROM bookings b JOIN customers c USING(phone) WHERE status='serving' OR (status='waiting' AND day=$1) ORDER BY day,token`,[today()]);
const waReady=()=>!!(E.WHATSAPP_TOKEN&&E.WHATSAPP_PHONE_ID);
async function notify(b,kind){
  if(!b.whatsapp)return;
  const claim=await q(`INSERT INTO messages VALUES($1,$2,'pending') ON CONFLICT DO NOTHING RETURNING 1`,[b.id,kind]);
  if(!claim.length)return;
  let result='not configured';
  if(waReady())try{
    const r=await fetch(`https://graph.facebook.com/${E.WHATSAPP_API_VERSION||'v23.0'}/${E.WHATSAPP_PHONE_ID}/messages`,{method:'POST',signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+E.WHATSAPP_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify({messaging_product:'whatsapp',to:'91'+b.phone,type:'template',template:{name:'nc_'+kind,language:{code:E.WHATSAPP_LANG||'en'},components:[{type:'body',parameters:[b.name,String(b.token)].map(text=>({type:'text',text}))}]}})});
    result=r.ok?'accepted by WhatsApp':'failed: '+((await r.json()).error?.message||r.status);
  }catch(e){result='failed: '+e.message;}
  await q('UPDATE messages SET result=$3 WHERE booking=$1 AND kind=$2',[b.id,kind,result]);
}
const live=new Set();
async function changed(){
  for(const r of live)r.write('data: update\n\n');
  const w=L.waits(await active());
  if(w[0])await notify(w[0],'soon');
}
const after=(b,kind)=>{notify(b,kind).then(changed).catch(console.error);};
async function book(body,walkIn){
  const name=String(body.name||'').trim().slice(0,40),ph=L.phone(body.phone);
  if(name.length<2)throw L.fail('Enter your name');
  const s=await settings(),now=clock();
  if(!walkIn&&s.paused==='yes')throw L.fail('Online booking is paused. Please try again shortly.');
  if(!walkIn&&(s.closed==='yes'||now<s.open||now>=s.close))throw L.fail(`The salon is closed. Hours: ${s.open} to ${s.close}`);
  return tx(async c=>{
    await q(`UPDATE bookings SET status='cancelled' WHERE status='waiting' AND day<$1`,[today()],c);
    const[v]=await q('SELECT * FROM services WHERE id=$1',[body.service|0],c);
    if(!v)throw L.fail('Choose a service');
    if((await q(`SELECT 1 FROM bookings WHERE phone=$1 AND status IN('waiting','serving')`,[ph],c)).length)throw L.fail('This number already has an active booking',409);
    await q('INSERT INTO customers(phone,name) VALUES($1,$2) ON CONFLICT(phone) DO NOTHING',[ph,name],c);
    const[b]=await q(`INSERT INTO bookings(day,token,phone,service,price,minutes,secret,whatsapp) SELECT $1::date,COALESCE(MAX(token),0)+1,$2,$3,$4,$5,$6,$7 FROM bookings WHERE day=$1::date RETURNING *`,
      [today(),ph,v.name,v.price,v.minutes,crypto.randomBytes(16).toString('hex'),body.whatsapp===true],c);
    return{...b,name};
  });
}
const app=express();
app.set('trust proxy',1);
app.use(express.json({limit:'10kb'}));
const h=fn=>(req,res)=>fn(req,res).then(d=>d===undefined||res.json(d)).catch(e=>{if(!e.status)console.error(e);res.status(e.status||500).json({error:e.status?e.message:'Server error, try again'});});
const limit=n=>rate({windowMs:15*60000,limit:n});
// only these files are public
for(const f of['index.html','admin.html','app.js','common.js','customer.js','admin.js','style.css'])app.get(f==='index.html'?['/','/index.html']:'/'+f,(r,res)=>res.sendFile(path.join(__dirname,f)));
app.get('/api/state',h(async()=>{
  const rows=await active(),s=await settings(),now=clock(),serving=rows.find(r=>r.status==='serving'),w=L.waits(rows);
  const[{n:done}]=await q(`SELECT count(*)::int n FROM bookings WHERE status='done' AND day=$1`,[today()]);
  const left=serving?Math.max(1,Math.ceil(serving.minutes-(Date.now()-new Date(serving.started))/60000)):0;
  const level=Math.min(4,Math.ceil(w.length/1.5)),mask=n=>n.slice(0,2)+'••';
  const view={salonId:'neon',salonName:'Neon Cuts Salon',openingHours:`${s.open} - ${s.close}`,isOpen:s.paused!=='yes'&&s.closed!=='yes'&&now>=s.open&&now<s.close,
    chairsTotal:1,chairsBusy:serving?1:0,chairsFree:serving?0:1,chairs:[{n:1,active:true,token:serving?.token||null,service:serving?.service,remainingMin:left}],
    waitingCount:w.length,currentToken:serving?.token||null,servingTokens:serving?[serving.token]:[],nextToken:w[0]?.token||null,servedToday:done,
    rush:{level,label:['No Waiting','Low Rush','Moderate','Busy','Very Busy'][level]},whatsappEnabled:waReady()};
  const estimatedWait=w.length?w.at(-1).wait+w.at(-1).minutes:left;
  return{...view,estimatedWait,open:s.paused!=='yes'&&s.closed!=='yes'&&now>=s.open&&now<s.close,hours:`${s.open} to ${s.close}`,chair:serving?'Occupied':'Available',serving:serving?.token||null,next:w[0]?.token||null,
    queue:w.map(x=>({token:x.token,position:x.position,wait:x.wait,eta:x.wait,service:x.service,name:mask(x.name)})),newWait:w.length?w.at(-1).wait+w.at(-1).minutes:serving?L.waits([serving,{status:'waiting',minutes:0}])[0].wait:0,
    services:await q('SELECT * FROM services ORDER BY id')};
}));
app.get('/events',(req,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});res.write(':ok\n\n');live.add(res);const t=setInterval(()=>res.write(':ping\n\n'),25000);req.on('close',()=>{clearInterval(t);live.delete(res);});});
app.post('/api/book',limit(10),h(async req=>{const b=await book(req.body,false);after(b,'booked');return{id:b.id,secret:b.secret,token:b.token};}));
const owned=async req=>{const[b]=await q('SELECT b.*,c.name,c.points FROM bookings b JOIN customers c USING(phone) WHERE id=$1',[req.params.id|0]);if(!b||!L.same(b.secret,String(req.headers['x-secret']||'')))throw L.fail('Booking not found',404);return b;};
app.get('/api/booking/:id',h(async req=>{const b=await owned(req);return{id:b.id,token:b.token,day:b.day.toLocaleDateString('en-CA'),service:b.service,status:b.status,points:b.points,...(w=>w?{position:w.position,ahead:w.position-1,eta:w.wait}:{})(L.waits(await active()).find(x=>x.id===b.id))};}));
app.post('/api/booking/:id/cancel',h(async req=>{const b=await owned(req);if(!(await q(`UPDATE bookings SET status='cancelled' WHERE id=$1 AND status='waiting' RETURNING 1`,[b.id])).length)throw L.fail('Only a waiting booking can be cancelled');after(b,'cancelled');await changed();return{ok:true};}));
const pw=async()=>(await q(`SELECT value FROM settings WHERE key='admin'`))[0].value;
app.post('/api/login',limit(8),h(async req=>{const p=await pw();if(!L.verify(req.body.password,p))throw L.fail('Wrong password',401);return{token:L.sign(E.SESSION_SECRET+p)};}));
const admin=express.Router();
admin.use(async(req,res,next)=>{try{if(L.check(req.headers.authorization,E.SESSION_SECRET+await pw()))return next();res.status(401).json({error:'Log in again'});}catch(e){next(e);}});
admin.get('/data',h(async()=>{
  const since=n=>q(`SELECT count(*) FILTER(WHERE status='done')::int served,COALESCE(sum(price) FILTER(WHERE status='done'),0)::int earned,count(*) FILTER(WHERE status='cancelled')::int cancelled FROM bookings WHERE day>$1::date-$2::int`,[today(),n]).then(r=>r[0]);
  return{queue:L.waits(await active()),serving:(await active()).find(r=>r.status==='serving')||null,settings:{...await settings(),admin:undefined},
    stats:{Today:await since(1),'7 days':await since(7),'30 days':await since(30)},
    popular:await q(`SELECT service,count(*)::int n FROM bookings WHERE status='done' GROUP BY 1 ORDER BY 2 DESC`),
    customers:await q('SELECT name,phone,visits,points FROM customers ORDER BY visits DESC LIMIT 100'),
    services:await q('SELECT * FROM services ORDER BY id'),
    history:await q('SELECT day::text,token,name,service,status FROM bookings JOIN customers USING(phone) ORDER BY id DESC LIMIT 50'),
    whatsapp:waReady()?'Credentials set':'Not configured: add WHATSAPP_TOKEN and WHATSAPP_PHONE_ID on the server',
    messages:await q('SELECT booking,kind,result FROM messages ORDER BY at DESC LIMIT 10')};
}));
admin.post('/walkin',h(async req=>{const b=await book(req.body,true);await changed();return{token:b.token};}));
const paused=async()=>(await settings()).paused==='yes';
admin.post('/pause',h(async req=>{await q(`UPDATE settings SET value=$1 WHERE key='paused'`,[req.body.paused?'yes':'no']);await changed();return{ok:true};}));
admin.post('/service/new',h(async req=>{const name=String(req.body.name||'').trim().slice(0,40),price=req.body.price|0,minutes=req.body.minutes|0;
  if(!name||price<0||minutes<5||minutes>480)throw L.fail('Check name, price and minutes');await q('INSERT INTO services(name,price,minutes) VALUES($1,$2,$3) ON CONFLICT(name) DO NOTHING',[name,price,minutes]);await changed();return{ok:true};}));
admin.post('/next',h(async()=>{
  if(await paused())throw L.fail('Resume the queue first',409);
  const b=await tx(async c=>{
    if((await q(`SELECT 1 FROM bookings WHERE status='serving'`,[],c)).length)throw L.fail('The chair is occupied',409);
    return start(c);
  });
  if(!b)throw L.fail('Nobody is waiting');
  after(b,'ready');await changed();return{ok:true};
}));
async function start(c){
  const[b]=await q(`UPDATE bookings SET status='serving',started=now() WHERE id=(SELECT id FROM bookings WHERE status='waiting' AND day=$1 ORDER BY token LIMIT 1) RETURNING *`,[today()],c);
  if(b)b.name=(await q('SELECT name FROM customers WHERE phone=$1',[b.phone],c))[0].name;
  return b;
}
admin.post('/complete',h(async req=>{
  const n=await tx(async c=>{
    const[d]=await q(`UPDATE bookings SET status='done',finished=now() WHERE id=$1 AND status='serving' RETURNING *`,[req.body.id|0],c);
    if(!d)throw L.fail('Already completed',409);
    await q('UPDATE customers SET visits=visits+1,points=points+$2 WHERE phone=$1',[d.phone,Math.floor(d.price/100)],c);
    return (await paused())?null:start(c);
  });
  if(n)after(n,'ready');await changed();return{ok:true};
}));
admin.post('/cancel',h(async req=>{const[b]=await q(`UPDATE bookings b SET status='cancelled' FROM customers c WHERE c.phone=b.phone AND b.id=$1 AND status IN('waiting','serving') RETURNING b.*,c.name`,[req.body.id|0]);if(!b)throw L.fail('Not active');after(b,'cancelled');await changed();return{ok:true};}));
admin.post('/settings',h(async req=>{const{open,close,closed}=req.body,t=/^([01]\d|2[0-3]):[0-5]\d$/;if(!t.test(open)||!t.test(close)||open>=close)throw L.fail('Use 24-hour times, opening before closing');
  for(const[k,v]of Object.entries({open,close,closed:closed?'yes':'no'}))await q('UPDATE settings SET value=$2 WHERE key=$1',[k,v]);await changed();return{ok:true};}));
admin.post('/service',h(async req=>{const{id,price,minutes}=req.body;if(!(price>=0&&price<100000&&minutes>=5&&minutes<=480))throw L.fail('Check price and duration');await q('UPDATE services SET price=$2,minutes=$3 WHERE id=$1',[id|0,price|0,minutes|0]);await changed();return{ok:true};}));
admin.post('/password',h(async req=>{const p=String(req.body.password||'');if(p.length<10)throw L.fail('Use at least 10 characters');await q(`UPDATE settings SET value=$1 WHERE key='admin'`,[L.hash(p)]);return{ok:true};}));
admin.get('/report',h(async(req,res)=>{const rows=await q(`SELECT day::text,token,name,phone,service,price,status FROM bookings JOIN customers USING(phone) ORDER BY day DESC,token`);
  const cell=v=>'"'+String(v).replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')+'"';
  res.type('text/csv').send(['day,token,name,phone,service,price,status',...rows.map(r=>Object.values(r).map(cell).join(','))].join('\n'));}));
app.use('/api/admin',admin);
app.get('/logo.png',(r,res)=>res.sendFile(path.join(__dirname,'logo.png')));
app.get('/admin',(r,res)=>res.redirect('/admin.html'));
app.get('/qr.png',h(async(req,res)=>{res.type('png').send(await QR.toBuffer(E.PUBLIC_URL||`${req.protocol}://${req.get('host')}/`,{width:1000,margin:3}));}));
(async()=>{
  await pool.query(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
  if(!(await q(`SELECT 1 FROM settings WHERE key='admin'`)).length){
    if(String(E.ADMIN_PASSWORD||'').length<10)throw new Error('Set ADMIN_PASSWORD (10+ characters) for first start');
    await q(`INSERT INTO settings VALUES('admin',$1)`,[L.hash(E.ADMIN_PASSWORD)]);
  }
  app.listen(E.PORT||3000,()=>console.log('Neon Cuts running'));
})().catch(e=>{console.error(e);process.exit(1);});
