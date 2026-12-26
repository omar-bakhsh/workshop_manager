// دخل موظف معين خلال فترة وطباعته A4 عمودي دون دخل غيره — بيانات وهمية فقط.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass=0, fail=0; const check=(n,ok,d='')=>{ok?pass++:fail++;console.log(`${ok?'PASS':'FAIL'} ${n}${ok?'':' :: '+d}`)};
const reports=fs.readFileSync(path.join(repo,'reports.html'),'utf8');
const server=fs.readFileSync(path.join(repo,'server.js'),'utf8');
check('print-portrait-employee-income', /employee_income[\s\S]{0,300}portrait|portrait[\s\S]{0,300}employee_income/.test(reports), 'طباعة دخل الموظف ليست عمودية مخصصة');
check('print-totals-income-keys', /'income'/.test(reports)&&/'net_income'/.test(reports)&&/'commission'/.test(reports), 'إجمالي الدخل/العمولة غير محسوب في الطباعة');
check('require-employee-selection', /اختر الموظف \(لازم\)/.test(reports), 'يمكن طباعة كل الموظفين دون اختيار معين');
check('server-employee-name-summary', /employee_name/.test(server), 'اسم الموظف المختار غير مضمون في عنوان التقرير');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'emp-income-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json']) fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
const nm=process.env.NODE_MODULES_DIR||path.join(repo,'node_modules');
if(!fs.existsSync(nm)){console.error('node_modules missing '+nm);process.exit(2)}
fs.symlinkSync(nm,path.join(tmp,'node_modules'),'dir');
const PORT=18163, BASE=`http://127.0.0.1:${PORT}`; let token='';
const env={...process.env,PORT:String(PORT)}; delete env.DB_HOST;delete env.DB_NAME;delete env.DB_USER;delete env.DB_PASSWORD;
let srv=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']}); let log='';
srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
async function req(m,p,b){const r=await fetch(BASE+p,{method:m,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:b===undefined?undefined:JSON.stringify(b)});const t=await r.text();let d;try{d=JSON.parse(t)}catch{d=t}return{status:r.status,data:d}}
async function wait(){for(let i=0;i<60;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)return}catch{}await new Promise(r=>setTimeout(r,500))}throw new Error('server timeout '+log.slice(-400))}
try{
 await wait();
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'عنوان وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 r=await req('POST','/api/login',{username:'admin',password:'FakePass123'}); token=r.data.token||r.data.access_token||'';
 check('login',!!token,JSON.stringify(r.data).slice(0,200));
 const a=await req('POST','/api/employees',{name:'موظف وهمي أ',username:'fakea',specialty:'mechanic',commission_rate:10});
 const b=await req('POST','/api/employees',{name:'موظف وهمي ب',username:'fakeb',specialty:'mechanic',commission_rate:10});
 const idA=a.data.id||a.data.employee_id||a.data.employee?.id, idB=b.data.id||b.data.employee_id||b.data.employee?.id;
 check('fake-employees',!!idA&&!!idB,JSON.stringify([a.data,b.data]).slice(0,300));
 srv.kill('SIGTERM'); await new Promise(r=>setTimeout(r,700));
 const dbFile=fs.readdirSync(tmp).find(f=>/\.sqlite$|\.db$/.test(f));
 check('db-file',!!dbFile,fs.readdirSync(tmp).join(','));
 const sql=`
 INSERT INTO inspections(id,inspector_id,customer_name,status,invoiced_at,locked_at,total_amount,final_amount) VALUES(9001,${idA},'عميل وهمي','invoiced','2026-12-10 10:00:00','2026-12-10 10:00:00',1000,1150);
 INSERT INTO inspections(id,inspector_id,customer_name,status,invoiced_at,locked_at,total_amount,final_amount) VALUES(9002,${idA},'عميل وهمي','invoiced','2026-11-10 10:00:00','2026-11-10 10:00:00',500,575);
 INSERT INTO inspection_items(id,inspection_id,item_type,service_description,quantity,total,technician_id,work_type,technician_net_income) VALUES(9101,9001,'labor','عمل وهمي داخل الفترة',1,690,${idA},'mechanic',600);
 INSERT INTO inspection_items(id,inspection_id,item_type,service_description,quantity,total,technician_id,work_type,technician_net_income) VALUES(9102,9001,'labor','عمل موظف آخر',1,460,${idB},'mechanic',400);
 INSERT INTO inspection_items(id,inspection_id,item_type,service_description,quantity,total,technician_id,work_type,technician_net_income) VALUES(9103,9002,'labor','عمل وهمي خارج الفترة',1,575,${idA},'mechanic',500);`;
 execFileSync('sqlite3',[path.join(tmp,dbFile),sql]);
 srv=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
 srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d); await wait();
 r=await req('POST','/api/login',{username:'admin',password:'FakePass123'}); token=r.data.token||r.data.access_token||'';
 const q=`start_date=2026-12-01&end_date=2026-12-31&extra_filter=${idA}`;
 const detail=await req('GET',`/api/reports/comprehensive?type=technician_income_detail&${q}`);
 const rows=detail.data.data||[];
 check('detail-one-employee-period',detail.status===200&&rows.length===1&&rows[0].technician_name==='موظف وهمي أ'&&Number(rows[0].income)===600,JSON.stringify(detail.data).slice(0,500));
 check('detail-total-and-name',Number(detail.data.summary?.total_amount)===600&&String(detail.data.summary?.title||'').includes('موظف وهمي أ'),JSON.stringify(detail.data.summary));
 const emp=await req('GET',`/api/reports/comprehensive?type=employee_income&${q}`);
 const erows=emp.data.data||[];
 check('employee-income-one-period',emp.status===200&&erows.length===1&&Number(erows[0].net_income)===600,JSON.stringify(emp.data).slice(0,500));
 check('employee-income-title-name',String(emp.data.summary?.title||'').includes('موظف وهمي أ'),JSON.stringify(emp.data.summary));
 const empty=await req('GET',`/api/reports/comprehensive?type=technician_income_detail&start_date=2026-01-01&end_date=2026-01-31&extra_filter=${idA}`);
 check('empty-period-still-named',String(empty.data.summary?.title||'').includes('موظف وهمي أ'),JSON.stringify(empty.data.summary));
}catch(e){check('behavioral-run',false,e.message+'\n'+log.slice(-600))}finally{srv.kill('SIGTERM')}
console.log(`\n${pass}/${pass+fail} passed`); process.exit(fail?1:0);
