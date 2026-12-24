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
    // أسعار الوحدة وبنودها تقبل 3 خانات عشرية (999.478) دون تقريب صامت؛
    // التقريب لخانتين للإجمالي النهائي المستحق فقط.
    function round3(num) {
        const n = parseFloat(num);
        if (isNaN(n) || !isFinite(n)) return 0;
        return Math.round((n + Number.EPSILON) * 1000) / 1000;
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
                const rowTotal = round3(parseFloat(item.total) || (qty * price));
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
                    price: round3(price),
                    total: rowTotal,
                    is_exempt: isExempt
                });
            });
        }

        rawSubtotal = round3(rawSubtotal);
        eligibleSubtotal = round3(eligibleSubtotal);
        exemptSubtotal = round3(exemptSubtotal);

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
        const netTaxable = round3(Math.max(0, (eligibleSubtotal - discountAmount) + exemptSubtotal));
        const vatAmount = round3(netTaxable * vatRate);
        const grandTotal = round2(netTaxable + vatAmount);
        const paid = round2(parseFloat(paidAmount) || 0);
        const remaining = round2(Math.max(0, grandTotal - paid));

        // حساب الضريبة لكل بند بشكل متناسق وموزّع بدقة
        const discountRatio = rawSubtotal > 0 ? (discountAmount / rawSubtotal) : 0;
        processedItems.forEach(item => {
            const itemEffectiveTotal = item.is_exempt 
                ? item.total 
                : round3(item.total * (1 - (eligibleSubtotal > 0 ? (discountAmount / eligibleSubtotal) : 0)));
            item.effective_total = itemEffectiveTotal;
            item.vat_amount = round3(itemEffectiveTotal * vatRate);
            item.total_with_vat = round3(itemEffectiveTotal + item.vat_amount);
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

    /**
     * توحيد النص العربي لمطابقة أسماء الخدمات بدقة
     */
    function normalizeServiceText(str) {
        if (!str) return '';
        return String(str)
            .trim()
            .toLowerCase()
            .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
            .replace(/[أإآ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/ى/g, 'ي')
            .replace(/ؤ/g, 'و')
            .replace(/ئ/g, 'ي')
            .replace(/دريكسون|درسكون/g, 'دركسون')
            .replace(/جيربوكس|جيربكس|قير/g, 'جربكس')
            .replace(/مكينه|ماكينه/g, 'محرك')
            .replace(/\s+/g, ' ');
    }

    /**
     * فحص قواعد الخدمات المجانية (من ضمن الفكة):
     * 1. عند وجود فك جربكس (مثل فك جربكس + غيار صوفة):
     *    يصبح مجانياً (من ضمن الفكة): مقصات أمامية، علبة الدركسون، مسامير التوازن، جلود التوازن، كرسي المحرك السفلي، كرسي الجربكس.
     * 2. عند وجود غيار/إصلاح علبة دركسون:
     *    يصبح مجانياً (من ضمن الفكة): مسامير التوازن، جلود التوازن، مقصات أمامية.
     * @param {Array} items - مصفوفة البنود [{ service_description, category, price }]
     * @returns {Array} مصفوفة بنفس الطول: لكل بند { included: boolean, reason: string }
     */
    function evaluateIncludedLaborRules(items) {
        if (!Array.isArray(items) || items.length === 0) return [];

        const normalized = items.map(item => {
            const desc = normalizeServiceText(item.service_description || item.service || item.description || '');
            const cat = normalizeServiceText(item.category || '');
            const isExempt = isDiscountExemptCategory(item.category || '') || desc.includes('مخرطه') || desc.includes('قطع الاصلاح');
            const isRear = desc.includes('خلفي') || desc.includes('خلفيه') || cat.includes('خلفي');
            return { desc, cat, isExempt, isRear };
        });

        const isGearboxRemovalItem = (n) => {
            if (n.isExempt || !n.desc) return false;
            return /(?:فك|فكه|تنزيل|توضيب)\s*(?:ال)?جربكس/.test(n.desc);
        };

        const isSteeringRackItem = (n) => {
            if (n.isExempt || !n.desc) return false;
            return n.desc.includes('علبه') && n.desc.includes('دركسون');
        };

        const hasGearboxRemoval = normalized.some(isGearboxRemovalItem);
        const hasSteeringRack = normalized.some(isSteeringRackItem);

        return normalized.map(n => {
            if (n.isExempt || n.isRear || !n.desc) {
                return { included: false, reason: '' };
            }

            const isControlArm = n.desc.includes('مقص');
            const isSwayBarLink = n.desc.includes('مسامير') && n.desc.includes('توازن');
            const isSwayBarBushing = (n.desc.includes('جلود') || n.desc.includes('جلد')) && n.desc.includes('توازن');
            const isLowerEngineMount = n.desc.includes('كرسي') && n.desc.includes('محرك') && n.desc.includes('سفلي');
            const isGearboxMount = n.desc.includes('كرسي') && n.desc.includes('جربكس') && !n.desc.includes('طقم');
            const isSteeringRack = isSteeringRackItem(n);

            if (hasGearboxRemoval && !isGearboxRemovalItem(n)) {
                if (isControlArm || isSteeringRack || isSwayBarLink || isSwayBarBushing || isLowerEngineMount || isGearboxMount) {
                    return { included: true, reason: 'من ضمن فكة الجربكس' };
                }
            }

            if (hasSteeringRack && !isSteeringRack && !isGearboxRemovalItem(n)) {
                if (isControlArm || isSwayBarLink || isSwayBarBushing) {
                    return { included: true, reason: 'من ضمن فكة علبة الدركسون' };
                }
            }

            return { included: false, reason: '' };
        });
    }

    return {
        isDiscountExemptCategory: isDiscountExemptCategory,
        round2: round2,
        round3: round3,
        calculateDocumentTotals: calculateDocumentTotals,
        normalizeServiceText: normalizeServiceText,
        evaluateIncludedLaborRules: evaluateIncludedLaborRules
    };
}));
