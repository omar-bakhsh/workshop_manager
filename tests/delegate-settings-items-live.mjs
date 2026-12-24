import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'delegate-settings-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json'])fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
fs.symlinkSync(process.env.NODE_MODULES_DIR||path.join(repo,'node_modules'),path.join(tmp,'node_modules'),'dir');
const PORT=18192,BASE=`http://127.0.0.1:${PORT}`,env={...process.env,PORT:String(PORT)};
delete env.DB_HOST;delete env.DB_NAME;delete env.DB_USER;delete env.DB_PASSWORD;
const server=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
let pass=0,fail=0;const check=(n,ok,d='')=>{console.log((ok?'PASS ':'FAIL ')+n+(ok?'':' :: '+d));ok?pass++:fail++};
async function req(m,p,b,t=''){const r=await fetch(BASE+p,{method:m,headers:{'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{})},body:b===undefined?undefined:JSON.stringify(b)});const x=await r.text();let data;try{data=JSON.parse(x)}catch{data=x}return{status:r.status,data}}
const login=async u=>(await req('POST','/api/login',{username:u,password:'FakePass123'})).data.token||'';
async function upload(token,item,amount){const fd=new FormData();fd.append('file',new Blob(['fake'],{type:'image/jpeg'}),'f.jpg');
 fd.append('receipt_type',item.name);fd.append('expense_item_id',item.id);fd.append('expense_tab',item.tab);
 fd.append('title',item.name+' وهمي');fd.append('amount',amount);fd.append('supplier_name','محل وهمي');
 fd.append('purchase_date','2026-12-24');fd.append('payment_method','card');
 const r=await fetch(BASE+'/api/receipts/upload',{method:'POST',headers:{Authorization:'Bearer '+token},body:fd});
 return{status:r.status,data:await r.json()}}
try{
 for(let i=0;i<60;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,500))}
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 const admin=await login('admin');
 r=await req('POST','/api/sections',{name:'مندوب قطع وهمي',can_manage_parts:1},admin);const sec=r.data.id;
 const mk=async(n,u,role,sid,sp)=>(await req('POST','/api/employees',{name:n,username:u,password:'FakePass123',role,section_id:sid,specialty:sp},admin)).data.id;
 await mk('مندوب وهمي','fake_delegate','technician',sec,'parts');
 await mk('استقبال وهمي','fake_reception','reception',1,'reception');
 await mk('فني وهمي','fake_tech','technician',1,'mechanic');
 const delegate=await login('fake_delegate'),reception=await login('fake_reception'),tech=await login('fake_tech');
 r=await req('GET','/api/delegate-expense-items?include_inactive=1',undefined,delegate);
 const defaults=r.data.items||[];
 check('defaults-seeded',defaults.length===5&&defaults.some(i=>i.name==='قطع سيارات'&&i.tab==='parts')&&defaults.some(i=>i.name==='غداء'&&i.tab==='other'),JSON.stringify(defaults));
 r=await req('POST','/api/delegate-expense-items',{name:'قطع مستعملة',tab:'parts'},delegate);
 const partsItem={id:r.data.id,name:'قطع مستعملة',tab:'parts'};
 check('add-parts-item',r.status===200&&r.data.tab==='parts',JSON.stringify(r.data));
 r=await req('POST','/api/delegate-expense-items',{name:'ضيافة',tab:'other'},delegate);
 const otherItem={id:r.data.id,name:'ضيافة',tab:'other'};
 check('add-other-item',r.status===200&&r.data.tab==='other',JSON.stringify(r.data));
 r=await req('POST','/api/delegate-expense-items',{name:'ضيافة',tab:'other'},delegate);
 check('duplicate-blocked',r.status===409,JSON.stringify(r.data));
 r=await req('POST','/api/delegate-expense-items',{name:'عبث',tab:'other'},tech);
 check('plain-tech-blocked',r.status===403,String(r.status));
 r=await req('GET','/api/delegate-expense-items',undefined,reception);
 check('reception-sees-items',r.status===200&&(r.data.items||[]).length===7,JSON.stringify(r.data).slice(0,300));
 // فاتورة بالبند الجديد في قطع: مسار قطع رغم أن الاسم لا يحوي «قطع سيارات»
 let up=await upload(delegate,partsItem,230);
 check('new-parts-item-upload',up.status===200&&up.data.is_parts===true&&up.data.expense_tab==='parts',JSON.stringify(up.data));
 const partsReceipt=up.data.id;
 r=await req('POST',`/api/receipts/${partsReceipt}/register-other-expense`,{},reception);
 check('parts-item-not-other-expense',r.status===400,JSON.stringify(r.data));
 // مصروف بالبند الجديد في أخرى: كرت يومي
 up=await upload(delegate,otherItem,50);
 check('new-other-item-upload',up.status===200&&up.data.is_parts===false&&up.data.expense_tab==='other',JSON.stringify(up.data));
 const otherReceipt=up.data.id;
 r=await req('POST',`/api/receipts/${otherReceipt}/register-other-expense`,{},reception);
 check('other-item-daily-register',r.status===200&&r.data.category==='ضيافة',JSON.stringify(r.data));
 // تعديل اسم ومكان بند: الفاتورة السابقة لا تتغير
 r=await req('PUT',`/api/delegate-expense-items/${otherItem.id}`,{name:'ضيافة عملاء',tab:'parts',sort_order:9,is_active:true},delegate);
 check('edit-name-and-tab',r.status===200&&r.data.tab==='parts',JSON.stringify(r.data));
 r=await req('GET','/api/receipts',undefined,admin);
 const old=r.data.receipts.find(x=>x.id===otherReceipt);
 check('old-receipt-unchanged',old.receipt_type==='ضيافة'&&old.expense_tab==='other',JSON.stringify(old).slice(0,300));
 // حماية البند الأساسي
 const core=defaults.find(i=>i.system_key==='parts_cars');
 r=await req('PUT',`/api/delegate-expense-items/${core.id}`,{tab:'other'},delegate);
 check('core-move-blocked',r.status===409,JSON.stringify(r.data));
 r=await req('PUT',`/api/delegate-expense-items/${core.id}`,{is_active:false},delegate);
 check('core-disable-blocked',r.status===409,JSON.stringify(r.data));
 // تعطيل بند عادي
 r=await req('PUT',`/api/delegate-expense-items/${partsItem.id}`,{is_active:false},admin);
 check('admin-disable-item',r.status===200&&r.data.is_active===0,JSON.stringify(r.data));
 up=await upload(delegate,partsItem,10);
 check('disabled-item-upload-blocked',up.status===400,JSON.stringify(up.data));
 // مورد: إضافة وتعديل ومنع تكرار
 r=await req('POST','/api/suppliers',{name:'محل وهمي أول'},delegate);const supId=r.data.id;
 check('supplier-add',r.status===200,JSON.stringify(r.data));
 r=await req('PUT',`/api/suppliers/${supId}`,{name:'محل وهمي معدل',phone:'0500000000'},delegate);
 check('supplier-edit',r.status===200&&r.data.name==='محل وهمي معدل',JSON.stringify(r.data));
 r=await req('POST','/api/suppliers',{name:'محل آخر وهمي'},delegate);const sup2=r.data.id;
 r=await req('PUT',`/api/suppliers/${sup2}`,{name:'محل وهمي معدل'},delegate);
 check('supplier-duplicate-blocked',r.status===409,JSON.stringify(r.data));
 // سجل التعديل
 r=await req('GET','/api/delegate-expense-items?include_inactive=1',undefined,delegate);
 check('item-history',(r.data.history||[]).length>=4,JSON.stringify(r.data.history).slice(0,300));
}catch(e){check('exception',false,e.stack+'\n'+log.slice(-1500))}
finally{server.kill('SIGTERM');fs.rmSync(tmp,{recursive:true,force:true})}
console.log(`\n${pass}/${pass+fail} passed`);process.exit(fail?1:0);
