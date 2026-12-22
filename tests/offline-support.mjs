// اختبار دعم الأوفلاين: فحوص ثابتة + منع تكرار مزامنة الخادم ببيانات وهمية.
// يحتاج node_modules (NODE_MODULES_DIR أو ./node_modules).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} :: ${detail}`); }
}
const read = p => { try { return fs.readFileSync(path.join(repo, p), 'utf8'); } catch { return ''; } };

const sw = read('sw.js');
check('sw-precaches-shell', /cache\.addAll|cache\.put/.test(sw), 'لا تخزين فعلي في service worker');
check('sw-no-nuclear-clear', !/NUCLEAR CLEAR/.test(sw), 'يمسح كل الكاش عند التفعيل');
check('sw-navigation-fallback', /navigate/.test(sw) && /cache\.match/.test(sw));

const off = read('public/js/offline.js');
check('offline-js-exists', off.length > 2000, 'public/js/offline.js مفقود أو صغير');
check('offline-indexeddb-queue', /indexedDB/.test(off) && /queue/.test(off));
check('offline-sync-replay', /X-Offline-Idempotency-Key/.test(off) && /sync/.test(off));
check('offline-blocks-external', /tabby/.test(off) && /zatca/.test(off) && /لا يعمل دون اتصال|يحتاج اتصال/.test(off));
check('offline-cached-data-label', /بيانات محفوظة/.test(off));
check('offline-temp-number', /OFF-/.test(off));

const theme = read('public/js/theme.js');
check('pages-load-offline', /offline\.js\?v=1/.test(read('reception.html')) && /offline\.js\?v=1/.test(read('cash_box.html')) && /offline\.js\?v=1/.test(read('inspector.html')));
check('theme-pending-states', /بانتظار المزامنة/.test(theme) && /تمت المزامنة/.test(theme) && /فشل/.test(theme));

const server = read('server.js');
check('server-idempotency-table', /offline_sync_keys/.test(server));
check('server-idempotency-header', /x-offline-idempotency-key/i.test(server));

// سلوكي: إعادة إرسال عملية مزامنة بنفس المفتاح لا تكرر القيد
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-test-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');
const PORT = 18147;
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, PORT: String(PORT) };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const srv = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
srv.stdout.on('data', d => { log += d; });
srv.stderr.on('data', d => { log += d; });
let token = '';
async function req(method, p, body, headers = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  let r = await req('POST', '/api/setup/complete', {
    establishment: { workshop_name: 'ورشة وهمية', vat_number: '300000000000003', commercial_register: '1000000000', national_address: 'عنوان وهمي' },
    admin: { password: 'FakePass123' }, lifts: 1, opening: { cash: 0, bank: 0 },
  });
  check('setup', r.status === 200, JSON.stringify(r.data));
  r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' });
  token = (r.data && (r.data.token || r.data.auth_token)) || '';
  check('login', !!token, JSON.stringify(r.data).slice(0, 200));

  const key = 'offline-test-key-1';
  const body = { entry_type: 'expense', payment_method: 'cash', amount: 17, category: 'تجربة أوفلاين', description: 'مصروف وهمي أوفلاين' };
  const first = await req('POST', '/api/cash-box', body, { 'X-Offline-Idempotency-Key': key });
  const second = await req('POST', '/api/cash-box', body, { 'X-Offline-Idempotency-Key': key });
  check('cash-first-ok', first.status === 200 && first.data && first.data.id, JSON.stringify(first.data));
  check('cash-replay-same-id', second.status === 200 && second.data && second.data.id === first.data.id,
    `first=${JSON.stringify(first.data)} second=${JSON.stringify(second.data)}`);
  const list = await req('GET', '/api/cash-box');
  const entries = Array.isArray(list.data) ? list.data : (list.data.entries || list.data.data || []);
  const mine = entries.filter(e => String(e.description || '').includes('مصروف وهمي أوفلاين'));
  check('cash-no-duplicate', mine.length === 1, `count=${mine.length}`);
} catch (e) {
  check('behavioral-run', false, e.message + '\n' + log.slice(-500));
} finally {
  srv.kill('SIGTERM');
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
