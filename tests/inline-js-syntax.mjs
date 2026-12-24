import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = fs.readdirSync(root).filter(f => f.endsWith('.html')).sort();
let checks = 0, passed = 0;
const failures = [];

for (const page of pages) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  scripts.forEach((m, i) => {
    checks++;
    try {
      new vm.Script(m[1], { filename: `${page}#inline-${i + 1}` });
      passed++;
    } catch (e) {
      failures.push(`${page} inline script ${i + 1}: ${e.message}`);
    }
  });
}

console.log(`inline JS syntax: ${passed}/${checks} scripts in ${pages.length} pages`);
for (const f of failures) console.log('FAIL', f);
if (failures.length) process.exit(1);
