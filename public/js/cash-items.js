/* بند صرف / إيراد مرتبط بكرت العمل: اختيار بند محفوظ أو إضافة بند
   جديد يحفظ ليعاد استخدامه، ثم تسجيل القيد في الصندوق برقم الكرت. */
(function () {
    'use strict';
    var state = { categories: { cardExpense: [], receipt: [] }, type: 'expense', opts: {} };

    function token() { return localStorage.getItem('token') || localStorage.getItem('auth_token') || ''; }
    function headers() { return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token() }; }
    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function el(id) { return document.getElementById(id); }

    function ensureDom() {
        if (el('cashItemModal')) return;
        var style = document.createElement('style');
        style.textContent =
            '#cashItemModal{position:fixed;inset:0;background:rgba(15,23,42,.55);display:none;align-items:center;justify-content:center;z-index:9999;padding:12px;box-sizing:border-box}' +
            '#cashItemModal .ci-box{background:#fff;color:#0f172a;border-radius:14px;padding:18px;width:100%;max-width:440px;max-height:92vh;overflow:auto;box-sizing:border-box}' +
            '#cashItemModal h3{margin:0 0 14px;font-size:17px}' +
            '#cashItemModal label{display:block;font-weight:800;font-size:13px;margin:12px 0 6px}' +
            '#cashItemModal select,#cashItemModal input,#cashItemModal textarea{width:100%;min-height:44px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:15px;box-sizing:border-box;background:#fff;color:#0f172a}' +
            '#cashItemModal .ci-type{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
            '#cashItemModal .ci-type button{min-height:44px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;font-weight:900;cursor:pointer}' +
            '#cashItemModal .ci-type button.active{background:#0f766e;color:#fff;border-color:#0f766e}' +
            '#cashItemModal .ci-row{display:flex;gap:8px}#cashItemModal .ci-row select{flex:1}' +
            '#cashItemModal .ci-btn{min-height:44px;padding:10px 16px;border:0;border-radius:8px;font-weight:900;cursor:pointer}' +
            '#cashItemModal .ci-new{background:#eef2ff;color:#3730a3;white-space:nowrap}' +
            '#cashItemModal .ci-save{background:#059669;color:#fff;flex:1}' +
            '#cashItemModal .ci-cancel{background:#f1f5f9;color:#334155}' +
            '#cashItemModal .ci-msg{margin-top:10px;font-weight:800;font-size:13px;min-height:18px}' +
            '@media print{#cashItemModal{display:none!important}}';
        document.head.appendChild(style);
        var modal = document.createElement('div');
        modal.id = 'cashItemModal';
        modal.className = 'no-print';
        modal.innerHTML =
            '<div class="ci-box" role="dialog" aria-label="بند صرف أو إيراد">' +
            '<h3>بند صرف / إيراد على الكرت</h3>' +
            '<div class="ci-type">' +
            '<button type="button" id="ciTypeExpense">صرف</button>' +
            '<button type="button" id="ciTypeReceipt">إيراد</button></div>' +
            '<label>البند</label><div class="ci-row">' +
            '<select id="ciCategory"></select>' +
            '<button type="button" class="ci-btn ci-new" id="ciNewBtn">+ بند جديد</button></div>' +
            '<div id="ciNewWrap" style="display:none"><label>اسم البند الجديد</label>' +
            '<div class="ci-row"><input id="ciNewName" type="text" maxlength="60" placeholder="مثال: نقل سيارة">' +
            '<button type="button" class="ci-btn ci-new" id="ciNewSave">حفظ البند</button></div></div>' +
            '<label>المبلغ (ريال)</label><input id="ciAmount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00">' +
            '<label>طريقة الدفع</label><select id="ciMethod">' +
            '<option value="cash">كاش</option><option value="card">شبكة</option>' +
            '<option value="bank">تحويل بنكي</option><option value="tabby">تابي</option>' +
            '<option value="credit">آجل على العميل</option></select>' +
            '<label>البيان (اختياري)</label><textarea id="ciDesc" rows="2" placeholder="تفاصيل إضافية"></textarea>' +
            '<div class="ci-msg" id="ciMsg"></div>' +
            '<div class="ci-row" style="margin-top:8px">' +
            '<button type="button" class="ci-btn ci-save" id="ciSave">تسجيل القيد</button>' +
            '<button type="button" class="ci-btn ci-cancel" id="ciCancel">إلغاء</button></div></div>';
        document.body.appendChild(modal);
        el('ciTypeExpense').onclick = function () { setType('expense'); };
        el('ciTypeReceipt').onclick = function () { setType('receipt'); };
        el('ciNewBtn').onclick = function () {
            el('ciNewWrap').style.display = el('ciNewWrap').style.display === 'none' ? 'block' : 'none';
            if (el('ciNewWrap').style.display === 'block') el('ciNewName').focus();
        };
        el('ciNewSave').onclick = saveNewCategory;
        el('ciSave').onclick = saveEntry;
        el('ciCancel').onclick = close;
        modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    }

    function setType(type) {
        state.type = type;
        el('ciTypeExpense').classList.toggle('active', type === 'expense');
        el('ciTypeReceipt').classList.toggle('active', type === 'receipt');
        renderCategories();
    }
    function renderCategories(selected) {
        var list = state.categories[state.type === 'expense' ? 'cardExpense' : 'receipt'] || [];
        el('ciCategory').innerHTML = list.map(function (name) {
            return '<option value="' + esc(name) + '">' + esc(name) + '</option>';
        }).join('');
        if (selected) el('ciCategory').value = selected;
    }
    function msg(text, ok) {
        var m = el('ciMsg');
        m.textContent = text || '';
        m.style.color = ok ? '#059669' : '#dc2626';
    }
    function loadCategories() {
        return fetch('/api/cash-box/categories', { headers: headers() })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (d && d.categories) state.categories = d.categories;
                renderCategories();
            });
    }
    function saveNewCategory() {
        var name = el('ciNewName').value.trim();
        if (name.length < 2) { msg('اكتب اسم البند أولًا'); return; }
        el('ciNewSave').disabled = true;
        fetch('/api/cash-box/categories', {
            method: 'POST', headers: headers(),
            body: JSON.stringify({ type: state.type === 'expense' ? 'cardExpense' : 'receipt', name: name })
        }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
            .then(function (res) {
                el('ciNewSave').disabled = false;
                if (!res.ok) { msg(res.d.message || 'فشل حفظ البند'); return; }
                state.categories = res.d.categories;
                renderCategories(res.d.name);
                el('ciNewName').value = '';
                el('ciNewWrap').style.display = 'none';
                msg('حُفظ البند وسيظهر كل مرة', true);
            }).catch(function () { el('ciNewSave').disabled = false; msg('فشل الاتصال، حاول مرة أخرى'); });
    }
    function saveEntry() {
        var amount = Number(String(el('ciAmount').value || '').replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }));
        var category = el('ciCategory').value;
        if (!category) { msg('اختر البند أو أضف بندًا جديدًا'); return; }
        if (!amount || amount <= 0) { msg('أدخل مبلغًا أكبر من الصفر'); return; }
        var jobId = typeof state.opts.getJobId === 'function' ? state.opts.getJobId() : null;
        var customer = typeof state.opts.getCustomerName === 'function' ? state.opts.getCustomerName() : '';
        var desc = el('ciDesc').value.trim() || (category + (jobId ? ' - كرت عمل ' + jobId : ''));
        el('ciSave').disabled = true;
        fetch('/api/cash-box', {
            method: 'POST', headers: headers(),
            body: JSON.stringify({
                entry_type: state.type, amount: amount, category: category,
                description: desc, payment_method: el('ciMethod').value,
                job_order_id: jobId || null, customer_name: customer || null,
                reference_type: jobId ? 'job_card' : null, reference_id: jobId || null
            })
        }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
            .then(function (res) {
                el('ciSave').disabled = false;
                if (!res.ok) { msg(res.d.message || 'فشل تسجيل القيد'); return; }
                msg(res.d.offline_queued ? res.d.message : 'سُجل القيد في الصندوق', true);
                el('ciAmount').value = ''; el('ciDesc').value = '';
                setTimeout(close, 700);
            }).catch(function () { el('ciSave').disabled = false; msg('فشل الاتصال، حاول مرة أخرى'); });
    }
    function open(opts) {
        ensureDom();
        state.opts = opts || {};
        el('cashItemModal').style.display = 'flex';
        msg('');
        setType('expense');
        loadCategories().catch(function () { msg('تعذر جلب البنود المحفوظة'); });
    }
    function close() { if (el('cashItemModal')) el('cashItemModal').style.display = 'none'; }

    window.CashItems = { open: open, close: close, loadCategories: loadCategories };
})();
