// إصلاحات استطلاعات التقارير (جانب الخادم) — بيانات وهمية فقط.
// يعيد إنتاج: الأربعة الفارغة، الأرقام المضللة، VAT الفرعية، رفض دخل بلا موظف، رسوم entries القديم.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : ' :: ' + String(d).slice(0, 400)}`); };
const num = v => Number(v) || 0;

// فحص ثابت: لا ابتلاع أخطاء داخل مسار التقارير الشامل
const serverSrc = fs.readFileSync(path.join(repo, 'server.js'), 'utf8');
const routeStart = serverSrc.indexOf("app.get('/api/reports/comprehensive'");
const routeEnd = serverSrc.indexOf('// ========================================================\n// 📱 ANDROID', routeStart);
const routeSrc = serverSrc.slice(routeStart, routeEnd > routeStart ? routeEnd : undefined);
check('no-swallowed-errors-in-reports-route', !/\.catch\(\(\)\s*=>\s*\[\]\)/.test(routeSrc), 'ما زال .catch(()=>[]) داخل مسار التقارير');
check('no-parts-code', !/p\.code/.test(routeSrc), 'ما زال p.code في مسار التقارير');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reports-fix-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json'])
    fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules missing ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');
const PORT = 18197, BASE = `http://127.0.0.1:${PORT}`; let token = '';
const env = { ...process.env, PORT: String(PORT) };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
let srv, log = '';
function start() {
    srv = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
    srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
}
async function req(m, p, b) {
    const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) });
    const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; }
    return { status: r.status, data: d };
}
async function wait() {
    for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); }
    throw new Error('server timeout ' + log.slice(-500));
}
const P = 'start_date=2026-12-01&end_date=2026-12-31';
const report = async (type, extra = '') => req('GET', `/api/reports/comprehensive?type=${type}&${P}${extra}`);

try {
    start(); await wait();
    let r = await req('POST', '/api/setup/complete', { establishment: { workshop_name: 'ورشة وهمية', vat_number: '300000000000003', commercial_register: '1000000000', national_address: 'عنوان وهمي' }, admin: { password: 'FakePass123' }, lifts: 1, opening: { cash: 0, bank: 0 } });
    check('setup', r.status === 200, JSON.stringify(r.data));
    r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' });
    token = r.data.token || r.data.access_token || '';
    check('login', !!token, JSON.stringify(r.data).slice(0, 200));
    const a = await req('POST', '/api/employees', { name: 'فني وهمي أ', username: 'fakea', specialty: 'mechanic', commission_rate: 10 });
    const b = await req('POST', '/api/employees', { name: 'فني وهمي ب', username: 'fakeb', specialty: 'electrical', commission_rate: 10 });
    const idA = a.data.id, idB = b.data.id;
    check('fake-employees', !!idA && !!idB, JSON.stringify([a.data, b.data]).slice(0, 300));
    srv.kill('SIGTERM'); await new Promise(r => setTimeout(r, 800));
    const dbFile = fs.readdirSync(tmp).find(f => /\.sqlite$|\.db$/.test(f));
    check('db-file', !!dbFile, fs.readdirSync(tmp).join(','));
    const sql = `
UPDATE employees SET target_amount=1000, target=0 WHERE id=${idA};
UPDATE employees SET target_amount=2000, target=0 WHERE id=${idB};
INSERT INTO entries(employee_id,section_id,date,income) VALUES(${idA},1,'2026-12-01',9999);
INSERT INTO inspections(id,inspector_id,assigned_technician_id,customer_name,customer_phone,customer_type,car_type,plate_number,status,car_status,invoice_kind,total_amount,vat_amount,final_amount,paid_amount,remaining_amount,points_redeemed,created_at,invoiced_at,locked_at) VALUES
(9001,${idB},${idA},'عميل فردي وهمي','0500000001','b2c','سيارة وهمية','ABC 1','invoiced','completed','job',1000,150,1150,1150,0,2,'2026-11-20 09:00:00','2026-12-10 10:00:00','2026-12-10 10:00:00'),
(9002,${idB},${idA},'عميل فردي وهمي','0500000001','b2c','سيارة وهمية','ABC 1','quotation','pending','job',800,120,920,0,920,0,'2026-12-05 09:00:00',NULL,NULL),
(9003,${idB},${idA},'شركة وهمية','0500000002','b2b','سيارة شركة','XYZ 2','job_order','in_progress','job',500,0,500,0,500,0,'2026-12-12 09:00:00',NULL,NULL),
(9004,${idB},${idA},'عميل فردي وهمي','0500000001','b2c','سيارة وهمية','ABC 1','invoiced','completed','job',500,0,500,500,0,1,'2026-11-01 09:00:00','2026-11-10 10:00:00','2026-11-10 10:00:00'),
(9005,${idB},${idA},'عميل قديم وهمي','0500000003','b2c','سيارة قديمة','OLD 3','job_order','ready','job',300,0,300,0,300,0,'2026-11-15 09:00:00',NULL,NULL),
(9006,${idB},NULL,'عميل فردي وهمي','0500000001','b2c','','','invoiced','completed','pos',200,30,230,230,0,0,'2026-12-15 09:00:00','2026-12-15 09:00:00','2026-12-15 09:00:00'),
(9007,${idB},${idB},'شركة وهمية','0500000002','b2b','سيارة شركة','XYZ 2','invoiced','completed','job',2100,315,2415,2300,115,0,'2026-12-18 09:00:00','2026-12-20 10:00:00','2026-12-20 10:00:00');
UPDATE inspections SET customer_vat_number='300000000000003' WHERE id IN (9003,9007);
INSERT INTO inspection_items(id,inspection_id,category,item_type,work_type,service_description,quantity,price,total,line_discount,technician_id,technician_net_income) VALUES
(9101,9001,'ميكانيكا','labor','mechanic','أجور وهمية أ',1,600,600,0,${idA},600),
(9102,9001,'ميكانيكا','parts',NULL,'قطع وهمية',1,400,400,0,NULL,0),
(9103,9003,'ميكانيكا','labor','mechanic','عمل جار وهمي',1,500,500,0,${idA},500),
(9104,9007,'صيانة','labor','electrical','أجور وهمية ب',1,1000,1000,0,${idB},1000),
(9105,9007,'صيانة','parts',NULL,'قطع شركة وهمية',1,1000,1000,0,NULL,0),
(9106,9006,'قطع مباشرة','parts',NULL,'بيع مباشر وهمي',1,200,200,0,NULL,0),
(9107,9002,'ميكانيكا','labor','mechanic','تسعيرة وهمية',1,800,800,0,${idA},800),
(9108,9007,'صيانة','external',NULL,'خدمة خارجية وهمية',1,100,100,0,NULL,0);
INSERT INTO inspection_item_technicians(inspection_item_id,inspection_id,technician_id,work_type,share_percent,net_income) VALUES
(9101,9001,${idA},'mechanic',100,600),(9104,9007,${idB},'electrical',100,1000);
INSERT INTO credit_notes(id,note_number,note_type,inspection_id,original_invoice_number,reason,subtotal,vat_amount,total_amount,created_by,created_at)
VALUES(9201,'CN-FAKE-1','credit',9001,'9001','مرتجع وهمي',100,15,115,'admin','2026-12-12 10:00:00');
INSERT INTO credit_note_items(credit_note_id,inspection_item_id,item_type,work_type,technician_id,amount_ex_vat,vat_amount,total_amount,technician_income_reversal)
VALUES(9201,9101,'labor','mechanic',${idA},100,15,115,60);
INSERT INTO parts(id,sku,name,unit,purchase_price,sale_price) VALUES(9301,'SKU-FAKE-1','صنف وهمي','حبة',50,80);
INSERT INTO stock_movements(part_id,movement_type,quantity,signed_quantity,unit_cost,unit_price,status,created_by,created_at) VALUES
(9301,'purchase_in',10,10,50,80,'approved','admin','2026-12-03 09:00:00'),
(9301,'job_issue',2,-2,50,80,'approved','admin','2026-12-04 09:00:00');
INSERT INTO cash_box_entries(entry_type,payment_method,amount,signed_amount,category,description,entry_date,created_by,created_at) VALUES
('receipt','cash',1150,1150,'إيراد فاتورة','فاتورة وهمية 9001','2026-12-10','admin','2026-12-10 10:00:00'),
('receipt','card',230,230,'إيراد فاتورة','بيع POS وهمي','2026-12-15','admin','2026-12-15 10:00:00'),
('receipt','tabby',2300,2300,'إيراد فاتورة','تابي وهمي','2026-12-20','admin','2026-12-20 10:00:00'),
('receivable_collection','cash',100,100,'تحصيل ذمة','تحصيل وهمي','2026-12-21','admin','2026-12-21 10:00:00'),
('debit_note_receipt','cash',50,50,'إشعار مدين','إشعار مدين وهمي','2026-12-21','admin','2026-12-21 11:00:00'),
('expense','cash',1150,-1150,'مشتريات وقطع غيار','مشتريات وهمية بفاتورة','2026-12-06','admin','2026-12-06 10:00:00'),
('expense','cash',115,-115,'غداء','غداء وهمي','2026-12-06','admin','2026-12-06 12:00:00'),
('expense','cash',230,-230,'بنزين سيارة','بنزين وهمي','2026-12-07','admin','2026-12-07 10:00:00'),
('fee_expense','bank',69,-69,'رسوم تابي','رسوم تابي وهمية','2026-12-22','admin','2026-12-22 10:00:00'),
('advance','cash',300,-300,'سحبية موظف','سحبية وهمية','2026-12-08','admin','2026-12-08 10:00:00'),
('salary','bank',1000,-1000,'رواتب','رواتب وهمية','2026-12-28','admin','2026-12-28 10:00:00'),
('credit_note_refund','cash',115,-115,'إشعار دائن','رد مرتجع وهمي','2026-12-12','admin','2026-12-12 10:00:00'),
('credit_note_expense','credit_note',115,-115,'مديونية إشعار دائن في المصاريف','مديونية وهمية','2026-12-12','admin','2026-12-12 10:00:00');
INSERT INTO withdrawals(employee_id,amount,reason,status,date) VALUES(${idA},300,'سحبية وهمية','approved','2026-12-08');`;
    execFileSync('sqlite3', [path.join(tmp, dbFile), sql]);
    start(); await wait();
    r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' });
    token = r.data.token || r.data.access_token || '';

    // 1) الأربعة الفارغة
    let d = await report('item_movement');
    check('item-movement-rows-sku', d.status === 200 && d.data.data.length === 2 && d.data.data.every(x => (x.sku || x.code) === 'SKU-FAKE-1'), JSON.stringify(d.data).slice(0, 300));
    d = await report('stocktake_form');
    check('stocktake-sku-balance', d.data.data.length >= 1 && d.data.data.some(x => (x.sku || x.code) === 'SKU-FAKE-1' && num(x.balance) === 8), JSON.stringify(d.data.data).slice(0, 300));
    d = await report('warehouse_available');
    check('warehouse-sku-balance', d.data.data.some(x => (x.sku || x.code) === 'SKU-FAKE-1' && num(x.balance) === 8), JSON.stringify(d.data.data).slice(0, 300));
    d = await report('technicians_data');
    check('technicians-data-users-join', d.data.data.some(x => x.username === 'fakea' && x.role === 'technician'), JSON.stringify(d.data.data).slice(0, 300));

    // 2) أرقام مضللة
    d = await report('technician_performance');
    const perfA = d.data.data.find(x => Number(x.emp_id) === Number(idA));
    const perfB = d.data.data.find(x => Number(x.emp_id) === Number(idB));
    check('perf-labor-income-only', perfA && num(perfA.total_revenue) === 540 && perfB && num(perfB.total_revenue) === 1000, JSON.stringify(d.data.data).slice(0, 400));
    check('perf-cars-not-doubled', perfA && num(perfA.total_jobs) === 1 && perfB && num(perfB.total_jobs) === 1, JSON.stringify(d.data.data).slice(0, 400));
    check('perf-target-amount', perfA && num(perfA.target_amount ?? perfA.target_goal) === 1000, JSON.stringify(perfA));
    check('perf-summary-no-double', num(d.data.summary.total_revenue) === 1540, JSON.stringify(d.data.summary));

    d = await report('in_progress_cars');
    check('in-shop-open-period-only', d.data.data.length === 1 && Number(d.data.data[0].id) === 9003, JSON.stringify(d.data.data.map(x => x.id)));
    d = await report('vehicle_entries');
    check('entries-no-quotation-pos', JSON.stringify(d.data.data.map(x => Number(x.id)).sort()) === JSON.stringify([9003, 9007]), JSON.stringify(d.data.data.map(x => x.id)));
    d = await report('vehicle_deliveries');
    const del9001 = d.data.data.find(x => Number(x.id) === 9001);
    check('deliveries-by-delivery-date', !!del9001 && d.data.data.length === 2 && String(del9001.delivery_date || '').startsWith('2026-12-10')
        && (d.data.summary.columns || []).some(c => c.key === 'delivery_date'), JSON.stringify(d.data).slice(0, 400));
    d = await report('revenue_by_section');
    const laborSum = d.data.data.reduce((s, x) => s + num(x.labor_revenue), 0);
    const partsSum = d.data.data.reduce((s, x) => s + num(x.parts_revenue), 0);
    check('revenue-locked-labor-parts-split', num(d.data.summary.total_revenue) === 3300 && laborSum === 1600 && partsSum === 1600, JSON.stringify(d.data).slice(0, 400));

    d = await report('income_expenses_pnl');
    check('pnl-cashflow-definition', /التدفق النقدي|تدفق نقدي/.test(d.data.summary.title || '') && !!d.data.summary.definition, JSON.stringify(d.data.summary).slice(0, 300));
    check('pnl-net-no-double-withdrawal-pos-tabby-returns', num(d.data.summary.net_cash_flow ?? d.data.summary.net_profit) === 851, JSON.stringify(d.data).slice(0, 500));

    d = await report('customers_employees_data');
    const custInd = d.data.data.find(x => x.customer_name === 'عميل فردي وهمي');
    const titleClaimsEmployees = /والموظفين/.test(d.data.summary.title || '');
    const hasEmployeeRows = d.data.data.some(x => x.record_type === 'موظف' || x.employee_name);
    check('customers-title-honest', !titleClaimsEmployees || hasEmployeeRows, d.data.summary.title);
    check('customers-no-quotation-orders', custInd && num(custInd.orders) === 1, JSON.stringify(d.data.data).slice(0, 400));
    d = await report('corporate_accounts');
    check('corporate-b2b-only-no-quotation', d.data.data.length === 1 && d.data.data[0].customer_name === 'شركة وهمية' && num(d.data.data[0].total_orders) === 2, JSON.stringify(d.data.data).slice(0, 400));

    d = await report('customer_points');
    const pts = d.data.data.find(x => x.customer_phone === '0500000001');
    check('points-actual-balance-all-time', pts && num(pts.points_earned) === 18 && num(pts.points_redeemed) === 3 && num(pts.points_balance) === 15, JSON.stringify(d.data.data).slice(0, 400));

    // 3) VAT الفرعية
    d = await report('vat_expenses');
    const keys = (d.data.summary.columns || []).map(c => c.key);
    const lunch = d.data.data.find(x => x.category === 'غداء');
    const fuel = d.data.data.find(x => x.category === 'بنزين سيارة');
    const purch = d.data.data.find(x => x.category === 'مشتريات وقطع غيار');
    check('vat-expenses-own-columns', !keys.includes('invoice_number') && !keys.includes('customer_name') && !keys.includes('service_description') && !keys.includes('invoiced_at'), keys.join(','));
    check('vat-expenses-no-invented-tax', lunch && num(lunch.vat_amount) === 0 && fuel && num(fuel.vat_amount) === 0
        && purch && num(purch.vat_amount) === 150 && d.data.data.every(x => x.vat_status)
        && !d.data.data.some(x => /تابي/.test(x.category || '')), JSON.stringify(d.data.data).slice(0, 500));
    d = await report('vat_external_revenue');
    const ekeys = (d.data.summary.columns || []).map(c => c.key);
    check('vat-external-own-columns-amounts', !ekeys.includes('entry_date') && !ekeys.includes('description') && !ekeys.includes('category')
        && d.data.data.length === 1 && num(d.data.data[0].vat_amount) === 15, JSON.stringify(d.data).slice(0, 400));
    d = await report('vat_pos_sales');
    const pkeys = (d.data.summary.columns || []).map(c => c.key);
    check('vat-pos-own-columns-amounts', !pkeys.includes('entry_date') && !pkeys.includes('description') && !pkeys.includes('service_description')
        && d.data.data.length === 1 && num(d.data.data[0].vat_amount) === 30, JSON.stringify(d.data).slice(0, 400));

    // 4) رفض دخل معين دون اختيار موظف
    d = await report('employee_income');
    check('employee-income-requires-selection', d.status === 400, d.status + ' ' + JSON.stringify(d.data).slice(0, 200));
    d = await report('technician_income_detail');
    check('technician-detail-requires-selection', d.status === 400, d.status + ' ' + JSON.stringify(d.data).slice(0, 200));
    d = await report('employee_income', '&extra_filter=' + idA);
    check('employee-income-with-selection-ok', d.status === 200 && d.data.data.length === 1, JSON.stringify(d.data).slice(0, 300));

    // 5) رسوم أسفل الصفحة لا تقرأ entries القديم
    d = await req('GET', '/api/sections-summary');
    const secIncome = (Array.isArray(d.data) ? d.data : []).reduce((s, x) => s + num(x.total_income), 0);
    check('sections-summary-real-income', secIncome === 1540, JSON.stringify(d.data).slice(0, 400));
    d = await req('GET', '/api/employees');
    const empA = (Array.isArray(d.data) ? d.data : []).find(x => Number(x.id) === Number(idA));
    check('employees-total-income-real', empA && num(empA.total_income) === 540, JSON.stringify(empA).slice(0, 300));

    // كل أنواع الاستطلاعات ترجع 200 ببيانات وهمية (دخان شامل ضد كسر استعلام)
    const allTypes = ['vehicle_entries', 'vehicle_deliveries', 'in_progress_cars', 'revenue_by_section',
        'income_expenses_pnl', 'vat_tax_report', 'technician_performance', 'corporate_accounts',
        'item_movement', 'appointments', 'stocktake_form', 'warehouse_available', 'technicians_data',
        'customers_employees_data', 'quotations', 'targets', 'targets_by_section', 'employee_actions',
        'repair_description_search', 'employee_attendance', 'vat_expenses', 'vat_external_revenue',
        'vat_pos_sales', 'customer_points', 'returns'];
    const badTypes = [];
    for (const t of allTypes) { const rr = await report(t); if (rr.status !== 200) badTypes.push(t + ':' + rr.status); }
    check('all-report-types-200', badTypes.length === 0, badTypes.join(','));

    // خطأ SQL يظهر ولا يرجع فارغًا (أخيرًا لأنه يكسر جدولًا)
    execFileSync('sqlite3', [path.join(tmp, dbFile), 'DROP TABLE appointments;']);
    d = await report('appointments');
    check('sql-error-surfaces-500', d.status === 500 && d.data.success === false, d.status + ' ' + JSON.stringify(d.data).slice(0, 200));
} catch (e) {
    check('behavioral-run', false, e.message + '\n' + log.slice(-600));
} finally { if (srv) srv.kill('SIGTERM'); }
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
