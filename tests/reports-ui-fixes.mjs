import fs from 'node:fs';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); ok ? pass++ : fail++; };
const html = read('reports.html');

// 1) خيارات سياقية بجانب الاستطلاع المحدد، قوائم لا كتابة يدوية
check('context box exists', /id="repContextBox"/.test(html));
check('context box moved next to selected item', /insertAdjacentElement\('afterend',\s*box\)|after\(box\)/.test(html));
for (const t of ['employee_income','technician_income_detail','employee_actions','employee_attendance'])
  check('employee context for ' + t, new RegExp(t + "\\s*:\\s*\\{[^}]*kind:\\s*'employee'").test(html));
check('section context for targets_by_section', /targets_by_section\s*:\s*\{[^}]*kind:\s*'section'/.test(html));
check('part context for item_movement', /item_movement\s*:\s*\{[^}]*kind:\s*'part'/.test(html));
check('customer context for customer_points', /customer_points\s*:\s*\{[^}]*kind:\s*'customer'/.test(html));
check('description context for repair search', /repair_description_search\s*:\s*\{[^}]*kind:\s*'description'/.test(html));
check('employees fetched from existing API', /\/api\/employees/.test(html));
check('sections fetched from existing API', /\/api\/sections/.test(html));
check('parts fetched from existing API', /\/api\/parts/.test(html));
check('clients fetched from existing API', /\/api\/clients\?/.test(html));
check('no manual extra-filter text field', !/id="repExtraFilter"/.test(html));
check('no always-visible technician select in filters card', !/id="repTechnicianSelect"/.test(html));
check('preview blocked without required context option', /validateContextOption\(repType\)/.test(html) && /اختر .* أولًا|اكتب وصف/.test(html));

// 2) بطاقات ملخص لكل التقارير + إجماليات كل الأعمدة الرقمية
check('generic summary cards fallback for all reports', /renderGenericSummaryCards/.test(html));
for (const k of ['achieved','target_amount','balance','quantity','points_balance','subtotal','signed_quantity','remaining_target','amount_ex_vat','amount_incl_vat'])
  check('totals include ' + k, html.includes("'" + k + "'"));
check('totals detect numeric columns from data', /isSummableColumn/.test(html));
check('percent columns not summed', /percent/.test(html) && /NON_SUMMABLE|nonSummable/.test(html));
check('P&L mixed rows not summed', /income_expenses_pnl/.test(html) && /isPnl|pnl/.test(html) && /return \{\}/.test(html));

// 3) طباعة A4 أسود ورمادي
check('print thead repeats', /thead\s*\{\s*display:\s*table-header-group/.test(html));
check('print page number', /counter\(page\)/.test(html));
check('print black/gray forced', /@media print[\s\S]*#repPrintArea \* \{[^}]*color:\s*#000/.test(html));
check('wide report smaller readable print font', /cols\.length > 10|columns\.length > 10|colCount > 10/.test(html));

// 4) Excel/PDF متسقان + حماية المراجع الرقمية
check('excel auto-previews like pdf (shared ensure)', /async function ensureReportData/.test(html) && /exportCurrentReportExcel[\s\S]{0,300}ensureReportData/.test(html));
check('pdf uses shared ensure', /exportCurrentReportPDF[\s\S]{0,400}ensureReportData/.test(html));
check('excel keeps invoice/reference identifiers as text', /isIdentifierKey/.test(html) && /invoice_number/.test(html) && /note_number/.test(html) && /reference/.test(html));
check('excel text cells formatted as text', /z\s*=\s*'@'/.test(html));

// 5) رسوم/مؤشرات أسفل الصفحة: لا بيانات قديمة ولا مقارنة دخل جماعية
check('no total_income stale charts', !/total_income/.test(html));
check('no top technicians income comparison', !/mTechs|أفضل الفنيين دخلًا/.test(html));
check('no target achievement employee chart', !/targetAchievementChart|incomeBySectionChart/.test(html));

// 6) فئة لا تخفي المحدد دون تنبيه
check('hidden-selected notice exists', /id="repHiddenSelectedNotice"/.test(html));
check('notice shown when selected hidden by category/search', /notice\.style\.display = 'flex'/.test(html) && /selectedHidden/.test(html));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
