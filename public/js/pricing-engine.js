// =========================================================================
// 🧮 Workshop Pricing & Tax Engine (محرك الأسعار والضريبة الموحد للمركز)
// يضمن توحيد حسابات الأسعار، الخصومات المستثناة، والضريبة بين الكشف وأمر العمل والفاتورة
// =========================================================================

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.WorkshopPricing = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * فحص ما إذا كان القسم أو الخدمة مستثناة من الخصم (مثل المخرطة، قطع الغيار، أخرى)
     */
    function isDiscountExemptCategory(category) {
        if (!category) return false;
        const cat = String(category).trim().toLowerCase();
        return cat.includes('مخرطة') ||
               cat.includes('مخارط') ||
               cat.includes('أخرى') ||
               cat.includes('اخرى') ||
               cat.includes('قطع غيار') ||
               cat.includes('قطع');
    }

    /**
     * تقريب الأرقام المالية لمنزلتين عشريتين بدقة ومنع أخطاء النقطة العائمة
     */
    function round2(num) {
        const n = parseFloat(num);
        if (isNaN(n) || !isFinite(n)) return 0.00;
        return Math.round((n + Number.EPSILON) * 100) / 100;
    }

    /**
     * الحساب المركزي لكامل الفاتورة أو التسعيرة
     * @param {Array} items - مصفوفة البنود [{ category, price, quantity, total }]
     * @param {Object} promo - كود الخصم المطبق إن وجد { discount_type, discount_value, discount_amount }
     * @param {Number} paidAmount - المبلغ المدفوع
     * @param {Number} vatRate - نسبة الضريبة الافتراضية (0.15 = 15%)
     */
    function calculateDocumentTotals(items, promo, paidAmount = 0, vatRate = 0.15) {
        let rawSubtotal = 0;
        let eligibleSubtotal = 0;
        let exemptSubtotal = 0;
        const processedItems = [];

        if (Array.isArray(items)) {
            items.forEach((item, idx) => {
                const qty = parseFloat(item.quantity || item.qty) || 1;
                const price = parseFloat(item.price) || 0;
                const rowTotal = round2(parseFloat(item.total) || (qty * price));
                const cat = item.category || 'عام';
                const isExempt = isDiscountExemptCategory(cat);

                rawSubtotal += rowTotal;
                if (isExempt) {
                    exemptSubtotal += rowTotal;
                } else {
                    eligibleSubtotal += rowTotal;
                }

                processedItems.push({
                    index: idx + 1,
                    service: item.service_description || item.service || item.description || '',
                    category: cat,
                    quantity: qty,
                    price: round2(price),
                    total: rowTotal,
                    is_exempt: isExempt
                });
            });
        }

        rawSubtotal = round2(rawSubtotal);
        eligibleSubtotal = round2(eligibleSubtotal);
        exemptSubtotal = round2(exemptSubtotal);

        // احتساب الخصم بناءً على البنود الخاضعة للخصم فقط
        let discountAmount = 0;
        if (promo) {
            if (promo.discount_type === 'percentage') {
                const pct = parseFloat(promo.discount_value) || 0;
                discountAmount = round2(eligibleSubtotal * (pct / 100));
            } else if (promo.discount_type === 'fixed' || promo.discount_value) {
                const fixVal = parseFloat(promo.discount_value) || 0;
                discountAmount = round2(Math.min(eligibleSubtotal, fixVal));
            } else if (promo.discount_amount) {
                discountAmount = round2(Math.min(eligibleSubtotal, parseFloat(promo.discount_amount) || 0));
            }
        }

        // الإجمالي بعد الخصم (المبلغ الخاضع للضريبة)
        const netTaxable = round2(Math.max(0, (eligibleSubtotal - discountAmount) + exemptSubtotal));
        const vatAmount = round2(netTaxable * vatRate);
        const grandTotal = round2(netTaxable + vatAmount);
        const paid = round2(parseFloat(paidAmount) || 0);
        const remaining = round2(Math.max(0, grandTotal - paid));

        // حساب الضريبة لكل بند بشكل متناسق وموزّع بدقة
        const discountRatio = rawSubtotal > 0 ? (discountAmount / rawSubtotal) : 0;
        processedItems.forEach(item => {
            const itemEffectiveTotal = item.is_exempt 
                ? item.total 
                : round2(item.total * (1 - (eligibleSubtotal > 0 ? (discountAmount / eligibleSubtotal) : 0)));
            item.effective_total = itemEffectiveTotal;
            item.vat_amount = round2(itemEffectiveTotal * vatRate);
            item.total_with_vat = round2(itemEffectiveTotal + item.vat_amount);
        });

        return {
            raw_subtotal: rawSubtotal,
            eligible_subtotal: eligibleSubtotal,
            exempt_subtotal: exemptSubtotal,
            discount_amount: discountAmount,
            net_taxable: netTaxable,
            vat_rate: vatRate,
            vat_amount: vatAmount,
            grand_total: grandTotal,
            paid_amount: paid,
            remaining_amount: remaining,
            items: processedItems
        };
    }

    return {
        isDiscountExemptCategory: isDiscountExemptCategory,
        round2: round2,
        calculateDocumentTotals: calculateDocumentTotals
    };
}));
