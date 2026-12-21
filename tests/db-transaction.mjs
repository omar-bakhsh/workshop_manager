// اختبار معاملات db.js على SQLite معزولة (بيانات وهمية). MySQL يحتاج خادمًا فلا يغطيه هذا الاختبار.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acct-tx-'));
fs.copyFileSync(path.join(repo, 'db.js'), path.join(tmp, 'db.js'));
fs.copyFileSync(path.join(repo, 'package.json'), path.join(tmp, 'package.json'));
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');
fs.writeFileSync(path.join(tmp, 'run.cjs'), `
const { dbRun, dbGet, initDatabase, withTransaction } = require('./db');
(async () => {
  await initDatabase();
  let pass = 0, fail = 0;
  const check = (n, ok, d='') => { ok ? pass++ : fail++; console.log((ok?'PASS ':'FAIL ') + n + (ok?'':' :: '+d)); };
  await dbRun('BEGIN TRANSACTION');
  await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('tx_rollback_probe', '1')");
  await dbRun('ROLLBACK');
  check('legacy rollback discards', !(await dbGet("SELECT value FROM settings WHERE key='tx_rollback_probe'")));
  await dbRun('BEGIN TRANSACTION');
  await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('tx_commit_probe', '1')");
  await dbRun('COMMIT');
  check('legacy commit persists', !!(await dbGet("SELECT value FROM settings WHERE key='tx_commit_probe'")));
  check('withTransaction exported', typeof withTransaction === 'function');
  if (typeof withTransaction === 'function') {
    try {
      await withTransaction(async () => {
        await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('tx_fn_probe', '1')");
        throw new Error('fake failure');
      });
    } catch (e) {}
    check('withTransaction rollback on error', !(await dbGet("SELECT value FROM settings WHERE key='tx_fn_probe'")));
    await withTransaction(async () => {
      await dbRun("INSERT OR REPLACE INTO settings (key, value) VALUES ('tx_fn_ok', '1')");
    });
    check('withTransaction commit', !!(await dbGet("SELECT value FROM settings WHERE key='tx_fn_ok'")));
  }
  console.log('RESULT pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
`);
const env = { ...process.env };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const r = spawnSync(process.execPath, ['run.cjs'], { cwd: tmp, env, encoding: 'utf8', timeout: 60000 });
process.stdout.write(r.stdout || '');
process.stderr.write((r.stderr || '').split('\n').filter(l => /FAIL|Error/.test(l)).join('\n'));
process.exit(r.status ?? 1);
