// إدخال دفع واحد: مبلغ + طريقة + إضافة، قائمة مرتبة حسب الإدخال
(function (global) {
  const METHODS = { card: 'شبكة', cash: 'كاش', transfer: 'تحويل بنكي', tabby: 'تابي (ذمة)' };
  const state = {};
  const r3 = n => Math.round((Number(n) || 0) * 1000) / 1000;
  const fmt = n => { const v = r3(n); return Math.abs(v * 100 - Math.round(v * 100)) < 0.001 ? v.toFixed(2) : v.toFixed(3); };

  function totals(prefix) {
    const s = state[prefix] || { total: 0, entries: [] };
    const paid = r3(s.entries.reduce((a, e) => a + e.amount, 0));
    const diff = r3(s.total - paid);
    const payments = { cash: 0, card: 0, transfer: 0, tabby: 0 };
    s.entries.forEach(e => { payments[e.method] = r3(payments[e.method] + e.amount); });
    return { total: s.total, paid, remaining: Math.max(0, diff), excess: Math.max(0, -diff), payments, complete: diff <= 0.0005 };
  }

  function render(prefix) {
    const s = state[prefix]; if (!s) return;
    const t = totals(prefix);
    const list = document.getElementById(prefix + 'List');
    if (list) list.innerHTML = s.entries.length ? s.entries.map((e, i) =>
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:8px;margin:6px 0;background:#fff">' +
      '<span><b>' + (i + 1) + '.</b> ' + METHODS[e.method] + ' — <b dir="ltr">' + fmt(e.amount) + '</b> ريال</span>' +
      '<button type="button" onclick="PaymentEntry.remove(\'' + prefix + '\',' + i + ')" style="min-height:44px;padding:6px 14px;border:0;border-radius:8px;background:#fee2e2;color:#b91c1c;font-weight:800;cursor:pointer">حذف</button></div>'
    ).join('') : '<div style="color:#64748b;padding:6px 0">لا مدخلات دفع بعد — أدخل مبلغًا واختر الطريقة ثم إضافة</div>';
    const sum = document.getElementById(prefix + 'Summary');
    if (sum) {
      const status = t.remaining > 0.0005
        ? 'المتبقي: ' + fmt(t.remaining) + ' ريال — لا تُقفل الفاتورة حتى يُدخل المبلغ كاملًا حتى 0.01'
        : t.excess > 0.0005 ? 'الزائد: ' + fmt(t.excess) + ' ريال يُرد للعميل من الكاش — جاهز للتقفيل'
        : 'اكتمل المبلغ، جاهز للتقفيل';
      const row=(label,val,bold)=>'<tr'+(bold?' style="font-weight:900;background:#f1f5f9"':'')+'><td style="padding:7px 10px;border:1px solid #cbd5e1;text-align:right">'+label+'</td><td dir="ltr" style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;font-variant-numeric:tabular-nums;white-space:nowrap">'+fmt(val)+' SAR</td></tr>';
      sum.innerHTML = '<table style="width:100%;border-collapse:collapse;font-size:15px;background:#fff">'
        + row('إجمالي الفاتورة', t.total, true)
        + row('شبكة', t.payments.card) + row('كاش', t.payments.cash)
        + row('تحويل بنكي', t.payments.transfer) + row('تابي (ذمة)', t.payments.tabby)
        + row('إجمالي المدفوع', t.paid, true)
        + row(t.excess>0.0005?'الزائد (يُرد للعميل من الكاش)':'المتبقي على العميل', t.excess>0.0005?t.excess:t.remaining, true)
        + '</table><div style="margin-top:8px;color:'+(t.complete?'#059669':'#b45309')+'">'+status+'</div>';
    }
    if (s.onChange) s.onChange(t);
  }

  function init(prefix, total, onChange, key) {
    // preserve entries and typed draft across re-open/save/print; reset only for a different document key
    const prev = state[prefix];
    const sameDoc = prev && (key === undefined || prev.key === undefined || String(prev.key) === String(key));
    const draftInput = document.getElementById(prefix + 'Amount');
    const draftMethod = document.getElementById(prefix + 'Method');
    state[prefix] = { total: r3(total), entries: sameDoc ? prev.entries : [], onChange, key,
      draft: sameDoc ? (draftInput ? draftInput.value : prev.draft) : '',
      draftMethod: sameDoc ? (draftMethod ? draftMethod.value : prev.draftMethod) : 'card' };
    const box = document.getElementById(prefix + 'Box');
    if (!box) return;
    if (sameDoc && draftInput) { render(prefix); return; }
    box.innerHTML =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">' +
      '<label style="flex:2;min-width:140px">مبلغ الدفع<input id="' + prefix + 'Amount" type="number" min="0" step="0.001" inputmode="decimal" placeholder="0.000" oninput="PaymentEntry.draft(\'" + prefix + "\',this.value)" style="width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:8px;font-weight:800" onkeydown="if(event.key===\'Enter\'){event.preventDefault();PaymentEntry.add(\'' + prefix + '\')}"></label>' +
      '<label style="flex:1;min-width:120px">طريقة الدفع<select id="' + prefix + 'Method" style="width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:8px;font-weight:800">' +
      Object.keys(METHODS).map(k => '<option value="' + k + '">' + METHODS[k] + '</option>').join('') + '</select></label>' +
      '<button type="button" onclick="PaymentEntry.add(\'' + prefix + '\')" style="min-height:44px;padding:11px 22px;border:0;border-radius:8px;background:#059669;color:#fff;font-weight:900;cursor:pointer">إضافة</button>' +
      '<button type="button" onclick="PaymentEntry.copyRemaining(\'' + prefix + '\')" style="min-height:44px;padding:11px 16px;border:1px solid #059669;border-radius:8px;background:#fff;color:#059669;font-weight:900;cursor:pointer">نسخ المتبقي</button>' +
      '</div><div id="' + prefix + 'List"></div><div id="' + prefix + 'Summary" style="margin:10px 0;font-weight:900"></div>';
    const amt=document.getElementById(prefix+'Amount'); if(amt&&state[prefix].draft) amt.value=state[prefix].draft;
    const mth=document.getElementById(prefix+'Method'); if(mth) mth.value=state[prefix].draftMethod||'card';
    render(prefix);
  }
  function draft(prefix,v){ const s=state[prefix]; if(s) s.draft=v; }

  function add(prefix) {
    const s = state[prefix]; if (!s) return;
    const input = document.getElementById(prefix + 'Amount');
    const amount = r3(parseFloat(String(input.value).replace(',', '.')) || 0);
    if (amount <= 0) { input.focus(); return; }
    s.entries.push({ amount, method: document.getElementById(prefix + 'Method').value });
    input.value = ''; s.draft=''; input.focus();
    render(prefix);
  }
  function remove(prefix, i) { const s = state[prefix]; if (s) { s.entries.splice(i, 1); render(prefix); } }
  function copyRemaining(prefix) {
    const t = totals(prefix);
    const input = document.getElementById(prefix + 'Amount');
    if (input) { input.value = fmt(t.remaining); input.focus(); }
    if (navigator.clipboard) navigator.clipboard.writeText(fmt(t.remaining)).catch(() => {});
  }
  function setTotal(prefix, total) { const s = state[prefix]; if (s) { s.total = r3(total); render(prefix); } }

  global.PaymentEntry = { init, add, remove, copyRemaining, setTotal, totals, draft };
})(window);
