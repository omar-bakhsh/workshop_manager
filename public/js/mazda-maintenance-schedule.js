/**
 * Mazda GCC Periodic Maintenance Schedule Engine
 * Dynamically adapts periodic maintenance shortcut bundles (10k - 160k km)
 * based on the selected vehicle model, engine type (Turbo vs NA), AWD, and 48V Hybrid system.
 */
(function (global) {
    'use strict';

    const MAZDA_PROFILES = {
        'CX-60': {
            id: 'CX-60',
            label: 'مازدا CX-60',
            engine: '3.3L V6 توربو / 2.5L هجين 48V',
            oilInfo: '6.5 لتر (3.3T) / 4.5 لتر (2.5H) — SAE 0W-20',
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
            oilInfo: '6.0 لتر تقريباً — SAE 0W-20',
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
            oilInfo: '5.1 لتر — 5W-30',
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
            oilInfo: '5.1 لتر — 5W-30',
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
            oilInfo: '4.2 لتر (2.0L) / 4.5 لتر (2.5L) — 0W-20',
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
            oilInfo: '4.2 لتر (2.0L) / 4.5 لتر (2.5L)',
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
            oilInfo: '4.2 لتر',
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
            oilInfo: '4.8 لتر — 5W-30',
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
            oilInfo: '4.2 لتر (2.0L) / 4.5 لتر (2.5L)',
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
            oilInfo: '3.9 لتر (1.6L) / 4.2 لتر (2.0L) / 4.5 لتر (2.5L)',
            isTurbo: false,
            isAWD: false,
            isHybrid48V: false,
            sparkPlugInterval: 120000,
            diffOilInterval: null,
            fuelFilterInterval: 60000
        }
    };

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
                    engine: '2.5L V4 هجين 48V (بدون توربو)',
                    oilInfo: '4.5 لتر — SAE 0W-20',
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

        return { items, profile, km, notes };
    }

    global.MAZDA_MAINTENANCE = {
        PROFILES: MAZDA_PROFILES,
        detectMazdaProfile,
        extractMaintenanceKm,
        adjustBundleItemsForCar
    };
})(typeof window !== 'undefined' ? window : globalThis);
