import fs from 'node:fs';
const page=fs.readFileSync('delegate_parts.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
let pass=0,fail=0;
const check=(name,ok)=>{console.log((ok?'PASS ':'FAIL ')+name);ok?pass++:fail++};

// Page-level declutter
check('short-intro-details',page.includes('dp-details')&&page.includes('<summary>كيف تعمل المراجعة؟</summary>'));
check('no-long-note-visible',page.includes('<summary>كيف تعمل المراجعة؟</summary><p class="dp-note">استطلع فاتورة المندوب'));
check('compact-filters',page.includes('dp-filters-compact'));

// Card structure: header + summary + thumb
check('card-header',page.includes('dp-card-head')&&page.includes('dp-title'));
check('summary-line',page.includes('dp-summary')&&page.includes('dp-amount-main'));
check('thumb-wrap',page.includes('dp-thumb'));
check('linked-strip',page.includes('dp-link-strip'));
check('money-grid-3',page.includes('dp-money-grid')&&page.includes('شامل الضريبة')&&page.includes('قبل الضريبة')&&page.includes('الضريبة'));
check('fields-row',page.includes('dp-fields'));
check('primary-actions',page.includes('dp-primary-actions'));
check('reject-folded',page.includes('dp-reject-details')&&page.includes('<summary>رفض الفاتورة</summary>'));
check('tax-note-folded',page.includes('dp-tax-details'));

// Functions preserved
for(const token of ['data-dp-register','data-dp-change','data-dp-reject','data-dp-zoom','data-dp-print','dpJobSearch','dpDesc','قبول اعتماد التسجيل في الكرت','تعديل ربط القطعة','تكبير الصورة','طباعة A4','قطع وكالة','1.15','dpRejectReason','فتح الكرت']){
  check('keep-'+token,page.includes(token));
}
// Other-expenses card also decluttered
check('other-summary',page.includes('dp-summary')&&page.includes('data-do-register'));
check('other-reject-folded',(page.match(/dp-reject-details/g)||[]).length>=2);

// Responsive guards
check('no-horizontal-overflow',page.includes('overflow-x:hidden')||page.includes('minmax(0,1fr)'));
check('mobile-money-grid',page.includes('@media(max-width:640px)')&&page.includes('.dp-money-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}'));
check('touch-44',page.includes('min-height:44px'));
check('cache-bump',sw.includes('v8.18'));

console.log(`\n${pass}/${pass+fail}`);
process.exit(fail?1:0);
