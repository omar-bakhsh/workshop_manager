import assert from 'node:assert';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../daily_card.html', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
let pass = 0, total = 0;
const check = (name, cond) => { total++; if (cond) pass++; else console.log('FAIL', name); };

// @page must be top-level (not nested in @media print, which some browsers ignore)
const pageIdx = html.indexOf('@page');
const mediaIdx = html.indexOf('@media print');
check('@page exists before @media print (top-level)', pageIdx > -1 && mediaIdx > -1 && pageIdx < mediaIdx);
check('A4 portrait', /@page\s*\{[^}]*size:\s*A4 portrait/.test(html));
check('no landscape page size', !/size:[^;}]*landscape/.test(html));
// Running header repeats on every page via margin box (static text:
// Chromium drops margin-box content that uses string())
check('running header margin box', /@top-center\s*\{[^}]*content:\s*"الكرت اليومي"/.test(html));
check('no string() in margin box', !/@top-center\s*\{[^}]*string\(/.test(html));
// Page number x of y on every page
check('page counter', /@bottom-center\s*\{[^}]*counter\(page\)[^}]*counter\(pages\)/.test(html));
// Table header repeats, rows never split across pages
check('thead repeats', /thead\s*\{[^}]*display:\s*table-header-group/.test(html));
check('rows not split', /tr\s*\{[^}]*break-inside:\s*avoid/.test(html));
// Multi-page allowed: no fixed height / one-page squeeze on print containers
check('no print height cap', !/@media print[\s\S]*?(?:main|\.card)\s*\{[^}]*height:\s*\d/.test(html));
check('cards may break across pages', /\.card\s*\{[^}]*break-inside:\s*auto/.test(html));
// Section titles stay with their content
check('h2 not orphaned', /h2\s*\{[^}]*break-after:\s*avoid/.test(html));
// Nothing deleted in print: empty expenses section still prints its note
check('empty section not hidden in print', !/\.empty-section\s*\{[^}]*display:\s*none/.test(html));
// Table fits portrait width without horizontal crop
check('print table full width fixed layout', /@media print[\s\S]*?table\s*\{[^}]*width:\s*100%[^}]*table-layout:\s*fixed/.test(html));
check('long text wraps in print', /overflow-wrap:\s*anywhere/.test(html));
// Cache bumped so Omar device picks the new print rules
check('sw cache bumped', /v8\.(3[5-9]|[4-9]\d)/.test(sw));
console.log(`${pass}/${total}`);
assert.equal(pass, total);
