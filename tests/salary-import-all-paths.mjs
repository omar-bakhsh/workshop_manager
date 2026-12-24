import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
let XLSX;
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass=0, fail=0;
const check=(n,ok,d='')=>{console.log((ok?'PASS ':'FAIL ')+n+(ok?'':' :: '+d)); ok?pass++:fail++;};

// Every salary import entry point must send the session token; without it
// the API returns 401 and the import silently changes nothing.
for (const [file,label] of [['settings.html','settings'],['employees_manager.html','employees-manager']]) {
  const src=fs.readFileSync(path.join(repo,file),'utf8');
  const calls=[...src.matchAll(/fetch\('\/api\/employees\/import-(?:salaries|excel)'[\s\S]{0,220}?\}\)/g)].map(m=>m[0]);
  check(label+'-import-sends-auth', calls.length>0 && calls.every(c=>/Authorization/.test(c)), JSON.stringify(calls));
}

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'salary-all-paths-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json','package-lock.json'])
  fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
const modules=process.env.NODE_MODULES_DIR||path.join(repo,'node_modules');
if(fs.existsSync(modules)) fs.symlinkSync(modules,path.join(tmp,'node_modules'),'dir');
else { const i=spawnSync('npm',['ci','--omit=dev','--no-audit','--no-fund'],{cwd:tmp,encoding:'utf8',timeout:240000}); check('deps',i.status===0,(i.stderr||'').slice(-400)); }
XLSX=createRequire(path.join(tmp,'package.json'))('xlsx');
const PORT=18199,BASE=`http://127.0.0.1:${PORT}`,env={...process.env,PORT:String(PORT),TZ:'Asia/Riyadh'};
delete env.DB_HOST;delete env.DB_NAME;delete env.DB_USER;delete env.DB_PASSWORD;
const server=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
async function req(method,p,body,token=''){const r=await fetch(BASE+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const t=await r.text();let data;try{data=JSON.parse(t)}catch{data=t}return{status:r.status,data}}
function matrixFile(){
  const rows=[['التاريخ','Fake Matrix Employee'],
    [new Date(Date.UTC(2026,11,1)),25],[new Date(Date.UTC(2026,11,2)),30],
    [new Date(Date.UTC(2026,11,7)),150],[new Date(Date.UTC(2026,11,16)),55],
    [new Date(Date.UTC(2026,11,17)),800],
    ['إجمالي السحوبات',1060],['الراتب الأساسي',2500],['المتبقي الصافي',1440]];
  const ws=XLSX.utils.aoa_to_sheet(rows,{cellDates:true});
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Salaries-12');
  return XLSX.write(wb,{type:'buffer',bookType:'xlsx'});
}
async function upload(token){
  const fd=new FormData();
  fd.append('file',new Blob([matrixFile()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'Salaries-12.xlsx');
  const r=await fetch(BASE+'/api/employees/import-salaries',{method:'POST',headers:{Authorization:'Bearer '+token},body:fd});
  return {status:r.status,data:await r.json().catch(()=>({}))};
}
try{
 for(let i=0;i<80;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,500))}
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'عنوان وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 r=await req('POST','/api/login',{username:'admin',password:'FakePass123'});const admin=r.data.token||'';
 r=await req('POST','/api/employees',{name:'Fake Matrix Employee',username:'fake_matrix',password:'FakePass123',role:'technician',section_id:1,base_salary:2500},admin);
 const empId=r.data.id;check('employee',!!empId,JSON.stringify(r.data));
 const entry=(period,withdrawals)=>({employees:[{name:'Fake Matrix Employee',period,base_salary:2500,withdrawals,absences:[]}]});
 // Stale state like Omar's: previous month + wrong imported 325 in December.
 await req('POST','/api/employees/import-salaries-detailed',entry('2026-11',[{date:'2026-11-16',amount:325}]),admin);
 await req('POST','/api/employees/import-salaries-detailed',entry('2026-12',[{date:'2026-12-16',amount:325}]),admin);
 // Settings/employees-manager path uploads the matrix file itself.
 r=await upload(admin);
 check('matrix-upload-ok',r.status===200&&r.data.success,JSON.stringify(r.data));
 check('matrix-matched-existing',r.data.updatedCount===1&&!r.data.addedCount,JSON.stringify(r.data));
 r=await req('GET','/api/my-finance?employee_id='+empId,undefined,admin);
 check('matrix-period-dec',r.data.summary?.period==='2026-12',JSON.stringify(r.data.summary));
 check('matrix-total-1060',Number(r.data.summary?.total_withdrawals)===1060,JSON.stringify(r.data.summary));
 check('matrix-remaining-1440',Number(r.data.summary?.net_remaining)===1440,JSON.stringify(r.data.summary));
 check('matrix-800-dec17-no-325',r.data.withdrawals.some(w=>w.amount===800&&String(w.date).startsWith('2026-12-17'))&&!r.data.withdrawals.some(w=>w.amount===325),JSON.stringify(r.data.withdrawals));
 check('matrix-dec-only',r.data.withdrawals.length===5&&r.data.withdrawals.every(w=>String(w.date).startsWith('2026-12')),JSON.stringify(r.data.withdrawals));
 // Re-upload same file: unchanged, no duplicates.
 r=await upload(admin);
 r=await req('GET','/api/my-finance?employee_id='+empId,undefined,admin);
 check('matrix-reupload-idempotent',Number(r.data.summary?.total_withdrawals)===1060&&Number(r.data.summary?.net_remaining)===1440&&r.data.withdrawals.length===5,JSON.stringify(r.data.summary));
}catch(e){check('exception',false,e.stack+'\n'+log.slice(-2000))}
finally{server.kill('SIGTERM');fs.rmSync(tmp,{recursive:true,force:true})}
console.log(`\n${pass}/${pass+fail} passed`);process.exit(fail?1:0);
