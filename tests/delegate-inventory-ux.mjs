// قبول صفحة مندوب القطع 2026-12-24: صلاحية القسم تصل API،
// وتخطيط جوال بلا تجاوز أفقي ولا حجب سفلي ولا رسالة خطأ بلون نجاح.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => { try { return fs.readFileSync(path.join(repo, p), 'utf8'); } catch { return ''; } };
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + detail)); ok ? pass++ : fail++; };
const inv = read('inventory.html');
const server = read('server.js');

check('login-selects-can-manage-parts', /COALESCE\(s\.can_manage_parts, 0\) AS can_manage_parts/.test(server));
check('token-carries-parts-flag', /cmp:/.test(server));
check('technician-parts-allowlist', /PARTS_DELEGATE_PREFIXES/.test(server) && server.includes("'/parts'") && server.includes("'/supplier-quotes'"));
check('stock-approval-stays-admin', server.includes('stock-movements') && server.includes('(approve|reject)'));
check('no-global-button-width100', !/button,\.filebtn\{min-height:56px[^}]*width:100%\}/.test(inv));
check('nav-conn-tabs-width-auto', /\.uni-nav button[^{]*\{[^}]*width:auto/.test(inv) && /\.tabs button\{[^}]*width:auto/.test(inv));
check('no-horizontal-overflow-guard', /overflow-x:clip/.test(inv));
check('msg-error-style', /#msg\.error\{[^}]*--c-danger-soft/.test(inv) && /function showMsg/.test(inv));
check('init-independent-loads', /Promise\.allSettled/.test(inv));
check('finance-loads-first', inv.indexOf('loadFinance();') > -1 && inv.indexOf('loadFinance();') < inv.indexOf('Promise.allSettled'));
check('quick-actions-grid', /quick-grid/.test(inv));
check('kpi-compact', /\.kpi\{padding:10px 12px/.test(inv));
check('bottom-tabs-clearance', /padding-bottom:calc\(72px \+ env\(safe-area-inset-bottom\)\)/.test(inv));
check('dark-surface-token', /--card:var\(--c-surface\)/.test(inv));
check('svg-quick-icons', (inv.match(/<svg/g) || []).length >= 3);
check('cache-bumped', /inventory-ux-20261224/.test(inv) || /v8\.5-delegate-20261224/.test(read('sw.js')));

const bell = read('public/js/notif-bell.js');
check('photo-uploads-to-server', inv.includes("fetch('/api/receipts/upload'") && inv.includes('بانتظار اعتماد المدير'));
check('photo-notify-admin', server.includes('صورة مندوب القطع بانتظار الاعتماد'));
check('receipt-status-pending', /status VARCHAR\(20\)/.test(server) && server.includes("'pending'"));
check('receipt-review-admin-only', server.includes('/receipts/') && /review/.test(server) && /isAdminOnlyRoute/.test(server));
check('admin-review-ui', inv.includes('adminReceipts') && inv.includes('اعتماد') && inv.includes('رفض'));
check('bell-routes-to-requests', bell.includes('inventory.html#requests'));
check('delegate-sees-own-receipts', inv.includes('serverReceipts'));
check('offline-photo-honest', inv.includes('لم تصل الأدمن بعد'));


check('admin-edit-receipt', server.includes("app.put('/api/receipts/:id'") && inv.includes('حفظ التعديل'));
check('reject-reason-required', server.includes('سبب الرفض مطلوب'));
check('delegate-reply-resend', server.includes("/reply'") && inv.includes('رد وإعادة إرسال'));
check('receipt-history', server.includes('receipt_history') && inv.includes('سجل المراجعة'));
check('original-photo-kept', server.includes('original_file_path'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
