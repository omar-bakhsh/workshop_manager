// إنشاء عملية تابي من تقفيل الفاتورة: نافذة مشتركة لشاشتي الكرت وأمر
// العمل. المبلغ المرسل لتابي = حصة تابي من الفاتورة + الرسوم من
// الإعدادات، والفاتورة تُسجل بحصتها قبل الرسوم ذمة قيد التسوية.
(function (global) {
    'use strict';
    var state = { opts: null, payment: null, timer: null, fees: null };
    var STATUS_AR = {
        created: 'بانتظار إكمال العميل الدفع',
        authorized: 'وافقت تابي، جارٍ تأكيد الالتقاط',
        closed: 'اكتملت عملية تابي والتُقطت',
        rejected: 'رفضت تابي العملية',
        expired: 'انتهت جلسة تابي أو أُلغيت'
    };
    function token() { return localStorage.getItem('token') || localStorage.getItem('auth_token') || ''; }
    function headers() { return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() }; }
    function fmt(n) { return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function calc(amount, includeCycle) {
        var f = state.fees || { fee_percent: 8.5, fee_vat_percent: 15, cycle_fee: 28.75 };
        var fee = Math.round(amount * f.fee_percent) / 100;
        var feeVat = Math.round(fee * f.fee_vat_percent) / 100;
        var cycle = includeCycle ? Number(f.cycle_fee) || 0 : 0;
        return { fee: fee, feeVat: feeVat, cycle: cycle, total: Math.round((amount + fee + feeVat + cycle) * 100) / 100 };
    }
    function ensureModal() {
        if (document.getElementById('tabbyPayModal')) return;
        var wrap = document.createElement('div');
        wrap.id = 'tabbyPayModal';
        wrap.className = 'no-print';
        wrap.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:2100;align-items:center;justify-content:center;padding:16px';
        wrap.innerHTML =
            '<div style="background:#fff;border-radius:16px;max-width:460px;width:100%;max-height:92vh;overflow:auto;font-family:inherit">' +
            '<div style="background:#2563eb;color:#fff;text-align:center;padding:16px"><div style="font-size:19px;font-weight:900">عملية تابي</div>' +
            '<div style="font-size:13px;opacity:.92">رابط دفع للعميل بالمبلغ النهائي مع الرسوم</div></div>' +
            '<div style="padding:18px">' +
            '<div id="tabbyPaySummary" style="background:#f8fafc;border-radius:12px;padding:14px;font-size:15px;line-height:2"></div>' +
            '<label style="display:block;font-weight:800;font-size:14px;margin-top:14px">جوال العميل</label>' +
            '<input id="tabbyPayPhone" type="tel" dir="ltr" inputmode="tel" placeholder="05xxxxxxxx" style="width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font-size:16px;margin:6px 0 10px;box-sizing:border-box;text-align:left">' +
            '<label style="display:flex;gap:8px;align-items:center;background:#fef9c3;padding:11px;border-radius:10px;font-size:14px;margin-bottom:12px;cursor:pointer"><input type="checkbox" id="tabbyPayCycle" style="width:20px;height:20px"> <span id="tabbyPayCycleLabel">إضافة رسوم عدم اكتمال دورة التحويل</span></label>' +
            '<div id="tabbyPayStatus" style="display:none;border-radius:10px;padding:12px;font-weight:800;margin-bottom:12px"></div>' +
            '<div id="tabbyPayLinkBox" style="display:none;margin-bottom:12px">' +
            '<label style="font-weight:800;font-size:14px">رابط الدفع للعميل</label>' +
            '<input id="tabbyPayLink" dir="ltr" readonly style="width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:10px;font-size:13px;margin:6px 0;box-sizing:border-box;text-align:left">' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" id="tabbyPayCopy" style="flex:1;min-height:44px;padding:11px;border:1px solid #cbd5e1;border-radius:10px;background:#f1f5f9;color:#334155;font-weight:900;cursor:pointer">نسخ رابط الدفع</button>' +
            '<button type="button" id="tabbyPaySend" style="flex:1;min-height:44px;padding:11px;border:0;border-radius:10px;background:#f97316;color:#fff;font-weight:900;cursor:pointer">إرسال الرابط لجوال العميل</button>' +
            '</div></div>' +
            '<button type="button" id="tabbyPayCreate" style="width:100%;min-height:48px;padding:13px;border:0;border-radius:10px;background:#059669;color:#fff;font-weight:900;font-size:16px;cursor:pointer">إنشاء عملية تابي</button>' +
            '<div style="display:flex;gap:8px;margin-top:10px">' +
            '<button type="button" id="tabbyPayCheck" style="display:none;flex:1;min-height:44px;padding:11px;border:1px solid #2563eb;border-radius:10px;background:#fff;color:#2563eb;font-weight:900;cursor:pointer">متابعة الحالة</button>' +
            '<button type="button" id="tabbyPayCancelOp" style="display:none;flex:1;min-height:44px;padding:11px;border:1px solid #fecaca;border-radius:10px;background:#fff;color:#dc2626;font-weight:900;cursor:pointer">إلغاء العملية</button>' +
            '<button type="button" id="tabbyPayClose" style="flex:1;min-height:44px;padding:11px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;font-weight:900;cursor:pointer">إغلاق</button>' +
            '</div></div></div>';
        document.body.appendChild(wrap);
        wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
        document.getElementById('tabbyPayClose').onclick = close;
        document.getElementById('tabbyPayCreate').onclick = create;
        document.getElementById('tabbyPayCheck').onclick = function () { poll(true); };
        document.getElementById('tabbyPayCancelOp').onclick = cancelOp;
        document.getElementById('tabbyPaySend').onclick = sendLink;
        document.getElementById('tabbyPayCopy').onclick = copyLink;
        document.getElementById('tabbyPayCycle').onchange = renderSummary;
    }
    function close() {
        stopPolling();
        var m = document.getElementById('tabbyPayModal');
        if (m) m.style.display = 'none';
    }
    function stopPolling() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }
    function renderSummary() {
        var o = state.opts || {};
        var includeCycle = document.getElementById('tabbyPayCycle') && document.getElementById('tabbyPayCycle').checked;
        var c = calc(Number(o.amount) || 0, includeCycle);
        var f = state.fees || {};
        document.getElementById('tabbyPaySummary').innerHTML =
            row('حصة تابي من الفاتورة', fmt(o.amount) + ' ر.س') +
            row('رسوم تابي (' + (f.fee_percent != null ? f.fee_percent : 8.5) + '%)', fmt(c.fee) + ' ر.س') +
            row('ضريبة على الرسوم', fmt(c.feeVat) + ' ر.س') +
            (c.cycle ? row('رسوم عدم اكتمال الدورة', fmt(c.cycle) + ' ر.س') : '') +
            '<div style="display:flex;justify-content:space-between;font-weight:900;color:#059669"><span>المبلغ النهائي على العميل</span><span>' + fmt(c.total) + ' ر.س</span></div>' +
            '<div style="color:#64748b;font-size:13px">الفاتورة تُسجل بحصتها قبل الرسوم، ولا تظهر الرسوم فيها.</div>';
        function row(label, value) {
            return '<div style="display:flex;justify-content:space-between"><span>' + label + '</span><span style="color:#2563eb;font-weight:800">' + value + '</span></div>';
        }
    }
    function showStatus(text, ok) {
        var box = document.getElementById('tabbyPayStatus');
        box.style.display = 'block';
        box.style.background = ok ? '#dcfce7' : '#fef2f2';
        box.style.color = ok ? '#166534' : '#991b1b';
        box.textContent = text;
    }
    function renderPayment(p) {
        state.payment = p;
        var waiting = p && p.status === 'created';
        var done = p && p.success;
        document.getElementById('tabbyPayLinkBox').style.display = p && p.checkout_url && waiting ? 'block' : 'none';
        if (p && p.checkout_url) document.getElementById('tabbyPayLink').value = p.checkout_url;
        document.getElementById('tabbyPayCheck').style.display = waiting ? 'block' : 'none';
        document.getElementById('tabbyPayCancelOp').style.display = waiting ? 'block' : 'none';
        document.getElementById('tabbyPayCreate').style.display = waiting || done ? 'none' : 'block';
        document.getElementById('tabbyPayCreate').textContent = p ? 'إنشاء عملية تابي جديدة' : 'إنشاء عملية تابي';
        if (p) showStatus((STATUS_AR[p.status] || p.status) + ' — ' + (p.message || ''), !!done);
        if (done && state.opts && state.opts.onComplete) state.opts.onComplete(p);
        if (p && p.terminal) stopPolling();
    }
    async function create() {
        var o = state.opts || {};
        var btn = document.getElementById('tabbyPayCreate');
        btn.disabled = true; btn.textContent = 'جارٍ إنشاء عملية تابي...';
        try {
            var r = await fetch('/api/tabby/checkout', {
                method: 'POST', headers: headers(),
                body: JSON.stringify({
                    inspection_id: o.inspectionId, amount: o.amount,
                    phone: document.getElementById('tabbyPayPhone').value.trim(),
                    customer_name: o.customerName || '', email: o.customerEmail || '',
                    include_cycle_fee: document.getElementById('tabbyPayCycle').checked
                })
            });
            var d = await r.json().catch(function () { return {}; });
            if (!r.ok || !d.payment) { showStatus(d.message || 'تعذر إنشاء عملية تابي', false); return; }
            renderPayment(d.payment);
            if (d.payment.status === 'created' || d.payment.status === 'authorized') startPolling();
        } catch (e) { showStatus('تعذر إنشاء عملية تابي: ' + e.message, false); }
        finally { btn.disabled = false; if (!state.payment || state.payment.terminal) btn.textContent = state.payment ? 'إنشاء عملية تابي جديدة' : 'إنشاء عملية تابي'; }
    }
    function startPolling() {
        stopPolling();
        state.timer = setInterval(function () { poll(false); }, 5000);
    }
    async function poll(manual) {
        if (!state.payment) return;
        try {
            var r = await fetch('/api/tabby/checkout/' + state.payment.id + '/status', { headers: headers() });
            var d = await r.json().catch(function () { return {}; });
            if (r.ok && d.payment) renderPayment(d.payment);
            else if (manual) showStatus(d.message || 'تعذر متابعة الحالة', false);
        } catch (e) { if (manual) showStatus('تعذر متابعة الحالة: ' + e.message, false); }
    }
    async function sendLink() {
        if (!state.payment) return;
        var btn = document.getElementById('tabbyPaySend');
        btn.disabled = true;
        try {
            var r = await fetch('/api/tabby/checkout/' + state.payment.id + '/send-link', { method: 'POST', headers: headers(), body: '{}' });
            var d = await r.json().catch(function () { return {}; });
            showStatus(d.message || (r.ok ? 'أُرسل الرابط' : 'تعذر الإرسال'), r.ok);
        } catch (e) { showStatus('تعذر إرسال الرابط: ' + e.message, false); }
        finally { btn.disabled = false; }
    }
    async function cancelOp() {
        if (!state.payment) return;
        if (!confirm('إلغاء عملية تابي الحالية؟')) return;
        try {
            var r = await fetch('/api/tabby/checkout/' + state.payment.id + '/cancel', { method: 'POST', headers: headers(), body: '{}' });
            var d = await r.json().catch(function () { return {}; });
            if (r.ok && d.payment) renderPayment(d.payment);
            else showStatus(d.message || 'تعذر إلغاء العملية', false);
        } catch (e) { showStatus('تعذر إلغاء العملية: ' + e.message, false); }
    }
    function copyLink() {
        var input = document.getElementById('tabbyPayLink');
        var text = input.value;
        function done() { showStatus('نُسخ رابط الدفع', true); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, function () { input.select(); document.execCommand('copy'); done(); });
        } else { input.select(); document.execCommand('copy'); done(); }
    }
    async function open(opts) {
        state.opts = opts || {};
        state.payment = null;
        ensureModal();
        document.getElementById('tabbyPayPhone').value = state.opts.customerPhone || '';
        document.getElementById('tabbyPayCycle').checked = false;
        document.getElementById('tabbyPayStatus').style.display = 'none';
        document.getElementById('tabbyPayLinkBox').style.display = 'none';
        document.getElementById('tabbyPayCheck').style.display = 'none';
        document.getElementById('tabbyPayCancelOp').style.display = 'none';
        document.getElementById('tabbyPayCreate').style.display = 'block';
        document.getElementById('tabbyPayCreate').textContent = 'إنشاء عملية تابي';
        renderSummary();
        document.getElementById('tabbyPayModal').style.display = 'flex';
        try {
            var r = await fetch('/api/tabby/config', { headers: headers() });
            var d = await r.json().catch(function () { return {}; });
            if (d && d.fees) {
                state.fees = d.fees;
                document.getElementById('tabbyPayCycleLabel').textContent =
                    'إضافة رسوم عدم اكتمال دورة التحويل (' + fmt(d.fees.cycle_fee) + ' ريال)';
                renderSummary();
            }
            if (d && !d.configured) showStatus('مفاتيح تابي غير مدخلة في الإعدادات بعد', false);
            else if (d && d.enabled === false) showStatus('ربط تابي معطّل من الإعدادات', false);
        } catch (e) { /* الرسوم الافتراضية تبقى */ }
        // عملية سابقة لنفس الكرت: استئناف متابعتها بدل إنشاء مكررة
        if (state.opts.inspectionId) {
            try {
                var r2 = await fetch('/api/tabby/checkout?inspection_id=' + encodeURIComponent(state.opts.inspectionId), { headers: headers() });
                var d2 = await r2.json().catch(function () { return {}; });
                var p = d2 && d2.payment;
                if (p && Math.abs(Number(p.invoice_amount) - Number(state.opts.amount)) < 0.01 && !p.invoice_number) {
                    renderPayment(p);
                    if (p.status === 'created') startPolling();
                }
            } catch (e) { /* لا عملية سابقة */ }
        }
    }
    global.TabbyPayment = { open: open, current: function () { return state.payment; } };
})(window);
