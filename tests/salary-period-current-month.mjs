import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass=0, fail=0;
const check=(n,ok,d='')=>{console.log((ok?'PASS ':'FAIL ')+n+(ok?'':' :: '+d)); ok?pass++:fail++;};

// Excel dates are local calendar dates: toISOString() shifts Dec 1 to Nov 30 in Riyadh.
const adminJs=fs.readFileSync(path.join(repo,'public/js/admin.js'),'utf8');
const importFn=adminJs.slice(adminJs.indexOf('async function importSalariesFromExcel'),adminJs.indexOf('async function confirmSalaryImport'));
check('excel-date-not-utc-shifted', !/rawDate\.toISOString\(\)\.slice\(0,\s*10\)/.test(importFn) && /getFullYear\(\)/.test(importFn), importFn.slice(0,600));

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'salary-period-'));
for(const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json','package-lock.json'])
  fs.copyFileSync(path.join(repo,f),path.join(tmp,f));
const modules=process.env.NODE_MODULES_DIR||path.join(repo,'node_modules');
if(fs.existsSync(modules)) fs.symlinkSync(modules,path.join(tmp,'node_modules'),'dir');
else { const i=spawnSync('npm',['ci','--omit=dev','--no-audit','--no-fund'],{cwd:tmp,encoding:'utf8',timeout:240000}); check('deps',i.status===0,(i.stderr||'').slice(-400)); }
const PORT=18198,BASE=`http://127.0.0.1:${PORT}`,env={...process.env,PORT:String(PORT)};
delete env.DB_HOST;delete env.DB_NAME;delete env.DB_USER;delete env.DB_PASSWORD;
const server=spawn(process.execPath,['server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d);
async function req(method,p,body,token=''){const r=await fetch(BASE+p,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const t=await r.text();let data;try{data=JSON.parse(t)}catch{data=t}return{status:r.status,data}}
try{
 for(let i=0;i<80;i++){try{const r=await fetch(BASE+'/api/health');if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,500))}
 let r=await req('POST','/api/setup/complete',{establishment:{workshop_name:'ورشة وهمية',vat_number:'300000000000003',commercial_register:'1000000000',national_address:'عنوان وهمي'},admin:{password:'FakePass123'},lifts:1,opening:{cash:0,bank:0}});
 check('setup',r.status===200,JSON.stringify(r.data));
 r=await req('POST','/api/login',{username:'admin',password:'FakePass123'});const admin=r.data.token||'';
 r=await req('POST','/api/employees',{name:'Fake Period Employee',username:'fake_period',password:'FakePass123',role:'technician',section_id:1,base_salary:2500},admin);
 const empId=r.data.id;check('employee',!!empId,JSON.stringify(r.data));
 const entry=(period,withdrawals)=>({employees:[{name:'Fake Period Employee',period,base_salary:2500,withdrawals,absences:[]}]});
 // Previous month imported first: 325+50+100=475.
 r=await req('POST','/api/employees/import-salaries-detailed',entry('2026-11',[
  {date:'2026-11-06',amount:100},{date:'2026-11-14',amount:50},{date:'2026-11-16',amount:325}]),admin);
 check('import-nov',r.status===200,JSON.stringify(r.data));
 // Manual approved December withdrawal must survive December re-import.
 r=await req('POST','/api/withdrawals',{employee_id:empId,amount:40,reason:'سحوبة يدوية معتمدة',date:'2026-12-20',status:'approved'},admin);
 check('manual-dec',r.status===201,JSON.stringify(r.data));
 // December Excel: 25+30+150+55+800=1060; plus manual 40 = 1100, remaining 1400.
 const dec=[{date:'2026-12-01',amount:25},{date:'2026-12-02',amount:30},{date:'2026-12-07',amount:150},{date:'2026-12-16',amount:55},{date:'2026-12-17',amount:800}];
 r=await req('POST','/api/employees/import-salaries-detailed',entry('2026-12',dec),admin);
 check('import-dec',r.status===200,JSON.stringify(r.data));
 r=await req('GET','/api/my-finance?employee_id='+empId,undefined,admin);
 check('finance-current-period',r.data.summary?.period==='2026-12',JSON.stringify(r.data.summary));
 check('finance-dec-only-1100',Number(r.data.summary?.total_withdrawals)===1100,JSON.stringify(r.data.summary));
 check('finance-remaining-1400',Number(r.data.summary?.net_remaining)===1400,JSON.stringify(r.data.summary));
 check('finance-list-dec-only',(r.data.withdrawals||[]).every(w=>String(w.date).startsWith('2026-12')) && r.data.withdrawals.length===6,JSON.stringify(r.data.withdrawals));
 check('finance-source-period',(r.data.withdrawals||[]).filter(w=>String(w.reason).includes('استيراد')).every(w=>String(w.reason).includes('2026-12')),JSON.stringify(r.data.withdrawals));
 r=await req('GET',`/api/employee-stats/${empId}`,undefined,admin);
 check('stats-dec-only',Number(r.data.total_withdrawal)===1100 && (r.data.withdrawals||[]).every(w=>String(w.date).startsWith('2026-12')),JSON.stringify({t:r.data.total_withdrawal,w:r.data.withdrawals}));
 r=await req('GET','/api/employees',undefined,admin);
 let emp=(r.data||[]).find(e=>e.id===empId)||{};
 check('employees-dec-only',Number(emp.total_withdrawal)===1100 && Number(emp.total_withdrawals)===1100 && Number(emp.net_remaining)===1400,JSON.stringify(emp));
 r=await req('GET','/api/salaries-summary',undefined,admin);
 emp=(r.data.employees||[]).find(e=>e.id===empId)||{};
 check('summary-dec-only',Number(emp.total_withdrawals)===1100 && Number(emp.net_remaining)===1400 && (emp.withdrawals||[]).every(w=>String(w.date).startsWith('2026-12')),JSON.stringify(emp));
 // Re-import December with 800 corrected to 700 and 55 removed: imported=905, +manual40=945, remaining1555. No stale imported rows.
 const dec2=[{date:'2026-12-01',amount:25},{date:'2026-12-02',amount:30},{date:'2026-12-07',amount:150},{date:'2026-12-17',amount:700}];
 r=await req('POST','/api/employees/import-salaries-detailed/preview',entry('2026-12',dec2),admin);
 const pv=(r.data.previews||[])[0]||{};
 check('preview-diff-add-delete',r.status===200 && pv.added?.some(w=>w.date==='2026-12-17'&&w.amount===700) && pv.removed?.some(w=>w.date==='2026-12-17'&&w.amount===800) && pv.removed?.some(w=>w.date==='2026-12-16'&&w.amount===55),JSON.stringify(r.data));
 check('preview-total-remaining-manual',Number(pv.total_after)===945 && Number(pv.remaining_after)===1555 && Number(pv.manual_total)===40,JSON.stringify(pv));
 r=await req('POST','/api/employees/import-salaries-detailed',entry('2026-12',dec2),admin);
 check('reimport-dec-sync',r.status===200,JSON.stringify(r.data));
 r=await req('GET','/api/my-finance?employee_id='+empId,undefined,admin);
 check('reimport-replaces-imported-keeps-manual',Number(r.data.summary?.total_withdrawals)===945 && Number(r.data.summary?.net_remaining)===1555 && r.data.withdrawals.length===5,JSON.stringify(r.data));
 // Same re-import again: unchanged.
 r=await req('POST','/api/employees/import-salaries-detailed',entry('2026-12',dec2),admin);
 r=await req('GET','/api/my-finance?employee_id='+empId,undefined,admin);
 check('reimport-idempotent',Number(r.data.summary?.total_withdrawals)===945 && r.data.withdrawals.length===5,JSON.stringify(r.data.summary));
 // Wrong imported 325 on Dec 16, then authoritative Excel has 800 on Dec 16.
 r=await req('POST','/api/employees/import-salaries-detailed',entry('2026-12',[{date:'2026-12-16',amount:325}]),admin);
 r=await req('POST','/api/employees/import-salaries-detailed/preview',entry('2026-12',[{date:'2026-12-16',amount:800}]),admin);
 const pv2=(r.data.previews||[])[0]||{};
 check('preview-325-to-800',pv2.removed?.some(w=>w.amount===325) && pv2.added?.some(w=>w.amount===800) && Number(pv2.total_after)===840 && Number(pv2.remaining_after)===1660,JSON.stringify(pv2));
 r=await req('POST','/api/employees/import-salaries-detailed',entry('2026-12',[{date:'2026-12-16',amount:800}]),admin);
 r=await req('GET','/api/my-finance?employee_id='+empId,undefined,admin);
 check('excel-authoritative-800-no-325',Number(r.data.summary?.total_withdrawals)===840 && r.data.withdrawals.some(w=>w.amount===800&&w.date==='2026-12-16') && !r.data.withdrawals.some(w=>w.amount===325),JSON.stringify(r.data));
}catch(e){check('exception',false,e.stack+'\n'+log.slice(-2000))}
finally{server.kill('SIGTERM');fs.rmSync(tmp,{recursive:true,force:true})}
console.log(`\n${pass}/${pass+fail} passed`);process.exit(fail?1:0);
