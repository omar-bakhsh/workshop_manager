import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const check = (n, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + n); ok ? pass++ : fail++; };
// Omar: report name is كشف رواتب المتبقية, not كشف السحبيات اليومية,
// everywhere the user sees it: button, tooltip, print heading, PDF title.
const adminHtml = fs.readFileSync(path.join(repo, 'admin.html'), 'utf8');
const adminJs = fs.readFileSync(path.join(repo, 'public/js/admin.js'), 'utf8');
check('button-text', adminHtml.includes('>كشف رواتب المتبقية</span>'));
check('button-title', adminHtml.includes('title="طباعة كشف رواتب المتبقية"'));
check('print-heading', adminJs.includes('>كشف رواتب المتبقية</h1>'));
check('pdf-title', adminJs.includes('<title>كشف رواتب المتبقية</title>'));
check('old-name-gone-ui', !adminHtml.includes('كشف السحبيات') && !adminJs.includes('كشف السحبيات اليومية'));
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
