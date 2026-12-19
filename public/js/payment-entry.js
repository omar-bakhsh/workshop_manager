// إدخال دفع واحد: مبلغ + طريقة + إضافة، قائمة مرتبة حسب الإدخال
(function (global) {
  const METHODS = { cash: 'كاش', card: 'شبكة', transfer: 'تحويل بنكي', tabby: 'تابي (ذمة)' };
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
      sum.textContent = 'إجمالي الفاتورة: ' + fmt(t.total) + ' ريال | المدفوع: ' + fmt(t.paid)
        + ' | كاش ' + fmt(t.payments.cash) + ' + شبكة ' + fmt(t.payments.card)
        + ' + تحويل ' + fmt(t.payments.transfer) + ' + تابي ' + fmt(t.payments.tabby) + ' | ' + status;
      sum.style.color = t.complete ? '#059669' : '#b45309';
    }
    if (s.onChange) s.onChange(t);
  }

  function init(prefix, total, onChange) {
    state[prefix] = { total: r3(total), entries: [], onChange };
    const box = document.getElementById(prefix + 'Box');
    if (!box) return;
    box.innerHTML =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">' +
      '<label style="flex:2;min-width:140px">مبلغ الدفع<input id="' + prefix + 'Amount" type="number" min="0" step="0.001" inputmode="decimal" placeholder="0.000" style="width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:8px;font-weight:800" onkeydown="if(event.key===\'Enter\'){event.preventDefault();PaymentEntry.add(\'' + prefix + '\')}"></label>' +
      '<label style="flex:1;min-width:120px">طريقة الدفع<select id="' + prefix + 'Method" style="width:100%;padding:11px;border:1px solid #cbd5e1;border-radius:8px;font-weight:800">' +
      Object.keys(METHODS).map(k => '<option value="' + k + '">' + METHODS[k] + '</option>').join('') + '</select></label>' +
      '<button type="button" onclick="PaymentEntry.add(\'' + prefix + '\')" style="min-height:44px;padding:11px 22px;border:0;border-radius:8px;background:#059669;color:#fff;font-weight:900;cursor:pointer">إضافة</button>' +
      '<button type="button" onclick="PaymentEntry.copyRemaining(\'' + prefix + '\')" style="min-height:44px;padding:11px 16px;border:1px solid #059669;border-radius:8px;background:#fff;color:#059669;font-weight:900;cursor:pointer">نسخ المتبقي</button>' +
      '</div><div id="' + prefix + 'List"></div><div id="' + prefix + 'Summary" style="margin:10px 0;font-weight:900"></div>';
    render(prefix);
  }

  function add(prefix) {
    const s = state[prefix]; if (!s) return;
    const input = document.getElementById(prefix + 'Amount');
    const amount = r3(parseFloat(String(input.value).replace(',', '.')) || 0);
    if (amount <= 0) { input.focus(); return; }
    s.entries.push({ amount, method: document.getElementById(prefix + 'Method').value });
    input.value = ''; input.focus();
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

  global.PaymentEntry = { init, add, remove, copyRemaining, setTotal, totals };
})(window);
