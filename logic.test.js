const test=require('node:test'),assert=require('node:assert'),L=require('./logic');
test('one chair waiting time adds up',()=>{const w=L.waits([{status:'serving',minutes:30,started:new Date(0)},{status:'waiting',minutes:15},{status:'waiting',minutes:30}],10*60000);assert.deepStrictEqual(w.map(x=>x.wait),[20,35]);});
test('phone validation',()=>{assert.equal(L.phone('+91 98765 43210'),'9876543210');assert.throws(()=>L.phone('123'));});
test('password and session',()=>{const h=L.hash('long-password');assert(L.verify('long-password',h));assert(!L.verify('nope',h));assert(L.check(L.sign('k'),'k'));assert(!L.check(L.sign('k'),'other'));assert(!L.check(L.sign('k',-1),'k'));});
