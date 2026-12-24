import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'delegate-del-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json'])fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
fs.symlinkSync(process.env.NODE_MODULES_DIR||path.join(repo,'node_modules'),path.join(tmp,'node_modules'),'dir');
const PORT=18197,BASE=`http://127.0.0.1:${PORT}`,env={...process.env,PORT:String(PORT)};
delete env.DB_HOST;delete env.DB_NAME;delete env.DB_USER;delete env.DB_PASSWORD;
const server=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
let pass=0,fail=0;const check=(n,ok,d='')=>{console.log((ok?'PASS ':'FAIL ')+n+(ok?'':' :: '+d));ok?pass++:fail++};
async function req(method,p,body,token=''){
 const r=await fetch(BASE+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 const t=await r.text();let data;try{data=JSON.parse(t)}catch{data=t}return{status:r.status,data};
}
const login=async u=>(await req('POST','/api/login',{username:u,password:'FakePass123'})).data.token||'';
const sql=q=>execFileSync('python3',['-c',`import sqlite3,sys;c=sqlite3.connect(${JSON.stringify(path.join(tmp,'db.sqlite'))});c.execute(sys.argv[1]);c.commit()`,q]);
try{
 for(let i=0;i<60;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,500))}
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'عنوان وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 const admin=await login('admin');
 r=await req('POST','/api/sections',{name:'مندوب قطع وهمي',can_manage_parts:1},admin);const sectionId=r.data.id;
 const mk=async(name,username,role,section_id,specialty)=>(await req('POST','/api/employees',{name,username,password:'FakePass123',role,section_id,specialty},admin)).data.id;
 const techId=await mk('فني وهمي','fake_tech','technician',1,'mechanic');
 const delegateId=await mk('مندوب وهمي','fake_delegate','technician',sectionId,'parts');
 await mk('استقبال وهمي','fake_reception','reception',1,'reception');
 const delegate=await login('fake_delegate'),reception=await login('fake_reception');
 check('logins',!!admin&&!!delegate&&!!reception);
 r=await req('POST','/api/inspections',{inspector_id:techId,customer_name:'عميل وهمي',customer_phone:'0500000000',car_type:'سيارة وهمية',car_model:'2099',plate_number:'AAA 1111',items:[{category:'ميكانيكا',service_description:'خدمة وهمية',quantity:1,price:1000,total:1000,item_type:'labor',work_type:'mechanic',technician_id:techId}],total_amount:1000,vat_amount:150,final_amount:1150,paid_amount:0,remaining_amount:1150,status:'job_order',car_status:'in_progress'},admin);
 const cardId=r.data.id;check('card',!!cardId,JSON.stringify(r.data));
 const upload=async(amount,proposed)=>{
   const fd=new FormData();fd.append('file',new Blob(['fake-image'],{type:'image/jpeg'}),'fake.jpg');
   fd.append('receipt_type','قطع سيارات');fd.append('title','قطع سيارات — محل وهمي');fd.append('amount',String(amount));
   fd.append('supplier_name','محل وهمي');fd.append('payment_method','card');
   if(proposed)fd.append('proposed_inspection_id',String(cardId));
   const up=await fetch(BASE+'/api/receipts/upload',{method:'POST',headers:{Authorization:'Bearer '+delegate},body:fd});
   return{status:up.status,data:await up.json()};
 };
 // 1) delegate deletes own same-day
 let up=await upload(60,false);const sameDay=up.data.id;
 r=await req('GET','/api/receipts',undefined,delegate);
 let row=r.data.receipts.find(x=>x.id===sameDay);
 check('can-delete-same-day',row&&row.can_delete===true,JSON.stringify(row));
 r=await req('DELETE',`/api/receipts/${sameDay}`,undefined,delegate);
 check('delegate-delete-same-day',r.status===200,JSON.stringify(r.data));
 r=await req('GET','/api/receipts',undefined,delegate);
 check('deleted-gone-from-list',!r.data.receipts.some(x=>x.id===sameDay));
 r=await req('GET','/api/sys_notifications?mine=1',undefined,reception);
 check('reception-notified-delete',Array.isArray(r.data)&&r.data.some(n=>String(n.message).includes('#'+sameDay)),JSON.stringify(r.data).slice(0,300));
 // 2) delegate cannot delete next-day (backdate created_at 2 days UTC)
 up=await upload(70,false);const oldId=up.data.id;
 sql(`UPDATE receipt_uploads SET created_at=datetime('now','-2 days') WHERE id=${oldId}`);
 r=await req('GET','/api/receipts',undefined,delegate);
 row=r.data.receipts.find(x=>x.id===oldId);
 check('old-can-delete-false',row&&row.can_delete===false&&/نفس اليوم فقط/.test(row.delete_block_reason||''),JSON.stringify(row));
 r=await req('DELETE',`/api/receipts/${oldId}`,undefined,delegate);
 check('delegate-delete-old-blocked',r.status===409&&/نفس اليوم فقط/.test(r.data.message||''),JSON.stringify(r.data));
 // 3) reception deletes old any day
 r=await req('DELETE',`/api/receipts/${oldId}`,undefined,reception);
 check('reception-delete-old',r.status===200,JSON.stringify(r.data));
 r=await req('GET','/api/sys_notifications?mine=1',undefined,delegate);
 check('delegate-notified-delete',Array.isArray(r.data)&&r.data.some(n=>n.title==='حُذفت فاتورتك المصورة'),JSON.stringify(r.data).slice(0,300));
 // 4) accepted by reception -> مقبول fields + delete blocked (linked)
 up=await upload(230,true);const accId=up.data.id;
 r=await req('GET','/api/receipts',undefined,delegate);
 row=r.data.receipts.find(x=>x.id===accId);
 check('waiting-before-accept',row&&row.proposed_inspection_id===cardId&&!row.linked_inspection_id&&!row.reception_accepted_at,JSON.stringify(row));
 r=await req('POST',`/api/receipts/${accId}/register-to-job`,{},reception);
 check('reception-accept',r.status===200&&r.data.sale_price===200,JSON.stringify(r.data));
 r=await req('GET','/api/receipts',undefined,delegate);
 row=r.data.receipts.find(x=>x.id===accId);
 check('accepted-fields',row&&row.linked_inspection_id===cardId&&!!row.reception_accepted_by&&!!row.reception_accepted_at,JSON.stringify(row));
 check('accepted-delete-blocked-field',row&&row.can_delete===false&&/مسجلة في كرت عمل/.test(row.delete_block_reason||''),JSON.stringify(row));
 r=await req('DELETE',`/api/receipts/${accId}`,undefined,reception);
 check('reception-delete-linked-blocked',r.status===409&&/لا تُحذف/.test(r.data.message||''),JSON.stringify(r.data));
 r=await req('GET','/api/sys_notifications?mine=1',undefined,delegate);
 check('delegate-notified-accepted',Array.isArray(r.data)&&r.data.some(n=>n.title==='قُبلت فاتورتك من الاستقبال'),JSON.stringify(r.data).slice(0,300));
 // 5) admin-approved expense delete blocked
 up=await upload(115,false);const apprId=up.data.id;
 r=await req('PUT',`/api/receipts/${apprId}/review`,{status:'approved',note:''},admin);
 check('admin-approve',r.status===200,JSON.stringify(r.data));
 r=await req('DELETE',`/api/receipts/${apprId}`,undefined,admin);
 check('admin-delete-approved-blocked',r.status===409&&/لا تُحذف/.test(r.data.message||''),JSON.stringify(r.data));
 // history retained for deleted
 const hist=execFileSync('python3',['-c',`import sqlite3;c=sqlite3.connect(${JSON.stringify(path.join(tmp,'db.sqlite'))});print(c.execute("SELECT COUNT(*) FROM receipt_history WHERE action='deleted'").fetchone()[0])`]).toString().trim();
 check('delete-history-rows',Number(hist)>=2,hist);
}catch(e){check('live-run',false,e.message+'\n'+log.slice(-800))}
finally{server.kill('SIGTERM')}
console.log(`\n${pass}/${pass+fail}`);
process.exit(fail?1:0);
