// قبول توحيد التصميم الآمن 2026-12-23: توثيق وفحص ومتغيرات ومكونات،
// دون تغيير منطق أو هوية. الأعداد خط أساس من فحص الخطوة صفر.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => { try { return fs.readFileSync(path.join(repo, p), 'utf8'); } catch { return ''; } };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + detail)); ok ? pass++ : fail++; };

const pages = fs.readdirSync(repo).filter(f => f.endsWith('.html')).sort();
const html = pages.map(f => [f, read(f)]);
const theme = read('public/css/theme.css');

check('design-guide-exists', read('docs/DESIGN_SYSTEM.md').length > 2000);
check('check-script-exists', read('scripts/check-design.mjs').length > 1500);
check('tokens-defined-outside-media', /:root\s*\{[^}]*--c-surface/.test(theme) && /--c-text:/.test(theme) && /--c-accent:/.test(theme));
check('tokens-dark-variants', /dark-mode[\s\S]{0,400}--c-surface/.test(theme));
check('tokens-print-light', /@media print\s*\{[^}]*--c-surface:\s*#ffffff/.test(theme));
check('components-badge-table', /\.badge-success/.test(theme) && /\.table-responsive/.test(theme));
check('components-focus-disabled', /:focus-visible/.test(theme) && /:disabled/.test(theme));
check('touch-target-inputs', /input[^{]*\{[^}]*min-height:\s*var\(--c-touch\)/s.test(theme));
check('svg-icon-class', /\.ic\s*\{[^}]*width:\s*1em/.test(theme));
check('all-pages-viewport-rtl', html.every(([, s]) => /name="viewport"/.test(s) && /lang="ar"/.test(s) && /dir="rtl"/.test(s)),
  html.filter(([, s]) => !(/name="viewport"/.test(s) && /dir="rtl"/.test(s))).map(([f]) => f).join(','));
check('all-pages-load-theme', html.every(([, s]) => /theme\.css\?v=7-design/.test(s)),
  html.filter(([, s]) => !/theme\.css\?v=7-design/.test(s)).map(([f]) => f).join(','));
const hexCount = html.reduce((n, [, s]) => n + (s.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length, 0);
check('hardcoded-colors-reduced', hexCount < 1700, 'hex=' + hexCount + ' baseline=3140');
const faCount = html.reduce((n, [, s]) => n + (s.match(/\bfa-solid\b/g) || []).length, 0);
check('fontawesome-reduced', faCount < 260, 'fa-solid=' + faCount + ' baseline=685');
const cairo = html.filter(([, s]) => /family=Cairo|font-family:\s*'Cairo'/.test(s)).map(([f]) => f);
check('font-unified-no-cairo', cairo.length === 0, cairo.join(','));
check('no-emoji-ui', !html.some(([, s]) => /[\u{1F300}-\u{1FAFF}]/u.test(s)));
check('sw-cache-bumped', /workshop-manager-v8\.3-design-20261223/.test(read('sw.js')));
check('plate-date-untouched-markers', /plateClearBtn/.test(read('inspector.html')) && /formatDateYMD/.test(read('public/js/app-config.js')));
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
