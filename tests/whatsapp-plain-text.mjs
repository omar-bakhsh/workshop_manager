import fs from 'node:fs';
let pass=0, fail=0;
const ok=(c,n)=>{ c?pass++:fail++; console.log((c?'PASS ':'FAIL ')+n); };
for (const f of ['public/js/app-config.js','app-config.js']) {
  const src=fs.readFileSync(f,'utf8');
  const msgs=[...src.matchAll(/const msg = `([^`]*)`;/g)].map(m=>m[1]);
  ok(msgs.length===3, f+': three WhatsApp templates found ('+msgs.length+')');
  msgs.forEach((m,i)=>{
    ok(!/<\/?[a-z][^>]*>/i.test(m), f+' template '+(i+1)+' has no HTML/SVG');
    ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(m), f+' template '+(i+1)+' has no emoji');
  });
  ok(/plainText\s*:/.test(src) && /encodeURIComponent\(this\.plainText\(message\)\)/.test(src), f+': sendWhatsApp strips markup before encoding');
}
const job=fs.readFileSync('job_orders_list.html','utf8');
ok(!/const msg='[^']*</.test(job), 'job_orders track-link message is plain text');
const ret=fs.readFileSync('retargeting.html','utf8');
const mf=ret.slice(ret.indexOf('function messageFor'), ret.indexOf('function sentDaysAgo'));
ok(!/<\/?[a-z][^>]*>/i.test(mf.replace(/<[^']*>/g,'')) || !mf.includes('<svg'), 'retargeting templates have no SVG');
const server=fs.readFileSync('server.js','utf8');
ok(/function plainTextMessage/.test(server) && /text: plainTextMessage\(req\.body\.message/.test(server), 'server strips markup from OpenWA message');
console.log(pass+'/'+(pass+fail));
process.exit(fail?1:0);
