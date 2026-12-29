// إيرادات الكرت اليومي من سندات قبض نوع فاتورة عند غياب فواتير مقفلة، دون تكرار مع المقفلة.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass=0, fail=0; const check=(n,ok,d='')=>{ ok?pass++:fail++; console.log(`${ok?'PASS':'FAIL'} ${n}${ok?'':' :: '+d}`); };
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'daily-receipt-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json']) fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
fs.symlinkSync(path.join(repo,'node_modules'),path.join(tmp,'node_modules'),'dir');
const PORT=18198, BASE=`http://127.0.0.1:${PORT}`;
const env={...process.env,PORT:String(PORT)}; delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const server=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
let log=''; server.stdout.on('data',d=>log+=d); server.stderr.on('data',d=>log+=d);
let token='';
async function req(m,p,b){const r=await fetch(BASE+p,{method:m,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:b===undefined?undefined:JSON.stringify(b)});const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}return{status:r.status,data:d}}
try{
 for(let i=0;i<60;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)break}catch{} await new Promise(r=>setTimeout(r,500))}
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'عنوان وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 r=await req('POST','/api/login',{username:'admin',password:'FakePass123'}); token=r.data.token||r.data.access_token||'';
 check('login',!!token,JSON.stringify(r.data).slice(0,200));
 // سندات 2026-12-28 بمجاميع Day-28: شبكة 6891.19 تحويل 1138.50 إجمالي 8029.69
 const receipts=[['5755',115,'card'],['5756',284.05,'card'],['5757',1022.35,'card'],['5758',150,'card'],['5759',1268.16,'card'],['5760',1500,'card'],['5761',1138.5,'transfer'],['5762',287.5,'card'],['5763',1861.63,'card'],['5764',402.5,'card']];
 for(const [num,amount,method] of receipts){
   r=await req('POST','/api/cash-box',{entry_type:'receipt',payment_method:method,amount,category:'فاتورة',description:`فاتورة ${num} عميل وهمي ميكانيكا 100`,customer_name:'عميل وهمي '+num,entry_date:'2026-12-28'});
   check('receipt '+num,r.status===200,JSON.stringify(r.data));
 }
 r=await req('GET','/api/reports/daily-card?date=2026-12-28');
 check('receipt rows shown',Array.isArray(r.data.rows)&&r.data.rows.length===10,JSON.stringify(r.data.rows&&r.data.rows.length));
 check('receipt grand 8029.69',Number(r.data.totals.grand)===8029.69,JSON.stringify(r.data.totals));
 check('receipt card/transfer',Number(r.data.totals.card)===6891.19&&Number(r.data.totals.transfer)===1138.5,JSON.stringify(r.data.totals));
 check('receipt vat inside total',Math.abs(Number(r.data.totals.vat)-1047.35)<0.02,JSON.stringify(r.data.totals));
 r=await req('POST','/api/employees',{name:'فني وهمي',username:'fake_tech',password:'FakePass123',specialty:'mechanic',role:'technician'});
 const techId=r.data&&r.data.id; check('employee',!!techId,JSON.stringify(r.data));
 // فاتورة مقفلة اليوم + سندها التلقائي لا يتكرر، وسند مستقل يظهر
 const today=new Date(); const ds=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
 r=await req('POST','/api/inspections',{inspector_id:techId,customer_name:'عميل مقفل وهمي',customer_phone:'0500000000',car_type:'CX 9',items:[{category:'ميكانيكا',service_description:'خدمة وهمية',quantity:1,price:1000,total:1000,item_type:'labor',work_type:'mechanic',technician_id:techId}],total_amount:1000,vat_amount:150,final_amount:1150,status:'job_order'});
 const cardId=r.data&&r.data.id; check('create card',!!cardId,JSON.stringify(r.data));
 r=await req('POST',`/api/inspections/${cardId}/close-invoice`,{received_amount:1150,payments:{cash:1150},idempotency_key:'daily-receipt-close'});
 check('close invoice',r.status===200,JSON.stringify(r.data));
 r=await req('POST','/api/cash-box',{entry_type:'receipt',payment_method:'card',amount:230,category:'فاتورة',description:'فاتورة 9999 عميل مستقل وهمي',customer_name:'عميل مستقل وهمي',entry_date:ds});
 check('independent receipt',r.status===200,JSON.stringify(r.data));
 r=await req('GET','/api/reports/daily-card?date='+ds);
 check('locked plus independent only',r.data.rows.length===2,JSON.stringify(r.data.rows.map(x=>[x.invoice_number,x.grand,x.source])));
 check('no double count grand 1380',Number(r.data.totals.grand)===1380,JSON.stringify(r.data.totals));
}catch(e){fail++;console.log('FAIL harness :: '+(e.stack||e))}
finally{server.kill('SIGTERM');console.log(`RESULT pass=${pass} fail=${fail}`);if(fail)console.log(log.slice(-2000));process.exit(fail?1:0)}
