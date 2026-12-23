#!/usr/bin/env node
// فحص تصميم آمن: يحصي الإرث ولا يفشل بسببه، ويفشل فقط في مخالفات صريحة
// (viewport/RTL/إيموجي) أو تجاوز خطوط الأساس الموثقة في docs/DESIGN_SYSTEM.md.
// الاستثناءات: ألوان طباعة وشعارات وQR ورسوم بيانية داخل JavaScript.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = fs.readdirSync(repo).filter(f => f.endsWith('.html')).sort();
let hex = 0, fa = 0, errors = [];
const perPage = [];
for (const f of pages) {
  const s = fs.readFileSync(path.join(repo, f), 'utf8');
  const h = (s.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length;
  const a = (s.match(/\bfa-solid\b/g) || []).length;
  hex += h; fa += a; perPage.push([f, h, a]);
  if (!/name="viewport"/.test(s)) errors.push(f + ': viewport مفقود');
  if (!/lang="ar"/.test(s) || !/dir="rtl"/.test(s)) errors.push(f + ': lang/dir مفقود');
  if (/[\u{1F300}-\u{1FAFF}]/u.test(s)) errors.push(f + ': إيموجي في الواجهة');
}
// خطوط أساس 2026-12-23 بعد التوحيد؛ لا ترفعها إلا بقرار موثق في الدليل.
const BASE = { hex: 1700, fa: 260 };
console.log(`صفحات: ${pages.length} | ألوان ثابتة: ${hex} (أساس ${BASE.hex}) | fa-solid: ${fa} (أساس ${BASE.fa})`);
console.log('الأعلى ألوانًا:', perPage.sort((x, y) => y[1] - x[1]).slice(0, 5).map(p => `${p[0]}=${p[1]}`).join(' '));
if (hex >= BASE.hex) errors.push('الألوان الثابتة تجاوزت خط الأساس؛ استخدم var(--c-...)');
if (fa >= BASE.fa) errors.push('FontAwesome تجاوز خط الأساس؛ استخدم SVG بصنف .ic');
if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
console.log('OK فحص التصميم ناجح');
