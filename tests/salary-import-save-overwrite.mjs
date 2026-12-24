import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
let pass=0,fail=0; const check=(n,ok,d='')=>{console.log((ok?'PASS ':'FAIL ')+n+(ok?'':' :: '+d));ok?pass++:fail++;};

// Confirm must surface failure and close only after a successful save.
const adminJs=fs.readFileSync(path.join(repo,'public/js/admin.js'),'utf8');
const confirmFn=adminJs.slice(adminJs.indexOf('async function confirmSalaryImport'),adminJs.indexOf('function printEmployeeSalarySummary'));
check('confirm-has-error-handling',/try\s*\{/.test(confirmFn)&&/catch/.test(confirmFn),confirmFn);
check('confirm-closes-on-success',/closeModal\('importSalariesModal'\)/.test(confirmFn),confirmFn);
check('confirm-disables-while-saving',/disabled\s*=\s*true/.test(confirmFn),confirmFn);

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'salary-save-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json','package-lock.json'])
  fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
const modules=process.env.NODE_MODULES_DIR||path.join(repo,'node_modules');
if(fs.existsSync(modules))fs.symlinkSync(modules,path.join(tmp,'node_modules'),'dir');
else{const i=spawnSync('npm',['ci','--omit=dev','--no-audit','--no-fund'],{cwd:tmp,encoding:'utf8',timeout:240000});check('deps',i.status===0,(i.stderr||'').slice(-400));}
const PORT=18201,BASE=`http://127.0.0.1:${PORT}`,env={...process.env,PORT:String(PORT),TZ:'Asia/Riyadh'};
delete env.DB_HOST;delete env.DB_NAME;delete env.DB_USER;delete env.DB_PASSWORD;
const server=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
async function req(method,p,body,token=''){const r=await fetch(BASE+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const t=await r.text();let data;try{data=JSON.parse(t)}catch{data=t}return{status:r.status,data}}
try{
 for(let i=0;i<80;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,500))}
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'عنوان وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 r=await req('POST','/api/login',{username:'admin',password:'FakePass123'});const admin=r.data.token||'';
 // abdulelah deliberately created first: a first-token LIKE match for
 // "Abdul Taib" then finds abdulelah before the exact employee.
 r=await req('POST','/api/employees',{name:'abdulelah',username:'fake_abdulelah',password:'FakePass123',role:'technician',section_id:1,base_salary:2500},admin);
 const abdId=r.data.id;check('abdulelah-created',!!abdId,JSON.stringify(r.data));
 r=await req('POST','/api/employees',{name:'Abdul Taib',username:'fake_abdul_taib',password:'FakePass123',role:'technician',section_id:1,base_salary:2500},admin);
 const taibId=r.data.id;check('abdul-taib-created',!!taibId&&taibId!==abdId,JSON.stringify(r.data));
 const employees=[
  {name:'abdulelah',period:'2026-12',base_salary:2500,absences:[],withdrawals:[
    {date:'2026-12-01',amount:25},{date:'2026-12-02',amount:30},{date:'2026-12-07',amount:150},
    {date:'2026-12-16',amount:55},{date:'2026-12-17',amount:800}]},
  {name:'Abdul Taib',period:'2026-12',base_salary:2500,absences:[],withdrawals:[
    {date:'2026-12-01',amount:25},{date:'2026-12-10',amount:100},
    {date:'2026-12-15',amount:50},{date:'2026-12-17',amount:325}]}
 ];
 r=await req('POST','/api/employees/import-salaries-detailed/preview',{employees},admin);
 check('preview-abdulelah-exact',r.data.previews?.[0]?.employee_id===abdId&&r.data.previews[0].total_after===1060&&r.data.previews[0].remaining_after===1440,JSON.stringify(r.data.previews?.[0]));
 check('preview-abdul-taib-exact',r.data.previews?.[1]?.employee_id===taibId&&r.data.previews[1].total_after===500,JSON.stringify(r.data.previews?.[1]));
 r=await req('POST','/api/employees/import-salaries-detailed',{employees},admin);
 check('confirm-saves',r.status===200&&r.data.success&&r.data.matched===2,JSON.stringify(r.data));
 r=await req('GET','/api/my-finance?employee_id='+abdId,undefined,admin);
 check('abdulelah-total-1060',Number(r.data.summary?.total_withdrawals)===1060,JSON.stringify(r.data.summary));
 check('abdulelah-remaining-1440',Number(r.data.summary?.net_remaining)===1440,JSON.stringify(r.data.summary));
 check('abdulelah-800-no-325',r.data.withdrawals.some(w=>w.amount===800&&String(w.date).startsWith('2026-12-17'))&&!r.data.withdrawals.some(w=>w.amount===325),JSON.stringify(r.data.withdrawals));
 r=await req('GET','/api/my-finance?employee_id='+taibId,undefined,admin);
 check('abdul-taib-total-500',Number(r.data.summary?.total_withdrawals)===500,JSON.stringify(r.data.summary));
 // Saving the same preview again must stay idempotent for both.
 await req('POST','/api/employees/import-salaries-detailed',{employees},admin);
 r=await req('GET','/api/my-finance?employee_id='+abdId,undefined,admin);
 check('resave-idempotent',Number(r.data.summary?.total_withdrawals)===1060&&r.data.withdrawals.length===5,JSON.stringify(r.data.summary));
 // Settings path: same two columns in one matrix file must not cross-write.
 const XLSX=createRequire(path.join(tmp,'package.json'))('xlsx');
 const rows=[['التاريخ','abdulelah','Abdul Taib'],
  [new Date(Date.UTC(2026,11,1)),25,25],[new Date(Date.UTC(2026,11,2)),30,null],
  [new Date(Date.UTC(2026,11,7)),150,null],[new Date(Date.UTC(2026,11,10)),null,100],
  [new Date(Date.UTC(2026,11,15)),null,50],[new Date(Date.UTC(2026,11,16)),55,null],
  [new Date(Date.UTC(2026,11,17)),800,325],['الراتب الاساسي',2500,2500]];
 const ws=XLSX.utils.aoa_to_sheet(rows,{cellDates:true});const wb=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(wb,ws,'Salaries-12');
 const buf=XLSX.write(wb,{type:'buffer',bookType:'xlsx'});
 const fd=new FormData();fd.append('file',new Blob([buf]),'Salaries-12.xlsx');
 const up=await fetch(BASE+'/api/employees/import-salaries',{method:'POST',headers:{Authorization:'Bearer '+admin},body:fd});
 const upData=await up.json().catch(()=>({}));
 check('settings-matrix-saves',up.status===200&&upData.success,JSON.stringify(upData));
 r=await req('GET','/api/my-finance?employee_id='+abdId,undefined,admin);
 check('settings-abdulelah-1060-1440',Number(r.data.summary?.total_withdrawals)===1060&&Number(r.data.summary?.net_remaining)===1440&&!r.data.withdrawals.some(w=>w.amount===325),JSON.stringify(r.data.summary));
 r=await req('GET','/api/my-finance?employee_id='+taibId,undefined,admin);
 check('settings-abdul-taib-500',Number(r.data.summary?.total_withdrawals)===500,JSON.stringify(r.data.summary));
}catch(e){check('exception',false,e.stack+'\n'+log.slice(-2000))}
finally{server.kill('SIGTERM');fs.rmSync(tmp,{recursive:true,force:true})}
console.log(`\n${pass}/${pass+fail} passed`);process.exit(fail?1:0);
