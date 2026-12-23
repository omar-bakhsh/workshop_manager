import fs from 'node:fs';
import vm from 'node:vm';
const read = p => fs.readFileSync(new URL('../'+p, import.meta.url), 'utf8');
let pass=0, fail=0;
const check=(name,ok)=>{ console.log((ok?'PASS ':'FAIL ')+name); ok?pass++:fail++; };
const inspector=read('inspector.html');
const jobList=read('job_orders_list.html');
const inspList=read('inspections_list.html');
const jobOrder=read('job_order.html');
const app=read('public/js/app-config.js');

// Plate input clarity
check('plate inputs at least 44px tall', /\.plate-input\s*\{[^}]*height:\s*44px/s.test(inspector));
check('plate letters large (>=19px)', /\.plate-input\.letter\s*\{[^}]*font-size:\s*(19|2\d)px/s.test(inspector));
check('plate numbers large (>=19px)', /\.plate-input\.number\s*\{[^}]*font-size:\s*(19|2\d)px/s.test(inspector));
check('plate placeholders high contrast', /\.plate-input::placeholder\s*\{[^}]*color:\s*(#334155|var\(--c-text-2\))[^}]*opacity:\s*1/s.test(inspector));
check('plate clear button exists', /id="plateClearBtn"/.test(inspector) && /مسح اللوحة/.test(inspector));
check('clear button clears only plate inputs', /plateClearBtn[\s\S]{0,600}querySelectorAll\('\.plate-input'\)[\s\S]{0,300}value\s*=\s*''/.test(inspector));
check('backspace on empty clears previous and focuses it', /Backspace[\s\S]{0,400}inputs\[index - 1\]\.value\s*=\s*''[\s\S]{0,200}inputs\[index - 1\]\.focus\(\)/.test(inspector));
check('paste distributes plate across boxes', /addEventListener\('paste'/.test(inspector));
check('arabic digits converted in plate numbers', /0660|٠١٢٣٤٥٦٧٨٩/.test(inspector.slice(inspector.indexOf('function setupPlateInputs'), inspector.indexOf('function formatPlateDisplay'))));

// Plate display boxes
for (const [name,src] of [['job orders',jobList],['inspections',inspList]]) {
  check(name+' plate-box large isolated LTR', /\.plate-box\s*\{[^}]*font-size:\s*(15|1[6-9]|2\d)px[^}]*direction:\s*ltr[^}]*unicode-bidi:\s*isolate/s.test(src));
  check(name+' plate-box spans dir=ltr', (src.match(/class="plate-box" dir="ltr"/g)||[]).length>=2);
}

// Date helper behavior
let helperOk=false, helperVals=[];
try {
  const ctx={window:{}, console};
  vm.createContext(ctx);
  const m=app.match(/window\.formatDateYMD\s*=\s*function[\s\S]*?\n\};/);
  if(m){ vm.runInContext(m[0],ctx); const f=ctx.window.formatDateYMD;
    helperVals=[f(new Date(2026,11,23)), f('2026-12-23T10:00:00'), f('23/12/2026'), f('2026/12/23')];
    helperOk=helperVals.every(v=>v==='2026/12/23');
  }
} catch(e) { helperVals=[String(e)]; }
check('formatDateYMD always YYYY/MM/DD '+JSON.stringify(helperVals), helperOk);

for (const [name,src] of [['job orders',jobList],['inspections',inspList],['inspector',inspector],['job order',jobOrder]]) {
  check(name+' uses formatDateYMD', /formatDateYMD/.test(src));
  check(name+' no locale date that can flip', !/toLocaleDateString\('(en-GB|ar-SA)/.test(src));
}
check('date displays isolated LTR in lists', /class="date-ymd" dir="ltr"/.test(jobList) && /class="date-ymd" dir="ltr"/.test(inspList));
check('cache bust app-config on key pages', [inspector,jobList,inspList,jobOrder].every(s=>/app-config\.js\?v=20261223plate-date/.test(s)));


// Warranty stamps: invoice only, not quotation
const jobOrderSrc=read('job_order.html');
check('stamps not in inspector top bar', !/top-nav-actions[\s\S]{0,3000}showWarrantyStamp/.test(inspector.slice(0,inspector.indexOf('controls-row'))));
check('stamps in invoice-only options hidden by default', /id="invoiceStampOptions"[^>]*display:none/.test(inspector) && inspector.indexOf('invoiceStampOptions') < inspector.indexOf('showWarrantyStamp'));
check('stamp visibility tied to invoice/closing', /updateStampOptionsVisibility/.test(inspector) && /tax_invoice/.test(inspector.slice(inspector.indexOf('function updateStampOptionsVisibility'), inspector.indexOf('function updateStampOptionsVisibility')+600)));
check('job order invoice stamps kept', /id="showWarrantyStamp"/.test(jobOrderSrc) && /id="showExtraStamp"/.test(jobOrderSrc));
check('invoice sheet stamps kept opt-in', inspector.includes("getElementById('showWarrantyStamp')?.checked"));

console.log(`\n${pass}/${pass+fail} passed`);
process.exit(fail?1:0);
