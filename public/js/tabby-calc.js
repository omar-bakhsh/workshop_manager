// حاسبة رسوم تابي المتقدمة — نافذة منبثقة مشتركة
(function () {
    var currentTotal = 0;
    // رسوم تابي من إعدادات ربط تابي، والقيم الافتراضية حتى تصل الإعدادات
    var fees = { fee_percent: 8.5, fee_vat_percent: 15, cycle_fee: 28.75 };
    function loadFees() {
        var token = localStorage.getItem('token') || localStorage.getItem('auth_token') || '';
        fetch('/api/tabby/config', { headers: { Authorization: 'Bearer ' + token } })
            .then(function (r) { return r.json(); })
            .then(function (d) { if (d && d.fees) { fees = d.fees; syncFeeLabels(); calc(); } })
            .catch(function () { /* تبقى الرسوم الافتراضية */ });
    }
    function syncFeeLabels() {
        var lbl = document.getElementById('tabbyIncompleteLabel');
        if (lbl) lbl.textContent = 'إضافة رسوم عدم اكتمال المبلغ في دورة التحويل (' + fmt(fees.cycle_fee) + ' ريال)';
    }
    var copyTimer = null;
    var copyIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    var checkIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    function fmt(n) { return (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function ensureModal() {
        if (document.getElementById('tabbyCalcModal')) return;
        var wrap = document.createElement('div');
        wrap.id = 'tabbyCalcModal';
        wrap.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:2000;align-items:center;justify-content:center;padding:16px';
        wrap.innerHTML =
            '<div style="background:#fff;border-radius:16px;max-width:440px;width:100%;overflow:hidden;font-family:inherit">' +
            '<div style="background:#2563eb;color:#fff;text-align:center;padding:18px"><div style="font-size:20px;font-weight:900">حاسبة رسوم تابي المتقدمة</div>' +
            '<div style="font-size:13px;opacity:.9">احسب رسوم تابي مع الخيارات الإضافية</div></div>' +
            '<div style="padding:18px">' +
            '<label style="font-weight:800;font-size:14px">مبلغ الفاتورة شامل الضريبة (ريال سعودي)</label>' +
            '<input id="tabbyAmount" type="number" min="0" step="0.01" style="width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font-size:17px;margin:8px 0 12px;box-sizing:border-box">' +
            '<label style="display:flex;gap:8px;align-items:center;background:#fef9c3;padding:11px;border-radius:10px;font-size:14px;margin-bottom:10px;cursor:pointer"><input type="checkbox" id="tabbyIncomplete" style="width:20px;height:20px"> <span id="tabbyIncompleteLabel">إضافة رسوم عدم اكتمال المبلغ في دورة التحويل</span></label>' +
            '<label style="display:flex;gap:8px;align-items:center;background:#dcfce7;padding:11px;border-radius:10px;font-size:14px;margin-bottom:14px;cursor:pointer"><input type="checkbox" id="tabbyOnCustomer" checked style="width:20px;height:20px"> تحميل نسبة تابي على العميل</label>' +
            '<div id="tabbyResult" style="background:#f8fafc;border-radius:12px;padding:14px;font-size:15px;line-height:2"></div>' +
            '<button type="button" id="tabbyCopyTotal" style="width:100%;min-height:44px;display:flex;align-items:center;justify-content:center;gap:8px;padding:12px;border:1px solid #cbd5e1;background:#f1f5f9;color:#334155;border-radius:10px;font-weight:800;font-size:15px;margin-top:12px;cursor:pointer">' + copyIcon + '<span>نسخ المبلغ النهائي</span></button>' +
            '<a href="https://merchant.tabby.sa" target="_blank" rel="noopener" style="display:block;text-align:center;background:#f97316;color:#fff;font-weight:900;padding:14px;border-radius:999px;text-decoration:none;margin-top:14px">الانتقال إلى تابي أعمال لبدء العملية</a>' +
            '<button type="button" id="tabbyClose" style="width:100%;padding:12px;border:1px solid #cbd5e1;background:#fff;border-radius:10px;font-weight:800;margin-top:10px;cursor:pointer">إغلاق</button>' +
            '</div></div>';
        document.body.appendChild(wrap);
        wrap.addEventListener('click', function (e) { if (e.target === wrap) wrap.style.display = 'none'; });
        document.getElementById('tabbyClose').onclick = function () { wrap.style.display = 'none'; };
        document.getElementById('tabbyCopyTotal').onclick = copyTotal;
        ['tabbyAmount', 'tabbyIncomplete', 'tabbyOnCustomer'].forEach(function (id) {
            document.getElementById(id).addEventListener('input', calc);
            document.getElementById(id).addEventListener('change', calc);
        });
    }
    function calc() {
        var amount = parseFloat(document.getElementById('tabbyAmount').value) || 0;
        var fee = amount * (fees.fee_percent / 100);
        var feeVat = fee * (fees.fee_vat_percent / 100);
        var extra = document.getElementById('tabbyIncomplete').checked ? fees.cycle_fee : 0;
        var onCustomer = document.getElementById('tabbyOnCustomer').checked;
        var total = onCustomer ? amount + fee + feeVat + extra : amount;
        currentTotal = Math.round(total * 100) / 100;
        var copyBtn = document.getElementById('tabbyCopyTotal');
        if (copyBtn) {
            copyBtn.disabled = !(currentTotal > 0);
            copyBtn.style.opacity = currentTotal > 0 ? '1' : '.5';
            copyBtn.style.cursor = currentTotal > 0 ? 'pointer' : 'not-allowed';
        }
        document.getElementById('tabbyResult').innerHTML =
            row('مبلغ الفاتورة الأساسي', fmt(amount) + ' ر.س') +
            row('رسوم العمليات (' + fees.fee_percent + '%)', fmt(fee) + ' ر.س') +
            row('ضريبة على رسوم العمليات (' + fees.fee_vat_percent + '%)', fmt(feeVat) + ' ر.س') +
            (extra ? row('رسوم عدم اكتمال دورة التحويل', fmt(extra) + ' ر.س') : '') +
            '<div style="display:flex;justify-content:space-between;font-weight:900;color:#059669"><span>الإجمالي النهائي</span><span>' + fmt(total) + ' ر.س</span></div>' +
            '<div style="display:flex;justify-content:space-between;font-weight:900;margin-top:8px"><span>مبلغ الفاتورة مقسم على 4 دفعات</span><span>' + fmt(total / 4) + ' ر.س</span></div>' +
            (onCustomer ? '' : '<div style="color:#b45309;font-size:13px">الرسوم على المنشأة، والعميل يدفع مبلغ الفاتورة فقط.</div>');
        function row(label, value) {
            return '<div style="display:flex;justify-content:space-between"><span>' + label + '</span><span style="color:#2563eb;font-weight:800">' + value + '</span></div>';
        }
    }
    function copyTotal() {
        if (!(currentTotal > 0)) return;
        // مبلغ نظيف جاهز للصق في خانة مبلغ: أرقام إنجليزية وفاصلة عشرية فقط
        var text = currentTotal.toFixed(2);
        function done() {
            var btn = document.getElementById('tabbyCopyTotal');
            if (!btn) return;
            btn.innerHTML = checkIcon + '<span>تم النسخ: <bdi dir="ltr">' + text + '</bdi></span>';
            btn.style.background = '#dcfce7';
            btn.style.borderColor = '#86efac';
            btn.style.color = '#166534';
            clearTimeout(copyTimer);
            copyTimer = setTimeout(function () {
                btn.innerHTML = copyIcon + '<span>نسخ المبلغ النهائي</span>';
                btn.style.background = '#f1f5f9';
                btn.style.borderColor = '#cbd5e1';
                btn.style.color = '#334155';
            }, 1800);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
        } else {
            fallbackCopy(text, done);
        }
    }
    function fallbackCopy(text, done) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        try { if (document.execCommand('copy')) done(); } catch (e) { /* النسخ غير متاح في هذا المتصفح */ }
        document.body.removeChild(ta);
    }
    window.openTabbyCalc = function (amount) {
        ensureModal();
        syncFeeLabels();
        loadFees();
        var input = document.getElementById('tabbyAmount');
        if (amount !== undefined && amount !== null && !isNaN(amount)) input.value = amount;
        calc();
        document.getElementById('tabbyCalcModal').style.display = 'flex';
        input.focus(); input.select();
    };
})();
