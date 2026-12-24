import fs from 'node:fs';
const inv=fs.readFileSync('inventory.html','utf8');
const dp=fs.readFileSync('delegate_parts.html','utf8');
const srv=fs.readFileSync('server.js','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const emp=fs.readFileSync('employee.html','utf8');
let pass=0,fail=0;
const check=(n,ok)=>{console.log((ok?'PASS ':'FAIL ')+n);ok?pass++:fail++};

// Delegate sent-cards summary UX
check('sent-card-class',inv.includes('sent-card'));
check('sent-summary',inv.includes('sent-summary')&&inv.includes('sent-amount'));
check('sent-thumb',inv.includes('sent-thumb'));
check('sent-link-strip',inv.includes('sent-link-strip'));
check('sent-reject-alert',inv.includes('sent-reject-alert'));
check('sent-reply-folded',inv.includes('sent-reply-details'));
check('sent-responsive',inv.includes('@media(max-width:640px)')&&inv.includes('.sent-card{grid-template-columns:minmax(0,1fr)'));

// Accepted state distinct from waiting / admin expense approval
check('accepted-label',inv.includes('مقبول من الاستقبال'));
check('waiting-label',inv.includes('بانتظار قبول الاستقبال'));
check('admin-expense-label',inv.includes('معتمد مصروف المدير'));
check('reception-accepted-columns',srv.includes('reception_accepted_by')&&srv.includes('reception_accepted_at'));
check('accept-notifies-delegate',srv.includes('قُبلت فاتورتك من الاستقبال'));

// Safe soft-delete with role + Riyadh same-day rule
check('delete-route',srv.includes("app.delete('/api/receipts/:id'"));
check('delete-columns',srv.includes('deleted_at')&&srv.includes('deleted_by'));
check('riyadh-day',srv.includes('Asia/Riyadh')&&srv.includes('receiptRiyadhDay'));
check('delete-same-day-msg',srv.includes('في نفس اليوم فقط'));
check('delete-block-linked',srv.includes('مسجلة في كرت عمل')&&srv.includes('لا تُحذف'));
check('delete-block-cash',srv.includes('اعتُمد مصروفها')||srv.includes('سُجلت في الكرت اليومي'));
check('delete-history',srv.includes("'deleted'"));
check('delete-notify',srv.includes('حُذفت فاتورتك')||srv.includes('حذف فاتورة'));
check('list-excludes-deleted',srv.includes('r.deleted_at IS NULL'));
check('can-delete-field',srv.includes('can_delete')&&srv.includes('delete_block_reason'));

// Delete UI both sides with confirm + reason when blocked
check('delegate-delete-btn',inv.includes('data-receipt-delete'));
check('reception-delete-btn',dp.includes('data-dp-delete')&&dp.includes('data-do-delete'));
check('delete-confirm',inv.includes('حذف الفاتورة المصورة نهائيًا من القائمة؟')&&dp.includes('حذف الفاتورة المصورة نهائيًا من القائمة؟'));
check('delete-block-reason-ui',inv.includes('delete_block_reason')&&dp.includes('delete_block_reason'));
check('delegate-tile-full-row',emp.includes('quick-action-tile delegate-main')&&emp.includes('.delegate-main{grid-column:1/-1'));
check('delegate-tile-subtitle',emp.includes('تصوير فواتير القطع والمصاريف'));
check('delegate-tile-no-stock-text',!emp.includes('مخزون ومحاليل وموردون وإيصالات'));
check('delegate-tile-parts-only',emp.includes('if (canManageParts)')&&emp.includes('can_manage_parts'));
check('cache-bump',sw.includes('v8.18'));
console.log(`\n${pass}/${pass+fail}`);
process.exit(fail?1:0);
