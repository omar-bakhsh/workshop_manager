'use strict';
// إنشاء عملية تابي من سيستم الورشة (روابط دفع مخصصة Custom Payment Links):
// المبلغ المرسل لتابي = حصة تابي من الفاتورة + رسوم تابي من الإعدادات،
// بينما تُسجل الفاتورة والصندوق بحصة الفاتورة قبل الرسوم ذمةً قيد التسوية،
// فلا تظهر الرسوم في الفاتورة أبدًا (قرار عمر).

function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function calcTabbyTotal(invoiceAmount, fees, includeCycleFee) {
    const amount = round2(invoiceAmount);
    const f = fees || {};
    const fee = round2(amount * ((Number(f.fee_percent) || 0) / 100));
    const feeVat = round2(fee * ((Number(f.fee_vat_percent) || 0) / 100));
    const cycle = includeCycleFee ? round2(f.cycle_fee) : 0;
    const feesTotal = round2(fee + feeVat + cycle);
    return {
        invoice_amount: amount,
        fee,
        fee_vat: feeVat,
        cycle_fee: cycle,
        fees_total: feesTotal,
        total: round2(amount + feesTotal)
    };
}

// جوال سعودي بصيغة تابي الدولية: 05xxxxxxxx أو 9665xxxxxxxx أو +9665xxxxxxxx
function normalizeSaudiPhone(raw) {
    let d = String(raw || '')
        .replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch))
        .replace(/[^\d+]/g, '');
    if (d.startsWith('+')) d = d.slice(1);
    if (d.startsWith('00966')) d = d.slice(2);
    if (d.startsWith('966')) return '+' + d;
    if (d.startsWith('0')) return '+966' + d.slice(1);
    if (d.startsWith('5') && d.length === 9) return '+966' + d;
    return d ? '+' + d : '';
}

function isValidSaudiMobile(raw) {
    return /^\+9665\d{8}$/.test(normalizeSaudiPhone(raw));
}

function buildCheckoutPayload(opts) {
    const o = opts || {};
    const total = round2(o.total).toFixed(2);
    const origin = String(o.origin || '').replace(/\/+$/, '');
    const buyer = {
        name: String(o.buyerName || 'عميل المركز').trim() || 'عميل المركز',
        phone: normalizeSaudiPhone(o.buyerPhone)
    };
    const email = String(o.buyerEmail || '').trim();
    if (email) buyer.email = email;
    const description = String(o.description || '').trim()
        || (o.inspectionId ? 'صيانة سيارة — كرت عمل ' + o.inspectionId : 'صيانة سيارة — مركز أتينزا');
    return {
        payment: {
            amount: total,
            currency: 'SAR',
            description,
            buyer,
            shipping_address: { city: 'Jeddah', address: 'Jeddah', zip: '00000' },
            order: {
                reference_id: String(o.referenceId || ''),
                items: [{
                    title: description,
                    quantity: 1,
                    unit_price: total,
                    category: 'Automotive',
                    reference_id: String(o.referenceId || '')
                }],
                tax_amount: '0.00',
                shipping_amount: '0.00',
                discount_amount: '0.00'
            },
            meta: { inspection_id: String(o.inspectionId || ''), source: 'workshop_manager' }
        },
        lang: 'ar',
        merchant_code: String(o.merchantCode || 'default'),
        merchant_urls: {
            success: origin + '/tabby_done.html?status=success',
            cancel: origin + '/tabby_done.html?status=cancel',
            failure: origin + '/tabby_done.html?status=failure'
        }
    };
}

function parseCheckoutResponse(data) {
    const d = data || {};
    const products = (d.configuration && d.configuration.available_products) || {};
    const installments = Array.isArray(products.installments) ? products.installments : [];
    const webUrl = (installments[0] && installments[0].web_url) || d.web_url || null;
    return {
        session_id: d.id || null,
        payment_id: (d.payment && d.payment.id) || null,
        status: String(d.status || '').toLowerCase() || null,
        checkout_url: webUrl,
        rejection_reason: d.rejection_reason || null
    };
}

// حالات الدفع عند تابي: CREATED بانتظار العميل، AUTHORIZED وافقت تابي
// وحجزت المبلغ لكن التسوية لا تتم إلا بعد طلب الالتقاط (capture) منا،
// CLOSED التُقطت كاملة فتُسوّى، REJECTED/EXPIRED فشل نهائي.
function mapPaymentStatus(raw) {
    const s = String(raw || '').toUpperCase();
    if (s === 'AUTHORIZED') return 'authorized';
    if (s === 'CLOSED' || s === 'CAPTURED') return 'closed';
    if (s === 'REJECTED') return 'rejected';
    if (s === 'EXPIRED' || s === 'CANCELLED' || s === 'CANCELED') return 'expired';
    return 'created';
}

function isTabbySuccess(status) {
    return status === 'authorized' || status === 'closed';
}

function isTabbyTerminal(status) {
    // AUTHORIZED ليست نهائية: ما زال علينا التقاطها حتى تُسوّى
    return status === 'closed' || status === 'rejected' || status === 'expired';
}

// طلب التقاط كامل المبلغ النهائي بعد موافقة تابي؛ reference_id ثابت
// مشتق من مرجع العملية حتى لا تكرر إعادة المحاولة الالتقاط
function buildCapturePayload(total, referenceId) {
    return {
        amount: round2(total).toFixed(2),
        reference_id: 'capture-' + String(referenceId || '')
    };
}

const REJECTION_MESSAGES = {
    not_available: 'تابي غير قادرة على الموافقة على هذه العملية، استخدم طريقة دفع أخرى',
    order_amount_too_high: 'قيمة العملية تفوق الحد المسموح به حاليًا مع تابي، جرّب مبلغًا أصغر أو طريقة دفع أخرى',
    order_amount_too_low: 'قيمة العملية أقل من الحد الأدنى لاستخدام تابي، استخدم طريقة دفع أخرى'
};

module.exports = {
    round2,
    calcTabbyTotal,
    normalizeSaudiPhone,
    isValidSaudiMobile,
    buildCheckoutPayload,
    buildCapturePayload,
    parseCheckoutResponse,
    mapPaymentStatus,
    isTabbySuccess,
    isTabbyTerminal,
    REJECTION_MESSAGES
};
