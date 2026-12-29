// تحسين الكرت اليومي: عرض وطباعة فقط — ملخص أولًا، تدقيق آلي، نسختان.
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../daily_card.html', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
let pass = 0, total = 0;
const check = (n, c) => { total++; if (c) pass++; else console.log('FAIL', n); };

// RTL + A4 portrait + page numbers + repeating headers + unbroken rows
check('rtl arabic', /<html lang="ar" dir="rtl">/.test(html));
check('A4 portrait', /@page\s*\{[^}]*size:\s*A4 portrait/.test(html));
check('page numbers', /counter\(page\)[^}]*counter\(pages\)/.test(html));
check('thead repeats', /thead\s*\{[^}]*display:\s*table-header-group/.test(html));
check('rows unbroken', /tr\s*\{[^}]*break-inside:\s*avoid/.test(html));

// Financial summary first, details after (DOM order)
const summaryIdx = html.indexOf('id="summaryCard"');
const invoicesIdx = html.indexOf('فواتير عملاء اليوم');
const expensesIdx = html.indexOf('id="expCard"');
check('summary before invoices', summaryIdx > -1 && summaryIdx < invoicesIdx);
check('invoices before expenses details', invoicesIdx < expensesIdx);

// Screen palette navy/blue/gray/white + compact alternating table
check('navy screen palette', /--dc-navy:\s*#0f2a4a/.test(html) && /--dc-blue:/.test(html));
check('alternating rows screen', /tbody tr:nth-child\(even\)/.test(html));
check('compact invoice rows', /\.invoice-table th,\.invoice-table td\{[^}]*padding:\s*[34]px/.test(html));

// Print B/W economical: grays, no large dark backgrounds, alternating, thin borders
const printCss = html.slice(html.indexOf('@media print'));
check('print alternating gray', /@media print[\s\S]*tbody tr:nth-child\(even\)[^}]*background:#f2f2f2/.test(html));
check('print no dark daily-income block', !/\.di-value\{background:#333/.test(printCss));
check('print thin borders', /@media print[\s\S]*border:0\.5pt solid/.test(html));
check('color print variant class', /body\.print-color/.test(html));
check('bw print button', /printReport\('bw'\)/.test(html));
check('color print button', /printReport\('color'\)/.test(html));

// Automatic audit from original API data, alert without changing numbers
check('audit panel exists', /id="auditPanel"/.test(html));
check('audit invoices vs revenue', /مجموع الفواتير/.test(html) && /auditCheck\(/.test(html));
check('audit expenses vs details', /مجموع المصروفات/.test(html));
check('audit payment methods', /طرق الدفع/.test(html));
check('audit balances vs movements', /أرصدة الكاش والبنك/.test(html));
check('audit alert text', /تنبيه تدقيق/.test(html) && /لم تُعدَّل الأرقام/.test(html));
check('audit reads api data not dom text', /function auditDailyCard\(d\)/.test(html));

// Nothing removed: import tools, tech income, summary lines stay
check('import kept', /استيراد كرت يومي/.test(html));
check('tech income kept', /دخل الفنيين/.test(html));
check('reception link kept', /reception\.html/.test(html));
check('cache bumped v8.36', /v8\.36/.test(sw));

console.log(`${pass}/${total}`);
if (pass !== total) process.exit(1);
