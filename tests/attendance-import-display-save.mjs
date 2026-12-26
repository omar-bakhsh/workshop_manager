// استيراد تقرير الحضور (attends.xls) وعرضه وحفظه وإعادة فتحه دون تكرار.
// يستخدم ملف عمر إن وجد محليًا، وإلا ملفًا وهميًا بنفس الشكل. SQLite معزولة.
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

// واجهة المدير: ترسل رقم البصمة وتعرض الوقت كما هو دون إزاحة منطقة زمنية
const adminJs = fs.readFileSync(path.join(repo, 'public/js/admin.js'), 'utf8');
check('admin import sends biometric code', /code:\s*String\(r\[2\]/.test(adminJs));
check('admin display uses wall time not Date shift', /formatPunchWall/.test(adminJs)
  && !/new Date\(row\.check_in\)\.toLocaleTimeString/.test(adminJs));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-import-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');

const PORT = 18198;
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, PORT: String(PORT), TZ: 'UTC' };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const server = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });

let token = '';
async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
async function preview(fileBuf, name) {
  const fd = new FormData();
  fd.append('file', new Blob([fileBuf]), name);
  const res = await fetch(BASE + '/api/attendance/import-excel/preview', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: fd,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  let r = await req('POST', '/api/setup/complete', {
    establishment: { workshop_name: 'ورشة وهمية للاختبار', vat_number: '300000000000003', commercial_register: '1000000000', national_address: 'عنوان وهمي' },
    admin: { password: 'FakePass123' }, lifts: 1, opening: { cash: 0, bank: 0 },
  });
  check('setup', r.status === 200, JSON.stringify(r.data));
  r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' });
  token = r.data && (r.data.token || r.data.access_token) || '';
  check('login', !!token, JSON.stringify(r.data).slice(0, 200));

  // ملف عمر الحقيقي إن وجد، وإلا بديل وهمي بنفس الأعمدة الثلاثة
  const realPath = process.env.ATTENDS_FILE || path.join(os.homedir(), 'workspace/user/files/attends.xls');
  let fileBuf, fileName, expected = null;
  if (fs.existsSync(realPath)) {
    fileBuf = fs.readFileSync(realPath); fileName = 'attends.xls';
    expected = { punches: 662, people: 18, personDays: 340, incomplete: 52, from: '2026-12-01', to: '2026-12-26' };
  } else {
    const XLSX = (await import(path.join(nm, 'xlsx/xlsx.mjs'))).default;
    const rows = [['الاسم', 'التاريخ والوقت', 'رقم البصمه'],
      ['FakeOne', new Date(2026, 11, 1, 9, 15), '101'], ['FakeOne', new Date(2026, 11, 1, 18, 5), '101'],
      ['102', new Date(2026, 11, 1, 18, 20), '102']];
    const ws = XLSX.utils.aoa_to_sheet(rows); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet 1');
    fileBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xls' }); fileName = 'attends.xls';
    expected = { punches: 3, people: 2, personDays: 2, incomplete: 1, from: '2026-12-01', to: '2026-12-01' };
  }

  r = await preview(fileBuf, fileName);
  check('preview ok', r.status === 200 && r.data && r.data.success, JSON.stringify(r.data).slice(0, 300));
  const people = (r.data && r.data.people) || [];
  check('preview total punches', r.data.total_punches === expected.punches, String(r.data.total_punches));
  check('preview people count', people.length === expected.people, String(people.length));
  check('preview date range', r.data.date_range.from === expected.from && r.data.date_range.to === expected.to,
    JSON.stringify(r.data.date_range));
  check('every person has biometric code', people.every(p => String(p.biometric_code || '').trim() !== ''),
    JSON.stringify(people.map(p => p.biometric_code)));
  check('codes distinct', new Set(people.map(p => String(p.biometric_code))).size === people.length);
  check('department is not the code', people.every(p => String(p.department || '') !== String(p.biometric_code)),
    JSON.stringify(people.map(p => p.department)));
  check('person-days sum', people.reduce((a, p) => a + p.days_present, 0) === expected.personDays,
    String(people.reduce((a, p) => a + p.days_present, 0)));
  check('incomplete days sum', people.reduce((a, p) => a + p.incomplete_days, 0) === expected.incomplete,
    String(people.reduce((a, p) => a + p.incomplete_days, 0)));
  // بصمة مسائية وحيدة = انصراف بلا دخول، لا دخول وهمي
  const pmOnly = people.flatMap(p => p.daily_records).filter(d => d.missing_punch === 'checkin');
  check('evening single punch is checkout-only', expected.punches < 10 ? pmOnly.length === 1 : pmOnly.length >= 19,
    String(pmOnly.length));
  check('checkout-only has no check_in', pmOnly.every(d => !d.check_in && !!d.check_out));

  // موظفون وهميون بعدد أشخاص الملف، والربط يدوي كما يفعل عمر أول مرة
  const empIds = [];
  for (let i = 0; i < people.length; i++) {
    const e = await req('POST', '/api/employees', { name: `موظف وهمي ${i + 1}`, username: `fakeemp${i + 1}`, password: 'FakePass123', base_salary: 3000 });
    empIds.push(e.data && (e.data.id || e.data.employee_id));
  }
  check('fake employees created', empIds.every(Boolean), JSON.stringify(empIds));
  const mapped = people.map((p, i) => ({
    employee_id: empIds[i], biometric_code: p.biometric_code,
    biometric_name: p.biometric_name, department: p.department, daily_records: p.daily_records,
  }));
  const commitBody = {
    people: mapped, date_from: expected.from, date_to: expected.to,
    grace_minutes: 5, weekly_off_days: [5], record_absences: true, save_mappings: true,
  };
  r = await req('POST', '/api/attendance/import-excel/commit', commitBody);
  check('commit ok', r.status === 200 && r.data.success, JSON.stringify(r.data).slice(0, 300));
  const sum1 = (r.data.summary || []).reduce((a, s) => ({
    present: a.present + s.present_days, absent: a.absent + s.absent_days, incomplete: a.incomplete + s.incomplete_days,
  }), { present: 0, absent: 0, incomplete: 0 });
  check('commit present = person-days', sum1.present === expected.personDays, JSON.stringify(sum1));
  check('commit records absences', expected.punches < 10 ? sum1.absent === 0 : sum1.absent > 0, JSON.stringify(sum1));
  check('commit incomplete', sum1.incomplete === expected.incomplete, JSON.stringify(sum1));

  // العرض بعد الحفظ: كل السجلات، تواريخ وأوقات جدارية نصية
  r = await req('GET', `/api/attendance/report?from_date=${expected.from}&to_date=${expected.to}`);
  const report1 = Array.isArray(r.data) ? r.data : [];
  check('report rows = present+absent', report1.length === sum1.present + sum1.absent,
    `${report1.length} vs ${sum1.present}+${sum1.absent}`);
  check('report dates are YYYY-MM-DD strings', report1.every(x => /^\d{4}-\d{2}-\d{2}$/.test(String(x.date))),
    JSON.stringify(report1.slice(0, 2).map(x => x.date)));
  check('report times are wall strings', report1.filter(x => x.check_in)
    .every(x => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(String(x.check_in))),
    JSON.stringify(report1.slice(0, 2).map(x => x.check_in)));

  // ملخص التقرير الشامل يطابق
  r = await req('GET', `/api/hr/attendance/summary-report?start_date=${expected.from}&end_date=${expected.to}&employee_id=all`);
  const tot = (r.data && r.data.totals) || {};
  check('summary present matches', tot.present_days === sum1.present, JSON.stringify(tot));
  check('summary absent matches', tot.absent_days === sum1.absent, JSON.stringify(tot));
  check('summary incomplete matches', tot.incomplete_days === sum1.incomplete, JSON.stringify(tot));

  // إعادة الاستيراد نفسه: معاينة مربوطة بالرقم، وحفظ بلا تكرار
  r = await preview(fileBuf, fileName);
  const people2 = (r.data && r.data.people) || [];
  check('re-preview all matched by saved code', people2.length === people.length
    && people2.every(p => p.matched_employee_id), JSON.stringify(people2.map(p => p.matched_employee_id)));
  r = await req('POST', '/api/attendance/import-excel/commit', commitBody);
  check('re-commit ok', r.status === 200 && r.data.success, JSON.stringify(r.data).slice(0, 200));
  r = await req('GET', `/api/attendance/report?from_date=${expected.from}&to_date=${expected.to}`);
  check('no duplicate rows after reimport', Array.isArray(r.data) && r.data.length === report1.length,
    `${r.data && r.data.length} vs ${report1.length}`);

  // مسار رئيسية المدير: المطابقة برقم البصمة حتى لو الاسم مختلف، وبلا تكرار
  const p0 = people[0];
  const d0 = p0.daily_records.find(d => d.check_in && d.check_out);
  r = await req('POST', '/api/attendance/import', {
    grace_minutes: 5,
    punches: [
      { name: 'اسم مختلف تمامًا', code: p0.biometric_code, datetime: d0.check_in },
      { name: 'اسم مختلف تمامًا', code: p0.biometric_code, datetime: d0.check_out },
    ],
  });
  check('admin path matches by code', r.status === 200 && r.data.success && r.data.imported_days === 1
    && !(r.data.unmatched || []).length, JSON.stringify(r.data));
  r = await req('GET', `/api/attendance/report?from_date=${expected.from}&to_date=${expected.to}`);
  check('admin path no duplicates', Array.isArray(r.data) && r.data.length === report1.length,
    `${r.data && r.data.length} vs ${report1.length}`);
} catch (e) {
  fail++; console.log('FAIL harness :: ' + (e.stack || e));
} finally {
  server.kill('SIGTERM');
  console.log(`RESULT pass=${pass} fail=${fail} tmp=${tmp}`);
  if (fail) console.log('--- server log tail ---\n' + log.slice(-3000));
  process.exit(fail ? 1 : 0);
}
