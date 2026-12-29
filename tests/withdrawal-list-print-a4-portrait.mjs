import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' :: ' + d)); ok ? pass++ : fail++; };

// Omar: كشف السحبيات اليومية must print A4 portrait, not landscape,
// over as many pages as needed, without losing any content.
const adminJs = fs.readFileSync(path.join(repo, 'public/js/admin.js'), 'utf8');
const start = adminJs.indexOf('async function printWithdrawalList()');
const end = adminJs.indexOf('// ==========================================', start + 10);
const fn = adminJs.slice(start, end > start ? end : start + 6000);
check('function-found', start >= 0 && fn.includes('كشف السحبيات اليومية'));
check('a4-portrait', /@page\s*\{[^}]*size\s*:\s*A4\s+portrait/.test(fn), fn.slice(0, 400));
check('no-landscape', !/landscape/.test(fn));
check('page-numbers', /@bottom-center\s*\{[^}]*counter\(page\)[^}]*counter\(pages\)/.test(fn));
check('repeating-thead', /thead\s*\{[^}]*display\s*:\s*table-header-group/.test(fn));
check('row-not-split', /tr\s*\{[^}]*break-inside\s*:\s*avoid/.test(fn) && /page-break-inside\s*:\s*avoid/.test(fn));
check('bank-header-not-orphaned', /bank-header[^{]*\{[^}]*break-after\s*:\s*avoid/.test(fn));
check('footer-not-split', /\.footer\s*\{[^}]*break-inside\s*:\s*avoid/.test(fn));
// No content deleted: all existing columns, total, notes, limit, credit line stay.
for (const s of ['الموظف', 'المبلغ', 'راتب متبقي من اكسل', 'الإجمالي', 'ملاحظات', 'الحد الأعلى للسحب', 'نظام إدارة الورش'])
  check('content-kept-' + s, fn.includes(s));
check('negative-isolated', fn.includes('unicode-bidi:isolate'));
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
