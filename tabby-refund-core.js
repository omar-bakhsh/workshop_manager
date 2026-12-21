'use strict';
/*
 * استرداد تابي — وحدة معزولة قابلة للاختبار، مدمجة في server.js (الدفعة 2).
 *
 * نموذج عمر: مبلغ تابي النهائي (total_amount) = حصة الفاتورة
 * (invoice_amount) + رسوم تابي يتحملها العميل. الفاتورة والصندوق
 * بحصة الفاتورة فقط ولا تظهر الرسوم في الفاتورة. لذلك:
 * - مبلغ الاسترداد المرسل لتابي متناسب مع النهائي (الكامل = total_amount).
 * - عكس القيد المحاسبي بحصة الفاتورة فقط.
 *
 * تابي رسميًا: الاسترداد لعملية CLOSED فقط، كامل أو جزئي بما لا يتجاوز
 * الملتقط، خلال 180 يومًا من إنشاء العملية، وreference_id مفتاح
 * idempotency: إعادة نفس المفتاح لا تنشئ استردادًا ثانيًا، وكل استرداد
 * جديد يحتاج مفتاحًا جديدًا. استرجاع العملية GET يعيد refunds[].
 *
 * التبعيات محقونة (store / tabbyApi / insertCashEntry) حتى تُختبر
 * ببيانات وهمية وخادم تابي وهمي دون لمس قاعدة أو مفاتيح حقيقية.
 */

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const cents = n => Math.round((Number(n) || 0) * 100);
const fromCents = c => Math.round(c) / 100;

class RefundError extends Error {
    constructor(code, status, message) {
        super(message);
        this.code = code;
        this.status = status;
    }
}

// حصة فاتورة -> مبلغ تابي النهائي المتناسب. استرداد باقي الحصة كله
// يعيد باقي النهائي بالضبط (لا هللات ضائعة من التقريب).
function tabbyAmountForInvoiceShare(payment, share, already) {
    const invoice = cents(payment.invoice_amount);
    const total = cents(payment.total_amount);
    const shareC = cents(share);
    const doneInvoice = cents(already && already.invoice);
    const doneTotal = cents(already && already.total);
    if (shareC >= invoice - doneInvoice) return fromCents(total - doneTotal);
    if (invoice <= 0) return fromCents(shareC);
    return fromCents(Math.min(Math.round(shareC * total / invoice), total - doneTotal));
}

// مبلغ تابي نهائي (استرداد لوحة) -> حصة الفاتورة المقابلة.
function invoiceShareForTabbyAmount(payment, tabbyAmount, already) {
    const invoice = cents(payment.invoice_amount);
    const total = cents(payment.total_amount);
    const amtC = cents(tabbyAmount);
    const doneInvoice = cents(already && already.invoice);
    const doneTotal = cents(already && already.total);
    if (amtC >= total - doneTotal) return fromCents(invoice - doneInvoice);
    if (total <= 0) return fromCents(amtC);
    return fromCents(Math.min(Math.round(amtC * invoice / total), invoice - doneInvoice));
}

function parseTabbyRefunds(data) {
    const list = data && Array.isArray(data.refunds) ? data.refunds : [];
    return list
        .filter(x => x && cents(x.amount) > 0)
        .map(x => ({
            tabby_refund_id: x.id || null,
            reference_id: x.reference_id || null,
            amount: r2(x.amount),
            created_at: x.created_at || null,
            reason: x.reason || null,
        }));
}

function refundedSums(events) {
    const done = (events || []).filter(e => e.status === 'done');
    return {
        invoice: fromCents(done.reduce((s, e) => s + cents(e.invoice_amount), 0)),
        total: fromCents(done.reduce((s, e) => s + cents(e.tabby_amount), 0)),
    };
}

// تاريخ قيد ذمة عملية مباشرة اكتملت قبل فتح التقرير بيوم آخر:
// يُؤرخ بيوم الاكتمال (closed_at) أو الإنشاء، لا بيوم الاكتشاف،
// إلا إذا كان ذلك اليوم مقفلًا فيُؤرخ باليوم الحالي مع تنبيه في الوصف.
function chooseEntryDate(opts) {
    const o = opts || {};
    const stamp = o.closedAt || o.createdAt || '';
    const day = String(stamp).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day !== o.today && !o.isDayClosed) {
        return { entry_date: day, backdated: true };
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day !== o.today && o.isDayClosed) {
        return { entry_date: o.today, backdated: false, dayWasClosed: true, originalDay: day };
    }
    return { entry_date: o.today, backdated: false };
}

function summarizePayments(payments) {
    const sum = (list, key) => fromCents(list.reduce((s, p) => s + cents(p[key]), 0));
    const done = (payments || []).filter(p => p.success);
    const refundedInvoice = sum(done, 'refunded_invoice_amount');
    const refundedTotal = sum(done, 'refunded_total_amount');
    return {
        count: (payments || []).length,
        success_count: done.length,
        rejected_count: (payments || []).filter(p => p.status === 'rejected').length,
        pending_count: (payments || []).filter(p => p.status === 'created').length,
        expired_count: (payments || []).filter(p => p.status === 'expired').length,
        // الإجمالي قبل الاسترداد، والمسترد، والصافي الذي يمثل النجاح فعليًا
        success_invoice_gross: sum(done, 'invoice_amount'),
        success_fees_gross: sum(done, 'fees_total'),
        success_total_gross: sum(done, 'total_amount'),
        refunded_invoice_total: refundedInvoice,
        refunded_total: refundedTotal,
        success_invoice_total: r2(sum(done, 'invoice_amount') - refundedInvoice),
        success_fees_total: r2(sum(done, 'fees_total') - (refundedTotal - refundedInvoice)),
        success_total: r2(sum(done, 'total_amount') - refundedTotal),
        needs_credit_note_count: (payments || []).filter(p => p.needs_credit_note).length,
    };
}

function createTabbyRefundService(deps) {
    const store = deps.store;
    const tabbyApi = deps.tabbyApi; // async (method, path, body) -> {ok,status,data}
    const insertCashEntry = deps.insertCashEntry;
    // معاملة قاعدة حقيقية (دفعة المحاسبة 1) لعكس الذمة وتوثيقه ذريًا؛
    // النداء الخارجي لتابي نفسه خارج أي معاملة دائمًا.
    const withTransaction = deps.withTransaction || (fn => fn());
    const now = deps.now || (() => new Date());
    const locks = new Map();

    // قفل داخل العملية لكل عملية تابي: ضغطتان متزامنتان لا تتسابقان.
    function withLock(paymentId, fn) {
        const key = String(paymentId);
        const prev = locks.get(key) || Promise.resolve();
        const run = prev.then(fn, fn);
        locks.set(key, run.catch(() => {}));
        return run;
    }

    async function refreshPaymentSums(payment) {
        const events = await store.listRefunds(payment.id);
        const sums = refundedSums(events);
        const unaccountedExternal = events
            .filter(e => e.status === 'done' && e.source === 'dashboard'
                && cents(e.invoice_amount) > cents(e.accounted_invoice_amount))
            .reduce((s, e) => s + cents(e.invoice_amount) - cents(e.accounted_invoice_amount), 0);
        const needs = !!(payment.inspection_id && unaccountedExternal > 0);
        await store.updatePayment(payment.id, {
            refunded_invoice_amount: sums.invoice,
            refunded_total_amount: sums.total,
            needs_credit_note: needs ? 1 : 0,
        });
        return { events, sums, needs_credit_note: needs, unaccounted_external_invoice: fromCents(unaccountedExternal) };
    }

    function assertRefundable(payment, share, sums) {
        if (!payment) throw new RefundError('NOT_FOUND', 404, 'عملية تابي غير موجودة');
        if (payment.status !== 'closed' || !payment.payment_id) {
            throw new RefundError('NOT_CLOSED', 409,
                'لا استرداد إلا لعملية تابي مكتملة وملتقطة (CLOSED)؛ حالة هذه العملية: ' + (payment.status || 'غير معروفة'));
        }
        const created = payment.created_at ? new Date(String(payment.created_at).replace(' ', 'T') + (String(payment.created_at).includes('Z') ? '' : 'Z')) : null;
        if (created && !isNaN(created) && now().getTime() - created.getTime() > 180 * 86400000) {
            throw new RefundError('TOO_OLD', 409,
                'تجاوزت العملية 180 يومًا من إنشائها، وتابي لا تقبل استردادها؛ رد للعميل بطريقة أخرى (تحويل بنكي أو كاش) وسجّل الرد بتلك الطريقة لا بتابي');
        }
        const remaining = r2(r2(payment.invoice_amount) - sums.invoice);
        if (!(share > 0)) throw new RefundError('BAD_AMOUNT', 400, 'مبلغ الاسترداد بحصة الفاتورة يجب أن يكون أكبر من صفر');
        if (cents(share) > cents(remaining)) {
            throw new RefundError('EXCEEDS', 409,
                'مبلغ الاسترداد (' + r2(share) + ') يتجاوز القابل للاسترداد من حصة الفاتورة (' + remaining + ')');
        }
        return remaining;
    }

    // عكس قيد الذمة لعملية مباشرة مرة واحدة لكل حدث استرداد:
    // ذمة قيد التسوية إن لم تُسوَّ، والبنك إن سُوّيت أصلًا.
    async function reverseStandaloneCash(payment, event, actor, entryDate) {
        if (event.cash_entry_id) return event.cash_entry_id;
        return withTransaction(async () => {
        if (store.getRefund) {
            const fresh = await store.getRefund(event.id);
            if (fresh && fresh.cash_entry_id) { event.cash_entry_id = fresh.cash_entry_id; return fresh.cash_entry_id; }
        }
        let account = 'tabby_receivable';
        if (payment.cash_entry_id && store.getCashEntry) {
            const original = await store.getCashEntry(payment.cash_entry_id);
            if (original && original.settlement_status && original.settlement_status !== 'pending') account = 'bank';
        }
        const entryId = await insertCashEntry({
            entry_type: 'tabby_refund',
            payment_method: 'tabby',
            signed_amount: -r2(event.invoice_amount),
            account,
            category: 'استرداد تابي',
            description: 'استرداد عملية تابي مباشرة — ' + (payment.buyer_name || 'عميل') +
                ' — حصة فاتورة ' + r2(event.invoice_amount) +
                ' من نهائي تابي ' + r2(event.tabby_amount) +
                (payment.payment_id ? ' — عملية تابي ' + payment.payment_id : ''),
            created_by: actor || 'admin',
            reference_type: 'tabby_refund',
            reference_id: event.reference_id || event.tabby_refund_id || String(event.id),
            customer_name: payment.buyer_name || null,
            entry_date: entryDate || undefined,
            reason: event.reason || null,
        });
        await store.updateRefund(event.id, { cash_entry_id: entryId });
        event.cash_entry_id = entryId;
        return entryId;
        });
    }

    // تنفيذ استرداد فعلي عبر تابي مع نية محفوظة قبل النداء:
    // فشل الشبكة بعد تنفيذ تابي يُستعاد بنفس reference_id دون ازدواج.
    async function executeRefund(payment, share, opts) {
        const key = String(opts.idempotencyKey || '').trim();
        if (!key) {
            throw new RefundError('NO_IDEMPOTENCY_KEY', 400,
                'مفتاح منع التكرار مفقود؛ حدّث الصفحة وحاول من جديد حتى لا يتكرر الاسترداد');
        }
        const existing = await store.getRefundByKey(key);
        if (existing) {
            if (Number(existing.tabby_payment_id) !== Number(payment.id) ||
                cents(existing.invoice_amount) !== cents(share)) {
                throw new RefundError('KEY_REUSED', 409,
                    'مفتاح منع التكرار مستخدم لاسترداد مختلف؛ حدّث الصفحة وحاول من جديد');
            }
            if (existing.status === 'done') return { event: existing, replayed: true };
            // pending/failed/uncertain: إعادة النداء بنفس reference_id آمنة عند تابي
            return callTabbyRefund(payment, existing);
        }
        const { sums } = await refreshPaymentSums(payment);
        assertRefundable(payment, share, sums);
        const tabbyAmount = tabbyAmountForInvoiceShare(payment, share, sums);
        const event = await store.createRefund({
            tabby_payment_id: payment.id,
            reference_id: 'refund-' + payment.id + '-' + key.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60),
            tabby_refund_id: null,
            idempotency_key: key,
            invoice_amount: r2(share),
            tabby_amount: tabbyAmount,
            source: opts.source,
            status: 'pending',
            reason: opts.reason || null,
            accounted_invoice_amount: 0,
        });
        return callTabbyRefund(payment, event);
    }

    async function callTabbyRefund(payment, event) {
        let r;
        try {
            r = await tabbyApi('POST',
                '/api/v2/payments/' + encodeURIComponent(payment.payment_id) + '/refunds',
                { amount: r2(event.tabby_amount).toFixed(2), reference_id: event.reference_id, reason: event.reason || undefined });
        } catch (e) {
            await store.updateRefund(event.id, { status: 'uncertain' });
            throw new RefundError('TABBY_UNCERTAIN', 502,
                'انقطع الاتصال بتابي أثناء الاسترداد؛ لا تنشئ استردادًا جديدًا، أعد المحاولة من نفس الشاشة وسيُستعاد بنفس المرجع دون ازدواج');
        }
        if (!r.ok) {
            await store.updateRefund(event.id, { status: 'failed' });
            const msg = (r.data && (r.data.errorMessage || r.data.message || r.data.error)) || ('تابي رد بخطأ (' + r.status + ')');
            throw new RefundError('TABBY_FAILED', 502, 'رفضت تابي الاسترداد: ' + String(msg).slice(0, 200));
        }
        const found = parseTabbyRefunds(r.data).find(x => String(x.reference_id) === String(event.reference_id))
            || (r.data && r.data.id && String(r.data.reference_id) === String(event.reference_id)
                ? { tabby_refund_id: r.data.id } : null);
        await store.updateRefund(event.id, {
            status: 'done',
            tabby_refund_id: found ? found.tabby_refund_id : event.tabby_refund_id,
        });
        event.status = 'done';
        if (found) event.tabby_refund_id = found.tabby_refund_id;
        await refreshPaymentSums(payment);
        return { event, replayed: false };
    }

    // 1) استرداد عملية مباشرة مغلقة من صفحة تابي.
    async function refundStandalone(opts) {
        const payment = await store.getPayment(opts.paymentId);
        if (!payment) throw new RefundError('NOT_FOUND', 404, 'عملية تابي غير موجودة');
        if (payment.inspection_id) {
            throw new RefundError('LINKED', 409,
                'هذه العملية مرتبطة بكرت عمل؛ استردادها يكون بإشعار دائن على فاتورتها لا من صفحة تابي حتى لا ينفصل الرد عن الفاتورة');
        }
        return withLock(payment.id, async () => {
            await syncDashboardRefundsInner(payment, opts);
            const { sums } = await refreshPaymentSums(payment);
            const remaining = r2(r2(payment.invoice_amount) - sums.invoice);
            let share = opts.invoiceShare == null || opts.invoiceShare === ''
                ? remaining : r2(opts.invoiceShare);
            if ((opts.invoiceShare == null || opts.invoiceShare === '') && opts.idempotencyKey) {
                const prior = await store.getRefundByKey(String(opts.idempotencyKey).trim());
                if (prior && Number(prior.tabby_payment_id) === Number(payment.id)) share = r2(prior.invoice_amount);
            }
            const { event, replayed } = await executeRefund(payment, share, { ...opts, source: 'standalone' });
            const after = await withTransaction(async () => {
                await reverseStandaloneCash(payment, event, opts.actor, opts.today);
                await store.updateRefund(event.id, { accounted_invoice_amount: event.invoice_amount });
                return refreshPaymentSums(payment);
            });
            return { payment, event, replayed, refunded: after.sums, remaining_invoice: r2(r2(payment.invoice_amount) - after.sums.invoice) };
        });
    }

    // مزامنة داخلية دون قفل جديد (المستدعي يمسك القفل أصلًا).
    // syncDashboardRefunds العامة تأخذ القفل بنفسها؛ هنا نسخة بلا قفل
    // عبر إعادة الدخول: القفل سلسلة وعود، فالداخلي ينتظر الخارجي وينكسر.
    // لذلك تُفصل المزامنة الفعلية في syncInner.
    async function syncDashboardRefundsInner(payment, opts) {
        const o = opts || {};
        if (!payment || payment.status !== 'closed' || !payment.payment_id) return { ok: false, skipped: true };
        const r = await tabbyApi('GET', '/api/v2/payments/' + encodeURIComponent(payment.payment_id));
        if (!r.ok) return { ok: false, status: r.status };
        const remote = parseTabbyRefunds(r.data);
        const newEvents = [];
        let events = await store.listRefunds(payment.id);
        const knownIds = new Set(events.map(e => e.tabby_refund_id).filter(Boolean).map(String));
        const knownRefs = new Set(events.map(e => e.reference_id).filter(Boolean).map(String));
        for (const rf of remote) {
            if ((rf.tabby_refund_id && knownIds.has(String(rf.tabby_refund_id))) ||
                (rf.reference_id && knownRefs.has(String(rf.reference_id)))) continue;
            const share = invoiceShareForTabbyAmount(payment, rf.amount, refundedSums(events));
            const event = await store.createRefund({
                tabby_payment_id: payment.id,
                reference_id: rf.reference_id || ('dashboard-' + (rf.tabby_refund_id || '')),
                tabby_refund_id: rf.tabby_refund_id,
                idempotency_key: 'dashboard:' + (rf.tabby_refund_id || rf.reference_id),
                invoice_amount: share,
                tabby_amount: rf.amount,
                source: 'dashboard',
                status: 'done',
                reason: rf.reason || 'استرداد من لوحة تابي',
                accounted_invoice_amount: 0,
                refunded_at: rf.created_at || null,
            });
            events = await store.listRefunds(payment.id);
            newEvents.push(event);
        }
        // عكس ذمة المباشرة مرة واحدة لكل حدث لوحة، ويُستكمل في مزامنة
        // لاحقة إن فشل العكس أول مرة (الحدث معروف فلا يُنشأ ثانية).
        if (!payment.inspection_id) {
            for (const event of events.filter(e => e.status === 'done' && e.source === 'dashboard' && !e.cash_entry_id)) {
                const refundDay = String(event.refunded_at || event.created_at || '').slice(0, 10);
                const dayClosed = o.isDayClosed ? await o.isDayClosed(refundDay) : o.isRefundDayClosed;
                const day = chooseEntryDate({
                    closedAt: event.refunded_at || event.created_at, createdAt: event.refunded_at || event.created_at,
                    today: o.today, isDayClosed: dayClosed,
                });
                await withTransaction(async () => {
                    await reverseStandaloneCash(payment, event, o.actor, day.entry_date);
                    await store.updateRefund(event.id, { accounted_invoice_amount: event.invoice_amount });
                });
            }
        }
        await store.updatePayment(payment.id, { refund_synced_at: now().toISOString() });
        const after = await refreshPaymentSums(payment);
        return { ok: true, new_events: newEvents, ...after };
    }

    // 2) إشعار دائن ردّه تابي: يُستدعى قبل إصدار الإشعار، وفشل تابي
    // يوقف الإصدار فلا يصدر إشعار بلا استرداد فعلي. قيد الإشعار الحالي
    // هو العكس المحاسبي، فلا قيد إضافي هنا.
    // خريطة استهلاك حدث لوحة بمفاتيح الإشعارات {key: مبلغ}: إعادة
    // إصدار فشل بعد الاستهلاك بنفس المفتاح تستهلك حصتها نفسها لا حصة جديدة.
    function consumptionMap(event) {
        try {
            const parsed = JSON.parse(event.consumed_by_key || '{}');
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) { return {}; }
    }

    async function refundForCreditNote(opts) {
        const share = r2(opts.invoiceShare);
        if (!(share > 0)) return null;
        const key = String(opts.idempotencyKey || '').trim();
        if (!key) {
            throw new RefundError('NO_IDEMPOTENCY_KEY', 400,
                'مفتاح منع التكرار مفقود؛ حدّث الصفحة وحاول من جديد حتى لا يتكرر الاسترداد');
        }
        const candidates = (await store.listPaymentsByInspection(opts.inspectionId))
            .filter(p => p.payment_id);
        if (!candidates.length) {
            throw new RefundError('NO_LINKED_PAYMENT', 409,
                'رد تابي غير ممكن: لا عملية تابي مرتبطة بهذا الكرت في السيستم (الدفع الأصلي ربما كان تابي يدويًا خارج الربط). ' +
                'استرد من لوحة تابي أولًا ثم اختر طريقة رد بنك/كاش للإشعار، أو اختر طريقة رد أخرى. لم يصدر الإشعار.');
        }
        // عملية مغلقة واحدة تكفي حصة الرد؛ تقسيم الرد على عمليتين يدويًا
        // بإشعارين حتى لا يتعقد الربط. القابل للائتمان = باقي لم يُسترد
        // + استرداد لوحة سابق لم يوثق بإشعار بعد (يُستهلك أولًا).
        for (const candidate of candidates.filter(x => x.status === 'closed')) {
            const attempt = await withLock(candidate.id, async () => {
                await syncDashboardRefundsInner(candidate, opts);
                const { events, sums } = await refreshPaymentSums(candidate);
                const unaccounted = events
                    .filter(e => e.status === 'done' && e.source === 'dashboard'
                        && cents(e.invoice_amount) > cents(e.accounted_invoice_amount))
                    .reduce((sum, e) => sum + cents(e.invoice_amount) - cents(e.accounted_invoice_amount), 0);
                const reused = events.reduce((sum, e) => sum + cents(consumptionMap(e)[key] || 0), 0);
                const remaining = cents(r2(candidate.invoice_amount)) - cents(sums.invoice);
                if (remaining + unaccounted + reused < cents(share)) return null;
                let needed = cents(share);
                const consumed = [];
                let tabbyAmountCents = 0;
                for (const e of events) {
                    const mine = cents(consumptionMap(e)[key] || 0);
                    if (!mine || needed <= 0) continue;
                    if (e.credit_note_number) {
                        throw new RefundError('KEY_REUSED', 409,
                            'هذا الطلب صدر به إشعار سابق (' + e.credit_note_number + ')؛ حدّث الصفحة لإصدار إشعار جديد');
                    }
                    const take = Math.min(mine, needed);
                    consumed.push({ event_id: e.id, invoice_amount: fromCents(take), external: true });
                    tabbyAmountCents += cents(e.invoice_amount) > 0
                        ? Math.round(cents(e.tabby_amount) * take / cents(e.invoice_amount)) : take;
                    needed -= take;
                }
                for (const e of events.filter(x => x.status === 'done' && x.source === 'dashboard'
                    && cents(x.invoice_amount) > cents(x.accounted_invoice_amount))) {
                    if (needed <= 0) break;
                    const available = cents(e.invoice_amount) - cents(e.accounted_invoice_amount);
                    const take = Math.min(available, needed);
                    const map = consumptionMap(e);
                    map[key] = fromCents(cents(map[key] || 0) + take);
                    await store.updateRefund(e.id, {
                        accounted_invoice_amount: fromCents(cents(e.accounted_invoice_amount) + take),
                        consumed_by_key: JSON.stringify(map),
                    });
                    consumed.push({ event_id: e.id, invoice_amount: fromCents(take), external: true });
                    tabbyAmountCents += cents(e.invoice_amount) > 0
                        ? Math.round(cents(e.tabby_amount) * take / cents(e.invoice_amount)) : take;
                    needed -= take;
                }
                if (needed > 0) {
                    assertRefundable(candidate, fromCents(needed), sums);
                    const result = await executeRefund(candidate, fromCents(needed), { ...opts, source: 'credit_note' });
                    const newEvent = result.event;
                    if (newEvent.credit_note_number) {
                        throw new RefundError('KEY_REUSED', 409,
                            'هذا الطلب صدر به إشعار سابق (' + newEvent.credit_note_number + ')؛ حدّث الصفحة لإصدار إشعار جديد');
                    }
                    await store.updateRefund(newEvent.id, { accounted_invoice_amount: newEvent.invoice_amount });
                    consumed.push({ event_id: newEvent.id, invoice_amount: r2(newEvent.invoice_amount), external: false });
                    tabbyAmountCents += cents(newEvent.tabby_amount);
                }
                const after = await refreshPaymentSums(candidate);
                return {
                    payment: candidate,
                    invoice_share: share,
                    tabby_amount: fromCents(tabbyAmountCents),
                    consumed,
                    refunded: after.sums,
                };
            });
            if (attempt) return attempt;
        }
        const states = candidates.map(p => p.status).join('، ');
        throw new RefundError('NO_CLOSED_PAYMENT', 409,
            'رد تابي غير ممكن: لا عملية تابي مغلقة مرتبطة بالكرت تكفي مبلغ الرد (حالات المرتبطة: ' + states + '). لم يصدر الإشعار.');
    }

    // ربط أحداث الاسترداد برقم الإشعار بعد صدوره (منع إعادة إصدار بنفس المفتاح)
    async function markCreditNote(consumed, noteNumber) {
        for (const c of consumed || []) {
            await store.updateRefund(c.event_id, { credit_note_number: noteNumber });
        }
    }

    return {
        refundStandalone,
        refundForCreditNote,
        syncDashboardRefunds: (payment, opts) => withLock(payment.id, () => syncDashboardRefundsInner(payment, opts)),
        markCreditNote,
        refreshPaymentSums,
    };
}

module.exports = {
    r2,
    RefundError,
    tabbyAmountForInvoiceShare,
    invoiceShareForTabbyAmount,
    parseTabbyRefunds,
    refundedSums,
    chooseEntryDate,
    summarizePayments,
    createTabbyRefundService,
};
