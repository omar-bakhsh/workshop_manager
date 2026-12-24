import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, root), 'utf8');
const insp = read('inspector.html'), job = read('job_order.html'), server = read('server.js');
const pricing = require('../public/js/pricing-engine.js');
let pass=0, fail=0;
const check=(name,ok)=>{ console.log((ok?'PASS ':'FAIL ')+name); ok?pass++:fail++; };
const width=(s,re)=>{const m=s.match(re);return m?Number(m[1]):0;};

check('inspector price column >=104px', width(insp,/\.col-price \{ width: (\d+)px/)>=104);
check('inspector total column >=104px', width(insp,/\.col-total \{ width: (\d+)px/)>=104);
check('price input LTR isolated decimal step 0.001', /class="table-input price-input"[^>]*dir="ltr"|dir="ltr"[^>]*class="table-input price-input"/.test(insp) && insp.includes('step="0.001"') && insp.includes('inputmode="decimal"'));
check('row total LTR isolated', insp.includes('class="col-total row-total" dir="ltr"'));
check('quotation print price/total columns >=96px', [...insp.matchAll(/<th style="width: ?(\d+)px;">(?:السعر|الإجمالي|السعر الافرادي|السعر الاجمالي)/g)].every(m=>Number(m[1])>=96));
check('job order print price/total columns >=96px', [...job.matchAll(/<th style="width: ?(\d+)px;">(?:السعر|الإجمالي|السعر الافرادي|السعر الاجمالي|سعر الوحدة)/g)].every(m=>Number(m[1])>=96));
check('inspector print keeps 3-decimal price formatter', insp.includes('function fmtPrice3') && !/price\.toFixed\(2\)/.test(insp));
check('job order print keeps 3-decimal price formatter', job.includes('function fmtPrice3') && !/price\.toFixed\(2\)/.test(job));

const t = pricing.calculateDocumentTotals([{category:'قطع وكالة',quantity:1,price:999.478,total:999.478}],null,0,0.15);
check('pricing unit price preserved 999.478', t.items[0].price===999.478);
check('pricing row/subtotal preserved 999.478', t.items[0].total===999.478 && t.raw_subtotal===999.478 && t.net_taxable===999.478);
check('pricing VAT 149.922', t.vat_amount===149.922);
check('pricing grand payable 1149.40', t.grand_total===1149.4);
const t2 = pricing.calculateDocumentTotals([{category:'ميكانيكا',quantity:3,price:999.478}],null,0,0.15);
check('pricing qty 3 total 2998.434', t2.items[0].total===2998.434 && t2.net_taxable===2998.434);

check('server closing item net round3', server.includes('item._net = round3('));
check('server closing VAT round3 final round2', server.includes('item._vat_amount = round3(') && server.includes('const finalAmount = round2(taxable + vat)'));
check('invoice sheet unit price 3 decimals', read('public/js/invoice-sheet.js').includes('money3(i.price)'));
check('cache bumped v8.12', read('sw.js').includes('v8.12-delegate-parts-page'));

console.log(`\n${pass}/${pass+fail}`);
process.exit(fail?1:0);
