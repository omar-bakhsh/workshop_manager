const express = require('express');
const router = express.Router();
const axios = require('axios');
const multer = require('multer');
const { dbRun, dbAll, dbGet } = require('../db');

// رافع صور في الذاكرة لتحليلها مباشرة دون إبطاء القرص (يدعم حتى 20MB)
const uploadMemory = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024 }
});

// ==========================================
// 🔢 أدوات توحيد النصوص والأرقام واللوحات السعودية
// ==========================================

function toEnglishDigits(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
}

function normalizeArabicForMatch(str) {
    if (!str) return '';
    return toEnglishDigits(String(str))
        .trim()
        .toLowerCase()
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // إزالة التشكيل والتطويل
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/دريكسون|درسكون/g, 'دركسون')
        .replace(/جيربوكس|جيربكس|قير/g, 'جربكس')
        .replace(/مكينه|ماكينه|مكينة|ماكينة/g, 'محرك')
        .replace(/فحمات/g, 'اقمشه')
        .replace(/\s+/g, ' ');
}

// جدول حروف اللوحات السعودية الرسمي (المرور السعودي)
const SAUDI_EN_TO_AR_PLATE = {
    'A': 'أ',
    'B': 'ب',
    'J': 'ح',
    'D': 'د',
    'R': 'ر',
    'S': 'س',
    'X': 'ص',
    'T': 'ط',
    'E': 'ع',
    'G': 'ق',
    'K': 'ك',
    'L': 'ل',
    'Z': 'م',
    'N': 'ن',
    'H': 'ه',
    'U': 'و',
    'V': 'ي'
};

const VALID_SAUDI_AR_PLATE_LETTERS = new Set([
    'أ', 'ا', 'ب', 'ح', 'د', 'ر', 'س', 'ص', 'ط', 'ع', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي', 'ى'
]);

function normalizeSingleArabicPlateLetter(ch) {
    if (!ch) return '';
    const c = String(ch).trim()[0];
    if (!c) return '';
    if (c === 'ا' || c === 'إ' || c === 'آ') return 'أ';
    if (c === 'ى') return 'ي';
    if (/[A-Za-z]/.test(c)) {
        const up = c.toUpperCase();
        return SAUDI_EN_TO_AR_PLATE[up] || up;
    }
    return c;
}

/**
 * تحليل وتوحيد رقم اللوحة السعودية إلى 3 أحرف عربية بالترتيب الصحيح + حتى 4 أرقام إنجليزية
 * مع الأخذ بالاعتبار أن الأحرف الإنجليزية في اللوحة السعودية تُكتب معكوسة الاتجاه مقارنة بالعربية
 * مثال: "3556 V J J" -> العربية من اليمين لليسار: ['ح', 'ح', 'ي'] والأرقام ['3','5','5','6']
 * مثال: "7241 E N D" -> العربية من اليمين لليسار: ['د', 'ن', 'ع'] والأرقام ['7','2','4','1']
 */
function parseSaudiPlate(vehicleObj = {}) {
    let letters = [];
    let numbers = [];

    const rawArLetters = vehicleObj.plate_letters_ar || vehicleObj.plate_letters || '';
    const rawEnLetters = vehicleObj.plate_letters_en || '';
    const rawNumbers = toEnglishDigits(vehicleObj.plate_numbers || '');
    const rawFull = toEnglishDigits(vehicleObj.plate_number || '');

    // 1. استخراج الأحرف العربية المباشرة إن وجدت
    const extractArChars = (input) => {
        if (Array.isArray(input)) {
            return input.map(x => String(x || '').replace(/ـ/g, '').trim()).filter(Boolean);
        }
        const s = String(input || '').replace(/ـ/g, '');
        const matches = s.match(/[\u0621-\u064A]/g) || [];
        return matches.filter(ch => VALID_SAUDI_AR_PLATE_LETTERS.has(ch));
    };

    // 2. استخراج الأحرف الإنجليزية لتحويلها أو التحقق منها
    const extractEnChars = (input) => {
        if (Array.isArray(input)) {
            return input.map(x => String(x || '').trim().toUpperCase()).filter(c => /^[A-Z]$/.test(c));
        }
        const matches = String(input || '').toUpperCase().match(/[A-Z]/g) || [];
        return matches.filter(c => SAUDI_EN_TO_AR_PLATE[c]);
    };

    let arChars = extractArChars(rawArLetters);
    let enChars = extractEnChars(rawEnLetters);

    if (arChars.length === 0 && rawFull) {
        arChars = extractArChars(rawFull);
    }
    if (enChars.length === 0 && rawFull && arChars.length === 0) {
        enChars = extractEnChars(rawFull);
    }

    // إذا توفرت الأحرف الإنجليزية للوحة السعودية (مثل E N D أو V J J)
    // في اللوحة السعودية: الحرف الأيمن بالعربية يقابل الحرف الأيمن بالإنجليزية (أي عكس ترتيب القراءة الإنجليزية LTR)
    if (enChars.length === 3) {
        const mappedFromEnRTL = [...enChars].reverse().map(c => SAUDI_EN_TO_AR_PLATE[c]);
        if (arChars.length === 3) {
            const normAr = arChars.map(normalizeSingleArabicPlateLetter);
            // إذا كانت نفس الحروف لكن معكوسة بسبب طباعة أبشر الرقمية، نعتمد الترتيب القياسي للوحة المركبة
            const sameSet = [...normAr].sort().join('') === [...mappedFromEnRTL].sort().join('');
            letters = sameSet ? mappedFromEnRTL : normAr;
        } else {
            letters = mappedFromEnRTL;
        }
    } else if (arChars.length > 0) {
        letters = arChars.slice(0, 3).map(normalizeSingleArabicPlateLetter);
    } else if (enChars.length > 0) {
        letters = [...enChars].reverse().slice(0, 3).map(c => SAUDI_EN_TO_AR_PLATE[c] || c);
    }

    // استخراج الأرقام
    let numStr = String(rawNumbers).replace(/\D/g, '');
    if (!numStr && rawFull) {
        numStr = String(rawFull).replace(/\D/g, '');
    }
    if (numStr) {
        numbers = numStr.slice(0, 4).split('');
    }

    const plateFormatted = (letters.length || numbers.length)
        ? `${letters.join('')} ${numbers.join('')}`.trim()
        : '';

    return {
        letters,
        numbers,
        plate_number: plateFormatted
    };
}

/**
 * فك رموز شاصي مازدا (VIN) وتوحيد نوع السيارة وموديلها لصيغة المركز المعتمدة
 */
function normalizeVehicleDetails(rawVehicle = {}) {
    let vin = toEnglishDigits(rawVehicle.vin || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
    // تصحيح أخطاء OCR الشائعة في أرقام الهيكل (حرف O بدلاً من صفر 0، وحرف I بدلاً من 1)
    if (vin.length === 17) {
        vin = vin.replace(/O/g, '0').replace(/I/g, '1').replace(/Q/g, '0');
    }

    let carType = String(rawVehicle.car_type || '').trim();
    let carModel = toEnglishDigits(rawVehicle.car_model || '').replace(/\D/g, '').slice(0, 4);
    let carColor = String(rawVehicle.car_color || '').trim();
    let customerName = String(rawVehicle.customer_name || '').trim();
    let customerPhone = toEnglishDigits(rawVehicle.customer_phone || '').replace(/[^\d+]/g, '');
    let odometer = toEnglishDigits(rawVehicle.odometer || '').replace(/\D/g, '');

    // توحيد رقم الجوال السعودي
    if (customerPhone.startsWith('9665') && customerPhone.length === 12) {
        customerPhone = '0' + customerPhone.slice(3);
    } else if (customerPhone.startsWith('+9665') && customerPhone.length === 13) {
        customerPhone = '0' + customerPhone.slice(4);
    }

    // توحيد طرازات مازدا المعتمدة في النظام (M-6, M-3, CX-5, CX-9, CX-30, CX-3, CX-60, CX-90)
    const tNorm = normalizeArabicForMatch(carType);
    if (/cx[\s-]*90|سي\s*اكس\s*90/.test(tNorm)) carType = 'CX-90';
    else if (/cx[\s-]*60|سي\s*اكس\s*60/.test(tNorm)) carType = 'CX-60';
    else if (/cx[\s-]*30|سي\s*اكس\s*30/.test(tNorm)) carType = 'CX-30';
    else if (/cx[\s-]*9|سي\s*اكس\s*9/.test(tNorm)) carType = 'CX-9';
    else if (/cx[\s-]*5|سي\s*اكس\s*5/.test(tNorm)) carType = 'CX-5';
    else if (/cx[\s-]*3\b|سي\s*اكس\s*3\b/.test(tNorm)) carType = 'CX-3';
    else if (/(مازدا|mazda|^m)[\s-]*6\b|^6\s*سيدان|اتنزا|اتينزا|atenza/.test(tNorm)) carType = 'M-6';
    else if (/(مازدا|mazda|^m)[\s-]*3\b|^3\s*سيدان|^3\s*هاتشباك|مازدا\s*3/.test(tNorm)) carType = 'M-3';
    else if (/(مازدا|mazda|^m)[\s-]*2\b|^2\s*سيدان/.test(tNorm)) carType = 'M-2';

    // استنتاج أو تأكيد نوع سيارة مازدا وسنة الصنع من رقم الشاصي (JM7...)
    if (vin.startsWith('JM7') || vin.startsWith('JM1') || vin.startsWith('JMZ')) {
        const prefix5 = vin.slice(0, 5);
        const vinCarMap = {
            'JM7GJ': 'M-6',
            'JM7GL': 'M-6',
            'JM7GH': 'M-6',
            'JM7BP': 'M-3',
            'JM7BN': 'M-3',
            'JM7BM': 'M-3',
            'JM7BL': 'M-3',
            'JM7KF': 'CX-5',
            'JM7KE': 'CX-5',
            'JM7TC': 'CX-9',
            'JM7TB': 'CX-9',
            'JM7DM': 'CX-30',
            'JM7DK': 'CX-3',
            'JM7KH': 'CX-60',
            'JM7KK': 'CX-90'
        };
        if (vinCarMap[prefix5] && (!carType || tNorm === 'مازدا' || tNorm === 'mazda')) {
            carType = vinCarMap[prefix5];
        } else if (vinCarMap[prefix5] && /^(M-\d|CX-\d+)$/i.test(carType) === false && tNorm.includes('مازدا')) {
            carType = vinCarMap[prefix5];
        }

        // الخانة العاشرة في الشاصي تحدد سنة الصنع قياسياً إذا كانت غير واضحة
        if (!carModel && vin.length === 17) {
            const yearCode = vin[9];
            const vinYearMap = {
                'A': '2010', 'B': '2011', 'C': '2012', 'D': '2013', 'E': '2014',
                'F': '2015', 'G': '2016', 'H': '2017', 'J': '2018', 'K': '2019',
                'L': '2020', 'M': '2021', 'N': '2022', 'P': '2023', 'R': '2024',
                'S': '2025', 'T': '2026', 'V': '2027'
            };
            if (vinYearMap[yearCode]) carModel = vinYearMap[yearCode];
        }
    }

    const plate = parseSaudiPlate(rawVehicle);

    return {
        customer_name: customerName,
        customer_phone: customerPhone,
        car_type: carType,
        car_model: carModel,
        car_color: carColor,
        vin: vin,
        odometer: odometer,
        plate_letters: plate.letters,
        plate_numbers: plate.numbers,
        plate_number: plate.plate_number
    };
}

// ==========================================
// 🔎 البحث في سجل العملاء والفحوصات السابقة لإكمال الجوال/العداد تلقائياً
// ==========================================
async function enrichVehicleFromExistingRecords(vehicle) {
    if (!vehicle) return vehicle;
    try {
        // إذا كان رقم الجوال فارغاً (لأن الاستمارة لا تحتوي على رقم جوال)، نبحث بالشاصي أو اللوحة أو الاسم
        if (!vehicle.customer_phone) {
            if (vehicle.vin && vehicle.vin.length >= 10) {
                const prevByVin = await dbGet(
                    `SELECT customer_phone, customer_name, odometer FROM inspections WHERE vin = ? AND customer_phone IS NOT NULL AND customer_phone != '' ORDER BY id DESC LIMIT 1`,
                    [vehicle.vin]
                );
                if (prevByVin && prevByVin.customer_phone) {
                    vehicle.customer_phone = prevByVin.customer_phone;
                    vehicle.matched_from_history = 'vin';
                }
            }
            if (!vehicle.customer_phone && vehicle.plate_number) {
                const prevByPlate = await dbGet(
                    `SELECT customer_phone, customer_name FROM inspections WHERE plate_number = ? AND customer_phone IS NOT NULL AND customer_phone != '' ORDER BY id DESC LIMIT 1`,
                    [vehicle.plate_number]
                );
                if (prevByPlate && prevByPlate.customer_phone) {
                    vehicle.customer_phone = prevByPlate.customer_phone;
                    vehicle.matched_from_history = 'plate';
                }
            }
            if (!vehicle.customer_phone && vehicle.customer_name && vehicle.customer_name.length >= 6) {
                const clientRow = await dbGet(
                    `SELECT phone FROM clients WHERE name = ? AND phone IS NOT NULL AND phone != '' LIMIT 1`,
                    [vehicle.customer_name]
                );
                if (clientRow && clientRow.phone) {
                    vehicle.customer_phone = clientRow.phone;
                    vehicle.matched_from_history = 'client_name';
                }
            }
        }
    } catch (e) {
        // تجاهل أخطاء البحث التكميلي بهدوء
    }
    return vehicle;
}

// ==========================================
// ⚙️ جلب وحفظ إعدادات ومفاتيح الذكاء الاصطناعي الثلاثة (Gemini / Groq / OpenRouter)
// ==========================================
const modelDiscoveryCache = new Map(); // key: `${provider}:${apiKey.slice(-6)}` -> { ts, textModels, visionModels }

async function getAiSettings() {
    const rows = await dbAll(`SELECT * FROM settings`);
    const map = {};
    (rows || []).forEach(r => { map[r.key] = r.value; });

    let keyGemini = (map.ai_key_gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    let keyGroq = (map.ai_key_groq || process.env.GROQ_API_KEY || '').trim();
    let keyOpenRouter = (map.ai_key_openrouter || process.env.OPENROUTER_API_KEY || '').trim();
    const keyDeepseek = (map.ai_key_deepseek || process.env.DEEPSEEK_API_KEY || '').trim();

    // توافق رجعي مع المفتاح الموحد السابق ai_api_key إن وجد
    const legacyKey = (map.ai_api_key || '').trim();
    if (legacyKey) {
        if (legacyKey.startsWith('AIza') && !keyGemini) keyGemini = legacyKey;
        else if (legacyKey.startsWith('gsk_') && !keyGroq) keyGroq = legacyKey;
        else if (legacyKey.startsWith('sk-or-') && !keyOpenRouter) keyOpenRouter = legacyKey;
        else if (!keyGemini && !keyGroq && !keyOpenRouter) {
            const legacyProv = (map.ai_provider || 'gemini').trim().toLowerCase();
            if (legacyProv === 'groq') keyGroq = legacyKey;
            else if (legacyProv === 'openrouter') keyOpenRouter = legacyKey;
            else keyGemini = legacyKey;
        }
    }

    const keys = {
        gemini: keyGemini,
        groq: keyGroq,
        openrouter: keyOpenRouter,
        deepseek: keyDeepseek
    };

    let provider = (map.ai_provider || process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
    if (!['gemini', 'groq', 'openrouter', 'deepseek'].includes(provider)) provider = 'gemini';

    // إذا كان المزود المختار لا يملك مفتاحاً، اختر أول مزود يملك مفتاحاً مفعلاً
    if (!keys[provider]) {
        if (keys.gemini) provider = 'gemini';
        else if (keys.openrouter) provider = 'openrouter';
        else if (keys.groq) provider = 'groq';
        else if (keys.deepseek) provider = 'deepseek';
    }

    const apiKey = keys[provider] || '';
    const hasAnyKey = Boolean(keys.gemini || keys.groq || keys.openrouter || keys.deepseek);
    const model = (map.ai_model || process.env.AI_MODEL || '').trim();
    const autoAddServices = map.ai_auto_add_services !== 'false';

    return { provider, apiKey, keys, hasAnyKey, model, autoAddServices };
}

function maskApiKey(key) {
    if (!key) return '';
    const k = String(key).trim();
    if (k.length <= 8) return '****';
    return k.slice(0, 6) + '••••••••' + k.slice(-4);
}

// ==========================================
// 🔎 اكتشاف الموديلات المتاحة فعلياً لكل مفتاح (لتجنب خطأ model does not exist)
// ==========================================
async function discoverProviderModels(provider, apiKey) {
    const cacheKey = `${provider}:${String(apiKey).slice(-8)}`;
    const cached = modelDiscoveryCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < 15 * 60 * 1000) {
        return cached;
    }

    let textModels = [];
    let visionModels = [];

    if (provider === 'groq') {
        try {
            const resp = await axios.get('https://api.groq.com/openai/v1/models', {
                headers: { 'Authorization': `Bearer ${apiKey}` },
                timeout: 12000
            });
            const rawList = Array.isArray(resp.data?.data) ? resp.data.data : [];
            const activeIds = rawList
                .filter(m => m && m.id && m.active !== false)
                .map(m => String(m.id))
                .filter(id => !/whisper|tts|guard|playai|orpheus|embed| safeguard/i.test(id));

            // ترتيب موديلات الرؤية للصور في Groq إن كانت مفعلة في الحساب
            const groqVisionPref = [
                'meta-llama/llama-4-scout-17b-16e-instruct',
                'meta-llama/llama-4-maverick-17b-128e-instruct',
                'llama-3.2-90b-vision-preview',
                'llama-3.2-11b-vision-preview'
            ];
            const detectedVision = activeIds.filter(id => /vision|scout|maverick|pixtral|vl|llava|multimodal/i.test(id));
            visionModels = [...new Set([
                ...groqVisionPref.filter(id => activeIds.includes(id)),
                ...detectedVision
            ])];

            // ترتيب موديلات المحادثة والنصوص في Groq من الموديلات المتاحة فعلياً للحساب
            const groqTextPref = [
                'llama-3.3-70b-versatile',
                'llama-3.1-8b-instant',
                'qwen/qwen3-32b',
                'qwen-qwq-32b',
                'deepseek-r1-distill-llama-70b',
                'gemma2-9b-it',
                'llama3-70b-8192',
                'llama3-8b-8192'
            ];
            textModels = [...new Set([
                ...groqTextPref.filter(id => activeIds.includes(id)),
                ...activeIds
            ])];
        } catch (err) {
            if (err.response?.status === 401) {
                throw new Error('مفتاح Groq API غير صالح (401 Unauthorized).');
            }
            textModels = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'llama3-70b-8192', 'llama3-8b-8192'];
            visionModels = [];
        }
    } else if (provider === 'deepseek') {
        // DeepSeek نصي فقط (لا يدعم قراءة الصور)
        textModels = ['deepseek-chat', 'deepseek-reasoner'];
        visionModels = [];
    } else if (provider === 'openrouter') {
        const defaultOrVision = [
            'google/gemini-2.0-flash-exp:free',
            'google/gemma-3-27b-it:free',
            'google/gemma-3-12b-it:free',
            'qwen/qwen2.5-vl-72b-instruct:free',
            'qwen/qwen2.5-vl-32b-instruct:free',
            'mistralai/mistral-small-3.1-24b-instruct:free',
            'meta-llama/llama-3.2-11b-vision-instruct:free'
        ];
        try {
            const resp = await axios.get('https://openrouter.ai/api/v1/models', { timeout: 12000 });
            const rawList = Array.isArray(resp.data?.data) ? resp.data.data : [];
            const freeModels = rawList.filter(m => m && m.id && (String(m.id).endsWith(':free') || (Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0)));
            const freeVisionIds = freeModels
                .filter(m => String(m.architecture?.modality || '').includes('image') || (Array.isArray(m.architecture?.input_modalities) && m.architecture.input_modalities.includes('image')))
                .map(m => m.id);
            const freeTextIds = freeModels.map(m => m.id);

            const allIdsSet = new Set(rawList.map(m => m.id));
            visionModels = [...new Set([
                ...defaultOrVision.filter(id => allIdsSet.has(id)),
                ...freeVisionIds,
                ...defaultOrVision
            ])].slice(0, 10);

            textModels = [...new Set([
                ...visionModels,
                ...freeTextIds.slice(0, 8)
            ])].slice(0, 10);
        } catch (_) {
            visionModels = defaultOrVision;
            textModels = defaultOrVision;
        }
    } else {
        // Gemini
        const defaultGemini = [
            'gemini-2.5-flash',
            'gemini-2.5-flash-lite',
            'gemini-2.0-flash',
            'gemini-2.0-flash-lite',
            'gemini-flash-latest'
        ];
        try {
            const resp = await axios.get(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, { timeout: 12000 });
            const rawModels = Array.isArray(resp.data?.models) ? resp.data.models : [];
            const supported = rawModels
                .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
                .map(m => String(m.name || '').replace(/^models\//, ''))
                .filter(id => /gemini/i.test(id) && !/tts|embedding|imagen|veo|aqa/i.test(id));

            const ordered = [
                ...defaultGemini.filter(id => supported.includes(id)),
                ...supported.filter(id => /flash/i.test(id)),
                ...supported
            ];
            visionModels = [...new Set(ordered.length > 0 ? ordered : defaultGemini)].slice(0, 8);
            textModels = visionModels;
        } catch (err) {
            const errMsg = err.response?.data?.error?.message || '';
            if ((err.response?.status === 400 || err.response?.status === 403) && /api key not valid|invalid api key/i.test(errMsg)) {
                throw new Error('مفتاح Google Gemini API غير صالح.');
            }
            visionModels = defaultGemini;
            textModels = defaultGemini;
        }
    }

    const entry = { ts: Date.now(), textModels, visionModels };
    modelDiscoveryCache.set(cacheKey, entry);
    return entry;
}

// ==========================================
// 🧠 استدعاء مزودي الذكاء الاصطناعي المجانيين (Gemini / Groq / OpenRouter)
// ==========================================
function extractJsonFromText(rawText) {
    if (!rawText) throw new Error('استجابة فارغة من نموذج الذكاء الاصطناعي');
    const cleaned = String(rawText)
        .replace(/<think>[\s\S]*?<\/think>/gi, '') // إزالة وسوم التفكير لبعض موديلات Qwen/DeepSeek
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

    try {
        return JSON.parse(cleaned);
    } catch (_) {
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace > firstBrace) {
            return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        }
        throw new Error('تعذر قراءة بيانات JSON من استجابة الذكاء الاصطناعي');
    }
}

async function callGeminiApi({ apiKey, model, systemPrompt, userPrompt, imageBase64, imageMimeType }) {
    const discovered = await discoverProviderModels('gemini', apiKey);
    const candidateModels = model
        ? [...new Set([model, ...discovered.visionModels])]
        : discovered.visionModels;

    const parts = [];
    if (imageBase64) {
        parts.push({
            inline_data: {
                mime_type: imageMimeType || 'image/jpeg',
                data: imageBase64
            }
        });
    }
    parts.push({ text: `${systemPrompt}\n\n---\n${userPrompt}` });

    let lastError = null;
    for (const mdl of candidateModels) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const resp = await axios.post(
                url,
                {
                    contents: [{ role: 'user', parts }],
                    generationConfig: {
                        temperature: 0.1,
                        responseMimeType: 'application/json'
                    }
                },
                { timeout: 45000 }
            );

            const rawParts = resp.data?.candidates?.[0]?.content?.parts || [];
            const nonThoughtParts = rawParts.filter(p => !p.thought);
            const text = (nonThoughtParts.length > 0 ? nonThoughtParts : rawParts).map(p => p.text || '').join('') || '';
            if (!text) throw new Error(`لم يُرجع النموذج ${mdl} نصاً`);
            return { parsed: extractJsonFromText(text), usedModel: mdl, provider: 'gemini' };
        } catch (err) {
            lastError = err;
            const status = err.response?.status;
            const errMsg = err.response?.data?.error?.message || err.message || '';
            if ((status === 400 || status === 403) && /api key not valid|invalid api key|permission_denied/i.test(errMsg)) {
                throw new Error('مفتاح Google Gemini API غير صالح. يرجى التأكد من المفتاح.');
            }
            continue;
        }
    }

    const finalMsg = lastError?.response?.data?.error?.message || lastError?.message || 'فشل الاتصال بخدمة Google Gemini';
    throw new Error(finalMsg);
}

async function callOpenAiCompatibleApi({ provider, apiKey, model, systemPrompt, userPrompt, imageBase64, imageMimeType }) {
    const isGroq = provider === 'groq';
    const isDeepseek = provider === 'deepseek';
    const endpoint = isGroq
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : (isDeepseek
            ? 'https://api.deepseek.com/chat/completions'
            : 'https://openrouter.ai/api/v1/chat/completions');
    const providerLabel = isGroq ? 'Groq' : (isDeepseek ? 'DeepSeek' : 'OpenRouter');

    const discovered = await discoverProviderModels(provider, apiKey);
    const poolModels = imageBase64 ? discovered.visionModels : discovered.textModels;

    if (imageBase64 && (!poolModels || poolModels.length === 0)) {
        throw new Error(`${providerLabel} لا يدعم قراءة الصور في هذا الحساب (نصي فقط)؛ سيتم التحويل تلقائياً لمزود بديل.`);
    }

    const candidateModels = model
        ? [...new Set([model, ...poolModels])]
        : poolModels;

    const userContent = imageBase64
        ? [
            {
                type: 'image_url',
                image_url: {
                    url: `data:${imageMimeType || 'image/jpeg'};base64,${imageBase64}`
                }
            },
            {
                type: 'text',
                text: `${systemPrompt}\n\n---\n${userPrompt}`
            }
        ]
        : `${systemPrompt}\n\n---\n${userPrompt}`;

    let lastError = null;
    for (const mdl of candidateModels) {
        try {
            const headers = {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            };
            if (!isGroq && !isDeepseek) {
                headers['HTTP-Referer'] = 'http://localhost:8080';
                headers['X-Title'] = 'Atenza Workshop Management';
            }

            const resp = await axios.post(
                endpoint,
                {
                    model: mdl,
                    temperature: 0.1,
                    messages: [
                        { role: 'user', content: userContent }
                    ]
                },
                { headers, timeout: 45000 }
            );

            const text = resp.data?.choices?.[0]?.message?.content || '';
            return { parsed: extractJsonFromText(text), usedModel: mdl, provider };
        } catch (err) {
            lastError = err;
            const status = err.response?.status;
            if (status === 401) {
                throw new Error(`مفتاح ${providerLabel} API غير صالح.`);
            }
            continue;
        }
    }

    const finalMsg = lastError?.response?.data?.error?.message || lastError?.message || `فشل الاتصال بخدمة ${provider}`;
    throw new Error(finalMsg);
}

async function runSingleProviderCall({ provider, apiKey, model, systemPrompt, userPrompt, imageBase64, imageMimeType }) {
    let effectiveProvider = provider || 'gemini';
    if (apiKey.startsWith('AIza')) effectiveProvider = 'gemini';
    else if (apiKey.startsWith('gsk_')) effectiveProvider = 'groq';
    else if (apiKey.startsWith('sk-or-')) effectiveProvider = 'openrouter';
    else if (apiKey.startsWith('sk-') && effectiveProvider === 'deepseek') effectiveProvider = 'deepseek';

    if (effectiveProvider === 'gemini') {
        return await callGeminiApi({ apiKey, model, systemPrompt, userPrompt, imageBase64, imageMimeType });
    }
    return await callOpenAiCompatibleApi({ provider: effectiveProvider, apiKey, model, systemPrompt, userPrompt, imageBase64, imageMimeType });
}

async function runAiInference({ settings, systemPrompt, userPrompt, imageBase64, imageMimeType, strictSingleProvider = false }) {
    // بناء طابور المفاتيح المرتب: يبدأ بالمزود الأساسي المختار ثم يتحول تلقائياً للمفاتيح الاحتياطية المحفوظة عند أي خطأ أو ضغط!
    const attempts = [];

    if (strictSingleProvider && settings.apiKey) {
        attempts.push({ provider: settings.provider || 'gemini', apiKey: settings.apiKey, model: settings.model || '' });
    } else {
        const keysObj = settings.keys || {};
        const primary = settings.provider || 'gemini';
        // للصور نعطي أولوية التبديل لـ Gemini ثم OpenRouter ثم Groq، مع وضع اختيار المستخدم أولاً
        const fallbackOrder = imageBase64
            ? [primary, 'gemini', 'openrouter', 'groq']
            : [primary, 'gemini', 'groq', 'openrouter', 'deepseek'];
        const uniqueOrder = [...new Set(fallbackOrder)];

        for (const prov of uniqueOrder) {
            const rawVal = keysObj[prov] || (prov === primary ? settings.apiKey : '');
            if (!rawVal) continue;
            String(rawVal)
                .split(/[,;\n]+/)
                .map(k => k.trim())
                .filter(Boolean)
                .forEach(k => {
                    attempts.push({
                        provider: prov,
                        apiKey: k,
                        model: prov === primary ? (settings.model || '') : ''
                    });
                });
        }
    }

    if (attempts.length === 0) {
        const err = new Error('لم يتم إعداد أي مفتاح ذكاء اصطناعي بعد.');
        err.code = 'MISSING_API_KEY';
        throw err;
    }

    const errors = [];
    for (const att of attempts) {
        try {
            return await runSingleProviderCall({
                provider: att.provider,
                apiKey: att.apiKey,
                model: att.model,
                systemPrompt,
                userPrompt,
                imageBase64,
                imageMimeType
            });
        } catch (err) {
            errors.push(`[${att.provider.toUpperCase()}] ${err.message}`);
        }
    }
    throw new Error(errors.join(' | '));
}

// ==========================================
// 🛠️ مطابقة البنود مع النظام وتنسيق وإضافة الصيغ الجديدة تلقائياً
// ==========================================
async function loadCatalogContext() {
    const services = await dbAll(`SELECT id, category, service_name, price FROM services ORDER BY category, id`);
    const bundles = await dbAll(`SELECT id, name FROM inspection_bundles ORDER BY id ASC`);
    const bundleItems = await dbAll(`SELECT bundle_id, category, service_description FROM inspection_bundle_items ORDER BY id ASC`);

    const categoriesSet = new Set();
    services.forEach(s => { if (s.category) categoriesSet.add(s.category.trim()); });
    if (categoriesSet.size === 0) {
        ['نظام التعليق الامامي', 'نظام التعليق الخلفي', 'نظام الفرامل', 'نظام التصفية', 'نظام تبريد المحرك', 'نظام صوف', 'الزيوت', 'كهرباء وتكييف', 'مخرطة', 'كشف', 'أخرى / قطع غيار'].forEach(c => categoriesSet.add(c));
    }

    const bundlesWithItems = bundles.map(b => ({
        id: b.id,
        name: b.name,
        items: bundleItems.filter(i => i.bundle_id === b.id).map(i => ({
            category: i.category,
            service_description: i.service_description
        }))
    }));

    return {
        services,
        bundles: bundlesWithItems,
        categories: Array.from(categoriesSet)
    };
}

function guessCategoryForText(desc, availableCategories) {
    const n = normalizeArabicForMatch(desc);
    const pick = (preferred) => availableCategories.find(c => normalizeArabicForMatch(c).includes(normalizeArabicForMatch(preferred))) || preferred;

    if (/كشف|فحص|احتمال|ملاحظه|ملاحضه|صوت/.test(n) && !/^غيار|^فك/.test(n)) return pick('كشف');
    if (/فرامل|اقمشه|فحمات|هوبات|باكم|كليبر/.test(n)) {
        if (/خرط|مخرطه/.test(n)) return pick('مخرطة');
        return pick('نظام الفرامل');
    }
    if (/مخرطه|خرط/.test(n)) return pick('مخرطة');
    if (/زيت|صفره|فلتر زيت/.test(n) && !/صوفه/.test(n)) return pick('الزيوت');
    if (/صوفه|(?:^|\s)صوف(?=\s|$)|بطيخه/.test(n)) return pick('نظام صوف');
    if (/رديتر|طرمبه ماء|بلف الحراره|بلف حراره|ماء رديتر|تبريد|حراره/.test(n)) return pick('نظام تبريد المحرك');
    if (/تصفيه|بواجي|بخاخات|ثلاجه المحرك|فلتر البنزين|فلتر بنزين|صفايه|حساس|بوابه/.test(n)) return pick('نظام التصفية');
    if (/مكيف|فريون|كمبروسر|دينمو|بطاريه|كهرباء|تحديث|برمجه|طبلون/.test(n)) return pick('كهرباء وتكييف');
    if (/خلفي|خلفيه/.test(n) && /مقص|مساعد|كمر|توازن|فحمات|رمان|فلنجه/.test(n)) return pick('نظام التعليق الخلفي');
    if (/مساعد|مقص|دركسون|توازن|عكس|عكوس|كرسي|كراسي|رمان|فلنجه|فلنجات|كمر|اذرعه|جوزه|تربيط/.test(n)) return pick('نظام التعليق الامامي');
    if (/سير|سيور|شداد|سليكون|محاليل/.test(n)) return pick('أخرى / قطع غيار');

    return availableCategories[0] || 'أخرى / قطع غيار';
}

function formatNewServiceInWorkshopStyle(rawDesc, category) {
    let s = String(rawDesc || '').trim()
        .replace(/^[\d\-•*.)(]+\s*/, '') // إزالة الترقيم اليدوي من بداية السطر
        .replace(/\s+/g, ' ')
        .trim();
    if (!s) return '';

    // دالة استبدال كلمات عربية كاملة بأمان (لأن \b في جافاسكربت لا يدعم الحروف العربية)
    const replaceArWord = (text, pattern, replacement) => {
        const rx = new RegExp(`(^|[\\s+،,/()-])(${pattern})(?=$|[\\s+،,/()-])`, 'g');
        return text.replace(rx, `$1${replacement}`);
    };

    // توحيد الإملاء الشائع في الورشة ليكون بنفس صيغة البنود المسجلة
    s = replaceArWord(s, 'دريكسون|درسكون', 'الدركسون');
    s = replaceArWord(s, 'مكينه|مكينة|ماكينة', 'المحرك');
    s = replaceArWord(s, 'جيربوكس|جيربكس|قير', 'الجربكس');
    s = replaceArWord(s, 'جلده', 'جلدة');
    s = replaceArWord(s, 'علبه', 'علبة');
    s = replaceArWord(s, 'صوفه', 'صوفة');
    s = replaceArWord(s, 'قاعده', 'قاعدة');
    s = replaceArWord(s, 'تصفيه', 'تصفية');
    s = replaceArWord(s, 'كامله', 'كاملة');
    s = replaceArWord(s, 'امامي', 'أمامي');
    s = replaceArWord(s, 'اماميه', 'أمامية');
    s = replaceArWord(s, 'خلفيه', 'خلفية');
    s = replaceArWord(s, 'اعاده', 'إعادة');

    const n = normalizeArabicForMatch(s);
    const actionPrefixes = /^(غيار|فك|تنظيف|تصفية|تصفيه|تعبئة|تعبئه|تحديث|برمجة|برمجه|خرط|مخرطة|مخرطه|تربيط|تشحيم|تزويد|ارجاع|إرجاع|اضافة|إضافة|اصلاح|إصلاح|كشف|إعادة كشف|اعادة كشف|ملاحظة|ملاحضة)(?=\s|$)/;

    if (!actionPrefixes.test(s)) {
        if (/^احتمال(?=\s|$)/.test(n)) {
            s = 'ملاحظة ' + s;
        } else if (/صوت|فحص/.test(n) && normalizeArabicForMatch(category).includes('كشف')) {
            s = 'كشف على ' + s;
        } else {
            // الصيغة القياسية في نظام المركز لقطع وبنود الإصلاح هي "غيار ..."
            s = 'غيار ' + s;
        }
    } else if (/^تغيير\s+/.test(s)) {
        // النظام يستخدم دائماً "غيار" بدلاً من "تغيير"
        s = s.replace(/^تغيير\s+/, 'غيار ');
    }

    return s.trim();
}

/**
 * مطابقة البنود المستخرجة مع جدول services و inspection_bundles
 * وإذا لم تكن لها صيغة مسجلة في النظام يقوم بصياغتها بنفس أسلوب النظام وإضافتها لجدول services
 */
async function reconcileAndCatalogItems(extractedItems, catalog, autoAddNewServices = true) {
    if (!Array.isArray(extractedItems) || extractedItems.length === 0) return [];

    // بناء فهرس مطابقة سريعة للخدمات المسجلة
    const exactServiceMap = new Map();
    catalog.services.forEach(svc => {
        const key = normalizeArabicForMatch(svc.service_name);
        if (key && !exactServiceMap.has(key)) {
            exactServiceMap.set(key, svc);
        }
    });

    // فهرس لبنود الباقات المسجلة (للاستفادة من صياغتها المعتمدة أيضاً)
    const bundleItemMap = new Map();
    catalog.bundles.forEach(b => {
        (b.items || []).forEach(it => {
            const key = normalizeArabicForMatch(it.service_description);
            if (key && !bundleItemMap.has(key)) {
                bundleItemMap.set(key, it);
            }
        });
    });

    const finalItems = [];
    const seenInDocument = new Set();

    for (const rawItem of extractedItems) {
        let rawDesc = String(rawItem.service_description || rawItem.service_name || rawItem.raw_text || '').trim();
        if (!rawDesc) continue;

        let qty = parseInt(toEnglishDigits(rawItem.quantity), 10);
        if (!isFinite(qty) || qty < 1 || qty > 50) qty = 1;

        const normKey = normalizeArabicForMatch(rawDesc);
        let matchedSvc = exactServiceMap.get(normKey) || null;

        // بحث تقاربي ذكي إذا لم يتطابق النص حرفياً 100% ولكن الكلمات الجوهرية متطابقة تماماً
        if (!matchedSvc) {
            for (const svc of catalog.services) {
                const sKey = normalizeArabicForMatch(svc.service_name);
                if (!sKey || sKey === 'الميكانيكا') continue;
                if (sKey === normKey) {
                    matchedSvc = svc;
                    break;
                }
            }
        }

        if (matchedSvc) {
            const dedupeKey = `${matchedSvc.category}::${normalizeArabicForMatch(matchedSvc.service_name)}`;
            if (seenInDocument.has(dedupeKey)) continue;
            seenInDocument.add(dedupeKey);

            finalItems.push({
                service_id: matchedSvc.id,
                category: matchedSvc.category,
                service_description: matchedSvc.service_name.trim(),
                quantity: qty,
                price: parseFloat(matchedSvc.price) || 0,
                raw_text: rawItem.raw_text || rawDesc,
                match_status: 'existing',
                added_to_catalog: false
            });
            continue;
        }

        // فحص ما إذا كان مطابقاً لبند في الباقات السريعة المسجلة
        const matchedBundleItem = bundleItemMap.get(normKey);
        let category = (rawItem.category || '').trim();
        if (!category || !catalog.categories.includes(category)) {
            category = matchedBundleItem?.category && catalog.categories.includes(matchedBundleItem.category)
                ? matchedBundleItem.category
                : guessCategoryForText(rawDesc, catalog.categories);
        }

        const formattedName = matchedBundleItem
            ? matchedBundleItem.service_description.trim()
            : formatNewServiceInWorkshopStyle(rawDesc, category);

        if (!formattedName) continue;

        // إعادة الفحص بعد توحيد الصياغة (مثلاً بعد تحويل "تغيير بواجي" إلى "غيار بواجي" قد يطابق بنداً مسجلاً!)
        const postFormatKey = normalizeArabicForMatch(formattedName);
        if (exactServiceMap.has(postFormatKey)) {
            const svc = exactServiceMap.get(postFormatKey);
            const dedupeKey = `${svc.category}::${postFormatKey}`;
            if (seenInDocument.has(dedupeKey)) continue;
            seenInDocument.add(dedupeKey);

            finalItems.push({
                service_id: svc.id,
                category: svc.category,
                service_description: svc.service_name.trim(),
                quantity: qty,
                price: parseFloat(svc.price) || 0,
                raw_text: rawItem.raw_text || rawDesc,
                match_status: 'existing',
                added_to_catalog: false
            });
            continue;
        }

        const dedupeKey = `${category}::${postFormatKey}`;
        if (seenInDocument.has(dedupeKey)) continue;
        seenInDocument.add(dedupeKey);

        const suggestedPrice = parseFloat(toEnglishDigits(rawItem.price)) || 0;
        let newServiceId = null;
        let addedToCatalog = false;

        // إضافة الصيغة الجديدة تلقائياً في جدول services إذا لم تكن موجودة
        const shouldCatalog = autoAddNewServices && rawItem.should_catalog !== false;
        if (shouldCatalog) {
            try {
                const insertRes = await dbRun(
                    `INSERT INTO services (category, service_name, price) VALUES (?, ?, ?)`,
                    [category, formattedName, suggestedPrice]
                );
                newServiceId = insertRes?.lastID || insertRes?.insertId || null;
                addedToCatalog = true;
                const newObj = { id: newServiceId, category, service_name: formattedName, price: suggestedPrice };
                exactServiceMap.set(postFormatKey, newObj);
                catalog.services.push(newObj);
            } catch (dbErr) {
                // في حال كانت موجودة مسبقاً بنفس الفئة والاسم
                const existingRow = await dbGet(
                    `SELECT id, category, service_name, price FROM services WHERE category = ? AND service_name = ? LIMIT 1`,
                    [category, formattedName]
                );
                if (existingRow) {
                    newServiceId = existingRow.id;
                }
            }
        }

        finalItems.push({
            service_id: newServiceId,
            category,
            service_description: formattedName,
            quantity: qty,
            price: suggestedPrice,
            raw_text: rawItem.raw_text || rawDesc,
            match_status: 'new',
            added_to_catalog: addedToCatalog
        });
    }

    return finalItems;
}

// ==========================================
// 🧩 محلل نصوص ذكي محلي (يعمل فوراً للنصوص الملصوقة حتى بدون مفتاح AI!)
// ==========================================
function localSmartParseText(rawText, catalog) {
    const text = toEnglishDigits(String(rawText || '')).trim();
    const vehicle = {};

    // استخراج جوال سعودي إن وجد في النص
    const phoneMatch = text.match(/(?:\+?9665\d{8}|05\d{8})\b/);
    if (phoneMatch) vehicle.customer_phone = phoneMatch[0];

    // استخراج رقم شاصي VIN (17 خانة)
    const vinMatch = text.toUpperCase().match(/\b[A-HJ-NPR-Z0-9]{17}\b/);
    if (vinMatch && /[A-Z]/.test(vinMatch[0]) && /\d/.test(vinMatch[0])) {
        vehicle.vin = vinMatch[0];
    }

    // تقسيم السطور إلى بنود
    const lines = text
        .split(/\r?\n|،|;/)
        .map(l => l.trim())
        .filter(l => l.length >= 2);

    const items = [];

    // قاموس اختصارات الورشة الشائعة عند العمل بدون مفتاح AI
    for (const line of lines) {
        // تجاهل السطر إذا كان مجرد رقم جوال أو شاصي فقط
        if (/^(?:\+?9665\d{8}|05\d{8}|[A-HJ-NPR-Z0-9]{17})$/i.test(line)) continue;

        const cleanLine = line.replace(/^[\d\-•*.)(]+\s*/, '').trim();
        if (!cleanLine) continue;
        const nLine = normalizeArabicForMatch(cleanLine);

        // حالات خاصة شائعة جداً في الكشوفات اليدوية
        if (/^اقمشه\s*كامل|^فحمات\s*كامل/.test(nLine)) {
            items.push({ service_description: 'غيار أقمشة أمامية + مسح هوبات (مخرطة)', raw_text: cleanLine });
            items.push({ service_description: 'غيار أقمشة خلفية + مسح هوبات (مخرطة)', raw_text: cleanLine });
            continue;
        }
        if (/^تصفيه\s*كامل/.test(nLine)) {
            items.push({ service_description: 'تصفية كاملة', raw_text: cleanLine });
            continue;
        }
        if (/^زيت\s*كامل/.test(nLine)) {
            items.push({ service_description: 'غيار زيت المحرك + فلتر + صرة + وردة', raw_text: cleanLine });
            continue;
        }
        if (/كراسي\s*محرك/.test(nLine) && /قاعده/.test(nLine)) {
            items.push({ service_description: 'غيار طقم كراسي المحرك + كرسي جربكس يسار', raw_text: cleanLine });
            items.push({ service_description: 'غيار قاعدة كرسي محرك السفلي', raw_text: cleanLine });
            continue;
        }

        // البحث عن أفضل تطابق في خدمات النظام المسجلة
        let bestMatch = null;
        let bestScore = 0;
        const cleanToken = (w) => w.replace(/^ال/, '').replace(/^جلد$/, 'جلود');
        const lineTokens = nLine
            .replace(/[+()]/g, ' ')
            .split(/\s+/)
            .map(cleanToken)
            .filter(w => w.length >= 2 && !['غيار', 'فك', 'مع', 'على', 'من', 'في', 'كامل'].includes(w));

        for (const svc of catalog.services) {
            const sNorm = normalizeArabicForMatch(svc.service_name);
            if (!sNorm || sNorm === 'الميكانيكا') continue;
            if (sNorm === nLine) {
                bestMatch = svc;
                bestScore = 100;
                break;
            }
            if (lineTokens.length > 0) {
                const svcTokens = sNorm.replace(/[+()]/g, ' ').split(/\s+/).map(cleanToken).filter(w => w.length >= 2 && !['غيار', 'فك', 'مع', 'على', 'من', 'في'].includes(w));
                let hits = 0;
                for (const tok of lineTokens) {
                    if (svcTokens.some(st => st === tok || (tok.length >= 4 && (st.includes(tok) || tok.includes(st))))) {
                        hits++;
                    }
                }
                const score = (hits / Math.max(lineTokens.length, svcTokens.length * 0.7)) + (hits * 0.05);
                if (hits >= 2 && score > bestScore && (hits / lineTokens.length) >= 0.65) {
                    bestScore = score;
                    bestMatch = svc;
                } else if (lineTokens.length === 1 && hits === 1 && sNorm === `غيار ${lineTokens[0]}`) {
                    bestScore = 0.9;
                    bestMatch = svc;
                }
            }
        }

        if (bestMatch) {
            items.push({
                category: bestMatch.category,
                service_description: bestMatch.service_name,
                price: bestMatch.price,
                raw_text: cleanLine
            });
        } else {
            items.push({
                service_description: cleanLine,
                raw_text: cleanLine
            });
        }
    }

    return { vehicle, items };
}

// ==========================================
// 📝 بناء البرومبت المتخصص لورشة أتينزا (استمارة + كشف يدوي)
// ==========================================
function buildWorkshopSystemPrompt(mode, catalog) {
    const categoriesList = catalog.categories.join(' | ');
    const servicesCatalogText = catalog.services
        .filter(s => s.service_name && s.service_name.trim() !== 'الميكانيكا')
        .map(s => `- [${s.category}] ${s.service_name.trim()} (${s.price} ريال)`)
        .join('\n');

    const bundlesSummaryText = catalog.bundles
        .slice(0, 25)
        .map(b => `- باقة "${b.name}": ${(b.items || []).slice(0, 8).map(i => i.service_description).join(' ، ')}`)
        .join('\n');

    return `أنت خبير فني ومساعد ذكاء اصطناعي متخصص في مركز صيانة سيارات في السعودية (متخصص في مازدا وجميع السيارات).
مهمتك تحليل الصور أو النصوص المرفقة بدقة عالية جداً، سواء كانت:
1) "رخصة سير / استمارة مركبة سعودية" (سواء البطاقة البلاستيكية أو استمارة أبشر/توكلنا الرقمية).
2) "ورقة كشف فني يدوي مكتوبة بخط اليد أو نص كشف صيانة" (تقرير كشف ميكانيكا/كهرباء أو مذكرة ورشة).

التزم بإرجاع كائن JSON صالح فقط بدون أي شرح خارجه، وفق الهيكل التالي تماماً:
{
  "detected_type": "istimara" | "inspection" | "both",
  "vehicle": {
    "customer_name": "اسم المالك أو العميل بالعربية كما في الاستمارة أو الورقة (أو فارغ)",
    "customer_phone": "رقم الجوال بصيغة 05xxxxxxxx إن وجد في الورقة (أو فارغ)",
    "car_type": "طراز السيارة بصيغة المركز: لسيارات مازدا استخدم حصراً M-6 أو M-3 أو CX-5 أو CX-9 أو CX-30 أو CX-3 أو CX-60 أو CX-90 (مثال: مازدا 3 سيدان -> M-3، مازدا سي اكس 5 -> CX-5). وللسيارات غير مازدا اكتب الماركة والطراز بالعربية مثل تويوتا كامري",
    "car_model": "سنة الصنع من 4 أرقام إنجليزية مثل 2024 أو 2021",
    "car_color": "اللون الأساسي بالعربية مثل ابيض، ازرق، رمادي، اسود",
    "vin": "رقم الهيكل الشاصي 17 خانة بالأحرف الإنجليزية الكبيرة والأرقام مثل JM7BPAS75R1304152",
    "plate_letters_ar": ["ح", "ح", "ي"],
    "plate_letters_en": ["V", "J", "J"],
    "plate_numbers": "3556",
    "odometer": "قراءة العداد بالأرقام الإنجليزية إن وجدت فقط"
  },
  "items": [
    {
      "category": "اسم الفئة من فئات النظام المعتمدة",
      "service_description": "اسم البند مطابقاً تماماً لصيغة النظام المسجلة، أو مصاغاً بنفس أسلوب النظام إذا كان بنداً جديداً غير مسجل",
      "quantity": 1,
      "raw_text": "النص الأصلي المقروء من الورقة لهذا البند"
    }
  ],
  "notes": "أي ملاحظات عامة إضافية إن وجدت"
}

قواعد حاسمة لقراءة الاستمارة السعودية (رخصة السير):
- اقرأ اسم المالك العربي كاملاً بدقة.
- اقرأ رقم الهيكل (VIN) المكون من 17 خانة بدقة تامة (انتبه للفرق بين 0 و O وبين 1 و I).
- في رقم اللوحة السعودية: استخرج الأحرف العربية في plate_letters_ar، والأحرف الإنجليزية كما تظهر من اليسار لليمين في plate_letters_en (إن وجدت)، والأرقام بالإنجليزية في plate_numbers.
- حول جميع الأرقام العربية المشرقية (٠١٢٣٤٥٦٧٨٩) إلى إنجليزية (0123456789).

قواعد حاسمة لتحليل الكشف اليدوي ومطابقة صيغة نظام الكشف والبنود:
1. فئات النظام المعتمدة هي فقط: (${categoriesList}).
2. قائمة البنود والخدمات المسجلة حالياً في النظام هي:
${servicesCatalogText}

3. أمثلة من باقات وصيغ النظام المعتمدة:
${bundlesSummaryText}

4. قاعدة المطابقة الإلزامية:
   - اقرأ خط اليد العربي في ورقة الكشف بتمعن شديد (حتى الخط السريع للفنيين مثل: "علبه دريكسون جلبه"، "مساعدات + كراسي جلود ربلات"، "مسامير توازن + جلد"، "سيور مكينه"، "اقمشه كامل"، "جلده عكس داخلي يسار"، "تصفيه كامل"، "زيت كامل"، "طقم كراسي مكينه كامل مع قاعده"، "غيار رمانات"، "احتمال فلنجات"، "اعاده كشف على جربكس صوت بعد شغل").
   - انتبه جيداً: الأرقام الموضوعة داخل دوائر على هامش ورقة الكشف اليدوي مثل (1) (2) (3) (5) (7) هي أرقام تسلسل أو أولوية عند الفني وليست العدد (الكمية)! اجعل quantity دائماً 1 إلا إذا كُتب صراحة "عدد 2" أو "2 لتر" ونحوه.
   - إذا كان البند المكتوب يطابق في معناه خدمة مسجلة في القائمة أعلاه، يجب أن تكتب في service_description النص الحرفي الدقيق المسجل في النظام مع نفس الفئة!
     أمثلة تطبيقية دقيقة:
     * "تصفيه كامل" -> الفئة: "نظام التصفية"، البند: "تصفية كاملة"
     * "سيور مكينه" -> الفئة: "أخرى / قطع غيار"، البند: "غيار سيور المحرك + شداد"
     * "مسامير توازن + جلد" -> الفئة: "نظام التعليق الامامي"، البند: "غيار مسامير التوازن امامية + جلود التوازن"
     * "مساعدات + كراسي..." -> الفئة: "نظام التعليق الامامي"، البند: "غيار مساعدات أمامية + كراسي مساعدات"
     * "علبه دريكسون جلبه" -> إذا كان المقصود إصلاح/جلبة علبة الدركسون طابقها مع أقرب صيغة مسجلة مثل "فك جهاز الدركسون + غيار جلبة الدركسون النجمة" أو "فك كمر امامي + اصلاح علبة الدركسون السفلية".
     * "اقمشه كامل" -> قسّمها إلى البندين المسجلين: "غيار أقمشة أمامية + مسح هوبات (مخرطة)" و "غيار أقمشة خلفية + مسح هوبات (مخرطة)" تحت فئة "نظام الفرامل".
     * "طقم كراسي مكينه كامل مع قاعده" -> قسّمها إلى البندين المسجلين: "غيار طقم كراسي المحرك + كرسي جربكس يسار" و "غيار قاعدة كرسي محرك السفلي" تحت فئة "نظام التعليق الامامي".
     * "زيت كامل" -> طابقها مع "غيار زيت المحرك + فلتر + صرة + وردة" تحت فئة "الزيوت".
   - إذا لم يكن للبند المكتوب أي صيغة مسجلة في القائمة أعلاه (مثل: "جلده عكس داخلي يسار" أو "غيار رمانات" أو "احتمال فلنجات" أو "اعاده كشف على جربكس صوت بعد شغل"):
     قم بصياغته تلقائياً بنفس أسلوب ومصطلحات النظام الرسمية:
     * أعمال التبديل تبدأ بكلمة "غيار ..." وليس "تغيير" وتُكتب بلغة فنية واضحة (مثال: "غيار جلدة عكس داخلي يسار" تحت "نظام التعليق الامامي"، "غيار رمانات" تحت "نظام التعليق الامامي").
     * الاحتمالات والملاحظات تبدأ بـ "ملاحظة احتمال ..." تحت فئة "كشف" (مثال: "ملاحظة احتمال غيار فلنجات").
     * إعادة الفحص أو الأصوات تبدأ بـ "إعادة كشف على ..." أو "كشف على ..." تحت فئة "كشف" (مثال: "إعادة كشف على الجربكس (صوت بعد الشغل)").
   - إذا وجد رقم جوال مكتوب بخط اليد في الورقة (مثل 0565618372) أو نوع السيارة أو اللوحة في أعلى ورقة الكشف، ضعه في حقل vehicle أيضاً.
${mode === 'istimara' ? '\nتركيز المستخدم الحالي: استخراج بيانات الاستمارة (رخصة السير) كاملة في حقل vehicle.' : ''}
${mode === 'inspection' ? '\nتركيز المستخدم الحالي: تحليل بنود الكشف الفني في حقل items (واستخراج أي بيانات عميل/جوال/سيارة إن وجدت في الورقة).' : ''}`;
}

// ==========================================
// 🌐 المسارات البرمجية (API Routes)
// ==========================================

// 1. فحص حالة ربط الذكاء الاصطناعي المجاني
router.get('/status', async (req, res) => {
    try {
        const settings = await getAiSettings();
        const activeProviders = ['gemini', 'groq', 'openrouter', 'deepseek'].filter(p => Boolean(settings.keys[p]));
        res.json({
            configured: settings.hasAnyKey,
            provider: settings.provider || 'gemini',
            active_providers: activeProviders,
            active_count: activeProviders.length,
            keys_status: {
                gemini: Boolean(settings.keys.gemini),
                groq: Boolean(settings.keys.groq),
                openrouter: Boolean(settings.keys.openrouter),
                deepseek: Boolean(settings.keys.deepseek)
            },
            model: settings.model || '',
            masked_key: maskApiKey(settings.apiKey),
            auto_add_services: settings.autoAddServices
        });
    } catch (error) {
        res.status(500).json({ configured: false, message: error.message });
    }
});

// 1-ب. جلب المفاتيح الثلاثة لإدارتها (تعديل / حفظ / حذف) في صفحة المفاتيح الموحدة
router.get('/keys', async (req, res) => {
    try {
        const settings = await getAiSettings();
        res.json({
            success: true,
            primary_provider: settings.provider || 'gemini',
            auto_add_services: settings.autoAddServices,
            keys: {
                gemini: {
                    configured: Boolean(settings.keys.gemini),
                    value: settings.keys.gemini || '',
                    masked: maskApiKey(settings.keys.gemini)
                },
                groq: {
                    configured: Boolean(settings.keys.groq),
                    value: settings.keys.groq || '',
                    masked: maskApiKey(settings.keys.groq)
                },
                openrouter: {
                    configured: Boolean(settings.keys.openrouter),
                    value: settings.keys.openrouter || '',
                    masked: maskApiKey(settings.keys.openrouter)
                },
                deepseek: {
                    configured: Boolean(settings.keys.deepseek),
                    value: settings.keys.deepseek || '',
                    masked: maskApiKey(settings.keys.deepseek)
                }
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// 1-ج. حفظ أو تعديل المفاتيح الثلاثة فوراً في قاعدة البيانات
router.post('/keys', async (req, res) => {
    try {
        const { gemini, groq, openrouter, deepseek, primary_provider, auto_add_services } = req.body || {};
        const keyFieldMap = {
            gemini: 'ai_key_gemini',
            groq: 'ai_key_groq',
            openrouter: 'ai_key_openrouter',
            deepseek: 'ai_key_deepseek'
        };

        const incoming = { gemini, groq, openrouter, deepseek };
        for (const [prov, dbKey] of Object.entries(keyFieldMap)) {
            if (incoming[prov] !== undefined && incoming[prov] !== '__KEEP__') {
                const cleanVal = String(incoming[prov] || '').trim();
                await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', [dbKey, cleanVal]);
            }
        }

        if (primary_provider && ['gemini', 'groq', 'openrouter', 'deepseek'].includes(String(primary_provider).toLowerCase())) {
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_provider', String(primary_provider).toLowerCase()]);
        }
        if (auto_add_services !== undefined) {
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_auto_add_services', auto_add_services ? 'true' : 'false']);
        }

        // مسح المفتاح القديم الموحد إن تم الحفظ بالنظام الجديد لمنع التداخل عند الحذف
        const updated = await getAiSettings();
        await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_api_key', updated.apiKey || '']);

        modelDiscoveryCache.clear();

        res.json({
            success: true,
            message: 'تم حفظ وتحديث المفاتيح بنجاح!',
            primary_provider: updated.provider,
            auto_add_services: updated.autoAddServices,
            keys: {
                gemini: { configured: Boolean(updated.keys.gemini), value: updated.keys.gemini, masked: maskApiKey(updated.keys.gemini) },
                groq: { configured: Boolean(updated.keys.groq), value: updated.keys.groq, masked: maskApiKey(updated.keys.groq) },
                openrouter: { configured: Boolean(updated.keys.openrouter), value: updated.keys.openrouter, masked: maskApiKey(updated.keys.openrouter) },
                deepseek: { configured: Boolean(updated.keys.deepseek), value: updated.keys.deepseek, masked: maskApiKey(updated.keys.deepseek) }
            }
        });
    } catch (error) {
        console.error('Save AI Keys Error:', error);
        res.status(500).json({ success: false, message: 'فشل حفظ المفاتيح: ' + error.message });
    }
});

// 1-د. حذف مفتاح مزود محدد (أو حذف الكل)
router.delete('/keys/:provider', async (req, res) => {
    try {
        const prov = String(req.params.provider || '').trim().toLowerCase();
        const keyFieldMap = {
            gemini: 'ai_key_gemini',
            groq: 'ai_key_groq',
            openrouter: 'ai_key_openrouter',
            deepseek: 'ai_key_deepseek'
        };

        if (prov === 'all') {
            for (const dbKey of Object.values(keyFieldMap)) {
                await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', [dbKey, '']);
            }
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_api_key', '']);
        } else if (keyFieldMap[prov]) {
            const current = await getAiSettings();
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', [keyFieldMap[prov], '']);
            // إذا كان المفتاح القديم ai_api_key يطابق نفس المزود نمسحه أيضاً حتى لا يعود تلقائياً
            const legacyMatches =
                (prov === 'gemini' && current.keys.gemini) ||
                (prov === 'groq' && current.keys.groq) ||
                (prov === 'openrouter' && current.keys.openrouter) ||
                (prov === 'deepseek' && current.keys.deepseek);
            if (legacyMatches) {
                const after = { ...current.keys, [prov]: '' };
                const fallbackKey = after.gemini || after.openrouter || after.groq || after.deepseek || '';
                await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_api_key', fallbackKey]);
            }
        } else {
            return res.status(400).json({ success: false, message: 'مزود غير معروف' });
        }

        modelDiscoveryCache.clear();
        const updated = await getAiSettings();

        res.json({
            success: true,
            message: prov === 'all' ? 'تم حذف جميع المفاتيح بنجاح' : `تم حذف مفتاح ${prov.toUpperCase()} بنجاح`,
            primary_provider: updated.provider,
            keys: {
                gemini: { configured: Boolean(updated.keys.gemini), value: updated.keys.gemini, masked: maskApiKey(updated.keys.gemini) },
                groq: { configured: Boolean(updated.keys.groq), value: updated.keys.groq, masked: maskApiKey(updated.keys.groq) },
                openrouter: { configured: Boolean(updated.keys.openrouter), value: updated.keys.openrouter, masked: maskApiKey(updated.keys.openrouter) },
                deepseek: { configured: Boolean(updated.keys.deepseek), value: updated.keys.deepseek, masked: maskApiKey(updated.keys.deepseek) }
            }
        });
    } catch (error) {
        console.error('Delete AI Key Error:', error);
        res.status(500).json({ success: false, message: 'فشل حذف المفتاح: ' + error.message });
    }
});

// 1-هـ. اختبار اتصال مفتاح واحد أو جميع المفاتيح المحفوظة
router.post('/keys/test', async (req, res) => {
    try {
        const { provider, api_key } = req.body || {};
        const current = await getAiSettings();
        const results = {};

        const targets = provider
            ? [String(provider).toLowerCase()]
            : ['gemini', 'groq', 'openrouter', 'deepseek'].filter(p => Boolean(current.keys[p]));

        if (targets.length === 0) {
            return res.status(400).json({ success: false, message: 'لا توجد مفاتيح محفوظة للاختبار' });
        }

        for (const prov of targets) {
            const keyToTest = (provider && api_key !== undefined) ? String(api_key).trim() : (current.keys[prov] || '');
            if (!keyToTest) {
                results[prov] = { ok: false, message: 'لا يوجد مفتاح مدخل لهذا المزود' };
                continue;
            }
            try {
                const testRes = await runAiInference({
                    settings: { provider: prov, apiKey: keyToTest, model: '' },
                    systemPrompt: 'أرجع JSON فقط بهذا الشكل: {"ok": true}',
                    userPrompt: 'اختبار اتصال سريع',
                    strictSingleProvider: true
                });
                results[prov] = {
                    ok: true,
                    used_model: testRes.usedModel,
                    message: `متصل بنجاح (${testRes.usedModel})`
                };
            } catch (err) {
                results[prov] = {
                    ok: false,
                    message: err.message || 'فشل الاتصال'
                };
            }
        }

        const anyOk = Object.values(results).some(r => r.ok);
        res.json({ success: anyOk, results });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// 2. حفظ واختبار إعدادات الذكاء الاصطناعي المجاني مباشرة (للتوافق مع النوافذ السريعة)
router.post('/config', async (req, res) => {
    try {
        const { provider, api_key, model, auto_add_services, test_only } = req.body || {};
        const current = await getAiSettings();

        let targetProvider = (provider || current.provider || 'gemini').trim().toLowerCase();
        const targetKey = (api_key !== undefined && api_key !== '__KEEP__')
            ? String(api_key).trim()
            : (current.keys[targetProvider] || current.apiKey);
        const targetModel = model !== undefined ? String(model).trim() : current.model;

        if (!targetKey) {
            return res.status(400).json({ success: false, message: 'يرجى إدخال مفتاح API المجاني أولاً' });
        }

        if (targetKey.startsWith('AIza')) targetProvider = 'gemini';
        else if (targetKey.startsWith('gsk_')) targetProvider = 'groq';
        else if (targetKey.startsWith('sk-or-')) targetProvider = 'openrouter';

        const dbKeyMap = { gemini: 'ai_key_gemini', groq: 'ai_key_groq', openrouter: 'ai_key_openrouter', deepseek: 'ai_key_deepseek' };

        // نحفظ المفتاح أولاً حتى لا يضيع على المستخدم أبداً، ثم نختبره!
        if (!test_only) {
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_provider', targetProvider]);
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', [dbKeyMap[targetProvider] || 'ai_key_gemini', targetKey]);
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_api_key', targetKey]);
            await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_model', targetModel]);
            if (auto_add_services !== undefined) {
                await dbRun('INSERT OR REPLACE INTO settings (`key`, `value`) VALUES (?, ?)', ['ai_auto_add_services', auto_add_services ? 'true' : 'false']);
            }
            modelDiscoveryCache.clear();
        }

        const testResult = await runAiInference({
            settings: { provider: targetProvider, apiKey: targetKey, model: targetModel },
            systemPrompt: 'أرجع JSON فقط بهذا الشكل: {"ok": true}',
            userPrompt: 'اختبار اتصال سريع',
            strictSingleProvider: true
        });

        res.json({
            success: true,
            message: `تم حفظ المفتاح والاتصال بنجاح عبر (${testResult.provider.toUpperCase()} - ${testResult.usedModel})!`,
            provider: testResult.provider,
            used_model: testResult.usedModel,
            masked_key: maskApiKey(targetKey)
        });
    } catch (error) {
        console.error('AI Config Test Error:', error.message);
        res.status(400).json({
            success: false,
            saved: true,
            message: 'تم حفظ المفتاح، لكن تنبيه أثناء الاختبار: ' + (error.message || 'فشل الاختبار')
        });
    }
});

// 3. المسار الرئيسي لتحليل صورة الاستمارة أو صورة/نص الكشف اليدوي
router.post('/analyze', uploadMemory.single('image'), async (req, res) => {
    try {
        const mode = (req.body?.mode || 'auto').trim(); // 'istimara' | 'inspection' | 'auto'
        const pastedText = (req.body?.text || '').trim();
        const autoAddParam = req.body?.auto_add_services;

        let imageBase64 = '';
        let imageMimeType = 'image/jpeg';

        if (req.file && req.file.buffer) {
            imageBase64 = req.file.buffer.toString('base64');
            imageMimeType = req.file.mimetype || 'image/jpeg';
        } else if (req.body?.image_base64) {
            const rawB64 = String(req.body.image_base64).trim();
            const dataUrlMatch = rawB64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
            if (dataUrlMatch) {
                imageMimeType = dataUrlMatch[1];
                imageBase64 = dataUrlMatch[2];
            } else {
                imageBase64 = rawB64;
                if (req.body.mime_type) imageMimeType = req.body.mime_type;
            }
        }

        if (!imageBase64 && !pastedText) {
            return res.status(400).json({
                success: false,
                message: 'يرجى إرفاق/لصق صورة أو كتابة نص الكشف للتحليل.'
            });
        }

        const settings = await getAiSettings();
        const autoAddServices = autoAddParam !== undefined
            ? (String(autoAddParam) !== 'false' && autoAddParam !== false)
            : settings.autoAddServices;

        const catalog = await loadCatalogContext();

        // في حال عدم وجود مفتاح AI بعد:
        // - إذا كان الإدخال نصاً ملصوقاً: نستخدم المحلل المحلي الذكي فوراً!
        // - إذا كان الإدخال صورة: نطلب من المستخدم إدخال المفتاح المجاني من النافذة السريعة
        if (!settings.hasAnyKey) {
            if (pastedText && !imageBase64) {
                const localParsed = localSmartParseText(pastedText, catalog);
                const normalizedVehicle = await enrichVehicleFromExistingRecords(normalizeVehicleDetails(localParsed.vehicle));
                const reconciledItems = await reconcileAndCatalogItems(localParsed.items, catalog, autoAddServices);

                return res.json({
                    success: true,
                    used_fallback_local: true,
                    provider: 'local_smart_matcher',
                    detected_type: 'inspection',
                    vehicle: normalizedVehicle,
                    items: reconciledItems,
                    stats: {
                        total_items: reconciledItems.length,
                        matched_existing: reconciledItems.filter(i => i.match_status === 'existing').length,
                        newly_added_to_catalog: reconciledItems.filter(i => i.added_to_catalog).length
                    },
                    message: 'تم تحليل النص ومطابقة البنود محلياً بنجاح (يمكنك تفعيل مفتاح Gemini المجاني لقراءة الصور وخط اليد بالذكاء الاصطناعي).'
                });
            }

            return res.status(402).json({
                success: false,
                needs_api_key: true,
                message: 'لقراءة صور الاستمارة والكشف اليدوي بخط اليد، يرجى إدخال مفتاح Google Gemini المجاني (يستغرق 30 ثانية ومجاني بالكامل).'
            });
        }

        const systemPrompt = buildWorkshopSystemPrompt(mode, catalog);
        let userPrompt = '';
        if (imageBase64 && pastedText) {
            userPrompt = `حلل الصورة المرفقة بالإضافة إلى هذا النص المرفق:\n${pastedText}`;
        } else if (imageBase64) {
            userPrompt = mode === 'istimara'
                ? 'استخرج جميع بيانات رخصة السير (الاستمارة) من هذه الصورة بدقة كاملة.'
                : (mode === 'inspection'
                    ? 'اقرأ وحلل جميع بنود الكشف المكتوبة بخط اليد (أو المطبوعة) في هذه الصورة وحولها لصيغة بنود النظام المعتمدة بدقة، واستخرج أي رقم جوال أو بيانات سيارة إن وجدت.'
                    : 'حدد هل هذه الصورة رخصة سير (استمارة) أم ورقة كشف فني يدوي (أم كلاهما) واستخرج كافة البيانات والبنود بصيغة النظام المعتمدة.');
        } else {
            userPrompt = `حلل نص الكشف/البيانات التالي وحوله إلى بنود بصيغة النظام المعتمدة واستخرج أي بيانات عميل أو سيارة إن وجدت:\n${pastedText}`;
        }

        const aiResponse = await runAiInference({
            settings,
            systemPrompt,
            userPrompt,
            imageBase64,
            imageMimeType
        });

        const parsed = aiResponse.parsed || {};
        const normalizedVehicle = await enrichVehicleFromExistingRecords(
            normalizeVehicleDetails(parsed.vehicle || {})
        );

        const reconciledItems = await reconcileAndCatalogItems(
            Array.isArray(parsed.items) ? parsed.items : [],
            catalog,
            autoAddServices
        );

        const hasVehicleData = Boolean(
            normalizedVehicle.customer_name ||
            normalizedVehicle.vin ||
            normalizedVehicle.plate_number ||
            normalizedVehicle.car_type ||
            normalizedVehicle.car_model
        );

        let detectedType = parsed.detected_type || mode;
        if (hasVehicleData && reconciledItems.length > 0) detectedType = 'both';
        else if (reconciledItems.length > 0 && !hasVehicleData) detectedType = 'inspection';
        else if (hasVehicleData && reconciledItems.length === 0) detectedType = 'istimara';

        res.json({
            success: true,
            provider: aiResponse.provider,
            used_model: aiResponse.usedModel,
            detected_type: detectedType,
            vehicle: normalizedVehicle,
            items: reconciledItems,
            notes: parsed.notes || '',
            stats: {
                total_items: reconciledItems.length,
                matched_existing: reconciledItems.filter(i => i.match_status === 'existing').length,
                newly_added_to_catalog: reconciledItems.filter(i => i.added_to_catalog).length
            }
        });
    } catch (error) {
        console.error('AI Analyze Error:', error);
        if (error.code === 'MISSING_API_KEY') {
            return res.status(402).json({
                success: false,
                needs_api_key: true,
                message: error.message
            });
        }
        res.status(500).json({
            success: false,
            message: 'تعذر تحليل البيانات بالذكاء الاصطناعي: ' + (error.message || 'خطأ غير متوقع')
        });
    }
});

router._helpers = {
    normalizeVehicleDetails,
    parseSaudiPlate,
    reconcileAndCatalogItems,
    loadCatalogContext
};

module.exports = router;
