/**
 * Mazda GCC Periodic Maintenance Schedule Engine
 * Dynamically adapts periodic maintenance shortcut bundles (10k - 160k km)
 * based on the selected vehicle model, engine type (Turbo vs NA), AWD, and 48V Hybrid system.
 */
(function (global) {
    'use strict';

    // ملاحظة الزيت لا تثبت لزوجة واحدة: تعرض الكمية مع بديل 5W-30 حيث ينطبق (عمر 2026-12-21).
    const MAZDA_PROFILES = {
        'CX-60': {
            id: 'CX-60',
            label: 'مازدا CX-60',
            engine: '3.3L 6 سلندر توربو / 2.5L PHEV هجين 48V',
            oilInfo: '5.4 - 5.6 لتر مع الفلتر (5.0 - 5.2 بدون) — 0W-20 أو بديل 5W-30',
            isTurbo: true,
            isAWD: true,
            isHybrid48V: true,
            sparkPlugInterval: 60000,
            diffOilInterval: 40000,
            fuelFilterInterval: 60000
        },
        'CX-90': {
            id: 'CX-90',
            label: 'مازدا CX-90',
            engine: '3.3L توربو / هايبرد 48V',
            oilInfo: '5.6 لتر مع الفلتر (5.3 بدون) — 0W-20 أو بديل 5W-30',
            isTurbo: true,
            isAWD: true,
            isHybrid48V: true,
            sparkPlugInterval: 60000,
            diffOilInterval: 40000,
            fuelFilterInterval: 60000
        },
        'CX-9': {
            id: 'CX-9',
            label: 'مازدا CX-9',
            engine: 'سكاي أكتيف-جي 2.5L توربو (2017-2023)',
            oilInfo: '4.8 لتر مع الفلتر (4.5 بدون) — بديل 5W-30 معتمد',
            isTurbo: true,
            isAWD: true,
            isHybrid48V: false,
            sparkPlugInterval: 60000,
            diffOilInterval: 40000,
            fuelFilterInterval: 60000
        },
        'CX-5-TURBO': {
            id: 'CX-5-TURBO',
            label: 'مازدا CX-5 توربو',
            engine: 'سكاي أكتيف-جي 2.5L توربو (2019-2025)',
            oilInfo: '4.8 لتر مع الفلتر (4.5 بدون) — بديل 5W-30 معتمد',
            isTurbo: true,
            isAWD: true,
            isHybrid48V: false,
            sparkPlugInterval: 60000,
            diffOilInterval: 40000,
            fuelFilterInterval: 60000
        },
        'CX-5': {
            id: 'CX-5',
            label: 'مازدا CX-5',
            engine: 'سكاي أكتيف-جي 2.0L / 2.5L (بدون توربو)',
            oilInfo: '4.5 لتر مع الفلتر (4.3 بدون) 2.5L — 0W-20 أو بديل 5W-30',
            isTurbo: false,
            isAWD: false,
            isHybrid48V: false,
            sparkPlugInterval: 120000,
            diffOilInterval: null,
            fuelFilterInterval: 60000
        },
        'CX-30': {
            id: 'CX-30',
            label: 'مازدا CX-30',
            engine: 'سكاي أكتيف-جي 2.0L / 2.5L (بدون توربو)',
            oilInfo: '4.2 لتر مع الفلتر (4.0 بدون) 2.0L — 0W-20 أو بديل 5W-30',
            isTurbo: false,
            isAWD: false,
            isHybrid48V: false,
            sparkPlugInterval: 120000,
            diffOilInterval: null,
            fuelFilterInterval: 60000
        },
        'CX-3': {
            id: 'CX-3',
            label: 'مازدا CX-3',
            engine: 'سكاي أكتيف-جي 2.0L (بدون توربو)',
            oilInfo: '4.2 لتر مع الفلتر (4.0 بدون) 2.0L — 0W-20 أو بديل 5W-30',
            isTurbo: false,
            isAWD: false,
            isHybrid48V: false,
            sparkPlugInterval: 120000,
            diffOilInterval: null,
            fuelFilterInterval: 60000
        },
        'M-6-TURBO': {
            id: 'M-6-TURBO',
            label: 'مازدا 6 توربو',
            engine: 'سكاي أكتيف-جي 2.5L توربو (2018-2021)',
            oilInfo: '4.8 لتر — بديل 5W-30 معتمد',
            isTurbo: true,
            isAWD: false,
            isHybrid48V: false,
            sparkPlugInterval: 60000,
            diffOilInterval: null,
            fuelFilterInterval: 60000
        },
        'M-6': {
            id: 'M-6',
            label: 'مازدا 6',
            engine: 'سكاي أكتيف-جي 2.0L / 2.5L (بدون توربو)',
            oilInfo: '4.5 لتر مع الفلتر (4.3 بدون) 2.5L — 0W-20 أو بديل 5W-30',
            isTurbo: false,
            isAWD: false,
            isHybrid48V: false,
            sparkPlugInterval: 120000,
            diffOilInterval: null,
            fuelFilterInterval: 60000
        },
        'M-3': {
            id: 'M-3',
            label: 'مازدا 3',
            engine: 'سكاي أكتيف-جي 1.6L / 2.0L / 2.5L (بدون توربو)',
            oilInfo: '4.2 لتر مع الفلتر (4.0 بدون) 2.0L — 0W-20 أو بديل 5W-30',
            isTurbo: false,
            isAWD: false,
            isHybrid48V: false,
            sparkPlugInterval: 120000,
            diffOilInterval: null,
            fuelFilterInterval: 60000
        }
    };


    // جداول الصيانة الدورية المرفوعة من عمر (2026-12-21): مازدا 3 وCX-60 خليجي وCX-90،
    // وكميات زيت المحرك مازدا السعودية 2024-2026 في oilInfo أعلاه.
    // pattern: 16 رمزًا لمسافات 10..160 ألف كم بالترتيب، R غيار، I فحص، C تنظيف، T تربيط، F ملء، . لا شيء
    const SCHEDULES = {
        'M-3': {
            source: 'جدول الصيانة الدورية المقترح من مازدا (مازدا 3)',
            notes: [
                'سائل تبريد المحرك FL22: استبدال أول مرة عند 200,000 كم أو 10 سنوات، بعد ذلك كل 100,000 كم أو 5 سنوات',
                'في المناطق المغبرة أو الرملية ينظف أو يغير فلتر الهواء قبل الفترات الموصى بها'
            ],
            items: [
                ['تلبيس المقاعد والطارة والأرضية والرفوف', 'IIIIIIIIIIIIIIII'],
                ['أحزمة الأمان وأقفالها', 'IIIIIIIIIIIIIIII'],
                ['الإنارة الخارجية والداخلية / المصابيح / المساحات / السوائل', 'IIIIIIIIIIIIIIII'],
                ['الكشف على السيور', '..I..I..I..I..I.'],
                ['البواجي (شمعات الإشعال)', '.....R.....R....', 'توربو كل 60,000 كم، بدون توربو كل 120,000 كم'],
                ['زيت الماكينة', 'RRRRRRRRRRRRRRRR'],
                ['فلتر زيت الماكينة', 'RRRRRRRRRRRRRRRR'],
                ['نظام التبريد / مستوى سائل التبريد', '...I...I...I...I'],
                ['فلتر الهواء', 'CCRCCRCCRCCRCCRC'],
                ['الكشف على مواسير البنزين والتوصيلات', '.I.I.I.I.I.I.I.I'],
                ['مستوى سائل البطارية وأداء البطارية', 'IIIIIIIIIIIIIIII'],
                ['خطوط الفرامل والخراطيم والتوصيلات', '.I.I.I.I.I.I.I.I'],
                ['سائل الفرامل', 'IIIRIIIRIIIRIIIR'],
                ['الكشف على فرامل اليد', 'IIIIIIIIIIIIIIII'],
                ['وحدة كبح معززة بالطاقة', '.I.I.I.I.I.I.I.I'],
                ['هوبات الفرامل / أقمشة الفرامل الأمامية والخلفية', 'IIIIIIIIIIIIIIII'],
                ['عجلة القيادة والتوصيلات', '.I.I.I.I.I.I.I.I'],
                ['نظام التعليق الأمامي والخلفي ووصلة كروية', '.I.I.I.I.I.I.I.I'],
                ['جلود العكوس', '.I.I.I.I.I.I.I.I'],
                ['نظام العادم والعوازل', '.......I.......I', 'فحص كل 80,000 كم'],
                ['المزاليج والصواميل على الشاسيه والجسم', '.T.T.T.T.T.T.T.T'],
                ['فلتر تنقية هواء المكيف', '.R.R.R.R.R.R.R.R'],
                ['الإطارات وضغط الهواء (مع الاحتياطي)', 'IIIIIIIIIIIIIIII'],
                ['عكس الإطارات / تهيئة TPMS', 'RRRRRRRRRRRRRRRR', 'عكس كل 10,000 كم'],
                ['منظف الرواسب / منظف البخاخات', 'FFFFFFFFFFFFFFFF'],
                ['فلتر بنزين', '.....R....R....R', 'تغيير كل 60,000 كم']
            ]
        },
        'CX-60': {
            source: 'جدول الصيانة الدورية المعتمد لدول الخليج (مازدا CX-60)',
            notes: [
                'سائل تبريد المحرك FL22: استبدال أول مرة عند 200,000 كم أو 10 سنوات، بعد ذلك كل 100,000 كم أو 5 سنوات',
                'لأجواء الخليج الحارة والمغبرة: زيت المحرك والفلتر كل 10,000 كم أو 6 أشهر، زيت الدفرنس وعلبة التحويل كل 40,000 كم، فلتر الهواء ينظف كل 10,000 كم ويستبدل كل 30,000 كم'
            ],
            items: [
                ['زيت المحرك والفلتر', 'RRRRRRRRRRRRRRRR'],
                ['فلتر هواء المحرك', 'CCRCCRCCRCCRCCRC'],
                ['فلتر الوقود / البنزين', '.....R....R....R', 'تغيير كل 60,000 كم (خليجي وظروف شاقة)'],
                ['شمعات الإشعال / البواجي', '.....R.....R....', '3.3L توربو و2.5T كل 60,000 كم، 2.5L بدون توربو كل 120,000 كم'],
                ['سيور المحرك ونظام التهجين 48V (Drive & BSG)', '..I..I..I..I..I.'],
                ['نظام التبريد ومستوى سائل التبريد', 'IIIIIIIIIIIIIIII'],
                ['أنابيب وخراطيم الوقود', '.I.I.I.I.I.I.I.I'],
                ['خراطيم وأنابيب نظام الانبعاثات', '...I...I...I...I'],
                ['نظام العادم والعوازل الحرارية', '.......I.......I', 'فحص كل 80,000 كم'],
                ['البطارية 12V ونظام M Hybrid Boost 48V', 'IIIIIIIIIIIIIIII'],
                ['زيت الدفرنس الأمامي والخلفي', '.I.R.I.R.I.R.I.R'],
                ['زيت علبة التحويل AWD', '.I.R.I.R.I.R.I.R'],
                ['أنابيب وخراطيم وتوصيلات الفرامل', '.I.I.I.I.I.I.I.I'],
                ['سائل الفرامل', 'IIIRIIIRIIIRIIIR'],
                ['معزز الفرامل والخراطيم', '.I.I.I.I.I.I.I.I'],
                ['هوبات وأقمشة الفرامل الأمامية والخلفية', 'IIIIIIIIIIIIIIII'],
                ['أذرعة وتوصيلات نظام التوجيه', '.I.I.I.I.I.I.I.I'],
                ['التعليق الأمامي والخلفي وجوزات المقصات', '.I.I.I.I.I.I.I.I'],
                ['جلد العكوس وعمود الدوران', '.I.I.I.I.I.I.I.I'],
                ['تربيط مسامير وصواميل الشاصي والهيكل', '.T.T.T.T.T.T.T.T'],
                ['حالة الهيكل الخارجي والصدأ', 'IIIIIIIIIIIIIIII'],
                ['فلتر تنقية هواء المكيف', '.R.R.R.R.R.R.R.R'],
                ['ضغط الإطارات ومستوى التآكل', 'IIIIIIIIIIIIIIII'],
                ['تدوير أماكن الإطارات وتهيئة TPMS', 'RRRRRRRRRRRRRRRR', 'تدوير كل 10,000 كم'],
                ['عدة إصلاح الإطارات الطارئة / الاحتياطي', 'IIIIIIIIIIIIIIII'],
                ['فحص الأنوار والمساحات وقفل الكبوت وأحزمة الأمان', 'IIIIIIIIIIIIIIII'],
                ['الاختبار الذاتي بجهاز التشخيص واختبار الطريق (M-MDS)', 'IIIIIIIIIIIIIIII'],
                ['منظف الرواسب / منظف البخاخات', 'FFFFFFFFFFFFFFFF']
            ]
        },
        'CX-90': {
            source: 'جدول الصيانة الدورية المقترح من مازدا (مازدا CX-90)',
            notes: [
                'سائل تبريد المحرك FL22: استبدال أول مرة عند 200,000 كم أو 10 سنوات، بعد ذلك كل 100,000 كم أو 5 سنوات',
                'في المناطق المغبرة أو الرملية ينظف أو يغير فلتر الهواء قبل الفترات الموصى بها'
            ],
            items: [
                ['زيت المحرك والفلتر', 'RRRRRRRRRRRRRRRR'],
                ['فلتر هواء المحرك', '.C.R.C.R.C.R.C.R'],
                ['فلتر الوقود / البنزين', '.....R.....R....', 'تغيير كل 60,000 كم'],
                ['شمعات الإشعال / البواجي', '.....R.....R....', 'تغيير كل 60,000 كم'],
                ['سيور المحرك', 'IIIIIIIIIIIIIIII'],
                ['مستوى سائل التبريد', 'IIIIIIIIIIIIIIII'],
                ['أنابيب وخراطيم الوقود', 'IIIIIIIIIIIIIIII'],
                ['معزز الفرامل بالتفريغ والخرطوم', 'IIIIIIIIIIIIIIII'],
                ['خراطيم وأنابيب نظام الانبعاثات', '.I.I.I.I.I.I.I.I'],
                ['نظام العادم والعوازل الحرارية', '.......I.......I', 'فحص كل 80,000 كم'],
                ['البطارية', 'IIIIIIIIIIIIIIII'],
                ['أنابيب وخراطيم وتوصيلات الفرامل', 'IIIIIIIIIIIIIIII'],
                ['سائل الفرامل', 'IIIRIIIRIIIRIIIR'],
                ['هوبات وأقمشة الفرامل', 'IIIIIIIIIIIIIIII'],
                ['أذرعة وتوصيلات نظام التوجيه', 'IIIIIIIIIIIIIIII'],
                ['التعليق الأمامي والخلفي وجوزات المقصات وخلوص رمان العجلات', 'IIIIIIIIIIIIIIII'],
                ['جلد عمود الدوران', '.I.I.I.I.I.I.I.I'],
                ['تربيط مسامير وصواميل الشاصي والهيكل', 'TTTTTTTTTTTTTTTT'],
                ['حالة الهيكل الخارجي والصدأ والتآكل', 'IIIIIIIIIIIIIIII'],
                ['فلتر تنقية هواء المكيف', '.R.R.R.R.R.R.R.R'],
                ['ضغط الإطارات ومستوى التآكل', 'IIIIIIIIIIIIIIII'],
                ['تدوير أماكن الإطارات', 'RRRRRRRRRRRRRRRR', 'تدوير كل 10,000 كم'],
                ['عدة إصلاح الإطارات الطارئة', 'IIIIIIIIIIIIIIII'],
                ['قفل الكبوت', 'IIIIIIIIIIIIIIII'],
                ['الأنوار والمساحات وبخاخ الماء', 'IIIIIIIIIIIIIIII'],
                ['منظف الرواسب / منظف البخاخات', 'FFFFFFFFFFFFFFFF']
            ]
        }
    };

    const ACTION_WORD = { R: 'غيار', C: 'تنظيف', T: 'تربيط', F: 'ملء وتعبئة', I: 'كشف على' };

    function scheduleItemsForKm(profile, km) {
        const sched = profile && SCHEDULES[profile.id];
        if (!sched || !km || km % 10000 !== 0 || km > 160000) return [];
        const idx = km / 10000 - 1;
        return sched.items
            .filter(it => it[1][idx] && it[1][idx] !== '.')
            .map(it => ({
                name: it[0],
                action: it[1][idx],
                note: it[2] || '',
                service_description: /^(عكس|تدوير|منظف|تلبيس|تربيط)/.test(it[0]) ? it[0] : ACTION_WORD[it[1][idx]] + ' ' + it[0],
                category: it[1][idx] === 'I' ? 'كشف' : 'مكانيكا'
            }));
    }

    /**
     * Normalize Arabic/English car type input and detect the matching Mazda profile.
     * @param {string} carTypeStr
     * @returns {object|null}
     */
    function detectMazdaProfile(carTypeStr) {
        if (!carTypeStr || typeof carTypeStr !== 'string') return null;
        const raw = carTypeStr.trim().toLowerCase()
            .replace(/[أإآ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/[\u064B-\u065F]/g, '')
            .replace(/\s+/g, ' ');

        if (!raw) return null;

        const hasTurbo = /(turbo|توربو|تيربو|2\.5t|3\.3t|v6)/.test(raw);
        const hasNonTurbo25Hybrid = /(2\.5.*هجين|2\.5.*hybrid|بدون توربو|بدون تيربو)/.test(raw);

        // Order matters: check CX-60 / CX-90 / CX-30 before CX-6 / CX-9 / CX-3
        if (/cx[\s-]*60|سي\s*اكس\s*60/.test(raw)) {
            if (hasNonTurbo25Hybrid) {
                return Object.assign({}, MAZDA_PROFILES['CX-60'], {
                    engine: '2.5L PHEV هجين 48V (بدون توربو)',
                    oilInfo: '5.4 - 5.6 لتر مع الفلتر (5.0 - 5.2 بدون) — 0W-20 أو بديل 5W-30',
                    isTurbo: false,
                    sparkPlugInterval: 120000
                });
            }
            return MAZDA_PROFILES['CX-60'];
        }
        if (/cx[\s-]*90|سي\s*اكس\s*90/.test(raw)) {
            return MAZDA_PROFILES['CX-90'];
        }
        if (/cx[\s-]*30|سي\s*اكس\s*30/.test(raw)) {
            return MAZDA_PROFILES['CX-30'];
        }
        if (/cx[\s-]*9|سي\s*اكس\s*9/.test(raw)) {
            return MAZDA_PROFILES['CX-9'];
        }
        if (/cx[\s-]*5|سي\s*اكس\s*5/.test(raw)) {
            return hasTurbo ? MAZDA_PROFILES['CX-5-TURBO'] : MAZDA_PROFILES['CX-5'];
        }
        if (/cx[\s-]*3|سي\s*اكس\s*3/.test(raw)) {
            return MAZDA_PROFILES['CX-3'];
        }
        if (/(^|[\s-])(m[\s-]*6|mazda[\s-]*6|مازدا[\s-]*6|gj|gl|6)($|[\s-])/.test(raw)) {
            return hasTurbo ? MAZDA_PROFILES['M-6-TURBO'] : MAZDA_PROFILES['M-6'];
        }
        if (/(^|[\s-])(m[\s-]*3|mazda[\s-]*3|مازدا[\s-]*3|3)($|[\s-])/.test(raw)) {
            return MAZDA_PROFILES['M-3'];
        }

        return null;
    }

    /**
     * Extract mileage interval in km (e.g. 60000) from a periodic bundle name like "صيانة 60,000 كم".
     * Returns null for non-periodic bundles (e.g. "نظام الصوف", "نظام الكمبروسر").
     * @param {string} bundleName
     * @returns {number|null}
     */
    function extractMaintenanceKm(bundleName) {
        if (!bundleName || typeof bundleName !== 'string') return null;
        // Convert Arabic-Indic digits to Western digits
        const normalized = bundleName.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
        const match = normalized.match(/صيانة\s*([0-9,]+)\s*(كم|كيلو|km)/i);
        if (!match) return null;
        const km = parseInt(match[1].replace(/,/g, ''), 10);
        if (isNaN(km) || km < 10000) return null;
        return km;
    }

    function isSparkPlugItem(desc) {
        return /(بواجي|شمعات\s*ال[إا]شعال|spark\s*plug)/i.test(desc || '');
    }

    function isDiffOrTransferItem(desc) {
        return /(دفرنس|علب[ةه]\s*التحويل|transfer\s*case|differential)/i.test(desc || '');
    }

    function isHybridBatteryItem(desc) {
        return /(بطاري[ةه]|m\s*hybrid|48v)/i.test(desc || '');
    }

    function isBeltItem(desc) {
        return /(سيور|bsg|drive\s*belt)/i.test(desc || '');
    }

    function isFuelFilterItem(desc) {
        return /(فلتر\s*(ال)?(بنزين|وقود)|fuel\s*filter)/i.test(desc || '');
    }

    /**
     * Adapt a periodic maintenance bundle's items to the selected car profile.
     * For non-periodic bundles or when no car profile is detected, returns the original items.
     *
     * @param {object} bundle - { id, name, icon, items: [{ service_description, category }] }
     * @param {string} carTypeStr - Value of #carType input
     * @returns {{ items: Array, profile: object|null, km: number|null, notes: string[] }}
     */
    function adjustBundleItemsForCar(bundle, carTypeStr) {
        const baseItems = (bundle && Array.isArray(bundle.items))
            ? bundle.items.map(i => ({
                service_description: i.service_description || i.service || '',
                category: i.category || 'كشف'
            })).filter(i => i.service_description)
            : [];

        const km = extractMaintenanceKm(bundle ? bundle.name : '');
        const profile = detectMazdaProfile(carTypeStr);

        if (!km || !profile) {
            return { items: baseItems, profile, km, notes: [] };
        }

        const notes = [];
        let items = baseItems.slice();

        // 1. Spark Plugs (البواجي):
        // Turbo (CX-60 3.3T, CX-90, CX-9, CX-5 Turbo, M-6 Turbo): every 60,000 km (60k, 120k)
        // Non-Turbo (M-3, M-6, CX-30, CX-3, CX-5 NA, CX-60 2.5 NA): every 120,000 km (120k only, NOT 60k)
        const needsSparkPlugs = (km % profile.sparkPlugInterval === 0);
        const hasSparkPlugs = items.some(i => isSparkPlugItem(i.service_description));

        if (needsSparkPlugs && !hasSparkPlugs) {
            items.push({
                service_description: 'غيار البواجي (شمعات الإشعال)',
                category: 'مكانيكا'
            });
            notes.push('تمت إضافة غيار البواجي حسب جدول ' + profile.label);
        } else if (!needsSparkPlugs && hasSparkPlugs) {
            items = items.filter(i => !isSparkPlugItem(i.service_description));
            notes.push('تم استبعاد غيار البواجي (تتغير كل ' + (profile.sparkPlugInterval / 1000) + ' ألف كم في ' + profile.label + ')');
        }

        // 2. Fuel Filter (فلتر البنزين): every 60,000 km (GCC)
        const needsFuelFilter = (km % profile.fuelFilterInterval === 0);
        const hasFuelFilter = items.some(i => isFuelFilterItem(i.service_description));
        if (needsFuelFilter && !hasFuelFilter) {
            items.push({
                service_description: 'غيار فلتر البنزين',
                category: 'مكانيكا'
            });
        }

        // 3. AWD Differential & Transfer Case Oil (زيت الدفرنس الأمامي والخلفي + زيت علبة التحويل AWD):
        // CX-60, CX-90, CX-9, CX-5 Turbo (AWD):
        //   Replace (R) every 40,000 km (40k, 80k, 120k, 160k)
        //   Inspect (I) at 20k, 60k, 100k, 140k
        // FWD models (M-3, M-6, CX-30, CX-3, CX-5 FWD): remove if present
        items = items.filter(i => !isDiffOrTransferItem(i.service_description));
        if (profile.isAWD && profile.diffOilInterval) {
            if (km % profile.diffOilInterval === 0) {
                items.push({
                    service_description: 'غيار زيت الدفرنس الأمامي والخلفي',
                    category: 'الزيوت'
                });
                items.push({
                    service_description: 'غيار زيت علبة التحويل (AWD)',
                    category: 'الزيوت'
                });
                notes.push('تمت إضافة غيار زيت الدفرنس وعلبة التحويل AWD (كل 40 ألف كم)');
            } else if (km % 20000 === 0) {
                items.push({
                    service_description: 'كشف على زيت الدفرنس الأمامي والخلفي',
                    category: 'كشف'
                });
                items.push({
                    service_description: 'كشف على زيت علبة التحويل (AWD)',
                    category: 'كشف'
                });
            }
        }

        // 4. 48V M Hybrid Boost & BSG Belts (CX-60 & CX-90):
        if (profile.isHybrid48V) {
            // Upgrade battery check description to include 48V M Hybrid Boost
            let updatedBattery = false;
            items = items.map(i => {
                if (!updatedBattery && isHybridBatteryItem(i.service_description)) {
                    updatedBattery = true;
                    return {
                        service_description: 'كشف على البطارية 12V ونظام M Hybrid Boost 48V',
                        category: i.category || 'كشف'
                    };
                }
                return i;
            });
            if (!updatedBattery) {
                items.push({
                    service_description: 'كشف على البطارية 12V ونظام M Hybrid Boost 48V',
                    category: 'كشف'
                });
            }

            // Drive & BSG belts inspect every 30,000 km (30, 60, 90, 120, 150)
            if (km % 30000 === 0) {
                let updatedBelt = false;
                items = items.map(i => {
                    if (!updatedBelt && isBeltItem(i.service_description)) {
                        updatedBelt = true;
                        return {
                            service_description: 'كشف على سيور المحرك ونظام التهجين 48V (Drive & BSG)',
                            category: i.category || 'كشف'
                        };
                    }
                    return i;
                });
                if (!updatedBelt) {
                    items.push({
                        service_description: 'كشف على سيور المحرك ونظام التهجين 48V (Drive & BSG)',
                        category: 'كشف'
                    });
                }
            }
        }


        // 5. بنود جدول الصيانة المرفوع (مازدا 3 / CX-60 / CX-90): تضاف بنود الغيار والتنظيف
        // والتربيط والملء الناقصة من الباقة، دون حذف أي بند حالي في الباقة.
        const schedItems = scheduleItemsForKm(profile, km).filter(si => si.action !== 'I'
            && !isSparkPlugItem(si.name) && !isFuelFilterItem(si.name) && !isDiffOrTransferItem(si.name));
        let addedFromSchedule = 0;
        schedItems.forEach(si => {
            const key = si.name.replace(/\s+/g, '');
            const exists = items.some(i => {
                const d = (i.service_description || '').replace(/\s+/g, '');
                return d.includes(key.slice(0, 12)) || key.includes(d.slice(0, 12));
            });
            if (!exists) {
                items.push({ service_description: si.service_description, category: si.category });
                addedFromSchedule++;
            }
        });
        if (addedFromSchedule) notes.push('أضيف ' + addedFromSchedule + ' بند من جدول صيانة ' + profile.label + ' عند ' + km.toLocaleString('en-US') + ' كم');
        if (profile.oilInfo) notes.push('زيت المحرك: ' + profile.oilInfo);

        return { items, profile, km, notes };
    }

    global.MAZDA_MAINTENANCE = {
        PROFILES: MAZDA_PROFILES,
        SCHEDULES,
        scheduleItemsForKm,
        detectMazdaProfile,
        extractMaintenanceKm,
        adjustBundleItemsForCar
    };
})(typeof window !== 'undefined' ? window : globalThis);
