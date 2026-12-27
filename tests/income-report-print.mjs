import assert from 'node:assert';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../income_report.html', import.meta.url), 'utf8');
let pass = 0, total = 0;
const check = (name, cond) => { total++; if (cond) pass++; else console.log('FAIL', name); };
// Icons have explicit fixed px sizes in this report (not em-scaled)
check('report icons fixed 14px', /\.page \.ic\s*\{[^}]*width:\s*14px[^}]*height:\s*14px/.test(html));
check('badge icons fixed 12px', /\.sec-badge \.ic\s*\{[^}]*width:\s*12px/.test(html));
check('logo icon fixed 22px', /\.logo-box \.ic\s*\{[^}]*width:\s*22px/.test(html));
// A4 portrait, page numbers, repeated header
check('A4 portrait', /@page\s*\{[^}]*size:\s*A4 portrait/.test(html));
check('page counter', /counter\(page\)/.test(html) && /counter\(pages\)/.test(html));
check('thead repeats', /thead\s*\{[^}]*display:\s*table-header-group/.test(html));
check('rows not split', /tr\s*\{[^}]*break-inside:\s*avoid/.test(html));
// Compact print rows so 20 employees fit one portrait page
check('compact print cell padding', /@media print[\s\S]*?td\s*\{[^}]*padding:\s*4px 6px/.test(html));
check('compact print header', /@media print[\s\S]*?\.report-header\s*\{[^}]*margin-bottom:\s*8px/.test(html));
// Rank is a number, not a circle icon
check('rank numeric', !/rankDisplay = '<svg/.test(html));
// Workshop name bidi-isolated, no overlap
check('workshop name isolated', /#reportWorkshopName\s*\{[^}]*unicode-bidi:\s*isolate/.test(html));
// Print grayscale, screen keeps identity colors
check('print grayscale', /@media print[\s\S]*?filter:\s*grayscale\(1\)/.test(html) || /@media print[\s\S]*?\.sec-badge\s*\{[^}]*background:\s*#eee/.test(html));
// English numerals
check('en-US numerals', /toLocaleString\('en-US'\)/.test(html));
console.log(`${pass}/${total}`);
assert.equal(pass, total);
