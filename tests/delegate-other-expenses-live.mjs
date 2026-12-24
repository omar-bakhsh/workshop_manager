import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'delegate-other-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json'])fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
fs.symlinkSync(process.env.NODE_MODULES_DIR||path.join(repo,'node_modules'),path.join(tmp,'node_modules'),'dir');
const PORT=18191,BASE=`http://127.0.0.1:${PORT}`,env={...process.env,PORT:String(PORT)};
delete env.DB_HOST;delete env.DB_NAME;delete env.DB_USER;delete env.DB_PASSWORD;
const server=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
let pass=0,fail=0;const check=(n,ok,d='')=>{console.log((ok?'PASS ':'FAIL ')+n+(ok?'':' :: '+d));ok?pass++:fail++};
async function req(method,p,body,token=''){const r=await fetch(BASE+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const t=await r.text();let data;try{data=JSON.parse(t)}catch{data=t}return{status:r.status,data}}
async function login(u){const r=await req('POST','/api/login',{username:u,password:'FakePass123'});return r.data.token||''}
async function upload(token,type,amount,method,extra={}){const fd=new FormData();fd.append('file',new Blob(['fake-image'],{type:'image/jpeg'}),'fake.jpg');
 fd.append('receipt_type',type);fd.append('title',type+' — محل وهمي');fd.append('amount',String(amount));
 fd.append('supplier_name','محل وهمي');fd.append('purchase_date','2026-12-24');fd.append('payment_method',method);
 for(const [k,v] of Object.entries(extra))fd.append(k,String(v));
 const r=await fetch(BASE+'/api/receipts/upload',{method:'POST',headers:{Authorization:'Bearer '+token},body:fd});
 return{status:r.status,data:await r.json()};}
try{
 for(let i=0;i<60;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,500))}
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'عنوان وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 const admin=await login('admin');
 r=await req('POST','/api/sections',{name:'مندوب قطع وهمي',can_manage_parts:1},admin);const sectionId=r.data.id;
 const mk=async(name,username,role,section_id,specialty)=>(await req('POST','/api/employees',{name,username,password:'FakePass123',role,section_id,specialty},admin)).data.id;
 const delegateId=await mk('مندوب وهمي','fake_delegate','technician',sectionId,'parts');
 const receptionId=await mk('استقبال وهمي','fake_reception','reception',1,'reception');
 const delegate=await login('fake_delegate'),reception=await login('fake_reception');
 check('users',!!delegateId&&!!receptionId&&!!delegate&&!!reception);
 // غداء شبكة + محاولة ربط كرت يجب تجاهلها
 let up=await upload(delegate,'غداء',80,'card',{proposed_inspection_id:999});
 const lunchId=up.data.id;
 check('lunch-upload-no-job',up.status===200&&up.data.is_parts===false&&!up.data.proposed_inspection_id,JSON.stringify(up.data));
 r=await req('GET','/api/sys_notifications?mine=1',undefined,reception);
 check('reception-notified',r.data.some(n=>n.title==='مصروف مندوب آخر بانتظار التسجيل'&&String(n.message).includes('#delegate-expense-'+lunchId)),JSON.stringify(r.data));
 r=await req('GET','/api/sys_notifications?mine=1',undefined,admin);
 check('admin-notified',r.data.some(n=>n.title==='مصروف مندوب آخر بانتظار التسجيل'&&String(n.message).includes('#delegate-expense-'+lunchId)),JSON.stringify(r.data));
 r=await req('GET','/api/cash-box',undefined,admin);
 check('no-cash-before-register',!(r.data.entries||[]).some(e=>e.reference_type==='receipt_upload'&&Number(e.reference_id)===lunchId));
 r=await req('POST',`/api/receipts/${lunchId}/register-other-expense`,{},delegate);
 check('delegate-cannot-register',r.status===403,String(r.status));
 r=await req('POST',`/api/receipts/${lunchId}/register-other-expense`,{},reception);
 check('reception-registers-lunch',r.status===200&&r.data.category==='غداء'&&r.data.payment_method==='card'&&r.data.amount===80,JSON.stringify(r.data));
 r=await req('POST',`/api/receipts/${lunchId}/register-other-expense`,{},admin);
 check('second-register-blocked',r.status===409&&r.data.code==='EXPENSE_ALREADY_REGISTERED',JSON.stringify(r.data));
 r=await req('PUT',`/api/receipts/${lunchId}/review`,{status:'approved',note:'اعتماد لاحق وهمي'},admin);
 check('later-admin-approve-idempotent',r.status===200,JSON.stringify(r.data));
 r=await req('GET','/api/cash-box',undefined,admin);
 let entries=(r.data.entries||[]).filter(e=>e.reference_type==='receipt_upload'&&Number(e.reference_id)===lunchId);
 check('lunch-cash-once-card-account',entries.length===1&&Number(entries[0].signed_amount)===-80&&entries[0].category==='غداء'&&entries[0].payment_method==='card'&&entries[0].account==='card_pending',JSON.stringify(entries));
 r=await req('GET','/api/reports/daily-card?date=2026-12-24',undefined,reception);
 check('lunch-in-daily-card',r.status===200&&(r.data.expenses||[]).some(e=>Number(e.reference_id)===lunchId&&e.category==='غداء'&&e.bucket==='card')&&Number(r.data.expense_totals.card)===80,JSON.stringify(r.data.expenses));
 // بنزين كاش: رفض بسبب ثم رد ثم تسجيل أدمن
 up=await upload(delegate,'بنزين',120,'cash');const fuelId=up.data.id;
 check('fuel-upload',up.status===200&&up.data.is_parts===false,JSON.stringify(up.data));
 r=await req('POST',`/api/receipts/${fuelId}/reception-reject`,{reason:''},reception);
 check('reject-needs-reason',r.status===400,JSON.stringify(r.data));
 r=await req('POST',`/api/receipts/${fuelId}/reception-reject`,{reason:'الصورة غير واضحة'},reception);
 check('reject-with-reason',r.status===200,JSON.stringify(r.data));
 r=await req('POST',`/api/receipts/${fuelId}/register-other-expense`,{},reception);
 check('rejected-cannot-register',r.status===409,JSON.stringify(r.data));
 const fd=new FormData();fd.append('note','صورة أوضح وهمية');fd.append('amount','120');
 let reply=await fetch(BASE+`/api/receipts/${fuelId}/reply`,{method:'POST',headers:{Authorization:'Bearer '+delegate},body:fd});
 check('delegate-reply-resend',reply.status===200,String(reply.status));
 r=await req('POST',`/api/receipts/${fuelId}/register-other-expense`,{},admin);
 check('admin-registers-fuel',r.status===200&&r.data.category==='بنزين'&&r.data.payment_method==='cash',JSON.stringify(r.data));
 r=await req('GET','/api/cash-box',undefined,admin);
 entries=(r.data.entries||[]).filter(e=>e.reference_type==='receipt_upload'&&Number(e.reference_id)===fuelId);
 check('fuel-cash-once-cash-account',entries.length===1&&Number(entries[0].signed_amount)===-120&&entries[0].account==='cash',JSON.stringify(entries));
 // فاتورة قطع لا تدخل مسار المصاريف الأخرى
 up=await upload(delegate,'قطع سيارات',230,'card');const partsId=up.data.id;
 check('parts-upload-still-parts',up.status===200&&up.data.is_parts===true,JSON.stringify(up.data));
 r=await req('POST',`/api/receipts/${partsId}/register-other-expense`,{},reception);
 check('parts-blocked-from-other',r.status===400,JSON.stringify(r.data));
 r=await req('GET','/api/receipts',undefined,delegate);
 const lunch=r.data.receipts.find(x=>x.id===lunchId),fuel=r.data.receipts.find(x=>x.id===fuelId);
 check('registered-metadata-history',lunch.daily_registered_by&&lunch.daily_entry_date==='2026-12-24'&&fuel.daily_registered_by&&(fuel.history||[]).some(h=>h.action==='daily_expense_registered'),JSON.stringify({lunch,fuel}).slice(0,600));
}catch(e){check('exception',false,e.stack+'\n'+log.slice(-2000))}
finally{server.kill('SIGTERM');fs.rmSync(tmp,{recursive:true,force:true})}
console.log(`\n${pass}/${pass+fail} passed`);process.exit(fail?1:0);
