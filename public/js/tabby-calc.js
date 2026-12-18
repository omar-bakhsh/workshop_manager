// حاسبة رسوم تابي المتقدمة — نافذة منبثقة مشتركة
(function () {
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
            '<label style="display:flex;gap:8px;align-items:center;background:#fef9c3;padding:11px;border-radius:10px;font-size:14px;margin-bottom:10px;cursor:pointer"><input type="checkbox" id="tabbyIncomplete" style="width:20px;height:20px"> إضافة رسوم عدم اكتمال المبلغ في دورة التحويل (28.75 ريال)</label>' +
            '<label style="display:flex;gap:8px;align-items:center;background:#dcfce7;padding:11px;border-radius:10px;font-size:14px;margin-bottom:14px;cursor:pointer"><input type="checkbox" id="tabbyOnCustomer" checked style="width:20px;height:20px"> تحميل نسبة تابي على العميل</label>' +
            '<div id="tabbyResult" style="background:#f8fafc;border-radius:12px;padding:14px;font-size:15px;line-height:2"></div>' +
            '<a href="https://merchant.tabby.sa" target="_blank" rel="noopener" style="display:block;text-align:center;background:#f97316;color:#fff;font-weight:900;padding:14px;border-radius:999px;text-decoration:none;margin-top:14px">الانتقال إلى تابي أعمال لبدء العملية</a>' +
            '<button type="button" id="tabbyClose" style="width:100%;padding:12px;border:1px solid #cbd5e1;background:#fff;border-radius:10px;font-weight:800;margin-top:10px;cursor:pointer">إغلاق</button>' +
            '</div></div>';
        document.body.appendChild(wrap);
        wrap.addEventListener('click', function (e) { if (e.target === wrap) wrap.style.display = 'none'; });
        document.getElementById('tabbyClose').onclick = function () { wrap.style.display = 'none'; };
        ['tabbyAmount', 'tabbyIncomplete', 'tabbyOnCustomer'].forEach(function (id) {
            document.getElementById(id).addEventListener('input', calc);
            document.getElementById(id).addEventListener('change', calc);
        });
    }
    function calc() {
        var amount = parseFloat(document.getElementById('tabbyAmount').value) || 0;
        var fee = amount * 0.085;
        var feeVat = fee * 0.15;
        var extra = document.getElementById('tabbyIncomplete').checked ? 28.75 : 0;
        var onCustomer = document.getElementById('tabbyOnCustomer').checked;
        var total = onCustomer ? amount + fee + feeVat + extra : amount;
        document.getElementById('tabbyResult').innerHTML =
            row('مبلغ الفاتورة الأساسي', fmt(amount) + ' ر.س') +
            row('رسوم العمليات (8.5%)', fmt(fee) + ' ر.س') +
            row('ضريبة على رسوم العمليات (15%)', fmt(feeVat) + ' ر.س') +
            (extra ? row('رسوم عدم اكتمال دورة التحويل', fmt(extra) + ' ر.س') : '') +
            '<div style="display:flex;justify-content:space-between;font-weight:900;color:#059669"><span>الإجمالي النهائي</span><span>' + fmt(total) + ' ر.س</span></div>' +
            '<div style="display:flex;justify-content:space-between;font-weight:900;margin-top:8px"><span>مبلغ الفاتورة مقسم على 4 دفعات</span><span>' + fmt(total / 4) + ' ر.س</span></div>' +
            (onCustomer ? '' : '<div style="color:#b45309;font-size:13px">الرسوم على المنشأة، والعميل يدفع مبلغ الفاتورة فقط.</div>');
        function row(label, value) {
            return '<div style="display:flex;justify-content:space-between"><span>' + label + '</span><span style="color:#2563eb;font-weight:800">' + value + '</span></div>';
        }
    }
    window.openTabbyCalc = function (amount) {
        ensureModal();
        var input = document.getElementById('tabbyAmount');
        if (amount !== undefined && amount !== null && !isNaN(amount)) input.value = amount;
        calc();
        document.getElementById('tabbyCalcModal').style.display = 'flex';
        input.focus(); input.select();
    };
})();
