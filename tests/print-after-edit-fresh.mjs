import fs from 'node:fs';
const insp = fs.readFileSync('inspector.html','utf8');
const jo = fs.readFileSync('job_order.html','utf8');
const sw = fs.readFileSync('sw.js','utf8');
let pass=0, fail=0;
const t=(name,cond)=>{ cond?pass++:fail++; console.log((cond?'PASS':'FAIL')+' '+name); };
const body=(src,fn)=>{ const i=src.indexOf('function '+fn); if(i<0) return ''; const j=src.indexOf('\n        function ', i+10); return src.slice(i, j<0?i+4000:j); };

for (const [label,src] of [['inspector',insp],['job_order',jo]]) {
  t(label+' prepareJobOrderSheet syncs screen first', /function prepareJobOrderSheet\(\)\s*\{\s*syncPrintFromScreen\(\)/.test(src));
  t(label+' prepareOfficialQuotationSheet syncs screen first', /function prepareOfficialQuotationSheet\(\)\s*\{\s*syncPrintFromScreen\(\)/.test(src));
  const sync = body(src,'syncPrintFromScreen');
  t(label+' sync reads editable #tableBody rows only', sync.includes("#tableBody tr") && !sync.includes('tbody tr'));
  t(label+' sync carries row total', /total\s*:/.test(sync) && sync.includes('row-total'));
  t(label+' beforeprint prepares sheets (Ctrl+P)', /addEventListener\('beforeprint'/.test(src));
}
const save = body(insp,'saveInspection');
t('saveInspection updates currentInspection with saved items', /currentInspection\s*=\s*Object\.assign/.test(save) && save.includes('items'));
t('job_order doPrint refetches latest before printing', /async function doPrint\(\)[\s\S]{0,300}await loadOrder\(\)/.test(jo));
t('job_order printTaxInvoice refetches latest before printing', /async function printTaxInvoice\(\)[\s\S]{0,300}await loadOrder\(\)/.test(jo));
t('cache bumped past v8.25', !sw.includes('v8.25'));
console.log(`\n${pass}/${pass+fail}`);
process.exit(fail?1:0);
