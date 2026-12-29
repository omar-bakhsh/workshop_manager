// ==========================
// 🧩 استيراد المكتبات المطلوبة
// ==========================
const express = require('express');
function formatPlateDisplayServer(plate){const s=String(plate==null?'':plate).trim();if(!s)return '';const L=s.match(/[\u0621-\u064Aa-zA-Z]/g)||[];const D=(s.match(/[0-9\u0660-\u0669]/g)||[]).map(d=>d.charCodeAt(0)<128?d:String(d.charCodeAt(0)-0x0660));if(L.length&&D.length)return L.join(' ')+' - '+D.join('');if(L.length)return L.join(' ');if(D.length)return D.join('');return s;}
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

// Configure upload storage with extensions
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const photoStorage = multer.diskStorage({
    destination: function (req, file, cb) {
        const dir = path.join(__dirname, 'uploads', 'inspection_photos');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname) || '.jpg';
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'photo-' + uniqueSuffix + ext);
    }
});
const uploadPhoto = multer({
    storage: photoStorage,
    limits: { fileSize: 20 * 1024 * 1024 } // 20MB
});

const docStorage = multer.diskStorage({
    destination: function (req, file, cb) {
        const dir = path.join(__dirname, 'uploads', 'documents');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname) || '';
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'doc-' + uniqueSuffix + ext);
    }
});
const uploadDocument = multer({
    storage: docStorage,
    limits: { fileSize: 25 * 1024 * 1024 } // 25MB
});

const brandingStorage = multer.diskStorage({
    destination: function (req, file, cb) {
        const dir = path.join(__dirname, 'uploads', 'branding');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname) || '.png';
        const type = req.body.type || 'brand';
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E6);
        cb(null, type + '-' + uniqueSuffix + ext);
    }
});
const uploadBranding = multer({
    storage: brandingStorage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

const upload = multer({ dest: 'uploads/' });
const xlsx = require('xlsx');
const { importClients, normalizePhone } = require('./import_clients');

const bcrypt = require('bcryptjs');

const app = express();
const PORT = process.env.PORT || 8080;

// ==========================
// 🛡️ طبقة الحماية الأمنية ومنع تسريب الملفات الحساسة وقواعد البيانات
// ==========================
app.use((req, res, next) => {
    const rawPath = (req.path || '').toLowerCase();
    const blockedExts = ['.sqlite', '.sqlite3', '.db', '.env', '.bak', '.sql', '.json', '.bat', '.ps1', '.md', '.log', '.lock'];
    const blockedRootFiles = ['/server.js', '/db.js', '/tabby-checkout.js', '/tabby-refund-core.js', '/ecosystem.config.js', '/package.json', '/package-lock.json', '/procfile'];
    
    // منع الوصول المباشر لملفات الكود وقواعد البيانات
    if (blockedRootFiles.includes(rawPath) || blockedExts.some(ext => rawPath.endsWith(ext))) {
        // استثناء ملف manifest.json فقط لتطبيق الـ PWA
        if (rawPath === '/manifest.json') return next();
        return res.status(403).json({ error: 'Access Denied - تم حظر الوصول المباشر لهذا الملف لأسباب أمنية' });
    }
    // حماية ملفات الإكسل والبيانات المالية في المجلد الجذري
    if ((rawPath.endsWith('.xlsx') || rawPath.endsWith('.xls')) && !rawPath.startsWith('/uploads/')) {
        return res.status(403).json({ error: 'Access Denied - الملف محمي' });
    }
    next();
});

// ==========================
// 🧩 الإعدادات العامة
// ==========================
app.use(cors());
app.use(bodyParser.json());
const noCacheStatic = { setHeaders: (res, filePath) => { if (/\.(html|js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache'); } };
app.use(express.static(path.join(__dirname, '.'), noCacheStatic));
app.use('/public', express.static(path.join(__dirname, 'public'), noCacheStatic));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// 🖼️ معالجة ذكية لملفات الشعار والأختام لمنع أخطاء 404 في حال تغير الخادم أو الحاوية
app.get('/uploads/branding/:filename', (req, res) => {
    try {
        const filename = path.basename(req.params.filename);
        const filePath = path.join(__dirname, 'uploads', 'branding', filename);
        if (fs.existsSync(filePath)) {
            return res.sendFile(filePath);
        }
        // إذا كان الملف المحدد مفقوداً، ابحث عن أي ملف صورة بديل داخل مجلد branding
        const brandingDir = path.join(__dirname, 'uploads', 'branding');
        if (fs.existsSync(brandingDir)) {
            const availableFiles = fs.readdirSync(brandingDir).filter(f => /\.(png|jpe?g|webp|svg)$/i.test(f));
            if (availableFiles.length > 0) {
                return res.sendFile(path.join(brandingDir, availableFiles[0]));
            }
        }
        // في حال عدم وجود أي صورة، إرسال صورة شفافة بدلاً من خطأ 404
        const transparentPixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(transparentPixel);
    } catch (err) {
        res.status(200).send(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'));
    }
});

// توجيه الصفحة الرئيسية إلى صفحة تسجيل الدخول
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'login.html'));
});

// ========================== 
// 🧩 إعداد قاعدة البيانات المركزية (Hosted MySQL / SQLite Fallback)
// ========================== 
const {
    dbRun,
    dbGet,
    dbAll,
    withTransaction,
    initDatabase,
    autoMigrateFromSqliteIfEmpty,
    isMySQL,
    exportDatabaseJson,
    restoreDatabaseFromJson,
    restoreFromSqliteDatabase,
    cleanDuplicateEmployees,
    getNormalizedEmployeeKey
} = require('./db');

// تهيئة الجداول وترحيل الحقول عند إقلاع التطبيق
const dbReady = initDatabase().catch(err => {
    console.error('❌ خطأ في تهيئة قاعدة البيانات:', err);
});

// ==========================
// 🔐 مصادقة API (Session Token موقّع بـ HMAC)
// ==========================
// كل مسارات /api/* تتطلب Token صالحًا يصدر من POST /api/login،
// عدا المسارات العامة الموثقة في isPublicApiRoute أدناه.
// عيّن AUTH_SECRET في بيئة الإنتاج حتى لا تنتهي الجلسات عند إعادة
// تشغيل الخادم وحتى تعمل الجلسات عبر أكثر من نسخة خادم.
const authCrypto = require('crypto');
const AUTH_SECRET = process.env.AUTH_SECRET || authCrypto.randomBytes(32).toString('hex');
if (!process.env.AUTH_SECRET) {
    console.warn('⚠️ AUTH_SECRET غير معيّن: سيتم توليد سر مؤقت، وستنتهي كل الجلسات عند إعادة تشغيل الخادم.');
}
const AUTH_TOKEN_TTL_MS = (parseFloat(process.env.AUTH_TOKEN_TTL_HOURS) || 12) * 60 * 60 * 1000;

function base64UrlEncode(buffer) {
    return Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ==========================
// 👥 الأدوار ومصفوفة الصلاحيات (المرحلة 1)
// ==========================
// ثلاثة أدوار فقط: admin / reception / technician.
// تعديل عمر: الاستقبال = المحاسب (يغلق الفواتير، يصل للصندوق
// والرواتب والتقارير)، ولا دور أمين صندوق منفصل في النسخة الأولى.
// افتراض صريح بانتظار تأكيد عمر: admin فوق الاستقبال للإعدادات
// والمستخدمين والتدقيق والنسخ الاحتياطي فقط.
// توافق رجعي: الحسابات القديمة role='employee' تُطبَّع عند الدخول:
// قسم استقبال/خدمة عملاء = reception، وغير ذلك = technician (الأكثر تقييدًا).
function normalizeRole(role, sectionName) {
    const r = String(role || '').toLowerCase();
    if (r === 'admin') return 'admin';
    if (r === 'reception' || r === 'customer_service') return 'reception';
    if (r === 'technician') return 'technician';
    if (r === 'management' || r === 'manager' || r === 'supervisor') return 'reception';
    const sec = String(sectionName || '').toLowerCase();
    if (sec.includes('استقبال') || sec.includes('reception') || sec.includes('خدمة العملاء')) return 'reception';
    return 'technician';
}

// الفني لا يتصرف إلا لنفسه في المسارات ذات الجسم Multipart
function technicianActsForOther(req, employeeId) {
    return normalizeRole(req.authUser && req.authUser.role) === 'technician'
        && String(employeeId) !== String(req.authUser.employee_id);
}

// مصفوفة الصلاحيات على API (الفرض في الخادم؛ إخفاء الواجهة تجميل فقط):
// - admin: كل شيء.
// - reception: التشغيل اليومي كاملًا (عملاء، كروت، تحويل/إغلاق فاتورة،
//   صندوق، تقارير، رواتب/موظفون) عدا قائمة admin-only أدناه.
// - technician: بياناته هو فقط (كروته المسندة، دخله، طلباته) ولا شيء غيرها.
// - أي مسار غير مصنف هنا: admin فقط (قرار آمن موثق) حتى لا ينفتح مسار
//   مستقبلي بصمت؛ يظهر للاستقبال/الفني كـ 403 صريح لا كسر صامت.
function isAdminOnlyRoute(req) {
    const p = req.path;
    if (p.startsWith('/backup') || p.startsWith('/admin/')) return true;
    if (p.startsWith('/ai/') || p.startsWith('/hr/') || p.startsWith('/attendance/import-excel')) return true; // مفاتيح ذكاء وموارد بشرية: مدير فقط
    if (p.startsWith('/tabby/settings') || p.startsWith('/tabby/test')) return true; // مفاتيح تابي: مدير فقط، ورسوم الحاسبة من /tabby/config
    if (p === '/cash-box/opening' || p === '/cash-box/audit') return true; // افتتاحي وتدقيق: admin فقط
    if (p === '/cash-box/categories' && req.method === 'PUT') return true; // تحرير قائمة البنود من الإعدادات: admin فقط
    if (p.startsWith('/zatca/settings')) return true;
    if (p.startsWith('/license') || p.startsWith('/system/')) return true; // المرحلة 8: ترخيص وتحديث للمدير فقط // المرحلة 7: إعدادات ZATCA وخانات CSID للمدير فقط
    // المرحلة 5: اعتماد الإجراءات ورفضها وقفل مسيرة الرواتب للمدير فقط
    // (لا أثر مالي قبل اعتماد المدير، كما في حاتم)؛ الاستقبال/المحاسب
    // ينشئ ويدير ويصرف، والمدير يعتمد ويقفل.
    if (/^\/employee-actions\/\d+\/(approve|reject)$/.test(p)) return true;
    if (/^\/payroll-runs\/[^/]+\/lock$/.test(p)) return true;
    // المرحلة 6: اعتماد صرف بلا كرت وتسوية الجرد للمدير فقط
    if (/^\/stock-movements\/\d+\/(approve|reject)$/.test(p)) return true;
    if (/^\/receipts\/\d+\/review$/.test(p)) return true; // اعتماد صور المندوب للمدير فقط
    if (req.method === 'PUT' && /^\/receipts\/\d+$/.test(p)) return true; // تعديل بيانات الصورة للمدير فقط
    // صندوق اقتراحات الموظفين: رد المدير وحذفه للمدير فقط
    if (/^\/suggestions\/\d+\/reply$/.test(p) && req.method === 'PUT') return true;
    if (/^\/suggestions\/\d+$/.test(p) && req.method === 'DELETE') return true;
    if (p.startsWith('/v1/') || p.startsWith('/android/')) return true; // مزامنة قاعدة كاملة
    if (p.startsWith('/settings')) return req.method !== 'GET';
    if (p === '/clients/import-default') return true;
    if (/^\/(sections|branch-shifts|work-schedule|terms|banks)(\/|$)/.test(p)) return req.method !== 'GET';
    if (p.startsWith('/promo-codes')) return !(req.method === 'GET' || p === '/promo-codes/validate');
    return false;
}

const RECEPTION_PREFIXES = [
    '/clients', '/inspections', '/job-orders', '/technicians', '/lifts',
    '/services', '/inspection-bundles', '/cash-box', '/banks', '/reports',
    '/employees', '/employee-stats', '/employee/', '/entries', '/withdrawals',
    '/absences', '/leave-requests', '/leave-balance', '/leave-balances',
    '/attendance', '/messages', '/notifications', '/sys_notifications',
    '/sections', '/branch-shifts', '/work-schedule', '/terms', '/promo-codes',
    '/employee-actions', '/payroll-runs', '/my-finance', '/parts', '/stock-movements', '/pos', '/zatca', '/appointments', '/suppliers', '/supplier-quotes', '/receipts', '/delegate-expense-items', '/retargeting', '/push', '/suggestions', '/tool-loans', '/my-info', '/tabby'
];

function authorizeRole(req) {
    const user = req.authUser;
    if (!user) return false;
    const role = normalizeRole(user.role);
    if (role === 'admin') return true;
    const p = req.path;
    if (req.method === 'POST' && p === '/change-password') return true;
    if (req.method === 'GET' && p === '/health') return true; // مؤشر الاتصال لكل دور مسجل، بلا بيانات
    if (req.method === 'GET' && p === '/settings') return true; // تُصفّى المفاتيح في المعالج
    if (isAdminOnlyRoute(req)) return false;
    if (role === 'reception') {
        // قراءة/طباعة الإشعار الدائن فقط، دون أي تعديل عبر هذا المسار
        if (req.method === 'GET' && /^\/credit-notes\/[^/]+$/.test(p)) return true;
        return RECEPTION_PREFIXES.some(prefix => p === prefix || p.startsWith(prefix + '/') || p.startsWith(prefix));
    }
    // technician: نفسه فقط
    const selfId = user.employee_id != null ? String(user.employee_id) : null;
    if (!selfId) return false;
    // مندوب القطع: قسمه مفعّل can_manage_parts (أو اسمه قطع/مندوب) فيصل
    // لبيانات المستودع والموردين والبيع المباشر وإيصالاته فقط؛ اعتماد
    // الحركات يبقى admin-only أعلاه، ولا يصل لبيانات موظفين آخرين.
    if (user.cmp) {
        const PARTS_DELEGATE_PREFIXES = ['/parts', '/stock-movements', '/suppliers', '/supplier-quotes', '/pos', '/receipts', '/delegate-expense-items'];
        if (PARTS_DELEGATE_PREFIXES.some(prefix => p === prefix || p.startsWith(prefix + '/'))) return true;
        if (req.method === 'POST' && p === '/cash-box') return true; // تسجيل إيصال مصروف من صفحته
        if (req.method === 'GET' && p === '/reports/parts-margin') return true;
    }
    const selfPath = (re) => { const m = p.match(re); return !!m && String(m[1]) === selfId; };
    const bodySelf = () => req.body && String(req.body.employee_id) === selfId;
    if (req.method === 'GET' && selfPath(/^\/employee-stats\/(\d+)$/)) return true;
    if (req.method === 'PUT' && selfPath(/^\/employee-stats\/(\d+)\/car-color$/)) return true;
    if (req.method === 'POST' && selfPath(/^\/employee-stats\/(\d+)\/income-update-request$/)) return true;
    if (req.method === 'GET' && p === '/reports/technician-income') return true; // يفرض المعالج نفسه فقط
    if (req.method === 'GET' && selfPath(/^\/employee\/(\d+)\/(assigned-jobs|requests|documents)$/)) return true;
    if (req.method === 'GET' && selfPath(/^\/leave-requests\/employee\/(\d+)$/)) return true;
    if (req.method === 'GET' && selfPath(/^\/leave-balance\/(\d+)$/)) return true;
    if (req.method === 'GET' && selfPath(/^\/attendance\/status\/(\d+)$/)) return true;
    if (req.method === 'GET' && selfPath(/^\/messages\/unread\/employee\/(\d+)$/)) return true;
    if (req.method === 'GET' && selfPath(/^\/messages\/(\d+)$/)) return true;
    if (req.method === 'POST' && p === '/withdrawals') return bodySelf();
    // المرحلة 5: الفني إجراءاته وكشف راتبه هو فقط، ويطلب سحبية لنفسه
    if (req.method === 'GET' && p === '/my-finance') return String(req.query.employee_id) === selfId;
    if (req.method === 'GET' && p === '/employee-actions') {
        return String(req.query.employee_id) === selfId;
    }
    if (req.method === 'POST' && p === '/employee-actions') {
        return bodySelf() && req.body.type === 'advance';
    }
    if (req.method === 'GET' && selfPath(/^\/payroll-runs\/[^/]+\/items\/(\d+)$/)) return true;
    if (req.method === 'POST' && p === '/messages') return bodySelf();
    if (req.method === 'PUT' && p === '/messages/mark-read') return bodySelf();
    if (req.method === 'POST' && (p === '/attendance/check-in' || p === '/attendance/check-out')) return bodySelf();
    // Multipart: الجسم لا يُقرأ قبل Multer، فيتحقق المعالج نفسه من الملكية
    if (req.method === 'POST' && p === '/leave-requests') return true;
    if (req.method === 'POST' && p === '/employee/documents') return true;
    if (req.method === 'DELETE' && /^\/employee\/documents\/\d+$/.test(p)) return true;
    if (req.method === 'GET' && p === '/sys_notifications') {
        return String(req.query.mine) === '1' || (req.query.recipient_type === 'employee' && String(req.query.recipient_id) === selfId);
    }
    if (req.method === 'PUT' && p === '/sys_notifications/read_all') {
        return req.body && (String(req.body.mine) === '1' || (req.body.recipient_type === 'employee' && String(req.body.recipient_id) === selfId));
    }
    if (req.method === 'PUT' && /^\/sys_notifications\/\d+\/read$/.test(p)) return true;
    if (req.method === 'GET' && p === '/push/public-key') return true;
    if (req.method === 'POST' && p === '/push/subscribe') return bodySelf();
    if (req.method === 'GET' && p === '/attendance/my-calendar') return true;
    // صندوق الاقتراحات: الفني يقترح ويصوت ويرى القائمة دون أسماء أصحابها
    if (req.method === 'GET' && p === '/suggestions') return true;
    if (req.method === 'POST' && p === '/suggestions') return true;
    if (req.method === 'POST' && /^\/suggestions\/\d+\/vote$/.test(p)) return true;
    // استعارة الأدوات بين الموظفين: الفني يستعير ويرجع ويؤكد الاستلام لنفسه
    if (req.method === 'GET' && p === '/tool-loans') return true;
    if (req.method === 'POST' && p === '/tool-loans') return true;
    if (req.method === 'POST' && /^\/tool-loans\/\d+\/(return|confirm)$/.test(p)) return true;
    // معلوماتي: الموظف يرى ويعدل بياناته هو فقط (يفرض المعالج نفسه من التوكن)
    if ((req.method === 'GET' || req.method === 'PUT') && p === '/my-info') return true;
    // الرافعات مصممة للفني (يبدأ عمله ويغير حالة رافعته وينهيه)؛
    // الملكية تُفرض في المعالج: لا يمس رافعة فني آخر ولا يعيّن غيره.
    if (req.method === 'GET' && p === '/lifts') return true;
    if (req.method === 'PUT' && /^\/lifts\/[^/]+$/.test(p)) return true;
    if (req.method === 'POST' && /^\/lifts\/[^/]+\/release$/.test(p)) return true;
    // حذف رسالة المحادثة لصاحبها فقط (الملكية في المعالج)
    if (req.method === 'DELETE' && /^\/messages\/\d+$/.test(p)) return true;
    return false;
}

function signAuthToken(user) {
    const payload = {
        sub: user.id,
        username: user.username,
        role: normalizeRole(user.role, user.section_name),
        employee_id: user.employee_id || null,
        mcp: user.must_change_password ? 1 : 0,
        cmp: (user.can_manage_parts == 1 || /قطع|مندوب/.test(user.section_name || '')) ? 1 : 0,
        exp: Date.now() + AUTH_TOKEN_TTL_MS
    };
    const body = base64UrlEncode(JSON.stringify(payload));
    const signature = base64UrlEncode(authCrypto.createHmac('sha256', AUTH_SECRET).update(body).digest());
    return body + '.' + signature;
}

function verifyAuthToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const expected = base64UrlEncode(authCrypto.createHmac('sha256', AUTH_SECRET).update(parts[0]).digest());
    const givenBuf = Buffer.from(parts[1]);
    const expectedBuf = Buffer.from(expected);
    if (givenBuf.length !== expectedBuf.length || !authCrypto.timingSafeEqual(givenBuf, expectedBuf)) return null;
    try {
        const payload = JSON.parse(Buffer.from(parts[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        if (!payload.exp || payload.exp < Date.now()) return null;
        return payload;
    } catch (e) {
        return null;
    }
}

// المسارات العامة الوحيدة دون تسجيل دخول:
// - POST /api/login: إصدار التوكن نفسه.
// - GET /api/track/:id: بوابة تتبع العميل العامة بالرابط.
// - GET /api/settings: هوية/تواصل عام فقط (تُصفّى في المعالج نفسه
//   لغير المسجلين، ولا تشمل أي مفاتيح حساسة).
function isPublicApiRoute(req) {
    if (req.method === 'POST' && req.path === '/login') return true;
    if (req.method === 'GET' && /^\/track\/[^/]+$/.test(req.path)) return true;
    if (req.method === 'POST' && req.path === '/customer-invoices/verify') return true;
    if (req.method === 'GET' && /^\/customer-invoices(\/\d+)?$/.test(req.path)) return true;
    if (/^\/public\/invoice\/[A-Za-z0-9._-]+(\/sign)?$/.test(req.path)) return true; // معاينة وتوقيع العميل برابط موقّع
    if (req.method === 'GET' && req.path === '/settings') return true;
    if (req.method === 'GET' && req.path === '/health') return true; // فحص اتصال مؤشر الأعلى، بلا بيانات
    // المرحلة 8: حالة الإعداد الأول وإكماله قبل وجود حساب مدير فعّال
    // (المعالج نفسه يرفض العمل إن وجدت بيانات تشغيلية أو اكتمل الإعداد)
    if (req.method === 'GET' && req.path === '/setup/status') return true;
    if (req.method === 'POST' && req.path === '/setup/complete') return true;
    if (req.method === 'POST' && req.path === '/setup/skip') return true;
    return false;
}

// مسارات تطبيق الجوال تقبل مفتاح API الخاص بها بديلًا عن جلسة الويب،
// بشرط أن يكون المفتاح معيّنًا فعلًا في الإعدادات (Fail-Closed).
async function hasValidMobileApiKey(req) {
    try {
        const enabledSetting = await dbGet(`SELECT value FROM settings WHERE key = 'mobile_api_enabled'`);
        if (enabledSetting && enabledSetting.value === 'false') return false;
        const apiKeySetting = await dbGet(`SELECT value FROM settings WHERE key = 'mobile_api_key'`);
        const requiredKey = apiKeySetting && apiKeySetting.value ? String(apiKeySetting.value).trim() : '';
        if (!requiredKey) return false;
        const clientKey = req.headers['x-api-key'] ||
            (req.headers['authorization'] ? req.headers['authorization'].replace(/^Bearer\s+/i, '').trim() : '') ||
            req.query.api_key;
        if (!clientKey) return false;
        const givenBuf = Buffer.from(String(clientKey));
        const requiredBuf = Buffer.from(requiredKey);
        return givenBuf.length === requiredBuf.length && authCrypto.timingSafeEqual(givenBuf, requiredBuf);
    } catch (e) {
        return false;
    }
}

async function refreshDelegatePermission(req) {
    // لا تعتمد صلاحية المندوب على جلسة قديمة أو اسم قسم فقط: تُقرأ
    // من قاعدة البيانات الحالية، فتفعيل can_manage_parts يعمل فورًا
    // دون تسجيل خروج ودخول، وإيقافه يسري فورًا أيضًا.
    try {
        const row = await dbGet(`SELECT u.role, e.id AS employee_id, s.name AS section_name,
                   COALESCE(s.can_manage_parts, 0) AS can_manage_parts
            FROM users u LEFT JOIN employees e ON u.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id WHERE u.id = ?`, [req.authUser.sub]);
        if (!row) return;
        req.authUser.employee_id = row.employee_id || req.authUser.employee_id;
        req.authUser.role = normalizeRole(row.role, row.section_name);
        req.authUser.cmp = (row.can_manage_parts == 1 || /قطع|مندوب/.test(row.section_name || '')) ? 1 : 0;
    } catch (e) { /* تبقى صلاحية الجلسة عند تعذر القراءة */ }
}

app.use('/api', async (req, res, next) => {
    const authHeader = req.headers['authorization'] || '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    const payload = verifyAuthToken(bearerToken);
    if (payload) {
        req.authUser = payload;
        // حساب مطالب بتغيير كلمة المرور: لا شيء يعمل قبل تغييرها
        if (payload.mcp && !(req.method === 'POST' && req.path === '/change-password')) {
            return res.status(403).json({
                success: false,
                code: 'MUST_CHANGE_PASSWORD',
                message: 'يجب تغيير كلمة المرور الافتراضية أولًا'
            });
        }
        if (normalizeRole(payload.role) === 'technician') await refreshDelegatePermission(req);
        if (!authorizeRole(req)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'صلاحية غير كافية: دورك لا يسمح بهذه العملية'
            });
        }
        return next();
    }
    if (isPublicApiRoute(req)) return next();
    if ((req.path.startsWith('/v1/') || req.path.startsWith('/android/')) && await hasValidMobileApiKey(req)) {
        return next();
    }
    return res.status(401).json({ success: false, message: 'غير مصرح: يلزم تسجيل الدخول' });
});

/* منع تكرار مزامنة الأوفلاين: كل عملية تشغيلية من طبقة الأوفلاين تحمل
   X-Offline-Idempotency-Key من محاولتها الأولى. إن نفّذها الخادم ثم انقطع
   الاتصال قبل وصول الرد، إعادة المزامنة ترجع نفس النتيجة المحفوظة دون
   قيد أو فاتورة مكررة. يقتصر على مسارات التشغيل القابلة للانتظار أوفلاين. */
const OFFLINE_SYNC_ROUTES = [
    ['POST', /^\/cash-box$/], ['POST', /^\/cash-box\/categories$/],
    ['POST', /^\/inspections$/], ['PUT', /^\/inspections\/[^/]+$/],
    ['PATCH', /^\/inspections\/[^/]+\/(status|notes)$/],
    ['POST', /^\/inspections\/[^/]+\/(convert-to-job|close-invoice|convert-to-invoice|collect-receivable)$/],
    ['POST', /^\/clients$/]
];
let offlineSyncTableReady = null;
function ensureOfflineSyncTable() {
    if (!offlineSyncTableReady) {
        offlineSyncTableReady = dbRun(`CREATE TABLE IF NOT EXISTS offline_sync_keys (
            idempotency_key VARCHAR(160) NOT NULL,
            user_id VARCHAR(64) NOT NULL,
            method VARCHAR(10) NOT NULL,
            path VARCHAR(255) NOT NULL,
            status_code INT NOT NULL,
            response_json TEXT,
            created_at VARCHAR(40) NOT NULL,
            PRIMARY KEY (idempotency_key, user_id, method, path)
        )`).catch(e => { offlineSyncTableReady = null; throw e; });
    }
    return offlineSyncTableReady;
}
async function refreshDelegatePermission(req) {
    // لا تعتمد صلاحية المندوب على جلسة قديمة أو اسم قسم فقط: تُقرأ
    // من قاعدة البيانات الحالية، فتفعيل can_manage_parts يعمل فورًا
    // دون تسجيل خروج ودخول، وإيقافه يسري فورًا أيضًا.
    try {
        const row = await dbGet(`SELECT u.role, e.id AS employee_id, s.name AS section_name,
                   COALESCE(s.can_manage_parts, 0) AS can_manage_parts
            FROM users u LEFT JOIN employees e ON u.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id WHERE u.id = ?`, [req.authUser.sub]);
        if (!row) return;
        req.authUser.employee_id = row.employee_id || req.authUser.employee_id;
        req.authUser.role = normalizeRole(row.role, row.section_name);
        req.authUser.cmp = (row.can_manage_parts == 1 || /قطع|مندوب/.test(row.section_name || '')) ? 1 : 0;
    } catch (e) { /* تبقى صلاحية الجلسة عند تعذر القراءة */ }
}

app.use('/api', async (req, res, next) => {
    const key = String(req.headers['x-offline-idempotency-key'] || '').trim().slice(0, 160);
    if (!key || !req.authUser) return next();
    const allowed = OFFLINE_SYNC_ROUTES.some(([m, re]) => m === req.method && re.test(req.path));
    if (!allowed) return next();
    const userId = String(req.authUser.sub || req.authUser.id || '');
    const syncPath = req.path; /* داخل app.use('/api') المسار مقصوص، ويتغير لاحقًا في المعالج */
    try {
        await ensureOfflineSyncTable();
        const prior = await dbGet(
            'SELECT status_code, response_json FROM offline_sync_keys WHERE idempotency_key = ? AND user_id = ? AND method = ? AND path = ?',
            [key, userId, req.method, syncPath]);
        if (prior) {
            let data = null;
            try { data = JSON.parse(prior.response_json); } catch (e) {}
            return res.status(Number(prior.status_code) || 200).json(
                Object.assign({}, data || { success: true }, { offline_replay: true }));
        }
    } catch (e) {
        console.error('offline sync lookup error:', e.message);
        return next();
    }
    const originalJson = res.json.bind(res);
    res.json = (data) => {
        const status = res.statusCode || 200;
        if (status >= 200 && status < 300) {
            /* يُحفظ المفتاح قبل إرسال الرد حتى لا تسبقه إعادة مزامنة فورية */
            dbRun(`INSERT OR IGNORE INTO offline_sync_keys
                (idempotency_key, user_id, method, path, status_code, response_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [key, userId, req.method, syncPath, status, JSON.stringify(data || {}),
                 new Date().toISOString()])
                .catch(e => console.error('offline sync store error:', e.message))
                .then(() => { if (!res.headersSent) originalJson(data); });
            return res;
        }
        return originalJson(data);
    };
    return next();
});


// ==========================
// المرحلة 8: تجهيز بيع نسخة مستقلة لكل ورشة
// معالج أول تشغيل + ترخيص محلي موقّع + نسخ احتياطي مؤرشف ببصمة
// + جدولة نسخ داخلية + فحص تحديث دون تحديث صامت.
// ==========================
const APP_VERSION = (() => {
    try { return require('./package.json').version || '0.0.0'; } catch (e) { return '0.0.0'; }
})();

async function getSettingValue(key) {
    try {
        const row = await dbGet(`SELECT value FROM settings WHERE key = ?`, [key]);
        return row ? row.value : null;
    } catch (e) { return null; }
}
async function setSettingValue(key, value) {
    await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [key, String(value)]);
}

// تثبيت قائم فيه بيانات تشغيلية لا يُفتح له المعالج أبدًا (حماية من
// الاستيلاء على حساب المدير): يُعلَّم مكتملًا تلقائيًا كتثبيت قديم.
async function ensureCoreTables() {
    try { await dbRun('CREATE TABLE IF NOT EXISTS settings (`key` VARCHAR(191) PRIMARY KEY, `value` TEXT)'); } catch (e) {
        try { await dbRun('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)'); } catch (e2) {}
    }
}
async function setupRequired() {
    await ensureCoreTables();
    if (global.__setupDone) return false;
    if ((await getSettingValue('setup_completed')) === '1') { global.__setupDone = true; return false; }
    // المستخدم الافتراضي المزروع (admin مع must_change_password) لا يعني
    // تثبيتًا قائمًا: ورشة جديدة يجب أن ترى المعالج وتغيّر كلمته.
    const probes = [
        `SELECT COUNT(*) AS cnt FROM users WHERE NOT (username = 'admin' AND COALESCE(must_change_password, 0) = 1)`,
        'SELECT COUNT(*) AS cnt FROM inspections',
        'SELECT COUNT(*) AS cnt FROM clients',
        'SELECT COUNT(*) AS cnt FROM employees'
    ];
    for (const probe of probes) {
        try {
            const row = await dbGet(probe);
            if (row && Number(row.cnt) > 0) {
                await setSettingValue('setup_completed', '1');
                if (!(await getSettingValue('setup_completed_at'))) {
                    await setSettingValue('setup_completed_at', new Date().toISOString());
                }
                await setSettingValue('setup_legacy_install', '1');
                global.__setupDone = true;
                return false;
            }
        } catch (e) { /* جدول غير موجود بعد: تثبيت جديد */ }
    }
    return true;
}

// --- الترخيص: مفتاح موقّع Ed25519 يصدره البائع بمفتاحه الخاص خارج
// السيستم (tools/issue-license.mjs)، والتحقق محلي بالمفتاح العام في
// LICENSE_PUBLIC_KEY (PEM أو Base64 لـ PEM). حدود الحماية بصدق: من يملك
// كود السيستم يستطيع تعديله لتجاوز الفحص؛ الترخيص رادع وتنظيم للبيع
// والدعم، لا حماية مطلقة. لا خادم ترخيص ولا اتصال خارجي.
function licensePublicKey() {
    let raw = process.env.LICENSE_PUBLIC_KEY || '';
    if (!raw && process.env.LICENSE_PUBLIC_KEY_FILE) {
        try { raw = fs.readFileSync(process.env.LICENSE_PUBLIC_KEY_FILE, 'utf8'); } catch (e) { raw = ''; }
    }
    raw = String(raw).trim();
    if (!raw) return null;
    if (!raw.includes('BEGIN')) {
        try { raw = Buffer.from(raw, 'base64').toString('utf8'); } catch (e) { return null; }
    }
    try { return authCrypto.createPublicKey(raw.replace(/\\n/g, '\n')); } catch (e) { return null; }
}
function verifyLicenseKey(key) {
    const parts = String(key || '').trim().split('.');
    if (parts.length !== 2) return { ok: false, message: 'صيغة مفتاح الترخيص غير صالحة' };
    const pub = licensePublicKey();
    if (!pub) return { ok: false, message: 'مفتاح التحقق من الترخيص غير مضبوط في هذا التثبيت (LICENSE_PUBLIC_KEY)' };
    let payload;
    try {
        payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    } catch (e) { return { ok: false, message: 'محتوى مفتاح الترخيص غير صالح' }; }
    let valid = false;
    try {
        valid = authCrypto.verify(null, Buffer.from(parts[0]), pub, Buffer.from(parts[1], 'base64url'));
    } catch (e) { valid = false; }
    if (!valid) return { ok: false, message: 'توقيع مفتاح الترخيص غير صالح' };
    if (!payload.org || !payload.exp || isNaN(Date.parse(payload.exp))) {
        return { ok: false, message: 'مفتاح الترخيص ناقص (منشأة/تاريخ انتهاء)' };
    }
    return { ok: true, payload };
}
async function licenseStatus() {
    const key = await getSettingValue('license_key');
    const today = new Date().toISOString().slice(0, 10);
    if (key) {
        const v = verifyLicenseKey(key);
        if (!v.ok) {
            return { status: 'invalid', issuance_allowed: false, message: v.message };
        }
        const exp = String(v.payload.exp).slice(0, 10);
        const expired = exp < today;
        return {
            status: expired ? 'expired' : 'active',
            issuance_allowed: !expired,
            org: v.payload.org, expires_at: exp, plan: v.payload.plan || 'standalone',
            message: expired
                ? 'انتهى الترخيص: إصدار مستندات جديدة موقوف، والمعاينة والتصدير متاحان'
                : 'الترخيص ساري'
        };
    }
    // بلا مفتاح: فترة تجريبية 30 يومًا من إكمال المعالج أو أول فحص
    // لتثبيت قائم، حتى لا ينكسر تشغيل عميل حالي فجأة عند التحديث.
    let start = await getSettingValue('license_trial_start')
        || await getSettingValue('setup_completed_at');
    if (!start) {
        start = new Date().toISOString();
        await setSettingValue('license_trial_start', start);
    }
    const expDate = new Date(new Date(start).getTime() + 30 * 24 * 60 * 60 * 1000);
    const exp = expDate.toISOString().slice(0, 10);
    const expired = exp < today;
    return {
        status: expired ? 'expired' : 'trial',
        issuance_allowed: !expired,
        expires_at: exp,
        message: expired
            ? 'انتهت الفترة التجريبية: أدخل مفتاح ترخيص من الإعدادات لاستئناف الإصدار'
            : 'فترة تجريبية: أدخل مفتاح الترخيص من الإعدادات قبل انتهائها'
    };
}
async function licenseGate(res) {
    const st = await licenseStatus();
    if (st.issuance_allowed) return false;
    res.status(403).json({
        success: false, code: 'LICENSE_EXPIRED',
        message: st.message + ' — بياناتك محفوظة والمعاينة والتصدير متاحان'
    });
    return true;
}

/* فحص اتصال خفيف لمؤشر أعلى الصفحة: الخادم وقاعدة البيانات يردان */
app.get('/api/health', async (req, res) => {
    try {
        await dbGet('SELECT 1 AS ok');
        res.set('Cache-Control', 'no-store');
        res.json({ success: true, ok: true, time: new Date().toISOString() });
    } catch (e) {
        res.status(503).json({ success: false, ok: false });
    }
});

app.get('/api/setup/status', async (req, res) => {
    try {
        const required = await setupRequired();
        const lic = required ? null : await licenseStatus();
        res.json({
            success: true, setup_required: required, version: APP_VERSION,
            workshop_name: await getSettingValue('workshop_name'),
            db_type: isMySQL ? 'mysql' : 'sqlite-local',
            license: lic ? { status: lic.status, expires_at: lic.expires_at || null } : null
        });
    } catch (e) {
        res.status(500).json({ success: false, message: 'خطأ في حالة الإعداد: ' + e.message });
    }
});

app.post('/api/setup/skip', async (req, res) => {
    try {
        await setSettingValue('setup_completed', '1');
        await setSettingValue('setup_skipped_at', new Date().toISOString());
        global.__setupDone = true;
        res.json({ success: true, message: 'تم تخطي الإعداد الأول؛ أكمل بيانات المنشأة لاحقًا من الإعدادات' });
    } catch (e) {
        res.status(500).json({ success: false, message: 'تعذر التخطي: ' + e.message });
    }
});

app.post('/api/setup/complete', async (req, res) => {
    try {
        if (!(await setupRequired())) {
            return res.status(409).json({ success: false, message: 'الإعداد الأول مكتمل أصلًا؛ عدّل من الإعدادات بحساب المدير' });
        }
        const b = req.body || {};
        const est = b.establishment || {};
        const name = String(est.workshop_name || '').trim();
        const vat = String(est.vat_number || '').trim();
        const cr = String(est.commercial_register || '').trim();
        const address = String(est.national_address || '').trim();
        if (!name) return res.status(400).json({ success: false, message: 'اسم المنشأة مطلوب' });
        if (!/^\d{15}$/.test(vat)) return res.status(400).json({ success: false, message: 'الرقم الضريبي يجب أن يكون 15 رقمًا بالضبط' });
        if (!cr) return res.status(400).json({ success: false, message: 'رقم السجل التجاري مطلوب' });
        if (!address) return res.status(400).json({ success: false, message: 'العنوان الوطني مطلوب' });
        const password = String((b.admin && b.admin.password) || '');
        if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
            return res.status(400).json({ success: false, message: 'كلمة مرور المدير 10 أحرف على الأقل وتشمل حرفًا ورقمًا' });
        }
        const liftsCount = Math.max(1, Math.min(30, parseInt(b.lifts, 10) || 0));
        if (!parseInt(b.lifts, 10)) return res.status(400).json({ success: false, message: 'عدد الرافعات مطلوب' });
        const opening = b.opening || {};
        const openingCash = Number(opening.cash || 0);
        const openingBank = Number(opening.bank || 0);
        if (!Number.isFinite(openingCash) || !Number.isFinite(openingBank) || openingCash < 0 || openingBank < 0) {
            return res.status(400).json({ success: false, message: 'الأرصدة الافتتاحية أرقام غير سالبة' });
        }
        const services = Array.isArray(b.services) ? b.services : null;

        await dbRun('BEGIN TRANSACTION');
        try {
            await setSettingValue('workshop_name', name);
            await setSettingValue('app_name', name);
            await setSettingValue('vat_number', vat);
            await setSettingValue('commercial_register', cr);
            await setSettingValue('national_address', address);
            if (est.phone) await setSettingValue('workshop_phone', String(est.phone).trim());
            if (est.email) await setSettingValue('workshop_email', String(est.email).trim());
            // حساب المدير بكلمة يختارها المالك: الافتراضية تموت هنا
            const hashed = bcrypt.hashSync(password, 10);
            const adminRow = await dbGet(`SELECT id FROM users WHERE username = 'admin'`);
            if (adminRow) {
                await dbRun(`UPDATE users SET password = ?, role = 'admin', must_change_password = 0 WHERE id = ?`,
                    [hashed, adminRow.id]);
            } else {
                await dbRun(`INSERT INTO users (username, password, role, must_change_password) VALUES ('admin', ?, 'admin', 0)`,
                    [hashed]);
            }
            await dbRun(`DELETE FROM workshop_lifts`);
            for (let i = 1; i <= liftsCount; i++) {
                await dbRun(`INSERT INTO workshop_lifts (id, name, status) VALUES (?, ?, 'idle')`,
                    ['L' + i, 'رافعة ' + i]);
            }
            if (services) {
                await dbRun(`DELETE FROM services`);
                for (const s of services.slice(0, 200)) {
                    if (!s || !String(s.service_name || '').trim()) continue;
                    await dbRun(`INSERT INTO services (category, service_name, price) VALUES (?, ?, ?)`,
                        [String(s.category || 'عام').trim(), String(s.service_name).trim(),
                         Math.max(0, Number(s.price) || 0)]);
                }
            }
            await setSettingValue('setup_completed', '1');
            await setSettingValue('setup_completed_at', new Date().toISOString());
            await dbRun('COMMIT');
        } catch (txErr) {
            try { await dbRun('ROLLBACK'); } catch (e) { }
            throw txErr;
        }
        // الأرصدة الافتتاحية بقيود الصندوق الموثقة نفسها (المرحلة 2)
        await ensureCashBoxInitialized();
        for (const [account, amount] of [['cash', openingCash], ['bank', openingBank]]) {
            if (!amount) continue;
            const id = await insertCashEntry({
                entry_type: 'opening', payment_method: account === 'cash' ? 'cash' : 'bank',
                signed_amount: amount, account, category: 'رصيد افتتاحي',
                description: `رصيد افتتاحي ${account} من معالج أول تشغيل`,
                created_by: 'setup-wizard', entry_date: cashToday(), reason: 'إدخال أولي'
            });
            await cashAudit('opening', id, account, amount, 'إدخال أولي من معالج أول تشغيل', null, 'setup-wizard');
        }
        res.json({ success: true, message: 'اكتمل الإعداد الأول؛ سجّل الدخول بحساب المدير وكلمتك الجديدة' });
    } catch (e) {
        console.error('Setup Complete Error:', e);
        res.status(500).json({ success: false, message: 'خطأ في إكمال الإعداد: ' + e.message });
    }
});

app.get('/api/license', async (req, res) => {
    try { res.json({ success: true, ...(await licenseStatus()) }); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/license', async (req, res) => {
    try {
        const key = String((req.body && req.body.key) || '').trim();
        const v = verifyLicenseKey(key);
        if (!v.ok) return res.status(400).json({ success: false, message: v.message });
        const org = String(await getSettingValue('workshop_name') || '').trim();
        if (org && org !== 'نظام إدارة الورشة' && String(v.payload.org).trim() !== org) {
            return res.status(400).json({
                success: false,
                message: `مفتاح الترخيص لمنشأة أخرى (${v.payload.org}) لا تطابق منشأة هذا التثبيت (${org})`
            });
        }
        await setSettingValue('license_key', key);
        res.json({ success: true, ...(await licenseStatus()) });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// --- نسخ احتياطي مؤرشف: قاعدة + ملفات الرفع + بصمة سلامة ---
const backupsDir = path.join(__dirname, 'backups');
function collectUploadFiles(dir, base, out, budget) {
    if (!fs.existsSync(dir) || budget.bytes <= 0) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const rel = base ? base + '/' + entry.name : entry.name;
        if (entry.isDirectory()) collectUploadFiles(full, rel, out, budget);
        else if (entry.isFile()) {
            const size = fs.statSync(full).size;
            if (size > budget.bytes) continue;
            budget.bytes -= size;
            out.push({ path: rel, content_base64: fs.readFileSync(full).toString('base64') });
        }
    }
}
async function buildBackupArchive() {
    const backup = await exportDatabaseJson();
    const files = [];
    collectUploadFiles(uploadsDir, '', files, { bytes: 50 * 1024 * 1024 });
    const counts = {};
    for (const [t, rows] of Object.entries(backup.tables || {})) counts[t] = Array.isArray(rows) ? rows.length : 0;
    return {
        manifest: {
            format: 'workshop-backup-archive', version: APP_VERSION,
            created_at: new Date().toISOString(),
            sha256: authCrypto.createHash('sha256').update(JSON.stringify(backup)).digest('hex'),
            table_counts: counts, files_count: files.length
        },
        backup, files
    };
}
async function writeBackupArchiveFile(prefix) {
    if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = `${prefix}-${stamp}.json`;
    const archive = await buildBackupArchive();
    fs.writeFileSync(path.join(backupsDir, name), JSON.stringify(archive));
    return name;
}
app.get('/api/backup/archive', async (req, res) => {
    try {
        const archive = await buildBackupArchive();
        const date = new Date().toISOString().split('T')[0];
        res.setHeader('Content-disposition', `attachment; filename=workshop_backup_${date}.json`);
        res.setHeader('Content-type', 'application/json; charset=utf-8');
        res.send(JSON.stringify(archive));
    } catch (e) {
        res.status(500).json({ success: false, message: 'خطأ في النسخ الاحتياطي: ' + e.message });
    }
});
app.get('/api/backup/list', async (req, res) => {
    try {
        const files = fs.existsSync(backupsDir)
            ? fs.readdirSync(backupsDir).filter(f => f.endsWith('.json')).sort().reverse()
                .map(name => ({ name, size: fs.statSync(path.join(backupsDir, name)).size }))
            : [];
        res.json({ success: true, files });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/backup/run-now', async (req, res) => {
    try {
        const name = await writeBackupArchiveFile('backup');
        res.json({ success: true, file: name, message: 'تم إنشاء نسخة احتياطية مؤرشفة على الخادم' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/backup/schedule', async (req, res) => {
    res.json({
        success: true,
        enabled: (await getSettingValue('backup_schedule_enabled')) === '1',
        hour: parseInt(await getSettingValue('backup_schedule_hour'), 10) || 2,
        retention: parseInt(await getSettingValue('backup_retention'), 10) || 14,
        last_run_date: await getSettingValue('backup_last_run_date')
    });
});
app.put('/api/backup/schedule', async (req, res) => {
    try {
        const b = req.body || {};
        const hour = Math.max(0, Math.min(23, parseInt(b.hour, 10) || 0));
        const retention = Math.max(1, Math.min(90, parseInt(b.retention, 10) || 14));
        await setSettingValue('backup_schedule_enabled', b.enabled ? '1' : '0');
        await setSettingValue('backup_schedule_hour', String(hour));
        await setSettingValue('backup_retention', String(retention));
        res.json({ success: true, enabled: !!b.enabled, hour, retention });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
// جدولة داخلية: فحص كل نصف ساعة، نسخة يومية في الساعة المضبوطة،
// وتنظيف ما زاد عن الاحتفاظ. بلا أي خدمة خارجية.
async function runScheduledBackupIfDue() {
    try {
        if ((await getSettingValue('backup_schedule_enabled')) !== '1') return;
        const hour = parseInt(await getSettingValue('backup_schedule_hour'), 10) || 2;
        const now = new Date();
        const today = now.toISOString().slice(0, 10);
        if (now.getHours() < hour) return;
        if ((await getSettingValue('backup_last_run_date')) === today) return;
        await writeBackupArchiveFile('backup');
        await setSettingValue('backup_last_run_date', today);
        const retention = parseInt(await getSettingValue('backup_retention'), 10) || 14;
        const files = fs.readdirSync(backupsDir)
            .filter(f => f.startsWith('backup-') && f.endsWith('.json')).sort().reverse();
        for (const old of files.slice(retention)) {
            try { fs.unlinkSync(path.join(backupsDir, old)); } catch (e) { }
        }
    } catch (e) { console.warn('Scheduled backup failed:', e.message); }
}
setInterval(runScheduledBackupIfDue, 30 * 60 * 1000);

// --- تحديث آمن: فحص ومقارنة وخطوات فقط، لا تحديث صامت أبدًا ---
function compareVersions(a, b) {
    const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
    }
    return 0;
}
app.post('/api/system/update-check', async (req, res) => {
    const available = String((req.body && req.body.available_version) || '').trim();
    if (!/^\d+\.\d+\.\d+$/.test(available)) {
        return res.status(400).json({ success: false, message: 'رقم الإصدار المتاح بصيغة x.y.z مطلوب' });
    }
    const updateAvailable = compareVersions(APP_VERSION, available) < 0;
    res.json({
        success: true, current_version: APP_VERSION, available_version: available,
        update_available: updateAvailable,
        steps: updateAvailable ? [
            'خذ نسخة احتياطية مؤرشفة كاملة من الإعدادات وتأكد من تنزيلها خارج الجهاز',
            'أوقف التشغيل خارج وقت العمل، ثم استبدل ملفات الإصدار الجديد دون لمس قاعدة البيانات وملفات الرفع',
            'شغّل السيستم وراقب سجل التهيئة: ترحيلات القاعدة تعمل تلقائيًا عند الإقلاع',
            'اختبر الدخول وفاتورة تجريبية والصندوق قبل استئناف العمل',
            'عند أي مشكلة: أعد ملفات الإصدار السابق واستعد النسخة الاحتياطية'
        ] : []
    });
});

// مسار مزامنة واسترجاع البيانات الأولية (الموظفين والعملاء والخدمات) من ملف SQLite
app.post(['/api/admin/sync-seed-data', '/api/backup/sync-seed'], async (req, res) => {
    try {
        if (isMySQL) {
            await autoMigrateFromSqliteIfEmpty();
            res.json({ success: true, message: "تمت مزامنة كافة بيانات الموظفين والعملاء بنجاح إلى MySQL 🚀" });
        } else {
            res.json({ success: true, message: "أنت تعمل بالفعل على قاعدة بيانات SQLite المحلية." });
        }
    } catch (e) {
        console.error("Sync Error:", e);
        res.status(500).json({ success: false, message: "خطأ في المزامنة: " + e.message });
    }
});

// ==========================
// 🔐 مصادقة المستخدمين
// ==========================
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ message: "اسم المستخدم وكلمة المرور مطلوبان" });
    }
    try {
        const user = await dbGet(`
            SELECT u.*, e.name AS employee_name, e.id AS employee_id, e.section_id, s.name AS section_name,
                   COALESCE(s.can_inspect, 0) AS can_inspect,
                   COALESCE(s.can_job_orders, 0) AS can_job_orders,
                   COALESCE(s.can_manage_parts, 0) AS can_manage_parts,
                   COALESCE(s.can_view_income, 1) AS can_view_income,
                   COALESCE(s.can_withdraw, 1) AS can_withdraw,
                   NULL AS section_permissions
            FROM users u
            LEFT JOIN employees e ON u.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE u.username = ?
        `, [String(username).trim()]);

        if (user) {
            let passwordMatch = false;
            // التحقق إما عبر bcrypt أو النص الصريح (للتوافق الرجعي التلقائي الفوري)
            if (user.password && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'))) {
                passwordMatch = bcrypt.compareSync(String(password).trim(), user.password);
            } else if (user.password === String(password).trim()) {
                passwordMatch = true;
                // ترقية كلمة المرور تلقائياً إلى bcrypt بأمان في قاعدة البيانات
                try {
                    const hashed = bcrypt.hashSync(String(password).trim(), 10);
                    await dbRun('UPDATE users SET password = ? WHERE id = ?', [hashed, user.id]);
                } catch (e) {
                    console.warn('⚠️ تعذر ترقية كلمة المرور إلى bcrypt:', e.message);
                }
            }

            if (passwordMatch) {
                // حذف كلمة المرور قبل الإرسال للواجهة
                delete user.password;
                user.role = normalizeRole(user.role, user.section_name);
                return res.json({
                    message: "تم تسجيل الدخول بنجاح",
                    ...user,
                    must_change_password: user.must_change_password ? 1 : 0,
                    token: signAuthToken(user)
                });
            }
        }
        res.status(401).json({ message: "اسم المستخدم أو كلمة المرور غير صحيحة" });
    } catch (error) {
        console.error("Login Error:", error);
        res.status(500).json({ message: "خطأ في الخادم: " + (error && error.message ? error.message : "") });
    }
});

// تغيير كلمة مرور المستخدم الحالي (إلزامي عند أول دخول للمدير الافتراضي)
app.post('/api/change-password', async (req, res) => {
    const { current_password, new_password } = req.body || {};
    if (!current_password || !new_password) {
        return res.status(400).json({ success: false, message: "كلمة المرور الحالية والجديدة مطلوبتان" });
    }
    if (String(new_password).trim().length < 8) {
        return res.status(400).json({ success: false, message: "كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل" });
    }
    if (String(new_password).trim() === String(current_password).trim()) {
        return res.status(400).json({ success: false, message: "كلمة المرور الجديدة يجب أن تختلف عن الحالية" });
    }
    try {
        const user = await dbGet(`SELECT u.*, s.name AS section_name FROM users u LEFT JOIN employees e ON u.employee_id = e.id LEFT JOIN sections s ON e.section_id = s.id WHERE u.id = ?`, [req.authUser.sub]);
        if (!user) {
            return res.status(401).json({ success: false, message: "غير مصرح: يلزم تسجيل الدخول" });
        }
        let currentMatch = false;
        if (user.password && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'))) {
            currentMatch = bcrypt.compareSync(String(current_password).trim(), user.password);
        } else {
            currentMatch = user.password === String(current_password).trim();
        }
        if (!currentMatch) {
            return res.status(401).json({ success: false, message: "كلمة المرور الحالية غير صحيحة" });
        }
        const hashed = bcrypt.hashSync(String(new_password).trim(), 10);
        await dbRun('UPDATE users SET password = ?, must_change_password = 0 WHERE id = ?', [hashed, user.id]);
        user.must_change_password = 0;
        delete user.password;
        return res.json({
            success: true,
            message: "تم تغيير كلمة المرور بنجاح",
            must_change_password: 0,
            token: signAuthToken(user)
        });
    } catch (error) {
        console.error("Change Password Error:", error);
        res.status(500).json({ success: false, message: "خطأ في الخادم" });
    }
});

// ==========================
// 👥 إدارة الموظفين (Admin)
// ==========================

// إضافة موظف جديد
app.post('/api/employees', async (req, res) => {
    const { name, section_id, target, base_salary, username, password, hide_income, bank_name, role, specialty, commission_rate } = req.body;
    const cleanSpecialty = ['mechanic','inspection','electrical','other'].includes(specialty) ? specialty : null;
    // الدور يُعيَّن عند إنشاء الحساب الشخصي؛ منح admin للمدير فقط منعًا للتصعيد
    const newRole = ['reception', 'technician'].includes(role) ? role : (role === 'admin' ? 'admin' : 'technician');
    if (newRole === 'admin' && normalizeRole(req.authUser && req.authUser.role) !== 'admin') {
        return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'منح دور المدير للمدير فقط' });
    }
    if (!name || !name.trim()) {
        return res.status(400).json({ message: "اسم الموظف مطلوب." });
    }
    try {
        const cleanName = name.trim();
        let cleanUsername = (username && String(username).trim()) ? String(username).trim().toLowerCase() : '';
        if (!cleanUsername) {
            cleanUsername = cleanName.split(/[\s-_]+/)[0].toLowerCase().replace(/[^a-z0-9]/gi, '');
            if (!cleanUsername) cleanUsername = 'user';
        }

        // التأكد من عدم تكرار اسم المستخدم
        let finalUsername = cleanUsername;
        let counter = 1;
        while (await dbGet('SELECT id FROM users WHERE username = ?', [finalUsername])) {
            finalUsername = cleanUsername + counter;
            counter++;
        }

        const cleanPassword = (password && String(password).trim()) ? String(password).trim() : '1234';
        const hashedPassword = bcrypt.hashSync(cleanPassword, 10);

        // 1. إضافة الموظف
        const empResult = await dbRun(
            `INSERT INTO employees (name, section_id, target, base_salary, hide_income, bank_name, specialty, commission_rate, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [cleanName, section_id || 1, parseFloat(target) || 0, parseFloat(base_salary) || 0, hide_income || 0, bank_name || 'كاش', cleanSpecialty,
             normalizeRole(req.authUser && req.authUser.role) === 'admin' ? (parseFloat(commission_rate) || 0) : 0]
        );
        const employee_id = empResult.insertId || empResult.lastID;

        // 2. إنشاء حساب المستخدم
        await dbRun(
            `INSERT INTO users (employee_id, username, password, role) VALUES (?, ?, ?, ?)`, 
            [employee_id, finalUsername, hashedPassword, newRole]
        );

        res.status(201).json({ 
            success: true,
            message: "تمت إضافة الموظف وإنشاء حسابه بنجاح", 
            id: employee_id,
            username: finalUsername,
            role: newRole 
        });
    } catch (error) {
        if (error.code === 'SQLITE_CONSTRAINT' || error.code === 'ER_DUP_ENTRY' || error.errno === 1062) {
            return res.status(409).json({ message: "اسم المستخدم موجود بالفعل." });
        }
        console.error("Add Employee Error:", error);
        res.status(500).json({ message: "خطأ في إضافة الموظف: " + error.message });
    }
});

// تحديث بيانات موظف


// إشعارات Push للجوال عبر Web Push
const webpush = require('./push-internal');
async function ensureVapid() {
    if (!webpush) return null;
    const settings = await getSettingsMap();
    let pub = settings.vapid_public_key, priv = settings.vapid_private_key;
    if (!pub || !priv) {
        const keys = webpush.generateVAPIDKeys();
        pub = keys.publicKey; priv = keys.privateKey;
        await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_public_key', ?)`, [pub]);
        await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_private_key', ?)`, [priv]);
    }
    webpush.setVapidDetails('mailto:admin@kayan.dev', pub, priv);
    return pub;
}
async function sendPushToEmployee(employeeId, title, body) {
    if (!webpush) return;
    try {
        await ensureVapid();
        await dbRun(`CREATE TABLE IF NOT EXISTS push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER, endpoint TEXT UNIQUE, subscription TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        const subs = await dbAll(`SELECT * FROM push_subscriptions WHERE employee_id = ?`, [employeeId]);
        for (const sub of subs || []) {
            try {
                await webpush.sendNotification(JSON.parse(sub.subscription), JSON.stringify({ title, body, url: '/employee.html' }));
            } catch (e) {
                if (e.statusCode === 404 || e.statusCode === 410) await dbRun(`DELETE FROM push_subscriptions WHERE id = ?`, [sub.id]).catch(() => {});
            }
        }
    } catch (e) { /* push لا يعطل العملية */ }
}
app.get('/api/push/public-key', async (req, res) => {
    const pub = await ensureVapid().catch(() => null);
    res.json({ success: !!pub, publicKey: pub });
});
app.post('/api/push/subscribe', async (req, res) => {
    try {
        const employeeId = req.body.employee_id;
        const subscription = req.body.subscription;
        if (!employeeId || !subscription || !subscription.endpoint) return res.status(400).json({ success: false, message: 'بيانات الاشتراك ناقصة' });
        await dbRun(`CREATE TABLE IF NOT EXISTS push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER, endpoint TEXT UNIQUE, subscription TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        await dbRun(`INSERT OR REPLACE INTO push_subscriptions (employee_id, endpoint, subscription) VALUES (?, ?, ?)`, [employeeId, subscription.endpoint, JSON.stringify(subscription)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// إشعار موظف عند تحديث أي معلومة تخصه
async function notifyEmployee(employeeId, title, message) {
    try {
        await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('employee', ?, ?, ?, 'info')`, [employeeId, title, message]);
    } catch (e) { /* الإشعار لا يعطل العملية */ }
    sendPushToEmployee(employeeId, title, message);
}

app.put('/api/employees/:id', async (req, res) => {
    const { id } = req.params;
    const { name, section_id, target, base_salary, username, password, hide_income, bank_name, role, specialty, commission_rate } = req.body;
    const cleanSpecialty = ['mechanic','inspection','electrical','other'].includes(specialty) ? specialty : null;
    const requesterIsAdmin = normalizeRole(req.authUser && req.authUser.role) === 'admin';
    if (role === 'admin' && !requesterIsAdmin) {
        return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'منح دور المدير للمدير فقط' });
    }
    // نسبة العمولة يضبطها المدير فقط؛ محاولة تغييرها من غيره تُرفض صراحة
    if (commission_rate !== undefined && !requesterIsAdmin) {
        const cur = await dbGet('SELECT commission_rate FROM employees WHERE id = ?', [id]).catch(() => null);
        if (!cur || Math.abs((parseFloat(cur.commission_rate) || 0) - (parseFloat(commission_rate) || 0)) > 0.0001) {
            return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'نسبة عمولة الفني يضبطها المدير فقط' });
        }
    }
    const targetUser = await dbGet('SELECT id, role FROM users WHERE employee_id = ? LIMIT 1', [id]).catch(() => null);
    if (targetUser && normalizeRole(targetUser.role) === 'admin' && !requesterIsAdmin) {
        return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'حساب المدير لا يعدّله إلا المدير' });
    }

    try {
        const cleanName = name ? name.trim() : '';
        const beforeEmp = await dbGet('SELECT name, target, base_salary, bank_name, specialty, commission_rate FROM employees WHERE id = ?', [id]).catch(() => null);

        // 1. تحديث بيانات الموظف
        await dbRun(
            `UPDATE employees SET name = ?, section_id = ?, target = ?, base_salary = ?, hide_income = ?, bank_name = ?, specialty = COALESCE(?, specialty), commission_rate = COALESCE(?, commission_rate) WHERE id = ?`,
            [cleanName, section_id || 1, parseFloat(target) || 0, parseFloat(base_salary) || 0, hide_income || 0, bank_name || 'كاش', cleanSpecialty,
             commission_rate !== undefined ? (parseFloat(commission_rate) || 0) : null, id]
        );
        if (beforeEmp) {
            const changes = [];
            if (cleanName && cleanName !== beforeEmp.name) changes.push('الاسم');
            if (Math.abs((parseFloat(target)||0) - (parseFloat(beforeEmp.target)||0)) > 0.001) changes.push('التارجت إلى ' + (parseFloat(target)||0));
            if (Math.abs((parseFloat(base_salary)||0) - (parseFloat(beforeEmp.base_salary)||0)) > 0.001) changes.push('الراتب الأساسي إلى ' + (parseFloat(base_salary)||0));
            if (bank_name && bank_name !== beforeEmp.bank_name) changes.push('البنك إلى ' + bank_name);
            if (cleanSpecialty && cleanSpecialty !== beforeEmp.specialty) changes.push('التخصص');
            if (commission_rate !== undefined && Math.abs((parseFloat(commission_rate)||0) - (parseFloat(beforeEmp.commission_rate)||0)) > 0.0001) changes.push('نسبة العمولة إلى ' + (parseFloat(commission_rate)||0) + '%');
            if (password && String(password).trim()) changes.push('كلمة المرور');
            if (changes.length) await notifyEmployee(id, 'تم تحديث بياناتك', 'تم تحديث: ' + changes.join('، '));
        }

        // 2. تحديث أو إنشاء حساب المستخدم
        let cleanUsername = (username && String(username).trim()) ? String(username).trim().toLowerCase() : '';
        const userCheck = await dbGet('SELECT id, username, password, role FROM users WHERE employee_id = ? LIMIT 1', [id]);

        if (userCheck) {
            // التحقق من تكرار اسم المستخدم إذا تم تغييره
            if (cleanUsername && cleanUsername !== userCheck.username.toLowerCase()) {
                const duplicate = await dbGet('SELECT id FROM users WHERE username = ? AND id != ?', [cleanUsername, userCheck.id]);
                if (duplicate) {
                    return res.status(409).json({ message: "اسم المستخدم هذا مسجل بالفعل لموظف آخر." });
                }
            } else if (!cleanUsername) {
                cleanUsername = userCheck.username;
            }

            // كلمة المرور: إذا تم إدخال كلمة مرور جديدة يتم تشفيرها، وإلا يتم الحفاظ على السابقة
            let finalPassword = userCheck.password || bcrypt.hashSync('1234', 10);
            if (password && String(password).trim()) {
                finalPassword = bcrypt.hashSync(String(password).trim(), 10);
            }

            const updatedRole = ['reception', 'technician', 'admin'].includes(role) ? role : userCheck.role;
            await dbRun(`UPDATE users SET username = ?, password = ?, role = ? WHERE id = ?`, [cleanUsername, finalPassword, updatedRole, userCheck.id]);
        } else {
            // لم يكن للموظف حساب سابق -> إنشاء حساب فوري له
            if (!cleanUsername) {
                cleanUsername = cleanName.split(/[\s-_]+/)[0].toLowerCase().replace(/[^a-z0-9]/gi, '');
                if (!cleanUsername) cleanUsername = 'user' + id;
            }

            let finalUsername = cleanUsername;
            let counter = 1;
            while (await dbGet('SELECT id FROM users WHERE username = ?', [finalUsername])) {
                finalUsername = cleanUsername + counter;
                counter++;
            }

            const rawPassword = (password && String(password).trim()) ? String(password).trim() : '1234';
            const finalPassword = bcrypt.hashSync(rawPassword, 10);

            await dbRun(
                `INSERT INTO users (employee_id, username, password, role) VALUES (?, ?, ?, ?)`, 
                [id, finalUsername, finalPassword, ['reception', 'technician', 'admin'].includes(role) ? role : 'technician']
            );
        }

        res.json({ success: true, message: "تم تحديث بيانات الموظف وحسابه بنجاح" });
    } catch (error) {
        if (error.code === 'SQLITE_CONSTRAINT' || error.code === 'ER_DUP_ENTRY' || error.errno === 1062) {
            return res.status(409).json({ message: "اسم المستخدم موجود بالفعل." });
        }
        console.error("Update Employee Error:", error);
        res.status(500).json({ message: "خطأ في تحديث بيانات الموظف: " + error.message });
    }
});

// حذف/تعطيل موظف (Soft Delete)
app.delete('/api/employees/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const targetUser = await dbGet('SELECT role FROM users WHERE employee_id = ? LIMIT 1', [id]);
        if (targetUser && normalizeRole(targetUser.role) === 'admin' && normalizeRole(req.authUser && req.authUser.role) !== 'admin') {
            return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'حساب المدير لا يحذفه إلا المدير' });
        }
        // حذف جميع البيانات المرتبطة بالموظف أولاً (Hard Delete)
        await dbRun(`DELETE FROM entries WHERE employee_id = ?`, [id]);
        await dbRun(`DELETE FROM withdrawals WHERE employee_id = ?`, [id]);
        await dbRun(`DELETE FROM absences WHERE employee_id = ?`, [id]);
        await dbRun(`DELETE FROM users WHERE employee_id = ?`, [id]);

        // أخيراً حذف الموظف
        await dbRun(`DELETE FROM employees WHERE id = ?`, [id]);

        res.json({ message: "تم حذف الموظف وجميع بياناته بنجاح" });
    } catch (error) {
        console.error("Delete Employee Error:", error);
        res.status(500).json({ message: "خطأ في حذف الموظف" });
    }
});

// جلب جميع الموظفين مع ملخص الأداء
// ==========================================
// SECTIONS MANAGEMENT ENDPOINTS
// ==========================================

app.get('/api/sections', async (req, res) => {
    try {
        const sections = await dbAll('SELECT * FROM sections ORDER BY id ASC');
        res.json(sections);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed to fetch sections' });
    }
});

app.post('/api/sections', async (req, res) => {
    try {
        const { name, shift_start, shift_end, can_view_income, can_withdraw, can_inspect, can_job_orders, can_manage_parts, permissions, target_enabled, target_type, target_percent, default_target } = req.body;
        if (!name || !name.trim()) return res.status(400).json({ message: 'اسم القسم مطلوب' });
        const cleanName = name.trim();
        const existing = await dbGet('SELECT id FROM sections WHERE name = ?', [cleanName]);
        if (existing) return res.status(400).json({ message: 'يوجد قسم مسجل بهذا الاسم مسبقاً' });

        const result = await dbRun(
            `INSERT INTO sections (name, shift_start, shift_end, can_view_income, can_withdraw, can_inspect, can_job_orders, can_manage_parts, permissions, target_enabled, target_type, target_percent, default_target)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                cleanName,
                shift_start || '08:00',
                shift_end || '18:00',
                can_view_income !== undefined ? (can_view_income ? 1 : 0) : 1,
                can_withdraw !== undefined ? (can_withdraw ? 1 : 0) : 1,
                can_inspect !== undefined ? (can_inspect ? 1 : 0) : 0,
                can_job_orders !== undefined ? (can_job_orders ? 1 : 0) : 0,
                can_manage_parts !== undefined ? (can_manage_parts ? 1 : 0) : 0,
                typeof permissions === 'object' ? JSON.stringify(permissions) : (permissions || null),
                target_enabled !== undefined ? (target_enabled ? 1 : 0) : 1,
                target_type || 'percentage',
                target_percent !== undefined ? parseFloat(target_percent) : 100,
                default_target !== undefined ? parseFloat(default_target) : 0
            ]
        );
        res.json({ success: true, id: result.insertId || result.lastID, message: 'تمت إضافة القسم بنجاح' });
    } catch (e) {
        console.error(e);
        res.status(500).json({ message: 'فشل إضافة القسم: ' + e.message });
    }
});

app.put('/api/sections/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name, shift_start, shift_end, can_view_income, can_withdraw, can_inspect, can_job_orders, can_manage_parts, permissions, target_enabled, target_type, target_percent, default_target } = req.body;
        if (!name || !name.trim()) return res.status(400).json({ message: 'اسم القسم مطلوب' });
        const cleanName = name.trim();

        const duplicate = await dbGet('SELECT id FROM sections WHERE name = ? AND id != ?', [cleanName, id]);
        if (duplicate) return res.status(400).json({ message: 'يوجد قسم آخر بنفس هذا الاسم' });

        await dbRun(
            `UPDATE sections SET
                name = ?,
                shift_start = COALESCE(?, shift_start),
                shift_end = COALESCE(?, shift_end),
                can_view_income = ?,
                can_withdraw = ?,
                can_inspect = ?,
                can_job_orders = ?,
                can_manage_parts = ?,
                permissions = ?,
                target_enabled = ?,
                target_type = ?,
                target_percent = ?,
                default_target = ?
             WHERE id = ?`,
            [
                cleanName,
                shift_start || '08:00',
                shift_end || '18:00',
                can_view_income !== undefined ? (can_view_income ? 1 : 0) : 1,
                can_withdraw !== undefined ? (can_withdraw ? 1 : 0) : 1,
                can_inspect !== undefined ? (can_inspect ? 1 : 0) : 0,
                can_job_orders !== undefined ? (can_job_orders ? 1 : 0) : 0,
                can_manage_parts !== undefined ? (can_manage_parts ? 1 : 0) : 0,
                typeof permissions === 'object' ? JSON.stringify(permissions) : (permissions || null),
                target_enabled !== undefined ? (target_enabled ? 1 : 0) : 1,
                target_type || 'percentage',
                target_percent !== undefined ? parseFloat(target_percent) : 100,
                default_target !== undefined ? parseFloat(default_target) : 0,
                id
            ]
        );
        res.json({ success: true, message: 'تم حفظ وتحديث بيانات وصلاحيات القسم بنجاح' });
    } catch (e) {
        console.error(e);
        res.status(500).json({ message: 'فشل تعديل القسم: ' + e.message });
    }
});

app.delete('/api/sections/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const inUse = await dbGet('SELECT COUNT(*) as count FROM employees WHERE section_id = ?', [id]);
        if (inUse && inUse.count > 0) {
            return res.status(400).json({ message: 'لا يمكن حذف القسم لوجود موظفين مرتبطين به' });
        }
        await dbRun('DELETE FROM sections WHERE id = ?', [id]);
        res.json({ success: true });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed to delete section' });
    }
});

// ==========================================
// 🏦 BANKS MANAGEMENT ENDPOINTS (إدارة البنوك)
// ==========================================

app.get('/api/banks', async (req, res) => {
    try {
        let banks = await dbAll('SELECT * FROM banks ORDER BY id ASC');
        if (!banks || banks.length === 0) {
            const defaultBanks = ['الاهلي', 'الراجحي', 'بنوك محلية', 'كاش'];
            for (const bName of defaultBanks) {
                await dbRun('INSERT IGNORE INTO banks (name) VALUES (?)', [bName]);
            }
            banks = await dbAll('SELECT * FROM banks ORDER BY id ASC');
        }
        res.json(banks);
    } catch (e) {
        console.error('Error fetching banks:', e);
        res.status(500).json({ error: 'Failed to fetch banks' });
    }
});

app.post('/api/banks', async (req, res) => {
    try {
        const { name } = req.body;
        if (!name || !name.trim()) return res.status(400).json({ message: 'اسم البنك مطلوب' });
        const cleanName = name.trim();
        
        const existing = await dbGet('SELECT id FROM banks WHERE name = ?', [cleanName]);
        if (existing) {
            return res.status(400).json({ message: 'هذا البنك مسجل بالفعل مسبقاً' });
        }

        const result = await dbRun('INSERT INTO banks (name) VALUES (?)', [cleanName]);
        res.json({ success: true, id: result.insertId || result.lastID, name: cleanName, message: 'تمت إضافة البنك بنجاح' });
    } catch (e) {
        console.error('Error adding bank:', e);
        res.status(500).json({ message: 'فشل إضافة البنك: ' + e.message });
    }
});

app.put('/api/banks/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name } = req.body;
        if (!name || !name.trim()) return res.status(400).json({ message: 'اسم البنك مطلوب' });
        const cleanName = name.trim();

        const oldBank = await dbGet('SELECT name FROM banks WHERE id = ?', [id]);
        if (!oldBank) {
            return res.status(404).json({ message: 'البنك غير موجود' });
        }

        const duplicate = await dbGet('SELECT id FROM banks WHERE name = ? AND id != ?', [cleanName, id]);
        if (duplicate) {
            return res.status(400).json({ message: 'يوجد بنك آخر بنفس هذا الاسم' });
        }

        await dbRun('UPDATE banks SET name = ? WHERE id = ?', [cleanName, id]);

        // تحديث الموظفين المرتبطين بالاسم القديم
        if (oldBank.name !== cleanName) {
            await dbRun('UPDATE employees SET bank_name = ? WHERE bank_name = ?', [cleanName, oldBank.name]);
        }

        res.json({ success: true, message: 'تم تعديل اسم البنك وتحديث سجلات الموظفين بنجاح' });
    } catch (e) {
        console.error('Error updating bank:', e);
        res.status(500).json({ message: 'فشل تعديل البنك: ' + e.message });
    }
});

app.delete('/api/banks/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const bank = await dbGet('SELECT name FROM banks WHERE id = ?', [id]);
        if (!bank) {
            return res.status(404).json({ message: 'البنك غير موجود' });
        }

        // تحويل الموظفين المرتبطين إلى كاش لتفادي بقاء أسماء مفقودة
        await dbRun("UPDATE employees SET bank_name = 'كاش' WHERE bank_name = ?", [bank.name]);
        await dbRun('DELETE FROM banks WHERE id = ?', [id]);

        res.json({ success: true, message: 'تم حذف البنك بنجاح' });
    } catch (e) {
        console.error('Error deleting bank:', e);
        res.status(500).json({ message: 'فشل حذف البنك: ' + e.message });
    }
});

app.get('/api/employees', async (req, res) => {
    try {
        const employees = await dbAll(`
            SELECT
                e.id,
                e.name,
                e.target,
                e.base_salary, e.target_amount, e.deposit_amount, e.total_withdrawals, e.remaining_salary, e.net_remaining, e.salary_period, e.absence_deduction_amount, e.last_sync_at,
                e.hide_income,
                e.section_id,
                e.bank_name,
                e.is_active,
                s.name AS section_name,
                u.username,
                u.role,
                (COALESCE((SELECT SUM(iit.net_income) FROM inspection_item_technicians iit
                    JOIN inspections i ON i.id = iit.inspection_id
                    WHERE iit.technician_id = e.id
                      AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')), 0)
                + COALESCE((SELECT SUM(ii.technician_net_income) FROM inspection_items ii
                    JOIN inspections i ON i.id = ii.inspection_id
                    WHERE ii.technician_id = e.id AND ii.item_type = 'labor'
                      AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                      AND NOT EXISTS (SELECT 1 FROM inspection_item_technicians x
                                      WHERE x.inspection_item_id = ii.id)), 0)
                - COALESCE((SELECT SUM(cni.technician_income_reversal) FROM credit_note_items cni
                    WHERE cni.technician_id = e.id AND cni.item_type = 'labor'), 0)
                + COALESCE((SELECT SUM(income) FROM entries WHERE employee_id = e.id), 0)) AS total_income,
                (SELECT COALESCE(SUM(amount), 0) FROM withdrawals WHERE employee_id = e.id AND status = 'approved') AS total_withdrawal
            FROM employees e
            LEFT JOIN sections s ON e.section_id = s.id
            LEFT JOIN (
                SELECT employee_id, MIN(username) AS username, MIN(role) AS role 
                FROM users 
                WHERE employee_id IS NOT NULL 
                GROUP BY employee_id
            ) u ON e.id = u.employee_id
            WHERE e.is_active = 1
            ORDER BY e.id
        `);
        for (const e of employees) {
            e.salary_period = await currentSalaryPeriod(e.id, e.salary_period);
            const row = await dbGet(`SELECT COALESCE(SUM(amount), 0) AS total FROM withdrawals
                WHERE employee_id = ? AND status = 'approved' AND substr(date, 1, 7) = ?`, [e.id, e.salary_period]);
            e.total_withdrawal = Number(row?.total) || 0;
            e.total_withdrawals = e.total_withdrawal;
            e.net_remaining = Math.max(0, (Number(e.base_salary) || 0) - e.total_withdrawal
                - (Number(e.absence_deduction_amount) || 0) - (Number(e.deposit_amount) || 0) + (Number(e.target_amount) || 0));
        }
        res.json(employees);
    } catch (error) {
        console.error("Fetch Employees Error:", error);
        res.status(500).json({ message: "خطأ في جلب بيانات الموظفين" });
    }
});

// ==========================
// 📊 معالج الاستيراد الذكي لملفات الموظفين والرواتب (Smart Excel Parser)
// ==========================
function cleanArabicText(str) {
    return String(str || '')
        .trim()
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي');
}

async function handleSmartEmployeeImport(filePath) {
    const wb = xlsx.readFile(filePath, { cellStyles: true });
    let tableSheet = null;
    let matrixSheet = null;

    for (const sheetName of wb.SheetNames) {
        const ws = wb.Sheets[sheetName];
        const data = xlsx.utils.sheet_to_json(ws, { header: 1 });
        if (!data || data.length === 0) continue;

        const row1 = (data[0] || []).map(c => cleanArabicText(c));
        const row2 = (data[1] || []).map(c => cleanArabicText(c));

        const hasNameHeader = row1.some(c => /اسم|name/i.test(c) && !/مستخدم/i.test(c)) || row2.some(c => /اسم|name/i.test(c) && !/مستخدم/i.test(c));
        const hasSectionHeader = row1.some(c => /قسم|section|dept/i.test(c)) || row2.some(c => /قسم|section|dept/i.test(c));

        if (hasNameHeader && (hasSectionHeader || row1.some(c => /راتب|salary|هدف|تارجت|تارقت|target/i.test(c)))) {
            tableSheet = { name: sheetName, data, headerRowIdx: row1.some(c => /اسم|name/i.test(c) && !/مستخدم/i.test(c)) ? 0 : 1 };
            break;
        }

        const col1Texts = data.map(r => cleanArabicText(r && (r[0] || r[1] || r[2])));
        const hasSalaryKeywords = col1Texts.some(t => /سحوبات|راتب|ايداع|صافي|متبقي|تارقت|تارجت/i.test(t));
        if (hasSalaryKeywords) {
            matrixSheet = { name: sheetName, data, ws };
        }
    }

    // سجلات الموظفين الحالية (نشطين وغير نشطين لمنع أي تكرار)
    const allEmployees = await dbAll("SELECT id, name, section_id, is_active FROM employees");
    const existingNamesMap = new Map();
    allEmployees.forEach(e => {
        existingNamesMap.set(cleanArabicText(e.name), e);
        const normKey = getNormalizedEmployeeKey(e.name);
        if (normKey) existingNamesMap.set(normKey, e);
    });

    const existingUsers = await dbAll("SELECT username FROM users");
    const existingUsernames = new Set(existingUsers.map(u => String(u.username).toLowerCase()));

    // كاش ومطابقة الأقسام أو إنشاؤها تلقائياً
    const sectionCache = new Map();
    const dbSections = await dbAll("SELECT id, name FROM sections");
    dbSections.forEach(s => sectionCache.set(cleanArabicText(s.name), s.id));

    let createdSectionsCount = 0;
    const getOrCreateSectionId = async (sectionName) => {
        const cleanSec = cleanArabicText(sectionName || 'عام');
        if (!cleanSec) return dbSections[0]?.id || 1;
        if (sectionCache.has(cleanSec)) return sectionCache.get(cleanSec);

        for (const [sName, sId] of sectionCache.entries()) {
            if (sName.includes(cleanSec) || cleanSec.includes(sName)) {
                return sId;
            }
        }

        // إنشاء قسم جديد تلقائياً
        const rawName = String(sectionName).trim() || 'قسم عام';
        try {
            const res = await dbRun("INSERT INTO sections (name, shift_start, shift_end, can_view_income, can_withdraw) VALUES (?, '08:00', '18:00', 1, 1)", [rawName]);
            const newId = res.insertId || res.lastID;
            if (newId) {
                sectionCache.set(cleanSec, newId);
                createdSectionsCount++;
                return newId;
            }
        } catch (e) {
            console.warn('Auto create section warning:', e.message);
        }
        return dbSections[0]?.id || 1;
    };

    let addedCount = 0;
    let updatedCount = 0;

    if (tableSheet) {
        // --- النمط 1: جدول موظفين مباشر (مثل موظفين.xlsx) ---
        const headerRow = tableSheet.data[tableSheet.headerRowIdx].map(c => cleanArabicText(c));
        const headers = {};
        headerRow.forEach((h, idx) => {
            if (/اسم|name/i.test(h) && !/مستخدم/i.test(h)) headers.name = idx;
            else if (/قسم|section|dept/i.test(h)) headers.section = idx;
            else if (/هدف|تارجت|تارقت|target/i.test(h)) headers.target = idx;
            else if (/راتب|salary|اساس|base/i.test(h)) headers.salary = idx;
            else if (/مستخدم|دخول|user/i.test(h)) headers.username = idx;
            else if (/مرور|password|pass/i.test(h)) headers.password = idx;
            else if (/بنك|bank/i.test(h)) headers.bank = idx;
        });

        for (let r = tableSheet.headerRowIdx + 1; r < tableSheet.data.length; r++) {
            const row = tableSheet.data[r];
            if (!row || row.length === 0) continue;
            const name = String(row[headers.name] || '').trim();
            if (!name || name.length < 2) continue;

            const cleanName = cleanArabicText(name);
            const normKey = getNormalizedEmployeeKey(name);
            const sectionRaw = headers.section !== undefined ? String(row[headers.section] || '').trim() : '';
            const section_id = await getOrCreateSectionId(sectionRaw);
            const base_salary = headers.salary !== undefined ? parseFloat(row[headers.salary]) || 0 : 0;
            const target = headers.target !== undefined ? parseFloat(row[headers.target]) || 0 : 0;
            const bank_name = headers.bank !== undefined ? String(row[headers.bank] || 'كاش').trim() : 'كاش';

            let username = headers.username !== undefined ? String(row[headers.username] || '').trim() : '';
            let password = headers.password !== undefined ? String(row[headers.password] || '').trim() : '';

            const existingEmp = existingNamesMap.get(normKey) || existingNamesMap.get(cleanName);
            if (existingEmp) {
                await dbRun(
                    `UPDATE employees SET
                        section_id = COALESCE(NULLIF(?, 0), section_id),
                        base_salary = CASE WHEN ? > 0 THEN ? ELSE base_salary END,
                        target = CASE WHEN ? > 0 THEN ? ELSE target END,
                        bank_name = COALESCE(NULLIF(?, ''), bank_name),
                        is_active = 1,
                        last_sync_at = CURRENT_TIMESTAMP
                     WHERE id = ?`,
                    [section_id, base_salary, base_salary, target, target, bank_name, existingEmp.id]
                );
                if (password) {
                    await dbRun("UPDATE users SET password = ? WHERE employee_id = ?", [password, existingEmp.id]);
                }
                updatedCount++;
            } else {
                if (!username) {
                    let baseUsername = name.split(' ')[0].toLowerCase().replace(/[^a-z0-9]/gi, '');
                    if (!baseUsername) baseUsername = 'user';
                    username = baseUsername;
                    let counter = 1;
                    while (existingUsernames.has(username.toLowerCase())) {
                        username = baseUsername + counter;
                        counter++;
                    }
                }
                existingUsernames.add(username.toLowerCase());
                if (!password) password = '1234';

                const empResult = await dbRun(
                    `INSERT INTO employees (name, section_id, target, base_salary, target_amount, hide_income, bank_name, is_active, last_sync_at)
                     VALUES (?, ?, ?, ?, ?, 0, ?, 1, CURRENT_TIMESTAMP)`,
                    [name, section_id, target, base_salary, target, bank_name || 'كاش']
                );
                const empId = empResult.insertId || empResult.lastID;
                if (empId) {
                    await dbRun(
                        `INSERT INTO users (employee_id, username, password, role) VALUES (?, ?, ?, 'employee')`,
                        [empId, username, password]
                    );
                    const newEmp = { id: empId, name };
                    existingNamesMap.set(cleanName, newEmp);
                    if (normKey) existingNamesMap.set(normKey, newEmp);
                    addedCount++;
                }
            }
        }

        try { await cleanDuplicateEmployees(); } catch (e) {}

        return {
            success: true,
            type: 'table',
            sheetName: tableSheet.name,
            message: `تم استيراد ${addedCount} موظف جديد وتحديث ${updatedCount} موظف بنجاح${createdSectionsCount > 0 ? ` (وتم إنشاء ${createdSectionsCount} قسم جديد)` : ''}.`,
            addedCount,
            updatedCount,
            createdSectionsCount
        };
    } else if (matrixSheet) {
        // --- النمط 2: مصفوفة كشف الرواتب (مثل Salaries-9.xlsx أو Salaries.xlsx) ---
        const data = matrixSheet.data;
        // صف الأسماء هو صف «التاريخ» نفسه؛ عدّ الخلايا النصية وحده كان
        // يختار صف سحوبة مؤرخًا (رقم تسلسلي + مبلغ) فينشئ موظفين وهميين
        // ولا يطابق الموظف الحقيقي، فلا يتغير حسابه بعد الاستيراد.
        let nameRowIdx = data.findIndex(row => (row || []).some(c => cleanArabicText(c) === 'التاريخ'));
        if (nameRowIdx < 0) {
            let nameCount = 0; nameRowIdx = 0;
            for (let r = 0; r < Math.min(5, data.length); r++) {
                const names = (data[r] || []).filter(c => typeof c === 'string' && c.trim().length > 1 && !/تاريخ|date/i.test(cleanArabicText(c)));
                if (names.length > nameCount) { nameCount = names.length; nameRowIdx = r; }
            }
        }

        const nameRow = data[nameRowIdx] || [];
        let ind = { b: -1, t: -1, d: -1, w: -1, r: -1, nr: -1, a: -1 };
        data.forEach((row, rowIdx) => {
            const rowText = cleanArabicText((row && (row[0] || row[1] || row[2])) || '');
            const has = (txt) => rowText.includes(txt);
            if (has('اجمالي السحوبات') || has('سحوبات') || rowText === 'السحوبات') ind.w = rowIdx;
            if (has('الراتب المتبقي') || has('اجمالي المتبقي')) ind.r = rowIdx;
            if (has('الراتب الاساسي') || has('الراتب الاستحقاق') || (has('راتب') && has('اساسي'))) ind.b = rowIdx;
            if (has('ايداع موسسه') || has('ايداع كاش') || has('ايداع')) ind.d = rowIdx;
            if (has('المتبقي الصافي') || has('الصافي') || has('صافي المتبقي')) ind.nr = rowIdx;
            if (has('خصم غياب')) ind.a = rowIdx;
            if (has('مكافاه التارقت') || has('بونص التارقت') || (has('التارقت') && rowIdx > 20) || (has('التارجت') && rowIdx > 20)) ind.t = rowIdx;
        });


        // بنود مؤرخة من المصفوفة نفسها: مسار الإعدادات/الموظفين كان
        // يحدّث الملخص المخزن فقط ولا يزامن جدول السحوبات، فبقيت
        // بنود قديمة (325) ظاهرة رغم إعادة الاستيراد. إكسل الشهر
        // هو المصدر المعتمد هنا كما في مسار المعاينة التفصيلي.
        const ws = matrixSheet.ws;
        const cellAt = (r,c) => ws ? ws[xlsx.utils.encode_cell({r,c})] : null;
        const isRedCell = c => { const rgb=c&&c.s&&c.s.font&&c.s.font.color&&c.s.font.color.rgb;
            return rgb && /FF0000|C00000|E53935/i.test(String(rgb)); };
        const excelDate = v => {
            if (typeof v === 'number' && v > 20000) {
                const d = xlsx.SSF.parse_date_code(v);
                if (d) return d.y+'-'+String(d.m).padStart(2,'0')+'-'+String(d.d).padStart(2,'0');
            }
            const m = String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})/);
            return m ? m[0] : null;
        };
        const dateCols = [];
        (data[nameRowIdx]||[]).forEach((v,c)=>{ if (cleanArabicText(v)==='التاريخ') dateCols.push(c); });
        const datedEntries = col => {
            const dateCol = [...dateCols].reverse().find(d=>d<col) ?? 0;
            const withdrawals=[], absences=[], periods={};
            for (let r=nameRowIdx+1;r<data.length;r++) {
                const date = excelDate(data[r] && data[r][dateCol]);
                if (!date) continue;
                const raw = data[r] ? data[r][col] : undefined;
                const value = Number(raw);
                const red = isRedCell(cellAt(r,col));
                if (red && (raw===undefined||raw===''||isNaN(value))) { absences.push({date,amount:0}); periods[date.slice(0,7)]=(periods[date.slice(0,7)]||0)+1; continue; }
                if (isNaN(value) || value<=0) continue;
                periods[date.slice(0,7)]=(periods[date.slice(0,7)]||0)+1;
                if (red) absences.push({date,amount:value}); else withdrawals.push({date,amount:value});
            }
            const period = Object.entries(periods).sort((a,b)=>b[1]-a[1])[0]?.[0] || null;
            return { period,
                withdrawals: period?withdrawals.filter(w=>w.date.startsWith(period)):withdrawals,
                absences: period?absences.filter(a=>a.date.startsWith(period)):absences };
        };
        const syncDated = async (empId, dated, base_salary, target_amount, deposit_amount, absence_deduction) => {
            if (!empId || !dated.period) return false;
            await dbRun(`UPDATE employees SET base_salary = CASE WHEN ? > 0 THEN ? ELSE base_salary END,
                target_amount = ?, deposit_amount = ?, absence_deduction_amount = ?, salary_period = ?,
                is_active = 1, last_sync_at = CURRENT_TIMESTAMP WHERE id = ?`,
                [base_salary, base_salary, target_amount, deposit_amount, absence_deduction, dated.period, empId]);
            await dbRun(`DELETE FROM withdrawals WHERE employee_id = ? AND substr(date, 1, 7) = ?
                AND reason LIKE 'استيراد مسير رواتب%'`, [empId, dated.period]);
            await dbRun(`DELETE FROM absences WHERE employee_id = ? AND substr(date, 1, 7) = ?
                AND reason LIKE 'غياب مستورد من مسير الرواتب%'`, [empId, dated.period]).catch(()=>{});
            for (const w of dated.withdrawals)
                await dbRun(`INSERT INTO withdrawals (employee_id, amount, reason, status, date, payment_method)
                    VALUES (?, ?, ?, 'approved', ?, 'cash')`,
                    [empId, Math.round(w.amount), 'استيراد مسير رواتب ' + dated.period, w.date]);
            for (const a of dated.absences)
                await dbRun(`INSERT INTO absences (employee_id, date, reason) VALUES (?, ?, ?)`,
                    [empId, a.date, 'غياب مستورد من مسير الرواتب ' + dated.period + ' (خلية حمراء)' + (a.amount ? ' خصم ' + a.amount : '')]).catch(()=>{});
            await syncSalaryTotals(empId, dated.period);
            return true;
        };

        for (let col = 0; col < nameRow.length; col++) {
            const rawName = String(nameRow[col] || '').trim();
            if (!rawName || rawName.length < 2 || /^\d+(\.\d+)?$/.test(rawName) || /تاريخ|date/i.test(cleanArabicText(rawName))) continue;

            const getNum = (rIdx) => {
                if (rIdx === -1 || !data[rIdx]) return 0;
                const v = parseFloat(data[rIdx][col]);
                return isNaN(v) ? 0 : v;
            };

            const base_salary = getNum(ind.b);
            const target_amount = getNum(ind.t);
            const deposit_amount = getNum(ind.d);
            const total_withdrawals = getNum(ind.w);
            const net_remaining = getNum(ind.nr) || getNum(ind.r);
            const absence_deduction = getNum(ind.a);
            const dated = datedEntries(col);

            const cleanName = cleanArabicText(rawName);
            const normKey = getNormalizedEmployeeKey(rawName);
            let matchedEmp = existingNamesMap.get(normKey) || existingNamesMap.get(cleanName);

            // لا مطابقة جزئية بالاحتواء: اسم يبدأ بآخر كان يكتب فوق حسابه.

            if (matchedEmp) {
                if (!(await syncDated(matchedEmp.id, dated, base_salary, target_amount, deposit_amount, absence_deduction))) {
                    await dbRun(
                        `UPDATE employees SET
                            base_salary = CASE WHEN ? > 0 THEN ? ELSE base_salary END,
                            target_amount = ?,
                            deposit_amount = ?,
                            total_withdrawals = ?,
                            net_remaining = ?,
                            is_active = 1,
                            last_sync_at = CURRENT_TIMESTAMP
                         WHERE id = ?`,
                        [base_salary, base_salary, target_amount, deposit_amount, total_withdrawals, net_remaining, matchedEmp.id]
                    );
                }
                updatedCount++;
            } else {
                let baseUsername = rawName.split(/[\s-_]+/)[0].toLowerCase().replace(/[^a-z0-9]/gi, '');
                if (!baseUsername) baseUsername = 'user';
                let username = baseUsername;
                let counter = 1;
                while (existingUsernames.has(username.toLowerCase())) {
                    username = baseUsername + counter;
                    counter++;
                }
                existingUsernames.add(username.toLowerCase());

                const defaultSecId = dbSections[0]?.id || 1;
                const empResult = await dbRun(
                    `INSERT INTO employees (name, section_id, target, base_salary, target_amount, deposit_amount, total_withdrawals, net_remaining, hide_income, bank_name, is_active, last_sync_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'كاش', 1, CURRENT_TIMESTAMP)`,
                    [rawName, defaultSecId, 0, base_salary, target_amount, deposit_amount, total_withdrawals, net_remaining]
                );
                const empId = empResult.insertId || empResult.lastID;
                if (empId) {
                    await dbRun(
                        `INSERT INTO users (employee_id, username, password, role) VALUES (?, ?, '1234', 'employee')`,
                        [empId, username]
                    );
                    const newEmp = { id: empId, name: rawName };
                    existingNamesMap.set(cleanName, newEmp);
                    if (normKey) existingNamesMap.set(normKey, newEmp);
                    await syncDated(empId, dated, base_salary, target_amount, deposit_amount, absence_deduction);
                    addedCount++;
                }
            }
        }

        try { await cleanDuplicateEmployees(); } catch (e) {}

        return {
            success: true,
            type: 'matrix',
            sheetName: matrixSheet.name,
            message: `تمت مزامنة بيانات الرواتب بنجاح: تحديث ${updatedCount} موظف وإضافة ${addedCount} موظف جديد.`,
            addedCount,
            updatedCount
        };
    } else {
        throw new Error('لم يتم التعرف على بنية ملف الإكسل. يرجى التأكد من اختيار ملف موظفين أو ملف رواتب صحيح.');
    }
}

// 📊 استيراد الموظفين من ملف Excel (يدعم Salaries-9.xlsx و موظفين.xlsx)
app.post(['/api/employees/import-excel', '/api/employees/import-from-salary-sheet'], upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ message: 'الرجاء رفع ملف Excel.' });
    const filePath = req.file.path;
    try {
        const result = await handleSmartEmployeeImport(filePath);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.json(result);
    } catch (error) {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        console.error('Import Excel Error:', error);
        res.status(500).json({ success: false, message: error.message || 'خطأ في معالجة الملف' });
    }
});


// جلب ملخص الأقسام
app.get('/api/sections-summary', async (req, res) => {
    try {
        const summary = await dbAll(`
            SELECT
                s.id,
                s.name,
                COUNT(e.id) AS employee_count,
                COALESCE(SUM(e.target_amount), 0) AS total_target,
                COALESCE(SUM((COALESCE((SELECT SUM(iit.net_income) FROM inspection_item_technicians iit
                    JOIN inspections i ON i.id = iit.inspection_id
                    WHERE iit.technician_id = e.id
                      AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')), 0)
                + COALESCE((SELECT SUM(ii.technician_net_income) FROM inspection_items ii
                    JOIN inspections i ON i.id = ii.inspection_id
                    WHERE ii.technician_id = e.id AND ii.item_type = 'labor'
                      AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                      AND NOT EXISTS (SELECT 1 FROM inspection_item_technicians x
                                      WHERE x.inspection_item_id = ii.id)), 0)
                - COALESCE((SELECT SUM(cni.technician_income_reversal) FROM credit_note_items cni
                    WHERE cni.technician_id = e.id AND cni.item_type = 'labor'), 0)
                + COALESCE((SELECT SUM(income) FROM entries WHERE employee_id = e.id), 0))), 0) AS total_income
            FROM sections s
            LEFT JOIN employees e ON s.id = e.section_id AND e.is_active = 1
            GROUP BY s.id, s.name
            ORDER BY s.id
        `);
        res.json(summary);
    } catch (error) {
        console.error("Fetch Sections Summary Error:", error);
        res.status(500).json({ message: "خطأ في جلب ملخص الأقسام" });
    }
});

// ==========================
// 📊 بيانات الموظف الفردية
// ==========================

// جلب إحصائيات الموظف (صفحة الموظف)


// طلب تحديث الدخل: زر صغير للموظف يتفعل إذا لم يتحدث دخله خلال يومين،
// يصل الإدارة إشعار داخلي، ولا يتكرر الطلب قبل 24 ساعة.
async function ensureIncomeUpdateRequests() {
    await dbRun(`CREATE TABLE IF NOT EXISTS income_update_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, employee_name TEXT, last_income_at DATETIME, status VARCHAR(32) DEFAULT 'pending', created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
}
function parseDbDate(v) {
    if (!v) return null;
    const str = String(v);
    const d = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str) ? str.replace(' ', 'T') + 'Z' : str);
    return isNaN(d.getTime()) ? null : d;
}
async function incomeUpdateState(employeeId) {
    await ensureIncomeUpdateRequests();
    const lastEntry = await dbGet(`SELECT MAX(created_at) AS last_at FROM entries WHERE employee_id = ?`, [employeeId]).catch(() => null);
    const lastReq = await dbGet(`SELECT MAX(created_at) AS last_at FROM income_update_requests WHERE employee_id = ?`, [employeeId]).catch(() => null);
    const now = Date.now();
    const lastIncomeAt = parseDbDate(lastEntry && lastEntry.last_at);
    const lastRequestAt = parseDbDate(lastReq && lastReq.last_at);
    const eligible = !lastIncomeAt || (now - lastIncomeAt.getTime() >= 48 * 60 * 60 * 1000);
    const cooldownUntil = lastRequestAt ? lastRequestAt.getTime() + 24 * 60 * 60 * 1000 : null;
    const canRequest = eligible && (!cooldownUntil || now >= cooldownUntil);
    return {
        income_last_updated_at: lastIncomeAt ? lastIncomeAt.toISOString() : null,
        income_update_eligible: eligible,
        income_update_can_request: canRequest,
        income_update_last_request_at: lastRequestAt ? lastRequestAt.toISOString() : null,
        income_update_next_at: (!canRequest && cooldownUntil && now < cooldownUntil) ? new Date(cooldownUntil).toISOString() : null
    };
}
app.post('/api/employee-stats/:id/income-update-request', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const myId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        if (!myId || myId !== id) return res.status(403).json({ message: 'يمكنك طلب تحديث دخلك أنت فقط' });
        const emp = await dbGet('SELECT id, name, hide_income FROM employees WHERE id = ? AND is_active = 1', [id]);
        if (!emp) return res.status(404).json({ message: 'الموظف غير موجود' });
        if (emp.hide_income == 1) return res.status(403).json({ message: 'الدخل مخفي عنك حاليًا' });
        const state = await incomeUpdateState(id);
        if (!state.income_update_eligible) return res.status(409).json({ message: 'دخلك محدث خلال اليومين الماضيين', ...state });
        if (!state.income_update_can_request) return res.status(409).json({ message: 'أرسلت طلبًا مؤخرًا، انتظر قبل إعادة الطلب', ...state });
        await dbRun(`INSERT INTO income_update_requests (employee_id, employee_name, last_income_at) VALUES (?, ?, ?)`,
            [id, emp.name, state.income_last_updated_at ? state.income_last_updated_at.replace('T', ' ').slice(0, 19) : null]);
        const lastTxt = state.income_last_updated_at ? state.income_last_updated_at.slice(0, 16).replace('T', ' ') : 'لا يوجد تحديث مسجل';
        await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('admin', 0, 'طلب تحديث دخل', ?, 'warning')`,
            [`الموظف (${emp.name}) يطلب تحديث دخله. آخر تحديث للدخل: ${lastTxt}`]).catch(() => {});
        res.status(201).json({ ok: true, message: 'تم إرسال طلب تحديث الدخل إلى الإدارة', ...(await incomeUpdateState(id)) });
    } catch (error) {
        console.error('Income update request error:', error);
        res.status(500).json({ message: 'تعذر إرسال الطلب' });
    }
});

app.put('/api/employee-stats/:id/car-color', async (req, res) => {
    try {
        const colors = ['#2563eb','#dc2626','#16a34a','#f59e0b','#9333ea','#111827','#ec4899','#0891b2'];
        const color = String((req.body && req.body.color) || '');
        if (!colors.includes(color)) return res.status(400).json({ message: 'لون غير صالح' });
        await dbRun('UPDATE employees SET target_car_color = ? WHERE id = ?', [color, req.params.id]);
        res.json({ ok: true, color });
    } catch (error) {
        console.error('Save target car color error:', error);
        res.status(500).json({ message: 'تعذر حفظ لون السيارة' });
    }
});

app.get('/api/employee-stats/:id', async (req, res) => {
    const { id } = req.params;
    try {
        // جلب بيانات الموظف والصلاحيات والوردية الخاصة بقسمه
        const info = await dbGet(`
            SELECT 
                e.*, 
                s.name AS section_name,
                COALESCE(s.can_view_income, 1) AS can_view_income,
                COALESCE(s.can_withdraw, 1) AS can_withdraw,
                COALESCE(s.can_inspect, 0) AS can_inspect,
                COALESCE(s.can_job_orders, 0) AS can_job_orders,
                COALESCE(s.can_manage_parts, 0) AS can_manage_parts,
                COALESCE(s.shift_start, '08:00') AS shift_start,
                COALESCE(s.shift_end, '18:00') AS shift_end,
                COALESCE(s.target_enabled, 1) AS section_target_enabled,
                COALESCE(s.target_type, 'percentage') AS section_target_type,
                COALESCE(s.target_percent, 100) AS section_target_percent,
                COALESCE(s.default_target, 0) AS section_default_target
            FROM employees e 
            LEFT JOIN sections s ON e.section_id = s.id 
            WHERE e.id = ? AND e.is_active = 1
        `, [id]);

        if (!info) {
            return res.status(404).json({ message: "لم يتم العثور على الموظف أو أنه غير نشط." });
        }

        // جلب إجمالي الدخل
        const totalIncomeRow = await dbGet(`SELECT
            COALESCE((SELECT SUM(income) FROM entries WHERE employee_id = ?), 0)
            + COALESCE((SELECT SUM(iit.net_income) FROM inspection_item_technicians iit
                JOIN inspections i ON i.id = iit.inspection_id
                WHERE iit.technician_id = ? AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')), 0)
            + COALESCE((SELECT SUM(ii.technician_net_income) FROM inspection_items ii
                JOIN inspections i ON i.id = ii.inspection_id
                WHERE ii.technician_id = ? AND ii.item_type = 'labor'
                  AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                  AND NOT EXISTS (SELECT 1 FROM inspection_item_technicians x WHERE x.inspection_item_id = ii.id)), 0)
            - COALESCE((SELECT SUM(cni.technician_income_reversal) FROM credit_note_items cni
                WHERE cni.technician_id = ? AND cni.item_type = 'labor'), 0) AS total_income`, [id, id, id, id]);

        const salaryPeriod = await currentSalaryPeriod(id, info.salary_period);
        info.salary_period = salaryPeriod;
        // جلب إجمالي سحوبات شهر المسير الحالي فقط (المقبولة فقط)
        const totalWithdrawalRow = await dbGet(`SELECT COALESCE(SUM(amount), 0) AS total_withdrawal FROM withdrawals WHERE employee_id = ? AND status = 'approved' AND substr(date, 1, 7) = ?`, [id, salaryPeriod]);

        // جلب جميع الإدخالات
        const entries = await dbAll(`SELECT * FROM entries WHERE employee_id = ? ORDER BY created_at DESC`, [id]);

        // جلب جميع السحوبات (مع الحالة)
        const withdrawals = await dbAll(`SELECT * FROM withdrawals WHERE employee_id = ? AND substr(date, 1, 7) = ? ORDER BY date DESC, id DESC`, [id, salaryPeriod]);

        // جلب الغيابات
        const absences = await dbAll(`SELECT * FROM absences WHERE employee_id = ? AND substr(date, 1, 7) = ? ORDER BY date DESC`, [id, salaryPeriod]);

        const isIncomeHidden = (info.hide_income == 1 || info.can_view_income === 0);
        const incomeUpdate = isIncomeHidden ? {} : await incomeUpdateState(id).catch(() => ({}));

        const permissions = {
            can_view_income: !isIncomeHidden,
            can_withdraw: info.can_withdraw !== 0,
            can_inspect: info.can_inspect == 1,
            can_job_orders: info.can_job_orders == 1,
            can_manage_parts: info.can_manage_parts == 1 || /قطع|مندوب/.test(info.section_name || ''),
            is_reception: /استقبال/.test(info.section_name || '')
        };

        res.json({
            ...info,
            info,
            permissions,
            shift_start: info.shift_start,
            shift_end: info.shift_end,
            total_income: isIncomeHidden ? -1 : totalIncomeRow.total_income,
            salary_period: salaryPeriod,
            total_withdrawal: totalWithdrawalRow.total_withdrawal,
            entries: isIncomeHidden ? [] : entries,
            withdrawals,
            absences,
            income_hidden: isIncomeHidden,
            ...incomeUpdate
        });
    } catch (error) {
        console.error("Fetch Employee Stats Error:", error);
        res.status(500).json({ message: "خطأ في جلب إحصائيات الموظف" });
    }
});

// جلب أوامر العمل والسيارات المسندة للموظف
app.get('/api/employee/:id/assigned-jobs', async (req, res) => {
    const { id } = req.params;
    try {
        const emp = await dbGet('SELECT id, name, section_id FROM employees WHERE id = ?', [id]);
        if (!emp) return res.status(404).json({ message: 'الموظف غير موجود' });

        const jobs = await dbAll(`
            SELECT 
                i.id,
                i.customer_name,
                i.customer_phone,
                i.car_type,
                i.car_color,
                i.car_model,
                i.plate_number,
                i.status,
                i.car_status,
                i.assigned_technician_id,
                i.created_at,
                COALESCE(i.final_amount, i.total_amount, 0) as grand_total,
                (SELECT COUNT(*) FROM inspection_items WHERE inspection_id = i.id) as items_count,
                (SELECT COUNT(*) FROM inspection_items WHERE inspection_id = i.id AND is_completed = 1) as approved_items_count
            FROM inspections i
            WHERE (EXISTS (SELECT 1 FROM inspection_technicians it WHERE it.inspection_id = i.id AND it.technician_id = ?)
               OR EXISTS (SELECT 1 FROM inspection_items ii WHERE ii.inspection_id = i.id AND ii.technician_id = ?))
              AND COALESCE(i.car_status, '') NOT IN ('completed', 'delivered')
              AND COALESCE(i.status, '') NOT IN ('invoiced', 'completed')
            ORDER BY i.created_at DESC
            LIMIT 30
        `, [id, id]);

        res.json(jobs || []);
    } catch (e) {
        console.error('Assigned jobs fetch error:', e);
        res.status(500).json({ error: 'Failed to fetch assigned jobs' });
    }
});

function riyadhDateStr() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
// إضافة إدخال (دخل) جديد
app.post('/api/entries', async (req, res) => {
    const { employee_id, section_id, income, details } = req.body;
    if (!employee_id || !income || income <= 0) {
        return res.status(400).json({ message: "الرجاء التأكد من إدخال الدخل بشكل صحيح." });
    }

    try {
        await dbRun(`INSERT INTO entries (employee_id, section_id, income, details, date) VALUES (?, ?, ?, ?, ?)`, [employee_id, section_id, income, details || null, riyadhDateStr()]);
        res.status(201).json({ message: "تم تسجيل الدخل بنجاح" });
    } catch (error) {
        console.error("Add Entry Error:", error);
        res.status(500).json({ message: "خطأ في تسجيل الدخل" });
    }
});

// استبدال إجمالي دخل الموظف المعروض بالمبلغ المدخل، لا الزيادة عليه:
// دخل 1000 وإدخال 2000 يصير 2000 لا 3000. نسجل فرق التسوية فقط
// حتى يبقى إجمالي الفواتير والإدخالات السابقة مساويًا للمبلغ المدخل،
// وأي فاتورة تقفل بعدها تضاف فوق هذا الإجمالي كالمعتاد.
app.post('/api/employees/:id/income', async (req, res) => {
    const { id } = req.params;
    const { details, section_id } = req.body;
    const income = Number(req.body.income);

    if (!Number.isFinite(income) || income < 0) {
        return res.status(400).json({ message: "الرجاء التأكد من إدخال الدخل بشكل صحيح." });
    }

    try {
        const emp = await dbGet('SELECT section_id FROM employees WHERE id = ?', [id]);
        if (!emp) return res.status(404).json({ message: "الموظف غير موجود" });
        const secId = section_id || emp.section_id;
        const adjustment = await withTransaction(async () => {
            const currentRow = await dbGet(`SELECT
                COALESCE((SELECT SUM(income) FROM entries WHERE employee_id = ?), 0)
                + COALESCE((SELECT SUM(iit.net_income) FROM inspection_item_technicians iit
                    JOIN inspections i ON i.id = iit.inspection_id
                    WHERE iit.technician_id = ? AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')), 0)
                + COALESCE((SELECT SUM(ii.technician_net_income) FROM inspection_items ii
                    JOIN inspections i ON i.id = ii.inspection_id
                    WHERE ii.technician_id = ? AND ii.item_type = 'labor'
                      AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                      AND NOT EXISTS (SELECT 1 FROM inspection_item_technicians x WHERE x.inspection_item_id = ii.id)), 0)
                - COALESCE((SELECT SUM(cni.technician_income_reversal) FROM credit_note_items cni
                    WHERE cni.technician_id = ? AND cni.item_type = 'labor'), 0) AS total_income`, [id, id, id, id]);
            const delta = Math.round((income - (Number(currentRow.total_income) || 0)) * 100) / 100;
            await dbRun(`INSERT INTO entries (employee_id, section_id, income, details, date) VALUES (?, ?, ?, ?, ?)`,
                [id, secId, delta, details || `استبدال إجمالي الدخل إلى ${income}`, riyadhDateStr()]);
            return delta;
        });
        res.json({ message: "تم استبدال إجمالي الدخل بنجاح", total_income: income, adjustment });
    } catch (error) {
        console.error("Replace Income Error:", error);
        res.status(500).json({ message: "خطأ في تحديث الدخل" });
    }
});

// تحديث إدخال (دخل)
app.put('/api/entries/:id', async (req, res) => {
    const { id } = req.params;
    const { income, details } = req.body;

    if (!income || income <= 0) {
        return res.status(400).json({ message: "الرجاء التأكد من إدخال الدخل بشكل صحيح." });
    }

    try {
        await dbRun(`UPDATE entries SET income = ?, details = ? WHERE id = ?`, [income, details, id]);
        res.json({ message: "تم تحديث الدخل بنجاح" });
    } catch (error) {
        console.error("Update Entry Error:", error);
        res.status(500).json({ message: "خطأ في تحديث الدخل" });
    }
});

// حذف إدخال (دخل)
app.delete('/api/entries/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await dbRun(`DELETE FROM entries WHERE id = ?`, [id]);
        res.json({ message: "تم حذف الدخل بنجاح" });
    } catch (error) {
        console.error("Delete Entry Error:", error);
        res.status(500).json({ message: "خطأ في حذف الدخل" });
    }
});

// ==========================
// 📂 إدارة السحوبات والغيابات
// ==========================


// سحبية /api/withdrawals المعتمدة تنشئ قيد صندوق advance مرة واحدة
// بمرجع withdrawal، فتظهر في الكرت اليومي دون تكرار مع مسار
// employee-actions الذي مرجعه employee_action. الرفض بعد الاعتماد
// يعكس القيد فلا يبقى محسوبًا.
async function ensureWithdrawalCashEntry(withdrawal, actor, opts = {}) {
    if (!withdrawal || withdrawal.status !== 'approved') return null;
    await ensureCashBoxInitialized();
    const existing = await dbGet(
        `SELECT id FROM cash_box_entries
         WHERE reference_type = 'withdrawal' AND reference_id = ? AND reversed_by_id IS NULL`,
        [String(withdrawal.id)]).catch(() => null);
    if (existing) return existing.id;
    const method = ['cash', 'bank'].includes(opts.payment_method) ? opts.payment_method
        : (['cash', 'bank'].includes(withdrawal.payment_method) ? withdrawal.payment_method : 'cash');
    const emp = await dbGet('SELECT name FROM employees WHERE id = ?', [withdrawal.employee_id]).catch(() => null);
    const rawDate = opts.entry_date || withdrawal.date;
    const entryDate = rawDate instanceof Date
        ? rawDate.getFullYear() + '-' + String(rawDate.getMonth() + 1).padStart(2, '0') + '-' + String(rawDate.getDate()).padStart(2, '0')
        : String(rawDate || cashToday()).slice(0, 10);
    return insertCashEntry({
        entry_type: 'advance', payment_method: method,
        signed_amount: -Math.abs(Number(withdrawal.amount) || 0), account: method,
        category: 'سحبية موظف',
        description: 'سحبية موظف ' + (emp && emp.name ? emp.name : '#' + withdrawal.employee_id)
            + (withdrawal.reason ? ' — ' + withdrawal.reason : ''),
        created_by: actor || 'admin', approved_by: actor || 'admin',
        entry_date: entryDate,
        reference_type: 'withdrawal', reference_id: String(withdrawal.id),
    });
}
async function reverseWithdrawalCashEntry(withdrawal, actor) {
    if (!withdrawal) return null;
    await ensureCashBoxInitialized();
    const original = await dbGet(
        `SELECT * FROM cash_box_entries
         WHERE reference_type = 'withdrawal' AND reference_id = ? AND reversed_by_id IS NULL`,
        [String(withdrawal.id)]).catch(() => null);
    if (!original) return null;
    const rid = await insertCashEntry({
        entry_type: 'reversal', payment_method: original.payment_method,
        signed_amount: -Number(original.signed_amount), account: original.account,
        category: original.category,
        description: 'عكس قيد سحبية مرفوضة #' + withdrawal.id + ': ' + original.description,
        created_by: actor || 'admin', approved_by: actor || 'admin',
        entry_date: cashToday(),
        reference_type: 'withdrawal', reference_id: String(withdrawal.id),
        reverses_id: original.id, reason: 'رفض السحبية بعد اعتمادها',
    });
    await dbRun('UPDATE cash_box_entries SET reversed_by_id = ? WHERE id = ?', [rid, original.id]);
    return rid;
}

// إضافة سحب جديد (طلب أو مباشر)
app.post('/api/withdrawals', async (req, res) => {
    const { employee_id, amount, reason, date, status } = req.body;
    if (!employee_id || !amount || amount <= 0) {
        return res.status(400).json({ message: "الرجاء التأكد من إدخال المبلغ بشكل صحيح." });
    }

    const withdrawalStatus = normalizeRole(req.authUser && req.authUser.role) === 'technician' ? 'pending' : (status || 'pending');
    const withdrawalDate = date || cashToday();

    try {
        const inserted = await dbRun(`INSERT INTO withdrawals (employee_id, amount, reason, date, status) VALUES (?, ?, ?, ?, ?)`,
            [employee_id, amount, reason, withdrawalDate, withdrawalStatus]);
        if (withdrawalStatus === 'approved') {
            await ensureWithdrawalCashEntry(
                { id: inserted.lastID || inserted.insertId, employee_id, amount, reason, date: withdrawalDate, status: 'approved' },
                (req.authUser && req.authUser.username) || 'admin',
                { payment_method: req.body.payment_method || req.body.account, entry_date: withdrawalDate });
        }
        
        // Notification for admin
        const emp = await dbGet('SELECT name FROM employees WHERE id = ?', [employee_id]);
        const empName = emp ? emp.name : 'موظف';
        await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('admin', 0, 'طلب سحب جديد', ?, 'warning')`, [`طلب سحب بقيمة ${amount} ﷼ من الموظف (${empName})`]);

        res.status(201).json({ message: "تم تسجيل الطلب بنجاح وهو بانتظار الموافقة" });
    } catch (error) {
        console.error("Add Withdrawal Error:", error);
        res.status(500).json({ message: "خطأ في تسجيل السحب" });
    }
});

// تحديث حالة السحب (قبول/رفض)
app.put('/api/withdrawals/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status, admin_note } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
        return res.status(400).json({ message: "حالة غير صالحة." });
    }

    try {
        const before = await dbGet('SELECT * FROM withdrawals WHERE id = ?', [id]);
        if (!before) {
            return res.status(404).json({ message: "طلب السحب غير موجود." });
        }
        await dbRun(`UPDATE withdrawals SET status = ?, admin_note = ? WHERE id = ?`, [status, admin_note, id]);
        const actor = (req.authUser && req.authUser.username) || 'admin';
        if (status === 'approved') {
            await ensureWithdrawalCashEntry({ ...before, status: 'approved' }, actor,
                { payment_method: req.body.payment_method || req.body.account,
                  entry_date: before.status === 'approved' ? before.date : cashToday() });
        } else if (before.status === 'approved') {
            await reverseWithdrawalCashEntry(before, actor);
        }

        const withdrawal = before;
        if(withdrawal) {
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('employee', ?, 'رد على طلب سحب', 'تم تغيير حالة طلب السحب الخاص بك: ${status}', 'info')`, [withdrawal.employee_id]);
        }

        res.json({ message: "تم تحديث حالة السحب بنجاح" });
    } catch (error) {
        console.error("Update Withdrawal Status Error:", error);
        res.status(500).json({ message: "خطأ في تحديث حالة السحب" });
    }
});

// جلب السحوبات المعلقة (للمدير)
app.get('/api/withdrawals/pending', async (req, res) => {
    try {
        const pending = await dbAll(`
            SELECT w.*, e.name AS employee_name 
            FROM withdrawals w
            JOIN employees e ON w.employee_id = e.id
            WHERE w.status = 'pending'
            ORDER BY w.created_at DESC
        `);
        res.json(pending);
    } catch (error) {
        console.error("Fetch Pending Withdrawals Error:", error);
        res.status(500).json({ message: "خطأ في جلب السحوبات المعلقة" });
    }
});

// جلب جميع السحوبات (للمدير - سجل كامل)
app.get('/api/withdrawals', async (req, res) => {
    try {
        const withdrawals = await dbAll(`
            SELECT w.*, e.name AS employee_name 
            FROM withdrawals w
            JOIN employees e ON w.employee_id = e.id
            ORDER BY w.created_at DESC
        `);
        res.json(withdrawals);
    } catch (error) {
        console.error("Fetch All Withdrawals Error:", error);
        res.status(500).json({ message: "خطأ في جلب سجل السحوبات" });
    }
});

// إضافة غياب
app.post('/api/absences', async (req, res) => {
    const { employee_id, date, reason } = req.body;
    if (!employee_id || !date) {
        return res.status(400).json({ message: "الرجاء إدخال الموظف والتاريخ." });
    }

    try {
        await dbRun(`INSERT INTO absences (employee_id, date, reason) VALUES (?, ?, ?)`, [employee_id, date, reason]);
        // Notification for admin
        await dbRun(`INSERT INTO sys_notifications (recipient_type, title, message, type) VALUES ('admin', 'طلب إجازة جديد', 'طلب إجازة جديد من موظف', 'warning')`);

        res.status(201).json({ message: 'تم تقديم طلب الإجازة بنجاح' });
    } catch (error) {
        console.error("Add Absence Error:", error);
        res.status(500).json({ message: "خطأ في تسجيل الغياب" });
    }
});

// جلب الغيابات حسب الفترة الزمنية (للتقرير)
app.get('/api/absences', async (req, res) => {
    const { from, to } = req.query;

    if (!from || !to) {
        return res.status(400).json({ message: "الرجاء تحديد تاريخ البداية والنهاية" });
    }

    try {
        const absences = await dbAll(`
            SELECT a.*, e.name as employee_name 
            FROM absences a
            LEFT JOIN employees e ON a.employee_id = e.id
            WHERE a.date BETWEEN ? AND ?
            ORDER BY a.date DESC
        `, [from, to]);

        res.json(absences);
    } catch (error) {
        console.error("Fetch Absences Report Error:", error);
        res.status(500).json({ message: "خطأ في جلب تقرير الغيابات" });
    }
});


// جلب السحوبات الجماعية
app.post('/api/withdrawals/batch', async (req, res) => {
    const { employee_ids, amount, reason, date } = req.body;
    if (!employee_ids || !Array.isArray(employee_ids) || !amount) {
        return res.status(400).json({ message: "بيانات غير مكتملة" });
    }

    const withdrawalDate = date || cashToday();

    try {
        for (const id of employee_ids) {
            const inserted = await dbRun(
                `INSERT INTO withdrawals (employee_id, amount, reason, date, status) VALUES (?, ?, ?, ?, 'approved')`,
                [id, amount, reason, withdrawalDate]);
            await ensureWithdrawalCashEntry(
                { id: inserted.lastID || inserted.insertId, employee_id: id, amount, reason, date: withdrawalDate, status: 'approved' },
                (req.authUser && req.authUser.username) || 'admin',
                { payment_method: req.body.payment_method || req.body.account, entry_date: withdrawalDate });
        }
        res.json({ message: `تم إضافة السحوبات لـ ${employee_ids.length} موظف بنجاح` });
    } catch (error) {
        console.error("Batch Withdrawal Error:", error);
        res.status(500).json({ message: "خطأ في إضافة السحوبات الجماعية" });
    }
});


// ==========================
// 🏖️ إدارة الإجازات (Leave Management)
// ==========================

// دالة مساعدة لحساب عدد أيام العمل بين تاريخين (استثناء الجمعة والسبت)
function calculateBusinessDays(startDate, endDate) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    let count = 0;

    const current = new Date(start);
    while (current <= end) {
        const dayOfWeek = current.getDay();
        if (dayOfWeek !== 5 && dayOfWeek !== 6) { // 5=Friday, 6=Saturday
            count++;
        }
        current.setDate(current.getDate() + 1);
    }

    return count;
}

// دالة لحساب رصيد الإجازات
async function getLeaveBalance(employee_id) {
    try {
        const result = await dbGet(`
            SELECT COALESCE(SUM(days_count), 0) as used_days
            FROM leave_requests
            WHERE employee_id = ? AND status = 'approved'
        `, [employee_id]);

        return {
            total: 21,
            used: result.used_days,
            remaining: 21 - result.used_days
        };
    } catch (error) {
        console.error('Leave Balance Error:', error);
        return { total: 21, used: 0, remaining: 21 };
    }
}

// إنشاء طلب إجازة جديد (Employee) مع دعم إرفاق السكليف / التقرير الطبي
app.post('/api/leave-requests', uploadDocument.single('attachment'), async (req, res) => {
    const { employee_id, leave_type, start_date, end_date, reason } = req.body;
    if (technicianActsForOther(req, employee_id)) {
        return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'الفني يطلب الإجازة لنفسه فقط' });
    }
    if (!employee_id || !start_date || !end_date) {
        return res.status(400).json({ message: 'جميع الحقول مطلوبة' });
    }

    try {
        const days_count = calculateBusinessDays(start_date, end_date);

        if (days_count <= 0) {
            return res.status(400).json({ message: 'التواريخ غير صحيحة' });
        }

        // التحقق من الرصيد المتاح
        const balance = await getLeaveBalance(employee_id);
        if (days_count > balance.remaining) {
            return res.status(400).json({
                message: `رصيدك غير كافٍ. المتبقي: ${balance.remaining} يوم`
            });
        }

        let attachmentPath = null;
        let attachmentName = null;
        if (req.file) {
            attachmentPath = 'uploads/documents/' + req.file.filename;
            attachmentName = req.file.originalname;
        }

        await dbRun(`
            INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, days_count, reason, attachment_path, attachment_name)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [employee_id, leave_type || 'annual', start_date, end_date, days_count, reason, attachmentPath, attachmentName]);

        // Notification for admin
        const emp = await dbGet('SELECT name FROM employees WHERE id = ?', [employee_id]);
        const empName = emp ? emp.name : 'موظف';
        const notifTitle = attachmentPath ? 'طلب إجازة / سكليف طبي جديد' : 'طلب إجازة جديد';
        const notifMsg = `قدم الموظف (${empName}) طلب إجازة (${days_count} يوم) من ${start_date} إلى ${end_date}`;
        await dbRun(`
            INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
            VALUES ('admin', 0, ?, ?, 'warning')
        `, [notifTitle, notifMsg]);

        res.json({ message: 'تم إرسال طلب الإجازة بنجاح', days_count });
    } catch (error) {
        console.error('Create Leave Request Error:', error);
        res.status(500).json({ message: 'خطأ في إنشاء طلب الإجازة' });
    }
});

// جلب جميع طلبات الإجازة (Admin) مع إمكانية الفلترة
app.get('/api/leave-requests', async (req, res) => {
    const { status, employee_id } = req.query;

    try {
        let sql = `
            SELECT 
                lr.*,
                e.name AS employee_name,
                s.name AS section_name
            FROM leave_requests lr
            JOIN employees e ON lr.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE 1=1
        `;
        const params = [];

        if (status) {
            sql += ` AND lr.status = ?`;
            params.push(status);
        }

        if (employee_id) {
            sql += ` AND lr.employee_id = ?`;
            params.push(employee_id);
        }

        sql += ` ORDER BY lr.created_at DESC`;

        const requests = await dbAll(sql, params);
        res.json(requests);
    } catch (error) {
        console.error('Fetch Leave Requests Error:', error);
        res.status(500).json({ message: 'خطأ في جلب طلبات الإجازة' });
    }
});

// جلب طلبات الإجازة لموظف محدد (Employee)
app.get('/api/leave-requests/employee/:id', async (req, res) => {
    const { id } = req.params;

    try {
        const requests = await dbAll(`
            SELECT * FROM leave_requests
            WHERE employee_id = ?
            ORDER BY created_at DESC
        `, [id]);

        res.json(requests);
    } catch (error) {
        console.error('Fetch Employee Leave Requests Error:', error);
        res.status(500).json({ message: 'خطأ في جلب طلبات الإجازة' });
    }
});

// تحديث حالة طلب الإجازة (Admin: قبول/رفض)
app.put('/api/leave-requests/:id', async (req, res) => {
    const { id } = req.params;
    const { status, admin_notes } = req.body;

    if (!status || !['approved', 'rejected'].includes(status)) {
        return res.status(400).json({ message: 'حالة غير صالحة' });
    }

    try {
        await dbRun(`
            UPDATE leave_requests
            SET status = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [status, admin_notes || null, id]);

        const request = await dbGet('SELECT employee_id FROM leave_requests WHERE id = ?', [id]);
        if(request) {
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('employee', ?, 'رد على طلب إجازة', 'تم تحديث حالة طلب الإجازة: ${status}', 'info')`, [request.employee_id]);
        }

        res.json({ message: `تم ${status === 'approved' ? 'قبول' : 'رفض'} الطلب بنجاح` });
    } catch (error) {
        console.error('Update Leave Request Error:', error);
        res.status(500).json({ message: 'خطأ في تحديث طلب الإجازة' });
    }
});

// ==========================================
// 📂 Employee Documents & Sick Leaves API
// ==========================================
// رفع مستند / سكليف من الموظف
app.post('/api/employee/documents', uploadDocument.single('file'), async (req, res) => {
    try {
        const { employee_id, document_type, title, notes } = req.body;
        if (technicianActsForOther(req, employee_id)) {
            return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'الفني يرفع مستنداته هو فقط' });
        }
        if (!employee_id || !title) {
            return res.status(400).json({ message: 'معرف الموظف وعنوان المستند مطلوبان' });
        }
        if (!req.file) {
            return res.status(400).json({ message: 'يرجى اختيار ملف المستند للرفع' });
        }

        const filePath = 'uploads/documents/' + req.file.filename;
        const fileName = req.file.originalname;
        const fileSize = req.file.size;
        const mimeType = req.file.mimetype;

        const result = await dbRun(`
            INSERT INTO employee_documents (employee_id, document_type, title, notes, file_path, file_name, file_size, mime_type, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
        `, [employee_id, document_type || 'other', title, notes || '', filePath, fileName, fileSize, mimeType]);

        // إشعار للإدارة
        const emp = await dbGet('SELECT name FROM employees WHERE id = ?', [employee_id]);
        const empName = emp ? emp.name : 'موظف';
        await dbRun(`
            INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
            VALUES ('admin', 0, 'مستند جديد من موظف', ?, 'info')
        `, [`قام الموظف (${empName}) برفع مستند جديد: ${title}`]);

        res.json({ message: 'تم رفع المستند بنجاح وتحويله لمراجعة الإدارة', id: result.lastID, file_path: filePath });
    } catch (error) {
        console.error('Upload document error:', error);
        res.status(500).json({ message: 'خطأ في رفع المستند' });
    }
});

// جلب مستندات موظف محدد
app.get('/api/employee/:id/documents', async (req, res) => {
    try {
        const docs = await dbAll(`
            SELECT * FROM employee_documents
            WHERE employee_id = ?
            ORDER BY created_at DESC
        `, [req.params.id]);
        res.json(docs);
    } catch (error) {
        console.error('Fetch employee docs error:', error);
        res.status(500).json({ message: 'خطأ في جلب المستندات' });
    }
});

// جلب جميع المستندات للإدارة مع الفلترة
app.get('/api/admin/documents', async (req, res) => {
    try {
        const { status, document_type, employee_id } = req.query;
        let sql = `
            SELECT ed.*, e.name as employee_name, s.name as section_name
            FROM employee_documents ed
            JOIN employees e ON ed.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE 1=1
        `;
        const params = [];
        if (status) {
            sql += ' AND ed.status = ?';
            params.push(status);
        }
        if (document_type) {
            sql += ' AND ed.document_type = ?';
            params.push(document_type);
        }
        if (employee_id) {
            sql += ' AND ed.employee_id = ?';
            params.push(employee_id);
        }
        sql += ' ORDER BY ed.created_at DESC';

        const docs = await dbAll(sql, params);
        res.json(docs);
    } catch (error) {
        console.error('Fetch admin docs error:', error);
        res.status(500).json({ message: 'خطأ في جلب المستندات' });
    }
});

// اعتماد أو رفض مستند من الإدارة
app.put('/api/admin/documents/:id/status', async (req, res) => {
    try {
        const { id } = req.params;
        const { status, admin_notes } = req.body;
        if (!['approved', 'rejected'].includes(status)) {
            return res.status(400).json({ message: 'حالة غير صالحة' });
        }

        await dbRun(`
            UPDATE employee_documents
            SET status = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [status, admin_notes || '', id]);

        const doc = await dbGet('SELECT * FROM employee_documents WHERE id = ?', [id]);
        if (doc) {
            const statusLabel = status === 'approved' ? 'تم اعتماد' : 'تم رفض';
            await dbRun(`
                INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('employee', ?, 'تحديث حالة مستند', ?, ?)
            `, [doc.employee_id, `${statusLabel} مستندك: "${doc.title}"${admin_notes ? ` (ملاحظة: ${admin_notes})` : ''}`, status === 'approved' ? 'success' : 'warning']);
        }

        res.json({ message: `تم تحديث حالة المستند إلى ${status === 'approved' ? 'معتمد' : 'مرفوض'}` });
    } catch (error) {
        console.error('Update doc status error:', error);
        res.status(500).json({ message: 'خطأ في تحديث المستند' });
    }
});

// حذف مستند
app.delete('/api/employee/documents/:id', async (req, res) => {
    try {
        const doc = await dbGet('SELECT * FROM employee_documents WHERE id = ?', [req.params.id]);
        if (doc && technicianActsForOther(req, doc.employee_id)) {
            return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'الفني يحذف مستنداته هو فقط' });
        }
        if (doc) {
            const fullPath = path.join(__dirname, doc.file_path);
            if (fs.existsSync(fullPath)) {
                try { fs.unlinkSync(fullPath); } catch (e) {}
            }
            await dbRun('DELETE FROM employee_documents WHERE id = ?', [req.params.id]);
        }
        res.json({ message: 'تم حذف المستند بنجاح' });
    } catch (error) {
        console.error('Delete doc error:', error);
        res.status(500).json({ message: 'خطأ في حذف المستند' });
    }
});

// جلب رصيد الإجازات لموظف محدد
app.get('/api/leave-balance/:employee_id', async (req, res) => {
    const { employee_id } = req.params;

    try {
        const balance = await getLeaveBalance(employee_id);
        res.json(balance);
    } catch (error) {
        console.error('Fetch Leave Balance Error:', error);
        res.status(500).json({ message: 'خطأ في جلب رصيد الإجازات' });
    }
});

// جلب رصيد الإجازات لجميع الموظفين (Admin)
app.get('/api/leave-balances', async (req, res) => {
    try {
        const employees = await dbAll(`
            SELECT id, name FROM employees WHERE is_active = 1
        `);

        const balances = await Promise.all(
            employees.map(async (emp) => {
                const balance = await getLeaveBalance(emp.id);
                return {
                    employee_id: emp.id,
                    employee_name: emp.name,
                    ...balance
                };
            })
        );

        res.json(balances);
    } catch (error) {
        console.error('Fetch Leave Balances Error:', error);
        res.status(500).json({ message: 'خطأ' });
    }
});

// ==========================
// 🏗️ إدارة الدوام (Shift Management)
// ==========================

// تحديث أوقات الدوام للفرع (الأسبوعي)
app.get('/api/branch-shifts', async (req, res) => {
    try {
        const shifts = await dbAll(`SELECT * FROM branch_shifts ORDER BY day_of_week`);
        res.json(shifts);
    } catch (error) {
        res.status(500).json({ message: 'خطأ في جلب المواعيد' });
    }
});

app.put('/api/branch-shifts/:day', async (req, res) => {
    const { day } = req.params;
    const { shift_start, shift_end, is_closed } = req.body;
    try {
        await dbRun(`UPDATE branch_shifts SET shift_start = ?, shift_end = ?, is_closed = ? WHERE day_of_week = ?`,
            [shift_start, shift_end, is_closed ? 1 : 0, day]);
        res.json({ message: 'تم تحديث الموعد بنجاح' });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في تحديث الموعد' });
    }
});

// ==========================
// 📅 جدول العمل الأسبوعي (Work Schedule)
// ==========================
app.get('/api/work-schedule', async (req, res) => {
    try {
        const schedule = await dbAll(`SELECT * FROM work_schedule ORDER BY id`);
        res.json(schedule);
    } catch (error) {
        console.error("Error fetching work schedule:", error);
        res.status(500).json({ message: "خطأ في جلب جدول الدوام" });
    }
});

app.post('/api/work-schedule', async (req, res) => {
    const { schedule } = req.body;
    if (!Array.isArray(schedule)) {
        return res.status(400).json({ message: "بيانات الجدول غير صالحة" });
    }
    try {
        for (const item of schedule) {
            await dbRun(`
                UPDATE work_schedule 
                SET start_time = ?, end_time = ?, is_closed = ?
                WHERE day_of_week = ?
            `, [item.start_time || '', item.end_time || '', item.is_closed ? 1 : 0, item.day_of_week]);
        }
        res.json({ message: "تم حفظ جدول الدوام بنجاح" });
    } catch (error) {
        console.error("Error saving work schedule:", error);
        res.status(500).json({ message: "خطأ في حفظ جدول الدوام" });
    }
});

// ==========================
// 🏗️ إدارة الرافعات (Workshop Lifts)
// ==========================
app.get('/api/lifts', async (req, res) => {
    try {
        const lifts = await dbAll(`
            SELECT l.*, e.name AS technician_name 
            FROM workshop_lifts l
            LEFT JOIN employees e ON l.technician_id = e.id
            ORDER BY l.id
        `);
        res.json(lifts);
    } catch (error) {
        console.error("Error fetching lifts:", error);
        res.status(500).json({ message: "خطأ في جلب بيانات الرافعات" });
    }
});

const LIFT_STATUSES = ['idle', 'working', 'parts', 'lathe', 'supervisor', 'red'];
app.put('/api/lifts/:id', async (req, res) => {
    const { id } = req.params;
    const { status, technician_id, issue_description } = req.body || {};
    try {
        const existing = await dbGet(`SELECT * FROM workshop_lifts WHERE id = ?`, [id]);
        if (!existing) {
            return res.status(404).json({ message: "الرافعة غير موجودة" });
        }
        if (status !== undefined && !LIFT_STATUSES.includes(status)) {
            return res.status(400).json({ message: "حالة رافعة غير صالحة" });
        }
        const newStatus = status !== undefined ? status : existing.status;
        const newTech = technician_id !== undefined ? (technician_id === '' ? null : technician_id) : existing.technician_id;
        const newDesc = issue_description !== undefined ? issue_description : existing.issue_description;
        if (newTech !== null && newTech !== undefined) {
            const tech = await dbGet(`SELECT id FROM employees WHERE id = ?`, [newTech]);
            if (!tech) {
                return res.status(404).json({ message: "الفني غير موجود" });
            }
        }
        // الفني يعمل على رافعته هو فقط: لا يغير رافعة مسندة لغيره،
        // ولا يعيّن فنيًا آخر؛ يبدأ على رافعة خالية بتعيين نفسه.
        if (normalizeRole(req.authUser && req.authUser.role) === 'technician') {
            const selfId = String(req.authUser.employee_id);
            const owner = existing.technician_id == null ? null : String(existing.technician_id);
            if (owner !== null && owner !== selfId) {
                return res.status(403).json({ message: "هذه الرافعة مسندة لفني آخر" });
            }
            if (newTech == null || String(newTech) !== selfId) {
                return res.status(403).json({ message: "الفني يعيّن نفسه فقط على الرافعة" });
            }
        }

        await dbRun(`UPDATE workshop_lifts SET status = ?, technician_id = ?, issue_description = ?, last_updated = CURRENT_TIMESTAMP WHERE id = ?`,
            [newStatus, newTech, newDesc, id]);
        res.json({ message: "تم تحديث الرافعة بنجاح" });
    } catch (error) {
        console.error("Error updating lift:", error);
        res.status(500).json({ message: "خطأ في تحديث الرافعة" });
    }
});

app.post('/api/lifts/:id/release', async (req, res) => {
    const { id } = req.params;
    try {
        const existing = await dbGet(`SELECT * FROM workshop_lifts WHERE id = ?`, [id]);
        if (!existing) {
            return res.status(404).json({ message: "الرافعة غير موجودة" });
        }
        if (normalizeRole(req.authUser && req.authUser.role) === 'technician'
            && String(existing.technician_id) !== String(req.authUser.employee_id)) {
            return res.status(403).json({ message: "هذه الرافعة مسندة لفني آخر" });
        }
        await dbRun(`UPDATE workshop_lifts SET status = 'idle', technician_id = NULL, issue_description = NULL, last_updated = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
        res.json({ message: "تم إخلاء الرافعة بنجاح" });
    } catch (error) {
        console.error("Error releasing lift:", error);
        res.status(500).json({ message: "خطأ في إخلاء الرافعة" });
    }
});

// ==========================
// 🧩 تقديم صفحات HTML
// ==========================
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "login.html"));
});

app.get("/admin.html", (req, res) => {
    res.sendFile(path.join(__dirname, "admin.html"));
});

app.get("/employee.html", (req, res) => {
    res.sendFile(path.join(__dirname, "employee.html"));
});

app.get("/login.html", (req, res) => {
    res.sendFile(path.join(__dirname, "login.html"));
});

// ==========================
// 📅 نظام الحضور والانصراف الذكي مع النطاق الجغرافي (Geofencing 500m)
// ==========================

// دالة حساب المسافة الجغرافية بالأمتار (Haversine Formula)
function getDistanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000; // نصف قطر الأرض بالأمتار
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return Math.round(R * c);
}

// دالة التحقق من النطاق الجغرافي للمركز
async function verifyGeofence(empLat, empLng) {
    try {
        const settingsRows = await dbAll(
            "SELECT `key`, `value` FROM `settings` WHERE `key` IN ('workshop_latitude', 'workshop_longitude', 'geofence_radius_meters', 'geofence_enabled', 'attendance_geofence_lat', 'attendance_geofence_lng', 'attendance_geofence_radius_meters')"
        );
        const config = {};
        if (Array.isArray(settingsRows)) {
            settingsRows.forEach(r => config[r.key] = r.value);
        }

        const isEnabled = config.geofence_enabled === 'true' || config.geofence_enabled === '1' || config.geofence_enabled === 1;
        const wsLat = parseFloat(config.workshop_latitude || config.attendance_geofence_lat);
        const wsLng = parseFloat(config.workshop_longitude || config.attendance_geofence_lng);
        const maxRadius = parseFloat(config.geofence_radius_meters || config.attendance_geofence_radius_meters) || 500;

        if (!isEnabled || isNaN(wsLat) || isNaN(wsLng)) {
            return { valid: true }; // لم يتم تفعيل أو تحديد إحداثيات المركز بعد
        }

        if (empLat === undefined || empLng === undefined || empLat === null || empLng === null || empLat === '' || empLng === '') {
            return {
                valid: false,
                message: '📍 يرجى تفعيل ومشاركة خدمة الموقع الجغرافي (GPS) للتأكد من تواجدك في محيط المركز لتسجيل البصمة.'
            };
        }

        const lat = parseFloat(empLat);
        const lng = parseFloat(empLng);
        if (isNaN(lat) || isNaN(lng)) {
            return { valid: false, message: '📍 إحداثيات الموقع غير صالحة. يرجى إعادة المحاولة.' };
        }

        const distance = getDistanceMeters(wsLat, wsLng, lat, lng);
        if (distance > maxRadius) {
            return {
                valid: false,
                distance,
                maxRadius,
                message: `📍 أنت خارج نطاق المركز (المسافة الحالية: ${distance.toLocaleString('en-US')} متر). يجب التواجد داخل محيط ${maxRadius} متر لتسجيل البصمة.`
            };
        }

        return { valid: true, distance };
    } catch (e) {
        console.error('Geofence check error:', e);
        return { valid: true }; // fallback safe
    }
}

// تسجيل دخول (Check-in)
app.post('/api/attendance/check-in', async (req, res) => {
    const { employee_id, latitude, longitude } = req.body;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const formattedNow = `${date} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const dayOfWeek = now.getDay(); // 0=Sun, 1=Mon...

    try {
        if (!employee_id) {
            return res.status(400).json({ message: 'رقم الموظف مطلوب' });
        }

        // 1. التحقق من النطاق الجغرافي
        const geo = await verifyGeofence(latitude, longitude);
        if (!geo.valid) {
            return res.status(403).json({ message: geo.message, distance: geo.distance });
        }

        // 2. التحقق من وجود تسجيل مسبق اليوم
        const existing = await dbGet('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', [employee_id, date]);
        if (existing && (existing.check_in || existing.check_in_time)) {
            const rawVal = existing.check_in || existing.check_in_time;
            let timeFormatted = '';
            try {
                timeFormatted = new Date(rawVal).toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true });
            } catch (e) {
                timeFormatted = String(rawVal);
            }
            return res.status(200).json({ 
                success: true, 
                message: 'تم تسجيل الحضور مسبقاً لهذا اليوم',
                checked_in: true,
                check_in_time: timeFormatted
            });
        }

        // 3. جلب وقت الدوام لليوم من مواعيد الفرع
        let delayMinutes = 0;
        let sStart = '08:30', sEnd = '17:30';

        try {
            const shift = await dbGet(`SELECT * FROM branch_shifts WHERE day_of_week = ?`, [dayOfWeek]);
            if (shift) {
                sStart = shift.shift_start || '08:30';
                sEnd = shift.shift_end || '17:30';
                
                const [sh, sm] = sStart.split(':').map(Number);
                const shiftTime = new Date(now);
                shiftTime.setHours(sh, sm, 0, 0);

                if (now > shiftTime) {
                    delayMinutes = Math.floor((now - shiftTime) / 60000);
                }
            }
        } catch (shiftErr) {
            console.warn('Branch shift read error:', shiftErr.message);
        }

        if (existing) {
            await dbRun(
                `UPDATE attendance SET check_in = ?, delay_minutes = ?, late_minutes = ?, shift_start = ?, shift_end = ? WHERE id = ?`,
                [formattedNow, delayMinutes, delayMinutes, sStart, sEnd, existing.id]
            );
        } else {
            await dbRun(
                `INSERT INTO attendance (employee_id, date, check_in, delay_minutes, late_minutes, shift_start, shift_end) VALUES (?, ?, ?, ?, ?, ?, ?)`, 
                [employee_id, date, formattedNow, delayMinutes, delayMinutes, sStart, sEnd]
            );
        }
        
        const timeStr = now.toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true });
        res.json({ 
            success: true,
            message: delayMinutes > 0 ? `✅ تم تسجيل الحضور (${timeStr}) - تأخير: ${delayMinutes} دقيقة` : `✅ تم تسجيل الحضور بنجاح (${timeStr})`, 
            delay_minutes: delayMinutes,
            check_in_time: timeStr
        });
    } catch (error) {
        console.error('Attendance check-in error:', error);
        res.status(500).json({ message: 'خطأ في تسجيل الحضور: ' + error.message });
    }
});

// تسجيل انصراف (Check-out)
app.post('/api/attendance/check-out', async (req, res) => {
    const { employee_id, latitude, longitude } = req.body;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const formattedNow = `${date} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    try {
        if (!employee_id) {
            return res.status(400).json({ message: 'رقم الموظف مطلوب' });
        }

        // 1. التحقق من النطاق الجغرافي
        const geo = await verifyGeofence(latitude, longitude);
        if (!geo.valid) {
            return res.status(403).json({ message: geo.message, distance: geo.distance });
        }

        const existing = await dbGet('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', [employee_id, date]);
        if (!existing || (!existing.check_in && !existing.check_in_time)) {
            return res.status(400).json({ message: 'يجب تسجيل الحضور أولاً قبل تسجيل الانصراف' });
        }
        if (existing.check_out || existing.check_out_time) {
            return res.status(200).json({ 
                success: true, 
                message: 'تم تسجيل الانصراف مسبقاً لهذا اليوم',
                checked_out: true 
            });
        }

        let earlyMinutes = 0;
        let overtimeMinutes = 0;

        if (existing.shift_end) {
            const [eh, em] = existing.shift_end.split(':').map(Number);
            const shiftEndTime = new Date(now);
            shiftEndTime.setHours(eh, em, 0, 0);

            if (now < shiftEndTime) {
                earlyMinutes = Math.floor((shiftEndTime - now) / 60000);
            } else {
                overtimeMinutes = Math.floor((now - shiftEndTime) / 60000);
            }
        }

        await dbRun(
            `UPDATE attendance SET check_out = ?, early_departure_minutes = ?, overtime_minutes = ? WHERE id = ?`, 
            [formattedNow, earlyMinutes, overtimeMinutes, existing.id]
        );
        
        const timeStr = now.toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true });
        res.json({ 
            success: true, 
            message: `✅ تم تسجيل الانصراف بنجاح (${timeStr})`, 
            early_minutes: earlyMinutes, 
            overtime_minutes: overtimeMinutes,
            check_out_time: timeStr
        });
    } catch (error) {
        console.error('Attendance check-out error:', error);
        res.status(500).json({ message: 'خطأ في تسجيل الانصراف: ' + error.message });
    }
});

// جلب حالة الحضور لليوم
app.get('/api/attendance/status/:employee_id', async (req, res) => {
    const { employee_id } = req.params;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const dayOfWeek = now.getDay();

    try {
        const emp = await dbGet(`SELECT * FROM employees WHERE id = ?`, [employee_id]);
        if (!emp) return res.status(404).json({ message: 'الموظف غير موجود' });

        const att = await dbGet(`SELECT * FROM attendance WHERE employee_id = ? AND date = ?`, [employee_id, date]);
        let shift = null;
        try {
            shift = await dbGet(`SELECT * FROM branch_shifts WHERE day_of_week = ?`, [dayOfWeek]);
        } catch(e) {}

        const checkInVal = att ? (att.check_in || att.check_in_time) : null;
        const checkOutVal = att ? (att.check_out || att.check_out_time) : null;

        let checkInTimeStr = null;
        if (checkInVal) {
            try {
                checkInTimeStr = new Date(checkInVal).toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true });
            } catch(e) { checkInTimeStr = String(checkInVal); }
        }

        let checkOutTimeStr = null;
        if (checkOutVal) {
            try {
                checkOutTimeStr = new Date(checkOutVal).toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true });
            } catch(e) { checkOutTimeStr = String(checkOutVal); }
        }

        res.json({
            status: checkInVal ? 'marked' : 'not_marked',
            checked_in: !!checkInVal,
            checked_out: !!checkOutVal,
            check_in: checkInVal,
            check_out: checkOutVal,
            check_in_time: checkInTimeStr,
            check_out_time: checkOutTimeStr,
            delay_minutes: att ? (att.delay_minutes || att.late_minutes || 0) : 0,
            early_minutes: att ? (att.early_departure_minutes || att.early_leaving_minutes || 0) : 0,
            overtime_minutes: att ? (att.overtime_minutes || 0) : 0,
            is_delay: !!att && ((att.delay_minutes || att.late_minutes || 0) > 0),
            shift_start: (att && att.shift_start) || (shift ? shift.shift_start : '08:30'),
            shift_end: (att && att.shift_end) || (shift ? shift.shift_end : '17:30')
        });
    } catch (error) {
        console.error('Attendance Status Error:', error);
        res.status(500).json({ message: 'خطأ في جلب حالة الحضور' });
    }
});

// ==========================
// 🧩 إعدادات النظام
// ==========================

// Terms & Conditions API (الشروط والأحكام والبنود الرسمية)
const DEFAULT_WORKSHOP_TERMS = [
    { id: 1, term: "يتم دفع كامل المبلغ قبل استلام السيارة." },
    { id: 2, term: "في حالة احتياج لقطع الغيار يبلغ صاحبها بما يحتاج ويعطى مهلة خمسة أيام لتأمين القطع، وفي حالة تأخره عن تأمين القطع أو في حالة تم تجهيز السيارة ولم يستلمها العميل لأكثر من 3 أيام فإن المركز غير مسؤول عن أي مخالفات تصدر عليها." },
    { id: 3, term: "المركز لا يتحمل مسؤولية غير زيت الجيربوكس أو تزويد ((لا يوجد ضمان))." },
    { id: 4, term: "المركز غير مسؤول عن قطع التي تم تغييرها وتركها في المركز عن مدة تزيد عن 3 أيام." },
    { id: 5, term: "المركز غير مسؤول عن الأعطال التي تظهر والتي لم يتم الاتفاق على إصلاحها." },
    { id: 6, term: "المركز غير مسؤول عن كشف السيارة بعد 7 أيام من تاريخ الكشف." }
];

app.get('/api/terms', async (req, res) => {
    try {
        const row = await dbGet(`SELECT value FROM settings WHERE key = 'workshop_terms'`);
        if (row && row.value) {
            try {
                const parsed = JSON.parse(row.value);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    const formatted = parsed.map((item, index) => {
                        if (typeof item === 'object' && item !== null) {
                            return { id: item.id || (index + 1), term: item.term || '' };
                        }
                        return { id: index + 1, term: String(item || '') };
                    }).filter(t => t.term.trim().length > 0);

                    return res.json(formatted);
                }
            } catch (parseErr) {
                console.warn('⚠️ تعذر تحليل workshop_terms من الإعدادات:', parseErr.message);
            }
        }
        res.json(DEFAULT_WORKSHOP_TERMS);
    } catch (error) {
        console.error('Error fetching terms:', error);
        res.json(DEFAULT_WORKSHOP_TERMS);
    }
});

app.post('/api/terms', async (req, res) => {
    try {
        const rawList = (req.body && req.body.terms) ? req.body.terms : req.body;
        if (!Array.isArray(rawList)) {
            return res.status(400).json({ success: false, message: 'بيانات الشروط غير صالحة، يجب إرسال مصفوفة' });
        }

        const formatted = rawList
            .map((item, index) => {
                const termText = (typeof item === 'object' && item !== null) ? (item.term || '') : String(item || '');
                return { id: index + 1, term: termText.trim() };
            })
            .filter(t => t.term.length > 0);

        await dbRun(
            `INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`,
            ['workshop_terms', JSON.stringify(formatted)]
        );

        res.json({
            success: true,
            message: 'تم حفظ وتحديث الشروط والأحكام بنجاح 🚀',
            terms: formatted
        });
    } catch (error) {
        console.error('Error saving terms:', error);
        res.status(500).json({ success: false, message: 'حدث خطأ أثناء حفظ الشروط والأحكام' });
    }
});

app.get('/api/settings', async (req, res) => {
    try {
        await ensureCoreTables();
        const settings = await dbAll(`SELECT * FROM settings`);
        const settingsObj = {};
        // دون تسجيل دخول: مفاتيح الهوية والتواصل العامة فقط (صفحة الدخول
        // وتتبع العميل)، ولا مفاتيح حساسة أبدًا. مفتاح API الجوال للمدير فقط.
        const PUBLIC_SETTING_KEYS = ['app_name', 'workshop_name', 'workshop_desc', 'workshop_logo', 'logo_size_px', 'public_app_url', 'company_phone', 'workshop_phone'];
        // مفاتيح يحتاجها الاستقبال/الفني للتشغيل والطباعة والحضور فقط
        const STAFF_SETTING_KEYS = [...PUBLIC_SETTING_KEYS, 'vat_number', 'commercial_register', 'national_address', 'invoice_stamp', 'quotation_stamp', 'warranty_stamp', 'extra_stamp', 'warranty_stamp_text', 'extra_stamp_text', 'warranty_stamp_size_px', 'extra_stamp_size_px', 'geofence_enabled', 'geofence_radius_meters', 'workshop_latitude', 'workshop_longitude', 'max_withdrawal_limit', 'item_categories', 'appointments_enabled', 'suggestions_enabled', 'tool_loans_enabled', 'tool_loan_overdue_days'];
        const isAdmin = req.authUser && normalizeRole(req.authUser.role) === 'admin';
        settings.forEach(s => {
            if (!req.authUser && !PUBLIC_SETTING_KEYS.includes(s.key)) return;
            if (req.authUser && !isAdmin && !STAFF_SETTING_KEYS.includes(s.key)) return;
            if (s.key === 'mobile_api_key' && !isAdmin) return;
            if (s.key === 'license_key') return; // حالة الترخيص من /api/license فقط
            if (s.key.startsWith('ai_key_')) return; // مفاتيح الذكاء لا تعود للمتصفح، مقنّعة من /api/ai/keys فقط
            if (s.key.startsWith('tabby_')) return; // مفاتيح تابي ورسومها من /api/tabby/settings مقنّعة للمدير، والحاسبة من /api/tabby/config
            settingsObj[s.key] = s.value;
        });
        res.json(settingsObj);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching settings' });
    }
});

app.post('/api/settings', async (req, res) => {
    try {
        // المرحلة 7: الرقم الضريبي للمنشأة 15 رقمًا بالضبط أينما حُفظ
        const normalizeVat = v => String(v || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^0-9]/g, '');
        if (req.body && req.body.vat_number !== undefined) req.body.vat_number = normalizeVat(req.body.vat_number);
        if (req.body && req.body.key === 'vat_number') req.body.value = normalizeVat(req.body.value);
        const vatCandidate = req.body && (req.body.key === 'vat_number' ? req.body.value : req.body.vat_number);
        if (vatCandidate !== undefined && vatCandidate !== null && String(vatCandidate).trim()
            && !/^\d{15}$/.test(String(vatCandidate).trim())) {
            return res.status(400).json({ success: false, message: 'الرقم الضريبي يجب أن يكون 15 رقمًا بالضبط' });
        }
        if (req.body.key && req.body.value !== undefined) {
            await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [req.body.key, String(req.body.value)]);
        } else if (typeof req.body === 'object' && req.body !== null) {
            for (const [key, value] of Object.entries(req.body)) {
                if (value !== undefined && value !== null) {
                    await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [key, String(value)]);
                }
            }
        }
        res.json({ message: 'Settings updated successfully' });
    } catch (error) {
        console.error('Error updating settings:', error);
        res.status(500).json({ message: 'Error updating settings' });
    }
});

// 🎨 رفع الشعار والأختام الرسمية (Logo, Quotation Stamp, Invoice Stamp)
app.post('/api/settings/upload-branding', uploadBranding.single('brandingFile'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'الرجاء اختيار ملف صورة صالح' });
        }
        const type = req.body.type || 'logo';
        const keyMap = {
            'logo': 'workshop_logo',
            'quotation_stamp': 'quotation_stamp',
            'invoice_stamp': 'invoice_stamp',
            'warranty_stamp': 'warranty_stamp',
            'extra_stamp': 'extra_stamp'
        };
        const settingKey = keyMap[type] || 'workshop_logo';
        const relativePath = 'uploads/branding/' + req.file.filename;

        await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [settingKey, relativePath]);

        res.json({
            success: true,
            message: 'تم رفع وحفظ الصورة بنجاح',
            key: settingKey,
            url: relativePath
        });
    } catch (error) {
        console.error('Upload branding error:', error);
        res.status(500).json({ message: 'فشل رفع الملف: ' + error.message });
    }
});

// حذف الشعار أو الختم
app.delete('/api/settings/branding/:key', async (req, res) => {
    try {
        const { key } = req.params;
        const existing = await dbGet('SELECT value FROM settings WHERE key = ?', [key]);
        if (existing && existing.value) {
            const fullPath = path.join(__dirname, existing.value);
            if (fs.existsSync(fullPath)) {
                try { fs.unlinkSync(fullPath); } catch (e) {}
            }
        }
        await dbRun('DELETE FROM settings WHERE key = ?', [key]);
        res.json({ success: true, message: 'تم حذف الملف بنجاح' });
    } catch (error) {
        console.error('Delete branding error:', error);
        res.status(500).json({ message: 'فشل حذف الملف: ' + error.message });
    }
});

// ==========================
// 🧩 تقرير السحبيات (للطباعة)
// ==========================
app.get('/api/reports/withdrawal-list', async (req, res) => {
    try {
        // الكشف يحسب حيًا بنفس صيغة تقرير الرواتب وإكسل: الأساسي
        // - سحوبات فترة المسير - خصم الغياب - إيداع المؤسسة + التارقت.
        // كان يقرأ net_remaining المخزن القديم فيخالف التقرير.
        // المتبقي السالب يظهر سالبًا كما في إكسل، لا يُقص لصفر.
        const rows = await dbAll(`
            SELECT e.id, e.name, e.bank_name, e.base_salary, e.target_amount,
                e.deposit_amount, e.absence_deduction_amount, e.salary_period
            FROM employees e
            WHERE e.is_active = 1
            ORDER BY e.bank_name, e.name
        `);
        const employees = [];
        for (const e of rows) {
            const period = await currentSalaryPeriod(e.id, e.salary_period);
            const row = await dbGet(`SELECT COALESCE(SUM(amount), 0) AS total FROM withdrawals
                WHERE employee_id = ? AND status = 'approved' AND substr(date, 1, 7) = ?`, [e.id, period]);
            const net = (Number(e.base_salary) || 0) - (Number(row?.total) || 0)
                - (Number(e.absence_deduction_amount) || 0)
                - (Number(e.deposit_amount) || 0) + (Number(e.target_amount) || 0);
            employees.push({ name: e.name, bank_name: e.bank_name, remaining_salary: net, net_remaining: net });
        }
        
        const settings = await dbAll(`SELECT * FROM settings WHERE key = 'max_withdrawal_limit'`);
        const maxLimit = settings.length > 0 ? settings[0].value : '500';

        res.json({
            employees,
            maxWithdrawalLimit: maxLimit
        });
    } catch (error) {
        console.error("Fetch Withdrawal List Error:", error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});


// استيراد بصمات جهاز الحضور (InOutData.xls): اسم + تاريخ ووقت + رقم بصمة
app.post('/api/attendance/import', async (req, res) => {
    try {
        const punches = Array.isArray(req.body.punches) ? req.body.punches : [];
        const grace = Math.max(0, parseInt(req.body.grace_minutes, 10) || 0);
        if (!punches.length) return res.status(400).json({ success: false, message: 'لا بصمات في الملف' });
        await ensureHrTables();
        const employees = await dbAll(`SELECT e.id, e.name, u.username, s.shift_start, s.shift_end
            FROM employees e LEFT JOIN users u ON u.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id WHERE e.is_active = 1`);
        const maps = await dbAll(`SELECT * FROM hr_biometric_map`).catch(() => []);
        const empById = new Map((employees || []).map(e => [Number(e.id), e]));
        const byName = new Map(), firstCount = new Map();
        for (const e of employees || []) { const f = attNorm(String(e.name || '').split(' ')[0]); firstCount.set(f, (firstCount.get(f) || 0) + 1); }
        for (const e of employees || []) {
            byName.set(attNorm(e.name), e);
            if (e.username) byName.set(attNorm(e.username), e);
            const f = attNorm(String(e.name || '').split(' ')[0]);
            if (f && firstCount.get(f) === 1 && !byName.has(f)) byName.set(f, e);
        }
        const mapByCode = new Map(), mapByName = new Map();
        for (const m of maps || []) {
            if (String(m.biometric_code || '').trim()) mapByCode.set(String(m.biometric_code).trim(), m);
            if (m.biometric_name) mapByName.set(attNorm(m.biometric_name), m);
        }
        const groups = new Map(); const unmatched = new Set();
        for (const p of punches) {
            const code = String(p.code ?? p.biometric_code ?? '').trim();
            const saved = (code && mapByCode.get(code)) || mapByName.get(attNorm(p.name));
            const emp = (saved && empById.get(Number(saved.employee_id))) || byName.get(attNorm(p.name));
            if (!emp) { unmatched.add(String(p.name || code || '').trim()); continue; }
            const wall = attWall(p.datetime);
            if (!wall) continue;
            const date = wall.slice(0, 10);
            const key = emp.id + '|' + date;
            if (!groups.has(key)) groups.set(key, { emp, date, times: [], code, name: String(p.name || '').trim() });
            groups.get(key).times.push(wall);
        }
        let imported = 0, missingPunch = 0, lateDays = 0, earlyDays = 0;
        const mappedSeen = new Set();
        for (const g of groups.values()) {
            if ((g.code || g.name) && !mappedSeen.has(g.emp.id + '|' + g.code)) {
                mappedSeen.add(g.emp.id + '|' + g.code);
                await attSaveMapping(g.emp.id, g.code, g.name, '');
            }
            const d = attDaily(g.date, g.times);
            const r = await attUpsertDay(g.emp.id, d, g.emp.shift_start || '08:00', g.emp.shift_end || '18:00', grace);
            if (r.incomplete) missingPunch++;
            if (r.late > 0) lateDays++;
            if (r.early > 0) earlyDays++;
            imported++;
        }
        res.json({ success: true, imported_days: imported, missing_punch: missingPunch, late_days: lateDays, early_days: earlyDays, unmatched: [...unmatched] });
    } catch (e) {
        console.error('Attendance import error:', e);
        res.status(500).json({ success: false, message: 'خطأ في استيراد الحضور: ' + e.message });
    }
});


app.get('/api/attendance/my-calendar', async (req, res) => {
    try {
        const role = normalizeRole(req.authUser && req.authUser.role);
        let employeeId = req.authUser && req.authUser.employee_id;
        if ((role === 'admin' || role === 'reception') && req.query.employee_id) employeeId = req.query.employee_id;
        if (!employeeId) return res.status(400).json({ message: 'لا يوجد موظف مرتبط بالحساب' });
        const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : new Date().toISOString().slice(0, 7);
        const from = month + '-01';
        const toDate = new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0);
        const to = month + '-' + String(toDate.getDate()).padStart(2, '0');
        const emp = await dbGet('SELECT e.id, e.name, s.name AS section_name, s.shift_start, s.shift_end FROM employees e LEFT JOIN sections s ON e.section_id = s.id WHERE e.id = ?', [employeeId]);
        const rows = await dbAll(`SELECT date, check_in, check_out, status, COALESCE(delay_minutes,0) AS delay_minutes, COALESCE(late_minutes,0) AS late_minutes, COALESCE(early_departure_minutes,0) AS early_departure_minutes, COALESCE(overtime_minutes,0) AS overtime_minutes, COALESCE(total_hours,0) AS total_hours, shift_start, shift_end FROM attendance WHERE employee_id = ? AND date >= ? AND date <= ? ORDER BY date ASC`, [employeeId, from, to]);
        let absences = [];
        try { absences = await dbAll('SELECT date, reason FROM absences WHERE employee_id = ? AND date >= ? AND date <= ?', [employeeId, from, to]); } catch (e) {}
        for (const r of rows || []) { r.date = attDateOut(r.date); r.check_in = attWallOut(r.check_in); r.check_out = attWallOut(r.check_out); }
        res.json({ month, employee: emp, days: rows || [], absences: absences || [] });
    } catch (error) {
        console.error('My Calendar Error:', error);
        res.status(500).json({ message: 'خطأ في جلب تقويم الحضور: ' + error.message });
    }
});

app.get('/api/attendance/report', async (req, res) => {
    const { date, month, employee_id, from_date, to_date } = req.query;
    try {
        let sql = `
            SELECT 
                e.id AS employee_id, e.name AS employee_name, s.name AS section_name,
                COALESCE(e.base_salary, 0) AS base_salary,
                a.check_in, a.check_out, a.status, a.date,
                COALESCE(a.delay_minutes, 0) AS delay_minutes,
                COALESCE(a.late_minutes, 0) AS late_minutes,
                COALESCE(a.early_departure_minutes, 0) AS early_departure_minutes,
                COALESCE(a.overtime_minutes, 0) AS overtime_minutes,
                COALESCE(a.total_hours, 0) AS total_hours,
                a.shift_start, a.shift_end
            FROM employees e
            LEFT JOIN sections s ON e.section_id = s.id
            LEFT JOIN attendance a ON e.id = a.employee_id
        `;
        let params = [];
        let conditions = ["e.is_active = 1"];

        if (employee_id) {
            conditions.push("e.id = ?");
            params.push(employee_id);
        }

        if (from_date && to_date) {
            conditions.push("a.date >= ? AND a.date <= ?");
            params.push(from_date, to_date);
        } else if (from_date) {
            conditions.push("a.date >= ?");
            params.push(from_date);
        } else if (to_date) {
            conditions.push("a.date <= ?");
            params.push(to_date);
        } else if (date) {
            conditions.push("a.date = ?");
            params.push(date);
        } else if (month) {
            conditions.push("(strftime('%Y-%m', a.date) = ? OR a.date LIKE ?)");
            params.push(month, `${month}%`);
        } else {
            // If no filters at all, default to current month or today
            if (!employee_id) {
                conditions.push("(a.date = CURRENT_DATE OR a.date >= date('now', '-30 days'))");
            }
        }

        // Only return rows where there is an attendance record or specific employee
        conditions.push("a.id IS NOT NULL");

        sql += " WHERE " + conditions.join(" AND ");
        sql += " ORDER BY a.date DESC, e.name ASC";

        const report = await dbAll(sql, params);
        for (const r of report || []) { r.date = attDateOut(r.date); r.check_in = attWallOut(r.check_in); r.check_out = attWallOut(r.check_out); }
        res.json(report);
    } catch (error) {
        console.error("Attendance Report Error:", error);
        res.status(500).json({ message: "خطأ في جلب تقرير الحضور" });
    }
});

// ==========================
// 💬 نظام المحادثة (Chat)
// ==========================

// جلب الرسائل
app.get('/api/messages/:employee_id', async (req, res) => {
    const { employee_id } = req.params;
    try {
        const messages = await dbAll(`SELECT * FROM messages WHERE employee_id = ? ORDER BY created_at ASC`, [employee_id]);
        res.json(messages);
    } catch (error) {
        console.error("Fetch Messages Error:", error);
        res.status(500).json({ message: "خطأ في جلب الرسائل" });
    }
});

// إرسال رسالة
app.post('/api/messages', async (req, res) => {
    const { employee_id, sender, message } = req.body;
    if (!message) return res.status(400).json({ message: "الرسالة فارغة" });

    try {
        await dbRun(`INSERT INTO messages (employee_id, sender, message) VALUES (?, ?, ?)`, [employee_id, sender, message]);
        res.json({ message: "تم الإرسال" });
    } catch (error) {
        console.error("Send Message Error:", error);
        res.status(500).json({ message: "خطأ في إرسال الرسالة" });
    }
});

// تحديث حالة القراءة
app.put('/api/messages/mark-read', async (req, res) => {
    const { employee_id, reader } = req.body;
    try {
        // If reader is admin, mark employee messages as read
        // If reader is employee, mark admin messages as read
        const senderToMark = reader === 'admin' ? 'employee' : 'admin';
        await dbRun(`UPDATE messages SET is_read = 1 WHERE employee_id = ? AND sender = ?`, [employee_id, senderToMark]);
        res.json({ success: true });
    } catch (error) {
        console.error("Mark Read Error:", error);
        res.status(500).json({ message: "خطأ في تحديث حالة القراءة" });
    }
});

// عدد الرسائل غير المقروءة للمدير (لكل موظف)
app.get('/api/messages/unread/admin', async (req, res) => {
    try {
        const counts = await dbAll(`
            SELECT employee_id, COUNT(*) as count 
            FROM messages 
            WHERE sender = 'employee' AND is_read = 0 
            GROUP BY employee_id
        `);
        res.json(counts);
    } catch (error) {
        console.error("Unread Admin Error:", error);
        res.status(500).json({ message: "خطأ" });
    }
});

// عدد الرسائل غير المقروءة للموظف
app.get('/api/messages/unread/employee/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const result = await dbGet(`
            SELECT COUNT(*) as count 
            FROM messages 
            WHERE employee_id = ? AND sender = 'admin' AND is_read = 0
        `, [id]);
        res.json(result);
    } catch (error) {
        console.error("Unread Employee Error:", error);
        res.status(500).json({ message: "خطأ" });
    }
});

// حذف رسالة محادثة
app.delete('/api/messages/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const existing = await dbGet(`SELECT * FROM messages WHERE id = ?`, [id]);
        if (!existing) {
            return res.status(404).json({ message: "الرسالة غير موجودة" });
        }
        // الموظف يحذف رسائل محادثته هو فقط؛ المدير والاستقبال كما كانا
        if (normalizeRole(req.authUser && req.authUser.role) === 'technician'
            && String(existing.employee_id) !== String(req.authUser.employee_id)) {
            return res.status(403).json({ message: "لا يمكنك حذف رسالة موظف آخر" });
        }
        await dbRun(`DELETE FROM messages WHERE id = ?`, [id]);
        res.json({ success: true, message: "تم حذف الرسالة بنجاح" });
    } catch (error) {
        console.error("Delete Message Error:", error);
        res.status(500).json({ message: "خطأ في حذف الرسالة" });
    }
});

// ==========================
// 🔔 نظام الإشعارات وسجل الطلبات
// ==========================
// جلب إشعارات وسجل طلبات الموظف كاملة مع تفاصيل الطباعة
app.get('/api/employee/:id/requests', async (req, res) => {
    const { id } = req.params;
    try {
        const withdrawals = await dbAll(`
            SELECT 
                'withdrawal' as type, 
                w.id, 
                w.amount, 
                w.reason, 
                w.status, 
                w.admin_note, 
                w.date, 
                w.created_at,
                e.name as employee_name,
                e.bank_name,
                s.name as section_name
            FROM withdrawals w
            JOIN employees e ON w.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE w.employee_id = ? 
            ORDER BY w.created_at DESC LIMIT 30
        `, [id]);

        const leaves = await dbAll(`
            SELECT 
                'leave' as type, 
                lr.id, 
                lr.leave_type as amount, 
                lr.leave_type, 
                lr.start_date, 
                lr.end_date, 
                lr.days_count, 
                lr.reason, 
                lr.status, 
                lr.admin_notes as admin_note, 
                lr.created_at,
                e.name as employee_name,
                s.name as section_name
            FROM leave_requests lr
            JOIN employees e ON lr.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE lr.employee_id = ? 
            ORDER BY lr.created_at DESC LIMIT 30
        `, [id]);
        
        let all = [...withdrawals, ...leaves].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        res.json(all);
    } catch (error) {
        console.error("Fetch Employee Requests Error:", error);
        res.status(500).json([]);
    }
});

app.get('/api/notifications', async (req, res) => {
    try {
        const pendingWithdrawals = await dbGet(`SELECT COUNT(*) as count FROM withdrawals WHERE status = 'pending'`);
        const pendingLeaves = await dbGet(`SELECT COUNT(*) as count FROM leave_requests WHERE status = 'pending'`);

        res.json({
            withdrawals: pendingWithdrawals.count,
            leaves: pendingLeaves.count,
            total: pendingWithdrawals.count + pendingLeaves.count
        });
    } catch (error) {
        console.error("Notifications Error:", error);
        res.status(500).json({ message: "خطأ في جلب الإشعارات" });
    }
});

// Notifications Sys API — جرس داخل التطبيق، المستلم من التوكن لا من المتصفح
function recipientFromToken(req) {
    const user = req.authUser || {};
    const role = normalizeRole(user.role);
    if (role === 'admin') return { type: 'admin', id: null };
    if (role === 'reception') return { type: 'reception', id: user.employee_id != null ? user.employee_id : user.id };
    return { type: 'employee', id: user.employee_id != null ? user.employee_id : user.id };
}
app.get('/api/sys_notifications', async (req, res) => {
    try {
        let type, id;
        if (String(req.query.mine) === '1' || normalizeRole(req.authUser && req.authUser.role) !== 'admin') {
            const r = recipientFromToken(req); type = r.type; id = r.id;
        } else { type = req.query.recipient_type || 'admin'; id = req.query.recipient_id; }
        let sql, params;
        if (type === 'reception') {
            sql = `SELECT * FROM sys_notifications WHERE recipient_type = 'reception'
                OR (recipient_type = 'employee' AND recipient_id = ?)`;
            params = [id];
        } else {
            sql = `SELECT * FROM sys_notifications WHERE recipient_type = ?`;
            params = [type];
            if (type === 'employee') { sql += ` AND recipient_id = ?`; params.push(id); }
        }
        sql += ` ORDER BY created_at DESC LIMIT 50`;
        res.json(await dbAll(sql, params));
    } catch (error) { res.status(500).json({ message: "Server Error" }); }
});

app.put('/api/sys_notifications/read_all', async (req, res) => {
    try {
        const r = (req.body && String(req.body.mine) === '1') || normalizeRole(req.authUser && req.authUser.role) !== 'admin'
            ? recipientFromToken(req)
            : { type: (req.body && req.body.recipient_type) || 'admin', id: req.body && req.body.recipient_id };
        if (r.type === 'employee') await dbRun(`UPDATE sys_notifications SET is_read = 1 WHERE recipient_type = 'employee' AND recipient_id = ?`, [r.id]);
        else if (r.type === 'reception') await dbRun(`UPDATE sys_notifications SET is_read = 1 WHERE recipient_type = 'reception' OR (recipient_type = 'employee' AND recipient_id = ?)`, [r.id]);
        else await dbRun(`UPDATE sys_notifications SET is_read = 1 WHERE recipient_type = 'admin'`);
        res.json({ success: true });
    } catch (error) { res.status(500).json({ message: "Server Error" }); }
});

app.put('/api/sys_notifications/:id/read', async (req, res) => {
    try {
        const r = recipientFromToken(req);
        if (r.type === 'employee') {
            await dbRun(`UPDATE sys_notifications SET is_read = 1 WHERE id = ? AND recipient_type = 'employee' AND recipient_id = ?`, [req.params.id, r.id]);
        } else if (r.type === 'reception') {
            await dbRun(`UPDATE sys_notifications SET is_read = 1 WHERE id = ? AND (recipient_type = 'reception' OR (recipient_type = 'employee' AND recipient_id = ?))`, [req.params.id, r.id]);
        } else {
            await dbRun(`UPDATE sys_notifications SET is_read = 1 WHERE id = ? AND recipient_type = 'admin'`, [req.params.id]);
        }
        res.json({ success: true });
    } catch (error) { res.status(500).json({ message: "Server Error" }); }
});

// ==========================
// 🔍 نظام الكشف (Inspections)
// ==========================

// إضافة كشف أو أمر عمل جديد

// المرحلة 3: تصنيف البنود وقفل الفاتورة المغلقة
const ITEM_TYPES = ['labor', 'parts', 'external', 'other'];
const WORK_TYPES = ['mechanic', 'inspection', 'electrical'];
const cleanItemType = v => ITEM_TYPES.includes(v) ? v : 'labor';
const cleanWorkType = v => WORK_TYPES.includes(v) ? v : null;
const isInvoiceLocked = row => !!(row && (row.locked_at || row.status === 'invoiced'));
const lockedResponse = res => res.status(409).json({ success: false, code: 'INVOICE_LOCKED', message: 'الفاتورة مغلقة ومقفلة: معاينة وطباعة فقط، والتصحيح بإشعار دائن' });
async function insertInspectionItem(inspectionId, item) {
    await dbRun(`
        INSERT INTO inspection_items (inspection_id, category, service_description, quantity, price, total,
            item_type, work_type, technician_id, line_discount, part_id, vat_category, vat_exemption_reason)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [inspectionId, item.category || 'عام', item.service_description,
        Math.max(0, parseFloat(item.quantity) || 1),
        Math.max(0, parseFloat(item.price) || 0),
        Math.max(0, (parseFloat(item.quantity) || 1)) * Math.max(0, parseFloat(item.price) || 0), cleanItemType(item.item_type), cleanWorkType(item.work_type),
        item.technician_id || null, parseFloat(item.line_discount) || 0,
        cleanItemType(item.item_type) === 'parts' && item.part_id ? Number(item.part_id) : null,
        cleanVatCategory(item.vat_category), item.vat_exemption_reason || null]);
    await dbRun(`INSERT OR IGNORE INTO inspection_terms (term) VALUES (?)`, [item.service_description]);
}

// بند 15: تحقق إنشاء الكشف وإعادة حساب مجاميعه في الخادم، فلا تُقبل
// مجاميع العميل كما هي ولا بنود سالبة أو فارغة الأساس.
function validateInspectionPayload(body, { requireCustomerAndItems = false } = {}) {
    const b = body || {};
    const num = (v, dflt) => (v === undefined || v === null || v === '' ? dflt : Number(v));
    const name = String(b.customer_name || '').trim();
    const phone = String(b.customer_phone || '').trim();
    if (requireCustomerAndItems && !name && !phone) {
        return { error: 'اسم العميل أو رقم جواله مطلوب لحفظ الكشف' };
    }
    const discountAmount = num(b.discount_amount, 0);
    const discountValue = num(b.discount_value, 0);
    const paidAmount = num(b.paid_amount, 0);
    if (!Number.isFinite(discountAmount) || discountAmount < 0) return { error: 'مبلغ الخصم غير صالح' };
    if (!Number.isFinite(discountValue) || discountValue < 0) return { error: 'قيمة الخصم غير صالحة' };
    if (!Number.isFinite(paidAmount) || paidAmount < 0) return { error: 'المبلغ المدفوع غير صالح' };
    if (b.items === undefined || b.items === null) {
        if (requireCustomerAndItems) return { error: 'أضف بندًا واحدًا على الأقل لحفظ الكشف' };
        // تحديث بلا بنود: لا مجاميع سالبة تمر، ولا إعادة حساب
        for (const k of ['total_amount', 'vat_amount', 'final_amount', 'remaining_amount']) {
            const v = num(b[k], 0);
            if (!Number.isFinite(v) || v < 0) return { error: 'مجاميع الكشف غير صالحة' };
        }
        return { totals: null };
    }
    if (!Array.isArray(b.items) || b.items.length === 0) {
        return { error: 'أضف بندًا واحدًا على الأقل لحفظ الكشف' };
    }
    const r3 = n => Math.round(n * 1000) / 1000;
    let subtotalNet = 0;
    const nets = [];
    for (const item of b.items) {
        const desc = String((item && item.service_description) || '').trim();
        if (!desc) return { error: 'وصف كل بند مطلوب' };
        const qty = num(item.quantity, 1);
        const price = num(item.price, 0);
        const lineDiscount = num(item.line_discount, 0);
        if (!Number.isFinite(qty) || qty <= 0) return { error: `كمية بند «${desc}» يجب أن تكون أكبر من صفر` };
        if (!Number.isFinite(price) || price < 0) return { error: `سعر بند «${desc}» غير صالح` };
        if (!Number.isFinite(lineDiscount) || lineDiscount < 0 || lineDiscount > qty * price + 0.001) {
            return { error: `خصم بند «${desc}» غير صالح` };
        }
        const net = r3(qty * price - lineDiscount);
        nets.push({ net, vat_category: item.vat_category });
        subtotalNet = r3(subtotalNet + net);
    }
    const generalDiscount = Math.min(subtotalNet, discountAmount);
    const taxable = r3(subtotalNet - generalDiscount);
    const ratio = subtotalNet > 0 ? generalDiscount / subtotalNet : 0;
    const vat = r3(nets.reduce((sum, i) => sum + r3(i.net * (1 - ratio)) * vatRateFor(i.vat_category), 0));
    const finalAmount = Math.round((taxable + vat) * 100) / 100;
    return { totals: {
        total_amount: taxable, vat_amount: vat, final_amount: finalAmount,
        paid_amount: paidAmount,
        remaining_amount: Math.round(Math.max(0, finalAmount - paidAmount) * 100) / 100,
        discount_amount: discountAmount, discount_value: discountValue,
    } };
}
// أختام الفاتورة اختيارية لكل فاتورة عند التقفيل فقط، وتُحفظ على الفاتورة
function cleanInvoiceStamps(v) {
    const list = Array.isArray(v) ? v : String(v || '').split(',');
    return ['warranty', 'extra'].filter(k => list.map(x => String(x).trim()).includes(k));
}

app.post('/api/inspections', async (req, res) => {
    const {
        inspector_id, customer_name, customer_phone, car_type, car_color, car_model,
        plate_number, odometer, vin, items, total_amount, vat_amount, final_amount,
        paid_amount, remaining_amount, discount_code, discount_amount, discount_type, discount_value,
        status, car_status, job_order_notes, car_defects_diagram, technician_ids, test_driver_name, fault_inspector_name,
        bulk_kashif_mechanic_id, bulk_kashif_electrical_id, bulk_mechanic_worker_id, bulk_electrician_id
    } = req.body;

    if (status === 'invoiced') {
        return res.status(400).json({ success: false, code: 'INVOICED_VIA_CLOSE_ONLY',
            message: 'لا يصبح الكرت فاتورة عند الإنشاء؛ أغلقه من مسار تقفيل الفاتورة لتسجيل القيود والمستند' });
    }
    const validation = validateInspectionPayload(req.body, { requireCustomerAndItems: true });
    if (validation.error) return res.status(400).json({ success: false, message: validation.error });
    const totals = validation.totals;
    try {
        await dbRun('BEGIN TRANSACTION');

        let effectiveInspectorId = inspector_id || (req.body.inspector ? req.body.inspector.id : null);

        // التحقق من أن inspector_id موجود فعلاً في جدول الموظفين
        if (effectiveInspectorId) {
            const empCheck = await dbGet('SELECT id FROM employees WHERE id = ? AND is_active = 1', [effectiveInspectorId]);
            if (!empCheck) effectiveInspectorId = null;
        }
        // إذا لم يُحدد مفتش صالح، نأخذ أول موظف نشط في القاعدة
        if (!effectiveInspectorId) {
            const firstEmp = await dbGet('SELECT id FROM employees WHERE is_active = 1 ORDER BY id LIMIT 1');
            effectiveInspectorId = firstEmp ? firstEmp.id : null;
        }
        if (!effectiveInspectorId) {
            try { await dbRun('ROLLBACK'); } catch (e) { }
            return res.status(400).json({ message: 'لا يوجد موظفون في النظام. الرجاء إضافة موظف واحد على الأقل قبل حفظ التسعيرة.' });
        }

        const inspResult = await dbRun(`
            INSERT INTO inspections (
                inspector_id, customer_name, customer_phone, car_type, car_color, car_model,
                plate_number, odometer, vin, total_amount, vat_amount, final_amount,
                paid_amount, remaining_amount, discount_code, discount_amount, discount_type, discount_value,
                status, car_status, job_order_notes, car_defects_diagram, test_driver_name, fault_inspector_name,
                bulk_kashif_mechanic_id, bulk_kashif_electrical_id, bulk_mechanic_worker_id, bulk_electrician_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            effectiveInspectorId,
            customer_name || '',
            customer_phone || '',
            car_type || '',
            car_color || '',
            car_model || '',
            plate_number || '',
            odometer || '',
            vin || '',
            totals.total_amount,
            totals.vat_amount,
            totals.final_amount,
            totals.paid_amount,
            totals.remaining_amount,
            discount_code || null,
            totals.discount_amount,
            discount_type || null,
            totals.discount_value,
            status || 'new',
            car_status || (status === 'job_order' ? 'in_progress' : 'pending'),
            job_order_notes || '',
            car_defects_diagram || '',
            test_driver_name || '',
            fault_inspector_name || '',
            bulk_kashif_mechanic_id || null, bulk_kashif_electrical_id || null,
            bulk_mechanic_worker_id || null, bulk_electrician_id || null
        ]);

        const inspection_id = inspResult.lastID;

        if (items && Array.isArray(items)) {
            for (const item of items) {
                if (item.service_description) {
                    await insertInspectionItem(inspection_id, item);
                }
            }
        }

        if (technician_ids && Array.isArray(technician_ids)) {
            for (const tId of technician_ids) {
                if (tId) {
                    await dbRun(`INSERT INTO inspection_technicians (inspection_id, technician_id) VALUES (?, ?)`, [inspection_id, tId]);
                }
            }
        }

        // تحديث عداد مرات استخدام كود الخصم
        if (discount_code) {
            await dbRun(`UPDATE promo_codes SET times_used = times_used + 1 WHERE UPPER(code) = UPPER(?)`, [discount_code]);
        }

        await dbRun('COMMIT');
        
        // مزامنة تلقائية لبيانات العميل في جدول العملاء
        if (customer_phone || customer_name) {
            upsertClient(customer_name, customer_phone).catch(e => console.error("upsertClient error:", e));
        }

        res.status(201).json({ message: "تم الحفظ بنجاح", id: inspection_id, status: status || 'new' });
    } catch (error) {
        try { await dbRun('ROLLBACK'); } catch (e) { }
        console.error("Add Inspection Error:", error);
        res.status(500).json({ message: "خطأ في حفظ البيانات: " + error.message });
    }
});

// تحديث كشف أو أمر عمل موجود
app.put('/api/inspections/:id', async (req, res) => {
    const { id } = req.params;
    const {
        customer_name, customer_phone, car_type, car_color, car_model,
        plate_number, odometer, vin, items, total_amount, vat_amount, final_amount,
        paid_amount, remaining_amount, discount_code, discount_amount, discount_type, discount_value,
        status, car_status, job_order_notes,
        car_defects_diagram, technician_ids, test_driver_name, fault_inspector_name,
        bulk_kashif_mechanic_id, bulk_kashif_electrical_id, bulk_mechanic_worker_id, bulk_electrician_id
    } = req.body;

    try {
        const existingRow = await dbGet(`SELECT status, locked_at FROM inspections WHERE id = ?`, [id]);
        if (!existingRow) return res.status(404).json({ message: 'السجل غير موجود' });
        if (isInvoiceLocked(existingRow)) return lockedResponse(res);
        if (status === 'invoiced') {
            return res.status(400).json({ success: false, code: 'INVOICED_VIA_CLOSE_ONLY',
                message: 'لا يتحول الكرت إلى فاتورة بالتعديل؛ أغلقه من مسار تقفيل الفاتورة لتسجيل القيود والمستند' });
        }
        const validation = validateInspectionPayload(req.body);
        if (validation.error) return res.status(400).json({ success: false, message: validation.error });
        const totals = validation.totals || {
            total_amount: total_amount || 0, vat_amount: vat_amount || 0,
            final_amount: final_amount || 0, paid_amount: paid_amount || 0,
            remaining_amount: remaining_amount || 0,
            discount_amount: discount_amount || 0, discount_value: discount_value || 0,
        };
        await dbRun('BEGIN TRANSACTION');

        await dbRun(`
            UPDATE inspections 
            SET customer_name = ?, customer_phone = ?, car_type = ?, car_color = ?, car_model = ?, 
                plate_number = ?, odometer = ?, vin = ?, total_amount = ?, vat_amount = ?, final_amount = ?, 
                paid_amount = ?, remaining_amount = ?,
                discount_code = ?, discount_amount = ?, discount_type = ?, discount_value = ?,
                status = COALESCE(?, status),
                car_status = COALESCE(?, car_status),
                job_order_notes = COALESCE(?, job_order_notes),
                car_defects_diagram = COALESCE(?, car_defects_diagram),
                test_driver_name = COALESCE(?, test_driver_name),
                fault_inspector_name = COALESCE(?, fault_inspector_name),
                bulk_kashif_mechanic_id = ?, bulk_kashif_electrical_id = ?,
                bulk_mechanic_worker_id = ?, bulk_electrician_id = ?
            WHERE id = ?
        `, [
            customer_name || '',
            customer_phone || '',
            car_type || '',
            car_color || '',
            car_model || '',
            plate_number || '',
            odometer || '',
            vin || '',
            totals.total_amount,
            totals.vat_amount,
            totals.final_amount,
            totals.paid_amount,
            totals.remaining_amount,
            discount_code || null,
            totals.discount_amount,
            discount_type || null,
            totals.discount_value,
            status || null,
            car_status || null,
            job_order_notes !== undefined ? job_order_notes : null,
            car_defects_diagram !== undefined ? car_defects_diagram : null,
            test_driver_name !== undefined ? test_driver_name : null,
            fault_inspector_name !== undefined ? fault_inspector_name : null,
            bulk_kashif_mechanic_id || null, bulk_kashif_electrical_id || null,
            bulk_mechanic_worker_id || null, bulk_electrician_id || null,
            id
        ]);

        if (items && Array.isArray(items)) {
            await dbRun(`DELETE FROM inspection_items WHERE inspection_id = ?`, [id]);
            for (const item of items) {
                if (item.service_description) {
                    await insertInspectionItem(id, item);
                }
            }
        }

        if (technician_ids && Array.isArray(technician_ids)) {
            await dbRun(`DELETE FROM inspection_technicians WHERE inspection_id = ?`, [id]);
            for (const tId of technician_ids) {
                if (tId) {
                    await dbRun(`INSERT INTO inspection_technicians (inspection_id, technician_id) VALUES (?, ?)`, [id, tId]);
                    // إرسال إشعار فوري للفني
                    try {
                        const carLabel = `${car_type || ''} ${car_model || ''} (${formatPlateDisplayServer(plate_number)})`.trim();
                        await dbRun(`
                            INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                            VALUES ('employee', ?, 'تم إسناد أمر عمل لك 🛠️', ?, 'info')
                        `, [tId, `تم تعيينك للعمل على سيارة: ${carLabel || 'أمر عمل #' + id}`]);
                    } catch (ne) { console.error("Notification Error:", ne); }
                }
            }
        }

        await dbRun('COMMIT');
        
        // مزامنة تلقائية لبيانات العميل في جدول العملاء
        if (customer_phone || customer_name) {
            upsertClient(customer_name, customer_phone).catch(e => console.error("upsertClient error:", e));
        }

        res.json({ message: "تم التحديث بنجاح", id: id });
    } catch (error) {
        try { await dbRun('ROLLBACK'); } catch (e) { }
        console.error("Update Inspection Error:", error);
        res.status(500).json({ message: "خطأ في التحديث: " + error.message });
    }
});

// تحويل تسعيرة إلى أمر عمل أو تغيير الحالة
app.patch('/api/inspections/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status, car_status, job_order_notes } = req.body;
    // قيم الحالة المعتمدة في الكود الحالي فقط؛ غيرها يُرفض ولا يُخزَّن
    if (status === 'invoiced') {
        return res.status(400).json({ success: false, code: 'INVOICED_VIA_CLOSE_ONLY',
            message: 'لا يتحول الكرت إلى فاتورة بتغيير الحالة؛ أغلقه من مسار تقفيل الفاتورة لتسجيل القيود والمستند' });
    }
    const VALID_STATUSES = ['new', 'quotation', 'job_order'];
    const VALID_CAR_STATUSES = ['pending', 'in_progress', 'waiting_parts', 'ready', 'completed'];
    if (status && !VALID_STATUSES.includes(status)) {
        return res.status(400).json({ message: `قيمة status غير صالحة: ${status}` });
    }
    if (car_status && !VALID_CAR_STATUSES.includes(car_status)) {
        return res.status(400).json({ message: `قيمة car_status غير صالحة: ${car_status}` });
    }
    try {
        const existing = await dbGet(`SELECT id, status, locked_at FROM inspections WHERE id = ?`, [id]);
        if (!existing) {
            return res.status(404).json({ message: "لم يتم العثور على السجل" });
        }
        if (isInvoiceLocked(existing) && status && status !== existing.status) return lockedResponse(res);
        await dbRun(`
            UPDATE inspections
            SET status = COALESCE(?, status),
                car_status = COALESCE(?, car_status),
                job_order_notes = COALESCE(?, job_order_notes)
            WHERE id = ?
        `, [status || null, car_status || null, job_order_notes !== undefined ? job_order_notes : null, id]);

        // إشعار للإدارة عند جاهزية السيارة للتسليم
        if (car_status === 'ready') {
            try {
                const insp = await dbGet(`SELECT car_type, car_model, plate_number, customer_name FROM inspections WHERE id = ?`, [id]);
                const carLabel = insp ? `${insp.car_type || ''} ${insp.car_model || ''} (${formatPlateDisplayServer(insp.plate_number)})`.trim() : `#${id}`;
                await dbRun(`
                    INSERT INTO sys_notifications (recipient_type, title, message, type)
                    VALUES ('admin', 'سيارة جاهزة للتسليم ✅', ?, 'success')
                `, [`السيارة: ${carLabel} أصبحت جاهزة للتسليم للعميل ${insp ? insp.customer_name || '' : ''}`]);
            } catch (ne) { console.error("Notification Error:", ne); }
        }

        res.json({ message: "تم تحديث حالة المستند بنجاح", id, status, car_status });
    } catch (error) {
        console.error("Update Inspection Status Error:", error);
        res.status(500).json({ message: "خطأ في تحديث الحالة" });
    }
});

// حفظ ملاحظات أمر العمل
app.patch('/api/inspections/:id/notes', async (req, res) => {
    const { id } = req.params;
    const { notes } = req.body;
    try {
        await dbRun(`UPDATE inspections SET job_order_notes = ? WHERE id = ?`, [notes || '', id]);
        res.json({ message: "تم حفظ ملاحظات أمر العمل بنجاح" });
    } catch (error) {
        console.error("Error saving job order notes:", error);
        res.status(500).json({ message: "خطأ في حفظ الملاحظات" });
    }
});

// تحويل تسعيرة مباشرة إلى أمر عمل
app.post('/api/inspections/:id/convert-to-job', async (req, res) => {
    const { id } = req.params;
    try {
        const existing = await dbGet(`SELECT id, status, locked_at FROM inspections WHERE id = ?`, [id]);
        if (!existing) {
            return res.status(404).json({ message: "لم يتم العثور على السجل" });
        }
        if (isInvoiceLocked(existing)) return lockedResponse(res);
        await dbRun(`
            UPDATE inspections
            SET status = 'job_order',
                car_status = CASE WHEN car_status IS NULL OR car_status = '' THEN 'in_progress' ELSE car_status END
            WHERE id = ?
        `, [id]);

        try {
            const insp = await dbGet(`SELECT car_type, plate_number, customer_name FROM inspections WHERE id = ?`, [id]);
            await dbRun(`
                INSERT INTO sys_notifications (recipient_type, title, message, type)
                VALUES ('admin', 'تحويل تسعيرة لأمر عمل 🚗', ?, 'info')
            `, [`تم تحويل تسعيرة السيارة (${insp ? formatPlateDisplayServer(insp.plate_number) : ''}) إلى أمر عمل رقم #${id}`]);
        } catch (ne) { }

        res.json({ message: "تم تحويل التسعيرة إلى أمر عمل بنجاح", id, status: 'job_order' });
    } catch (error) {
        console.error("Convert Inspection Error:", error);
        res.status(500).json({ message: "خطأ في تحويل التسعيرة" });
    }
});

// ==========================
// 📷 مسارات رفع ومعاينة صور الكشوفات وأوامر العمل
// ==========================
app.post('/api/inspections/:id/photos', uploadPhoto.array('photos', 10), async (req, res) => {
    const { id } = req.params;
    const photo_type = req.body.photo_type || 'before'; // 'before', 'damaged_part', 'after'
    const caption = req.body.caption || '';

    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ message: "لم يتم اختيار أي صور" });
        }

        const insertedPhotos = [];
        for (const file of req.files) {
            const filePath = '/uploads/inspection_photos/' + file.filename;
            const result = await dbRun(`
                INSERT INTO inspection_photos (inspection_id, photo_type, file_path, caption)
                VALUES (?, ?, ?, ?)
            `, [id, photo_type, filePath, caption]);

            insertedPhotos.push({
                id: result.lastID,
                inspection_id: Number(id),
                photo_type,
                file_path: filePath,
                caption,
                created_at: new Date().toISOString()
            });
        }

        res.json({ message: "تم رفع الصور بنجاح", photos: insertedPhotos });
    } catch (error) {
        console.error("Upload Photos Error:", error);
        res.status(500).json({ message: "خطأ في رفع الصور: " + error.message });
    }
});

// جلب صور الكشف
app.get('/api/inspections/:id/photos', async (req, res) => {
    const { id } = req.params;
    try {
        const photos = await dbAll(`
            SELECT * FROM inspection_photos
            WHERE inspection_id = ?
            ORDER BY id DESC
        `, [id]);
        res.json(photos);
    } catch (error) {
        console.error("Get Photos Error:", error);
        res.status(500).json({ message: "خطأ في جلب الصور" });
    }
});

// حذف صورة
app.delete('/api/inspections/photos/:photo_id', async (req, res) => {
    const { photo_id } = req.params;
    try {
        const photo = await dbGet(`SELECT * FROM inspection_photos WHERE id = ?`, [photo_id]);
        if (photo) {
            const fullPath = path.join(__dirname, photo.file_path);
            if (fs.existsSync(fullPath)) {
                try { fs.unlinkSync(fullPath); } catch (e) { console.warn("Failed to delete file:", e); }
            }
            await dbRun(`DELETE FROM inspection_photos WHERE id = ?`, [photo_id]);
        }
        res.json({ message: "تم حذف الصورة بنجاح" });
    } catch (error) {
        console.error("Delete Photo Error:", error);
        res.status(500).json({ message: "خطأ في حذف الصورة" });
    }
});

// ==========================
// المرحلة 7: تهيئة ZATCA دون ربط فعلي بمنصة فاتورة.
// مستندات مقفلة برقم تسلسلي بلا فجوات وUUID وبصمة مرتبطة بالسابق
// وXML UBL 2.1 وQR يولدان محليًا ويؤرشفان؛ الحالة دائمًا not_sent
// ولا ادعاء cleared/reported. التفعيل الفعلي لاحقًا يتطلب CSR وOTP
// وCSID/PCSID من فاتورة واختبار مطابقة، ثم يضاف الإرسال فقط.
// ==========================
const zatcaRound = n => Math.round((Number(n) || 0) * 100) / 100;
const ZATCA_GENESIS_HASH = authCrypto.createHash('sha256').update('0').digest('base64');
function isValidVatNumber(v) { return /^\d{15}$/.test(String(v || '').trim()); }
function cleanVatCategory(v) {
    const c = String(v || 'standard').toLowerCase();
    return ['standard', 'zero', 'exempt'].includes(c) ? c : 'standard';
}
function vatRateFor(category) { return cleanVatCategory(category) === 'standard' ? 0.15 : 0; }
function xmlEsc(v) {
    return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
const money2 = n => zatcaRound(n).toFixed(2);

async function getSettingsMap() {
    const rows = await dbAll('SELECT `key`, `value` FROM settings');
    const map = {};
    for (const r of rows) map[r.key] = r.value;
    return map;
}
function establishmentFromSettings(s) {
    const est = {
        name: String(s.workshop_name || '').trim(),
        vat_number: String(s.vat_number || '').trim(),
        commercial_register: String(s.commercial_register || '').trim(),
        national_address: String(s.national_address || '').trim(),
    };
    est.missing = [];
    if (!est.name) est.missing.push('اسم المنشأة');
    if (!isValidVatNumber(est.vat_number)) est.missing.push('الرقم الضريبي (15 رقمًا)');
    if (!est.commercial_register) est.missing.push('السجل التجاري/الهوية');
    if (!est.national_address) est.missing.push('العنوان الوطني');
    est.complete = est.missing.length === 0;
    return est;
}
async function zatcaEnforced() {
    const map = await getSettingsMap();
    return String(map.zatca_enforce_closing || 'false') === 'true';
}
async function requireEstablishment(res) {
    const settingsMap = await getSettingsMap();
    const est = establishmentFromSettings(settingsMap);
    // مغلق افتراضيًا أثناء التطوير والتجربة: تقفيل عادي دون شروط ZATCA
    if (String(settingsMap.zatca_enforce_closing || 'false') !== 'true') return est;
    if (!est.complete) {
        res.status(400).json({
            success: false,
            message: 'بيانات المنشأة لتهيئة ZATCA غير مكتملة: ' + est.missing.join('، ')
                + ' — أكملها من إعدادات ZATCA قبل إغلاق الفاتورة',
        });
        return null;
    }
    return est;
}
// حل بيانات المشتري: صريح في الطلب، أو عميل مرتبط، أو لقطة الكرت،
// أو عميل بنفس الجوال. B2B يشترط رقمًا ضريبيًا صالحًا وعنوانًا.
async function resolveBuyer(insp, body) {
    let client = null;
    if (body.client_id) client = await dbGet(`SELECT * FROM clients WHERE id = ?`, [body.client_id]);
    if (!client && insp.customer_phone) {
        client = await dbGet(`SELECT * FROM clients WHERE phone = ? ORDER BY id DESC`, [insp.customer_phone]);
    }
    const buyer = {
        client_id: client ? client.id : (body.client_id || insp.client_id || null),
        name: String(body.customer_name || insp.customer_name || (client && client.name) || 'عميل').trim(),
        customer_type: String(body.customer_type || insp.customer_type
            || (client && client.customer_type) || 'b2c').toLowerCase() === 'b2b' ? 'b2b' : 'b2c',
        vat_number: String(body.customer_vat_number || insp.customer_vat_number
            || (client && client.vat_number) || '').trim(),
        national_address: String(body.customer_national_address || insp.customer_national_address
            || (client && client.national_address) || '').trim(),
    };
    const enforce = await zatcaEnforced();
    if (enforce && buyer.vat_number && !isValidVatNumber(buyer.vat_number)) {
        return { error: 'الرقم الضريبي للعميل يجب أن يكون 15 رقمًا بالضبط' };
    }
    if (enforce && buyer.customer_type === 'b2b' && (!buyer.vat_number || !buyer.national_address)) {
        return { error: 'فاتورة B2B تشترط الرقم الضريبي للعميل (15 رقمًا) وعنوانه الوطني' };
    }
    buyer.invoice_type = buyer.customer_type === 'b2b' ? 'standard' : 'simplified';
    if (enforce && body.invoice_type === 'standard' && !buyer.vat_number) {
        return { error: 'الفاتورة الضريبية القياسية تشترط رقمًا ضريبيًا للعميل' };
    }
    if (body.invoice_type === 'standard' || body.invoice_type === 'simplified') {
        buyer.invoice_type = body.invoice_type;
    }
    return { buyer };
}

function zatcaQrPayload({ sellerName, sellerVat, issuedAt, total, vat, documentHash }) {
    const tags = [
        [1, sellerName], [2, sellerVat], [3, issuedAt],
        [4, money2(total)], [5, money2(vat)], [6, documentHash],
    ];
    const parts = [];
    for (const [tag, value] of tags) {
        const buf = Buffer.from(String(value), 'utf8');
        parts.push(Buffer.from([tag, buf.length]), buf);
    }
    return Buffer.concat(parts).toString('base64');
}

// XML UBL 2.1 محلي. البصمة تحسب على XML قبل إدراج مرجع QR
// (كما تستثنى التوقيعات من بصمة المستند)، والتحقق يزيل مرجع QR.
function buildZatcaXml(doc) {
    const typeCode = doc.document_type === 'credit_note' ? '381'
        : doc.document_type === 'debit_note' ? '383' : '388';
    const subtype = doc.document_type === 'simplified_invoice' ? '0200000' : '0100000';
    const [issueDate, issueTimeRaw] = String(doc.issued_at).split('T');
    const issueTime = (issueTimeRaw || '00:00:00').replace(/\..*$/, '').replace(/Z$/, '');
    const catCode = { standard: 'S', zero: 'Z', exempt: 'E' };
    const subtotals = ['standard', 'zero', 'exempt']
        .filter(c => doc.amounts[c] > 0 || c === 'standard')
        .map(c => `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="SAR">${money2(doc.amounts[c])}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="SAR">${money2(c === 'standard' ? doc.vat_amount : 0)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${catCode[c]}</cbc:ID>
        <cbc:Percent>${c === 'standard' ? '15' : '0'}</cbc:Percent>${c === 'exempt' && doc.exemption_reason ? `
        <cbc:TaxExemptionReason>${xmlEsc(doc.exemption_reason)}</cbc:TaxExemptionReason>` : ''}
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`).join('\n');
    const lines = doc.lines.map((l, i) => `  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="PCE">${Number(l.quantity) || 1}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="SAR">${money2(l.net_amount)}</cbc:LineExtensionAmount>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="SAR">${money2(l.vat_amount)}</cbc:TaxAmount>
      <cbc:RoundingAmount currencyID="SAR">${money2(l.net_amount + l.vat_amount)}</cbc:RoundingAmount>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Name>${xmlEsc(l.description)}</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${catCode[cleanVatCategory(l.vat_category)]}</cbc:ID>
        <cbc:Percent>${cleanVatCategory(l.vat_category) === 'standard' ? '15' : '0'}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="SAR">${money2(l.unit_price)}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ProfileID>reporting:1.0</cbc:ProfileID>
  <cbc:ID>${xmlEsc(doc.document_number)}</cbc:ID>
  <cbc:UUID>${xmlEsc(doc.uuid)}</cbc:UUID>
  <cbc:IssueDate>${issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${issueTime}</cbc:IssueTime>
  <cbc:InvoiceTypeCode name="${subtype}">${typeCode}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>${doc.original_number ? `
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${xmlEsc(doc.original_number)}</cbc:ID>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>` : ''}
  <cac:AdditionalDocumentReference>
    <cbc:ID>ICV</cbc:ID>
    <cbc:UUID>${doc.sequence_number}</cbc:UUID>
  </cac:AdditionalDocumentReference>
  <cac:AdditionalDocumentReference>
    <cbc:ID>PIH</cbc:ID>
    <cac:Attachment>
      <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${xmlEsc(doc.previous_hash)}</cbc:EmbeddedDocumentBinaryObject>
    </cac:Attachment>
  </cac:AdditionalDocumentReference>${doc.reason ? `
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>10</cbc:PaymentMeansCode>
    <cbc:InstructionNote>${xmlEsc(doc.reason)}</cbc:InstructionNote>
  </cac:PaymentMeans>` : ''}
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="CRN">${xmlEsc(doc.seller.commercial_register)}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PostalAddress>
        <cbc:StreetName>${xmlEsc(doc.seller.national_address)}</cbc:StreetName>
        <cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${xmlEsc(doc.seller.vat_number)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEsc(doc.seller.name)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>${doc.buyer.national_address ? `
      <cac:PostalAddress>
        <cbc:StreetName>${xmlEsc(doc.buyer.national_address)}</cbc:StreetName>
        <cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>` : ''}${doc.buyer.vat_number ? `
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${xmlEsc(doc.buyer.vat_number)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>` : ''}
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xmlEsc(doc.buyer.name)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="SAR">${money2(doc.vat_amount)}</cbc:TaxAmount>
${subtotals}
  </cac:TaxTotal>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="SAR">${money2(doc.vat_amount)}</cbc:TaxAmount>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="SAR">${money2(doc.subtotal)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="SAR">${money2(doc.subtotal)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="SAR">${money2(doc.total_amount)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="SAR">${money2(doc.total_amount)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${lines}
</Invoice>`;
}
function zatcaHashOf(previousHash, xmlCore) {
    return authCrypto.createHash('sha256').update(previousHash + '|' + xmlCore).digest('base64');
}
function stripQrReference(xml) {
    return String(xml).replace(/\n  <cac:AdditionalDocumentReference>\n    <cbc:ID>QR<\/cbc:ID>[\s\S]*?<\/cac:AdditionalDocumentReference>/, '');
}

// أرشفة مستند داخل Transaction الإصدار نفسها: تسلسل بلا فجوات
// (MAX+1 داخل المعاملة) وبصمة مرتبطة بالسابق. لا اتصال خارجي.
async function archiveZatcaDocument(input) {
    const last = await dbGet(
        `SELECT sequence_number, document_hash FROM zatca_documents ORDER BY sequence_number DESC LIMIT 1${isMySQL ? ' FOR UPDATE' : ''}`);
    const sequence = (last ? Number(last.sequence_number) : 0) + 1;
    const previousHash = last ? last.document_hash : ZATCA_GENESIS_HASH;
    const prefix = input.document_type === 'credit_note' ? 'CN'
        : input.document_type === 'debit_note' ? 'DN' : 'INV';
    const documentNumber = `${prefix}-${String(sequence).padStart(6, '0')}`;
    const doc = { ...input, sequence_number: sequence, document_number: documentNumber, previous_hash: previousHash };
    const xmlCore = buildZatcaXml(doc);
    doc.document_hash = zatcaHashOf(previousHash, xmlCore);
    doc.qr_payload = zatcaQrPayload({
        sellerName: doc.seller.name, sellerVat: doc.seller.vat_number,
        issuedAt: doc.issued_at, total: doc.total_amount, vat: doc.vat_amount,
        documentHash: doc.document_hash,
    });
    doc.xml_content = xmlCore.replace('</Invoice>',
        `  <cac:AdditionalDocumentReference>\n    <cbc:ID>QR</cbc:ID>\n    <cac:Attachment>\n      <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${doc.qr_payload}</cbc:EmbeddedDocumentBinaryObject>\n    </cac:Attachment>\n  </cac:AdditionalDocumentReference>\n</Invoice>`);
    const ins = await dbRun(
        `INSERT INTO zatca_documents
         (sequence_number, document_type, document_number, inspection_id, credit_note_id,
          uuid, previous_hash, document_hash, zatca_status, subtotal,
          standard_amount, zero_amount, exempt_amount, vat_amount, total_amount,
          xml_content, qr_payload, issued_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'not_sent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sequence, doc.document_type, documentNumber, doc.inspection_id || null,
         doc.credit_note_id || null, doc.uuid, previousHash, doc.document_hash,
         doc.subtotal, doc.amounts.standard, doc.amounts.zero, doc.amounts.exempt,
         doc.vat_amount, doc.total_amount, doc.xml_content, doc.qr_payload,
         doc.issued_at, doc.created_by || null]);
    doc.id = ins.lastID || ins.insertId;
    doc.zatca_status = 'not_sent';
    return doc;
}
function zatcaDocSummary(doc) {
    if (!doc) return null;
    return {
        id: doc.id, sequence_number: doc.sequence_number,
        document_type: doc.document_type, document_number: doc.document_number,
        uuid: doc.uuid, previous_hash: doc.previous_hash,
        document_hash: doc.document_hash, zatca_status: 'not_sent',
        qr_payload: doc.qr_payload,
    };
}

// إعدادات ZATCA للمدير فقط: بيانات منشأة وخانات CSR/CSID/PCSID
// وبيئة sandbox/production جاهزة دون توليد شهادات أو اتصال خارجي.
// الأسرار لا تعاد كاملة أبدًا؛ يظهر أنها مضبوطة وآخر 4 أحرف فقط.
const ZATCA_SETTING_KEYS = ['workshop_name', 'vat_number', 'commercial_register',
    'national_address', 'zatca_environment', 'zatca_csr', 'zatca_csid', 'zatca_pcsid'];
app.get('/api/zatca/settings', async (req, res) => {
    try {
        const s = await getSettingsMap();
        const est = establishmentFromSettings(s);
        const mask = v => v ? '****' + String(v).slice(-4) : '';
        res.json({
            workshop_name: est.name, vat_number: est.vat_number,
            commercial_register: est.commercial_register,
            national_address: est.national_address,
            establishment_complete: est.complete, missing: est.missing,
            zatca_environment: s.zatca_environment || 'sandbox',
            zatca_csr_configured: !!s.zatca_csr, zatca_csr_masked: mask(s.zatca_csr),
            zatca_csid_configured: !!s.zatca_csid, zatca_csid_masked: mask(s.zatca_csid),
            zatca_pcsid_configured: !!s.zatca_pcsid, zatca_pcsid_masked: mask(s.zatca_pcsid),
            zatca_status: 'not_sent',
            note: 'تهيئة دون ربط فعلي: التفعيل يتطلب CSR وOTP وCSID/PCSID من منصة فاتورة واختبار مطابقة',
        });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في جلب إعدادات ZATCA: ' + error.message });
    }
});
app.put('/api/zatca/settings', async (req, res) => {
    try {
        const body = req.body || {};
        if (body.vat_number !== undefined) body.vat_number = String(body.vat_number).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^0-9]/g, '');
        if (body.vat_number !== undefined && String(body.vat_number).trim()
            && !isValidVatNumber(body.vat_number)) {
            return res.status(400).json({ success: false, message: 'الرقم الضريبي للمنشأة يجب أن يكون 15 رقمًا بالضبط' });
        }
        if (body.zatca_environment !== undefined
            && !['sandbox', 'production'].includes(String(body.zatca_environment))) {
            return res.status(400).json({ success: false, message: 'بيئة ZATCA إما sandbox أو production' });
        }
        for (const key of ZATCA_SETTING_KEYS) {
            if (body[key] !== undefined && body[key] !== null) {
                await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`,
                    [key, String(body[key]).trim()]);
            }
        }
        const est = establishmentFromSettings(await getSettingsMap());
        res.json({
            success: true, message: 'حُفظت إعدادات تهيئة ZATCA (دون ربط فعلي)',
            establishment_complete: est.complete, missing: est.missing,
            zatca_status: 'not_sent',
        });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في حفظ إعدادات ZATCA: ' + error.message });
    }
});

// صفحة إرسال الفواتير للهيئة: مهيأة بالكامل دون ربط فعلي الآن.
// الحالة الحقيقية لكل مستند not_sent حتى تفعيل CSID والربط، وزر الإرسال
// اليدوي يرفض صراحة ولا يدّعي إرسالًا لم يحدث.
app.get('/api/zatca/send-list', async (req, res) => {
    try {
        const { from, to, type, status, search, mine } = req.query;
        let where = []; let params = [];
        if (from) { where.push('date(issued_at) >= date(?)'); params.push(from); }
        if (to) { where.push('date(issued_at) <= date(?)'); params.push(to); }
        if (type && type !== 'all') { where.push('document_type = ?'); params.push(type); }
        if (status && status !== 'all') { where.push('zatca_status = ?'); params.push(status); }
        if (search) { where.push('(document_number LIKE ? OR CAST(inspection_id AS CHAR) LIKE ?)'); params.push('%' + search + '%', '%' + search + '%'); }
        if (mine === '1' && req.authUser) { where.push('created_by = ?'); params.push(String(req.authUser.username || '')); }
        const docs = await dbAll(
            `SELECT id, sequence_number, document_type, document_number, inspection_id,
                    credit_note_id, zatca_status, http_status, xml_accepted, device_number,
                    invoice_type_code, error_message, sent_at, send_attempts,
                    total_amount, issued_at, created_by
             FROM zatca_documents ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
             ORDER BY sequence_number DESC`, params);
        res.json({ documents: docs, connected: false, zatca_status: 'not_sent',
            note: 'الربط بالهيئة غير مفعل بعد؛ كل المستندات بانتظار الإرسال' });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في جلب قائمة إرسال ZATCA: ' + error.message });
    }
});
app.post('/api/zatca/documents/:id/send', async (req, res) => {
    try {
        const doc = await dbGet(`SELECT id, document_number, zatca_status FROM zatca_documents WHERE id = ?`, [req.params.id]);
        if (!doc) return res.status(404).json({ message: 'المستند غير موجود' });
        return res.status(409).json({ success: false, connected: false,
            message: 'الربط بالهيئة غير مفعل بعد: الصفحة مهيأة والإرسال يبدأ بعد شهادات CSID وتفعيل الربط',
            document_number: doc.document_number, zatca_status: doc.zatca_status || 'not_sent' });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في إرسال ZATCA: ' + error.message });
    }
});
app.get('/api/zatca/documents', async (req, res) => {
    try {
        const docs = await dbAll(
            `SELECT id, sequence_number, document_type, document_number, inspection_id,
                    credit_note_id, uuid, previous_hash, document_hash, zatca_status,
                    subtotal, standard_amount, zero_amount, exempt_amount,
                    vat_amount, total_amount, issued_at, created_by
             FROM zatca_documents ORDER BY sequence_number`);
        res.json({ documents: docs, zatca_status: 'not_sent' });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في جلب مستندات ZATCA: ' + error.message });
    }
});
app.get('/api/zatca/documents/:id/xml', async (req, res) => {
    try {
        const doc = await dbGet(`SELECT * FROM zatca_documents WHERE id = ?`, [req.params.id]);
        if (!doc) return res.status(404).json({ message: 'المستند غير موجود' });
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${doc.document_number}.xml"`);
        res.send(doc.xml_content);
    } catch (error) {
        res.status(500).json({ message: 'خطأ في تنزيل XML: ' + error.message });
    }
});
app.get('/api/zatca/documents/:id/qr', async (req, res) => {
    try {
        const doc = await dbGet(`SELECT * FROM zatca_documents WHERE id = ?`, [req.params.id]);
        if (!doc) return res.status(404).json({ message: 'المستند غير موجود' });
        res.json({
            document_number: doc.document_number, qr_payload: doc.qr_payload,
            document_hash: doc.document_hash, zatca_status: 'not_sent',
            note: 'QR محلي بالوسوم 1-6؛ وسوم التوقيع تضاف بعد CSID عند الربط الفعلي',
        });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في جلب QR: ' + error.message });
    }
});
// مستند فاتورة/إشعار من شاشة كرت العمل
app.get('/api/inspections/:id/zatca-document', async (req, res) => {
    try {
        const doc = await dbGet(
            `SELECT id, sequence_number, document_type, document_number, uuid,
                    previous_hash, document_hash, zatca_status, qr_payload, issued_at
             FROM zatca_documents WHERE inspection_id = ? AND credit_note_id IS NULL
             ORDER BY sequence_number DESC LIMIT 1`, [req.params.id]);
        if (!doc) return res.status(404).json({ message: 'لا مستند ZATCA مؤرشف لهذه الفاتورة بعد' });
        res.json(doc);
    } catch (error) {
        res.status(500).json({ message: 'خطأ في جلب مستند الفاتورة: ' + error.message });
    }
});
// التحقق المحلي من سلسلة البصمات: كسر أو عبث بالأرشيف يُكشف برقم التسلسل
app.get('/api/zatca/chain/verify', async (req, res) => {
    try {
        const docs = await dbAll(`SELECT * FROM zatca_documents ORDER BY sequence_number`);
        let previousHash = ZATCA_GENESIS_HASH;
        for (let i = 0; i < docs.length; i++) {
            const doc = docs[i];
            const expectedSeq = i + 1;
            if (Number(doc.sequence_number) !== expectedSeq
                || doc.previous_hash !== previousHash
                || zatcaHashOf(doc.previous_hash, stripQrReference(doc.xml_content)) !== doc.document_hash) {
                return res.json({
                    ok: false, documents: docs.length,
                    broken_at_sequence: Number(doc.sequence_number),
                    message: `سلسلة البصمات مكسورة عند التسلسل ${doc.sequence_number}`,
                });
            }
            previousHash = doc.document_hash;
        }
        res.json({ ok: true, documents: docs.length, zatca_status: 'not_sent' });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في التحقق من السلسلة: ' + error.message });
    }
});
// مصدر VAT الوحيد: المستندات المؤرشفة (فواتير وإشعارات) بتاريخ إصدارها.
// لا تسعيرات ولا كروت غير مقفلة، والخصم داخل المستند أصلًا فلا يطرح ثانية،
// والإشعار الدائن يخفض والإشعار المدين يرفع.
// قرار عمر 2026-12-21: استيراد الكرت اليومي يستبعد مقصودًا من تقرير VAT
// دون أرشفة تاريخية، فلا ينشأ له مستند مؤرشف، وأي مستند مرتبط بفاتورة
// مستوردة (قيودها reference_type = daily_card_import) يخرج من التقرير صراحة.
const VAT_DAILY_IMPORT_NOTE = 'استيراد الكرت اليومي يستبعد مقصودًا من تقرير VAT بقرار عمر، دون أرشفة تاريخية؛ التقرير من المستندات المؤرشفة فقط.';
async function archivedVatDocuments(from, to) {
    const docs = await dbAll(`SELECT z.*, i.customer_name, i.customer_phone, i.payment_method
        FROM zatca_documents z LEFT JOIN inspections i ON i.id = z.inspection_id
        WHERE NOT EXISTS (SELECT 1 FROM cash_box_entries c
            WHERE c.job_order_id = z.inspection_id AND c.reference_type = 'daily_card_import')
        ORDER BY z.sequence_number`);
    return docs.filter(d => {
        const day = String(d.issued_at || d.created_at || '').slice(0, 10);
        return day >= from && day <= to;
    });
}
function vatDocumentSign(d) { return d.document_type === 'credit_note' ? -1 : 1; }
// تقرير VAT للفترة من المستندات المقفلة المؤرشفة فقط
app.get('/api/reports/vat', async (req, res) => {
    try {
        const from = req.query.from || '1970-01-01';
        const to = req.query.to || '2999-12-31';
        const inPeriod = await archivedVatDocuments(from, to);
        const sum = (list, key) => zatcaRound(list.reduce((s, d) => s + (Number(d[key]) || 0), 0));
        const invoices = inPeriod.filter(d => d.document_type === 'standard_invoice'
            || d.document_type === 'simplified_invoice');
        const credits = inPeriod.filter(d => d.document_type === 'credit_note');
        const debits = inPeriod.filter(d => d.document_type === 'debit_note');
        const outputVat = zatcaRound(sum(invoices, 'vat_amount') + sum(debits, 'vat_amount'));
        const creditVat = sum(credits, 'vat_amount');
        res.json({
            from, to,
            standard_sales: zatcaRound(sum(invoices, 'standard_amount') + sum(debits, 'standard_amount')),
            zero_rated_sales: zatcaRound(sum(invoices, 'zero_amount') + sum(debits, 'zero_amount')),
            exempt_sales: zatcaRound(sum(invoices, 'exempt_amount') + sum(debits, 'exempt_amount')),
            returns_standard: sum(credits, 'standard_amount'),
            returns_zero: sum(credits, 'zero_amount'),
            returns_exempt: sum(credits, 'exempt_amount'),
            output_vat: outputVat, credit_vat: creditVat,
            net_vat_due: zatcaRound(outputVat - creditVat),
            documents: inPeriod.length, zatca_status: 'not_sent',
            vat_excluded_daily_card_import: true, vat_note: VAT_DAILY_IMPORT_NOTE,
        });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في تقرير VAT: ' + error.message });
    }
});

// ==========================
// 🧾 مسارات الفواتير الضريبية وتحويل المستندات (Tax Invoices & ZATCA Integration)
// ==========================

// إغلاق الفاتورة داخل كرت العمل (المرحلة 3): فني مصنف لكل بند labor،
// مبلغ مستلم إلزامي موزع على طرق دفع، قفل، وقيود صندوق — Transaction واحدة.
// convert-to-invoice اسم قديم لنفس الإغلاق حتى لا يوجد مسار التفاف.
async function closeInvoiceHandler(req, res) {
    if (await licenseGate(res)) return;
    const { id } = req.params;
    const body = req.body || {};
    const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
    const round3 = n => Math.round((Number(n) || 0) * 1000) / 1000;
    try {
        const insp = await dbGet(`SELECT * FROM inspections WHERE id = ?`, [id]);
        if (!insp) return res.status(404).json({ message: "أمر العمل غير موجود" });
        // إعادة محاولة بنفس مفتاح الإغلاق تعيد الفاتورة نفسها دون قيود جديدة
        const closeIdempotencyKey = String(body.idempotency_key || '').trim().slice(0, 100) || null;
        if (isInvoiceLocked(insp)) {
            if (closeIdempotencyKey && insp.close_idempotency_key === closeIdempotencyKey) {
                return res.json({
                    success: true, idempotent_replay: true,
                    message: 'الفاتورة مقفلة أصلًا بنفس مفتاح الإغلاق؛ لم تُسجل قيود جديدة',
                    id: Number(id), invoice_number: insp.invoice_number,
                    invoiced_at: insp.invoiced_at, status: 'invoiced',
                    vat_amount: Number(insp.vat_amount) || 0,
                    final_amount: Number(insp.final_amount) || 0,
                    paid_amount: Number(insp.paid_amount) || 0,
                    credit_amount: Number(insp.remaining_amount) || 0,
                    change_amount: 0,
                    remaining_amount: Number(insp.remaining_amount) || 0,
                });
            }
            return lockedResponse(res);
        }

        const delegateWarnings = await delegateExpenseWarnings(Number(id));
        if (delegateWarnings.length && !body.acknowledge_delegate_expense_warning) {
            return res.status(409).json({ success: false, code: 'DELEGATE_EXPENSE_UNAPPROVED',
                delegate_expense_warning: true, warnings: delegateWarnings,
                message: 'تنبيه: يوجد فاتورة مندوب مرتبطة بهذا الكرت لم يعتمد المدير مصروفها بعد. يمكنك المتابعة والتقفيل بقرارك، وسيُسجل التجاوز.' });
        }
        if (body.received_amount === undefined || body.received_amount === null || body.received_amount === ''
            || isNaN(parseFloat(body.received_amount)) || parseFloat(body.received_amount) < 0) {
            return res.status(400).json({ success: false, message: 'المبلغ المستلم إلزامي قبل الإغلاق (الصفر صريح مع آجل كامل وسبب)' });
        }
        const received = round3(body.received_amount);
        const payments = body.payments || {};
        const METHODS = ['cash', 'card', 'transfer', 'tabby', 'credit'];
        for (const k of Object.keys(payments)) {
            if (!METHODS.includes(k)) return res.status(400).json({ success: false, message: `طريقة دفع غير صالحة: ${k}` });
            if (isNaN(parseFloat(payments[k])) || parseFloat(payments[k]) < 0) {
                return res.status(400).json({ success: false, message: `مبلغ طريقة الدفع ${k} غير صالح` });
            }
        }
        const paidNow = round3(['cash', 'card', 'transfer', 'tabby']
            .reduce((sum, k) => sum + (parseFloat(payments[k]) || 0), 0));
        if (Math.abs(paidNow - received) > 0.0005) {
            return res.status(400).json({ success: false, message: `توزيع طرق الدفع (${paidNow}) لا يساوي المبلغ المستلم (${received})` });
        }
        // عملية تابي من النظام: لا تقفيل بها إلا مكتملة وبنفس حصة تابي
        // من الفاتورة قبل الرسوم، وتُربط بالفاتورة فلا تُستخدم مرتين.
        // بلا tabby_payment_id يبقى التقفيل اليدوي بتابي كما كان.
        let tabbyPaymentRow = null;
        if (body.tabby_payment_id) {
            await ensureTabbyPaymentsTable();
            tabbyPaymentRow = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [Number(body.tabby_payment_id)]);
            if (!tabbyPaymentRow || Number(tabbyPaymentRow.inspection_id) !== Number(id)) {
                return res.status(400).json({ success: false, message: 'عملية تابي لا تخص هذا الكرت' });
            }
            if (!tabbyCheckout.isTabbySuccess(tabbyPaymentRow.status)) {
                return res.status(409).json({ success: false, message: 'عملية تابي لم تكتمل بعد، تابع حالتها حتى تكتمل أو ألغها' });
            }
            if (tabbyPaymentRow.invoice_number) {
                return res.status(409).json({ success: false, message: 'عملية تابي مربوطة بفاتورة سابقة' });
            }
            if (Math.abs((Number(tabbyPaymentRow.invoice_amount) || 0) - (parseFloat(payments.tabby) || 0)) > 0.01) {
                return res.status(400).json({ success: false, message: 'مبلغ تابي في التوزيع لا يساوي مبلغ عملية تابي المكتملة' });
            }
        }

        const items = await dbAll(`SELECT * FROM inspection_items WHERE inspection_id = ? ORDER BY id`, [id]);
        if (!items.length) return res.status(400).json({ success: false, message: 'لا بنود في كرت العمل للإغلاق' });

        // إسناد الفنيين: لكل بند، أو فني واحد للكل، أو بحسب نوع الشغل
        const assignMap = {};
        if (Array.isArray(body.assignments)) {
            for (const a of body.assignments) if (a && a.item_id) assignMap[a.item_id] = a;
        }
        if (body.item_types && typeof body.item_types === 'object') {
            for (const item of items) {
                if (body.item_types[item.id]) item.item_type = cleanItemType(body.item_types[item.id]);
            }
        }
        const laborItems = items.filter(i => cleanItemType(i.item_type) === 'labor');
        for (const item of laborItems) {
            const a = assignMap[item.id] || {};
            item._technicians = Array.isArray(a.technicians) && a.technicians.length
                ? a.technicians.map(t => ({ technician_id: Number(t.technician_id || t.id), share_percent: t.share_percent != null ? parseFloat(t.share_percent) : null })).filter(t => t.technician_id)
                : null;
            item._technician_id = (item._technicians && item._technicians[0].technician_id) || a.technician_id || item.technician_id
                || (body.by_work_type && body.by_work_type[cleanWorkType(item.work_type) || a.work_type])
                || body.technician_id || null;
            if (!item._technicians && item._technician_id) item._technicians = [{ technician_id: Number(item._technician_id), share_percent: 100 }];
            item._work_type = cleanWorkType(a.work_type) || cleanWorkType(item.work_type);
            if (!item._technician_id) {
                return res.status(400).json({ success: false, message: `بند الأجور «${item.service_description}» بلا فني: اختيار الفني المصنف إلزامي قبل الإغلاق` });
            }
            const tech = await dbGet(`SELECT id, name, specialty FROM employees WHERE id = ? AND is_active = 1`, [item._technician_id]);
            if (!tech) return res.status(400).json({ success: false, message: `الفني المسند لبند «${item.service_description}» غير موجود أو غير نشط` });
            item._tech = tech;
            // أكثر من فني للخدمة الواحدة: حصص متساوية إن لم تُحدد نسب،
            // ومجموع النسب يجب أن يساوي 100 إن حُددت
            const shareSum = item._technicians.reduce((sum, t) => sum + (t.share_percent || 0), 0);
            if (item._technicians.some(t => t.share_percent == null) || shareSum === 0) {
                const each = Math.round((100 / item._technicians.length) * 100) / 100;
                item._technicians.forEach(t => { t.share_percent = each; });
                item._technicians[0].share_percent = Math.round((100 - each * (item._technicians.length - 1)) * 100) / 100;
            } else if (Math.abs(shareSum - 100) > 0.01) {
                return res.status(400).json({ success: false, message: `مجموع نسب فنيي بند «${item.service_description}» يجب أن يساوي 100%` });
            }
            for (const t of item._technicians) {
                const row = await dbGet(`SELECT id, name, specialty FROM employees WHERE id = ? AND is_active = 1`, [t.technician_id]);
                if (!row) return res.status(400).json({ success: false, message: `فني مسند لبند «${item.service_description}» غير موجود أو غير نشط` });
                t.name = row.name;
            }
            if (!item._work_type) item._work_type = cleanWorkType(tech.specialty);
            if (!item._work_type) {
                return res.status(400).json({ success: false, message: `بند الأجور «${item.service_description}» بلا نوع شغل (ميكانيكا/كشف/كهرباء)` });
            }
        }

        // المرحلة 7: لا إغلاق قبل اكتمال بيانات المنشأة، والمشتري B2B
        // برقم ضريبي وعنوان؛ الرقم التسلسلي يخصصه الخادم بلا فجوات
        const establishment = await requireEstablishment(res);
        if (!establishment) return;
        const buyerResult = await resolveBuyer(insp, body);
        if (buyerResult.error) return res.status(400).json({ success: false, message: buyerResult.error });
        const buyer = buyerResult.buyer;

        // المجاميع من البنود في الخادم، لا من الواجهة؛ VAT بحسب تصنيف
        // كل بند (خاضعة 15% / صفرية / معفاة بسبب)
        let subtotal = 0;
        for (const item of items) {
            const gross = Number(item.total) || (Number(item.quantity) || 1) * (Number(item.price) || 0);
            item._net = round3(Math.max(0, gross - (parseFloat(item.line_discount) || 0)));
            item._vat_category = cleanVatCategory(
                (body.item_vat_categories && body.item_vat_categories[item.id]) || item.vat_category);
            item._vat_exemption_reason = (body.item_vat_exemption_reasons
                && body.item_vat_exemption_reasons[item.id]) || item.vat_exemption_reason || null;
            if (item._vat_category === 'exempt' && !String(item._vat_exemption_reason || '').trim()) {
                return res.status(400).json({ success: false, message: `بند «${item.service_description}» معفى: سبب الإعفاء إلزامي` });
            }
            subtotal = round3(subtotal + item._net);
        }
        const pointsRedeemed = Math.max(0, Math.floor(Number(body.points_redeemed) || 0));
        if (pointsRedeemed > 0) {
            const balRow = await dbGet(`SELECT COALESCE(FLOOR(SUM(paid_amount) / 100), 0) AS earned,
                COALESCE(SUM(points_redeemed), 0) AS redeemed FROM inspections
                WHERE locked_at IS NOT NULL AND customer_phone = ?`, [insp.customer_phone || '']).catch(() => null);
            const balance = balRow ? Number(balRow.earned) - Number(balRow.redeemed) : 0;
            if (pointsRedeemed > balance) {
                return res.status(400).json({ success: false, message: `نقاط العميل المتاحة ${balance} فقط` });
            }
        }
        const generalDiscount = round2(Math.min(subtotal,
            Math.max(0, parseFloat(insp.discount_amount) || 0) + pointsRedeemed));
        const taxable = round3(subtotal - generalDiscount);
        const discountRatio = subtotal > 0 ? generalDiscount / subtotal : 0;
        const vatAmounts = { standard: 0, zero: 0, exempt: 0 };
        for (const item of items) {
            item._net_after_discount = round3(item._net * (1 - discountRatio));
            item._vat_amount = round3(item._net_after_discount * vatRateFor(item._vat_category));
            vatAmounts[item._vat_category] = round3(vatAmounts[item._vat_category] + item._net_after_discount);
        }
        const vat = round3(items.reduce((sum, i) => sum + i._vat_amount, 0));
        const finalAmount = round2(taxable + vat);

        const applied = Math.min(received, finalAmount);
        const change = round3(received - applied);
        const credit = round3(finalAmount - applied);
        if (credit > 0.0005) {
            return res.status(400).json({ success: false, message: `المتبقي ${credit.toFixed(3)} ريال — لا تُقفل الفاتورة حتى يُدخل المبلغ كاملًا حتى 0.01` });
        }
        if (change > 0 && (parseFloat(payments.cash) || 0) < change) {
            return res.status(400).json({ success: false, message: 'الدفع الزائد عن الإجمالي يكون كاشًا فقط ليُرد الباقي' });
        }
        if (payments.credit !== undefined && Math.abs(round2(payments.credit) - credit) > 0.005) {
            return res.status(400).json({ success: false, message: `الآجل المعلن (${round2(payments.credit)}) لا يساوي المتبقي (${credit})` });
        }
        if (credit > 0 && !String(body.credit_reason || '').trim()) {
            return res.status(400).json({ success: false, message: 'يوجد آجل على العميل: سبب/ملاحظة الآجل إلزامية' });
        }

        await ensureCashBoxInitialized();
        // الرقم اليدوي في الطلب يُتجاهل: التسلسل من الخادم فقط بلا فجوات
        let invNum = null;
        let zatcaDoc = null;
        const nowIso = new Date().toISOString();
        const zatcaUuid = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID() : `urn:uuid:${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        const actor = cashActor(req);
        const groupId = 'invoice-' + id;
        const incomeByTech = {};

        // المرحلة 6: بند قطع مرتبط بصنف ولم يُصرف بعد يُصرف عند الإغلاق،
        // ولا إغلاق برصيد لا يكفي (لا رصيد سالب)
        for (const item of items) {
            if (cleanItemType(item.item_type) !== 'parts' || !item.part_id) continue;
            const issuedRow = await dbGet(
                `SELECT COALESCE(SUM(quantity), 0) AS total FROM stock_movements
                 WHERE inspection_item_id = ? AND movement_type = 'job_issue' AND status = 'approved'`,
                [item.id]);
            item._stock_to_issue = stockQty((Number(item.quantity) || 0)
                - stockQty(issuedRow && issuedRow.total));
            if (item._stock_to_issue > 0) {
                const bal = await partBalance(item.part_id);
                if (item._stock_to_issue > bal + 0.0005) {
                    return res.status(409).json({ success: false, message: `رصيد صنف بند «${item.service_description}» ${bal} لا يكفي إغلاق الفاتورة بصرف ${item._stock_to_issue}: لا رصيد سالب` });
                }
            }
        }

        let closeReplayRow = null;
        await dbRun('BEGIN TRANSACTION');
        try {
            // إعادة فحص داخل المعاملة (وقفل الصف في MySQL): إغلاق متزامن
            // ثانٍ يرى الفاتورة مقفلة فلا يكرر القيود ولا المستند.
            const lockedRow = await dbGet(
                `SELECT id, status, locked_at, invoice_number, invoiced_at, vat_amount,
                        final_amount, paid_amount, remaining_amount, close_idempotency_key
                 FROM inspections WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [id]);
            if (isInvoiceLocked(lockedRow)) {
                if (closeIdempotencyKey && lockedRow.close_idempotency_key === closeIdempotencyKey) {
                    closeReplayRow = lockedRow;
                } else {
                    const lockedErr = new Error('الفاتورة مقفلة أصلًا');
                    lockedErr.code = 'INVOICE_LOCKED';
                    throw lockedErr;
                }
            }
            if (!closeReplayRow) {
            const orphanRow = await dbGet(
                `SELECT COUNT(*) AS cnt FROM cash_box_entries
                 WHERE group_id = ? AND entry_type = 'receipt'`, [groupId]);
            if (orphanRow && Number(orphanRow.cnt) > 0) {
                const orphanErr = new Error('توجد قيود قبض سابقة لهذا الكرت دون فاتورة مقفلة؛ راجعها قبل الإغلاق حتى لا تتكرر');
                orphanErr.code = 'ORPHAN_INVOICE_ENTRIES';
                throw orphanErr;
            }
            zatcaDoc = await archiveZatcaDocument({
                document_type: buyer.invoice_type === 'standard' ? 'standard_invoice' : 'simplified_invoice',
                inspection_id: Number(id), uuid: zatcaUuid, issued_at: nowIso,
                seller: establishment, buyer,
                lines: items.map(item => ({
                    description: item.service_description, quantity: Number(item.quantity) || 1,
                    unit_price: Number(item.price) || 0, net_amount: item._net_after_discount,
                    vat_category: item._vat_category, vat_amount: item._vat_amount,
                })),
                amounts: vatAmounts, subtotal: taxable, vat_amount: vat,
                total_amount: finalAmount,
                exemption_reason: (items.find(i => i._vat_category === 'exempt') || {})._vat_exemption_reason || null,
                created_by: actor,
            });
            invNum = zatcaDoc.document_number;
            for (const item of items) {
                if (item._stock_to_issue > 0) {
                    const partRow = await dbGet(`SELECT * FROM parts WHERE id = ?`, [item.part_id]);
                    await insertStockMovement({
                        part_id: item.part_id, movement_type: 'job_issue',
                        quantity: item._stock_to_issue, signed_quantity: -item._stock_to_issue,
                        unit_cost: partRow ? partRow.purchase_price : 0, unit_price: item.price,
                        inspection_id: Number(id), inspection_item_id: item.id,
                        reference: invNum, reason: 'صرف تلقائي عند إغلاق الفاتورة',
                        created_by: actor, approved_by: actor, approved_at: nowIso,
                    });
                }
                const isLabor = cleanItemType(item.item_type) === 'labor';
                const netIncome = isLabor ? round2(item._net * (1 - discountRatio)) : 0;
                await dbRun(`UPDATE inspection_items SET item_type = ?, technician_id = ?, work_type = ?, technician_net_income = ?, vat_category = ?, vat_exemption_reason = ? WHERE id = ?`,
                    [cleanItemType(item.item_type), isLabor ? item._technician_id : null, isLabor ? item._work_type : cleanWorkType(item.work_type), netIncome, item._vat_category, item._vat_exemption_reason, item.id]);
                if (isLabor) {
                    // دخل الفني من صافي الأجور دون ضريبة، مقسمًا بالحصص
                    let allocated = 0;
                    const techs = item._technicians || [{ technician_id: item._technician_id, share_percent: 100, name: item._tech.name }];
                    for (let ti = 0; ti < techs.length; ti++) {
                        const t = techs[ti];
                        const shareIncome = ti === techs.length - 1
                            ? round2(netIncome - allocated)
                            : round2(netIncome * (t.share_percent / 100));
                        allocated = round2(allocated + shareIncome);
                        const key = t.technician_id;
                        if (!incomeByTech[key]) incomeByTech[key] = { technician_id: Number(key), technician_name: t.name, work_type: item._work_type, net_income: 0 };
                        incomeByTech[key].net_income = round2(incomeByTech[key].net_income + shareIncome);
                        await dbRun(`INSERT OR IGNORE INTO inspection_technicians (inspection_id, technician_id) VALUES (?, ?)`, [id, key]).catch(() => {});
                        await dbRun(`INSERT OR REPLACE INTO inspection_item_technicians
                            (inspection_item_id, inspection_id, technician_id, work_type, share_percent, net_income)
                            VALUES (?, ?, ?, ?, ?, ?)`,
                            [item.id, Number(id), Number(key), item._work_type, t.share_percent, shareIncome]).catch(() => {});
                    }
                }
            }
            const methodAccount = { cash: 'cash', card: 'card_pending', transfer: 'bank', tabby: 'tabby_receivable', credit: 'customer_receivable' };
            const appliedPayments = {
                cash: round3((parseFloat(payments.cash) || 0) - change),
                card: round3(payments.card), transfer: round3(payments.transfer),
                tabby: round3(payments.tabby), credit: 0,
            };
            for (const method of METHODS) {
                const amount = appliedPayments[method];
                if (!amount) continue;
                const cashEntryId = await insertCashEntry({
                    entry_type: 'receipt', payment_method: method, signed_amount: amount,
                    account: methodAccount[method], category: 'إيراد فاتورة',
                    description: `فاتورة ${invNum} — ${insp.customer_name || 'عميل'}`,
                    job_order_id: Number(id), created_by: actor,
                    reference_type: 'invoice', reference_id: invNum,
                    customer_name: insp.customer_name || null, group_id: groupId,
                    settlement_status: (method === 'card' || method === 'tabby') ? 'pending' : null,
                    note: method === 'credit' ? String(body.credit_reason).trim()
                        : method === 'tabby' ? 'ذمة تابي قيد التسوية — أُقفلت كتحويل بنكي وتُسوّى عند تحويل تابي'
                            + (tabbyPaymentRow && tabbyPaymentRow.payment_id ? ' — عملية تابي ' + tabbyPaymentRow.payment_id : '') : null,
                });
                await dbRun(`INSERT INTO invoice_payments (inspection_id, method, amount, cash_entry_id, created_by) VALUES (?, ?, ?, ?, ?)`,
                    [id, method, amount, cashEntryId, actor]);
            }
            await dbRun(`
                UPDATE inspections
                SET status = 'invoiced', invoice_number = ?, invoiced_at = COALESCE(invoiced_at, ?),
                    payment_method = ?, zatca_uuid = ?, zatca_status = 'not_sent',
                    zatca_hash = ?, client_id = ?, customer_type = ?,
                    customer_vat_number = ?, customer_national_address = ?,
                    total_amount = ?, vat_amount = ?, final_amount = ?,
                    paid_amount = ?, remaining_amount = ?,
                    locked_at = ?, closed_by = ?, received_amount = ?, change_amount = ?, credit_amount = ?, deposit_amount = ?, points_redeemed = ?,
                    close_idempotency_key = COALESCE(?, close_idempotency_key),
                    test_driver_name = COALESCE(?, test_driver_name),
                    fault_inspector_name = COALESCE(?, fault_inspector_name),
                    invoice_stamps = ?
                WHERE id = ?`,
                [invNum, nowIso, METHODS.filter(m => appliedPayments[m] > 0).join('+') || 'credit',
                 zatcaUuid, zatcaDoc.document_hash, buyer.client_id, buyer.customer_type,
                 buyer.vat_number || null, buyer.national_address || null,
                 taxable, vat, finalAmount, applied, credit,
                 nowIso, actor, received, change, credit, Math.min(Math.max(0, Number(body.deposit_amount) || 0), applied), pointsRedeemed, closeIdempotencyKey,
                 body.test_driver_name !== undefined ? String(body.test_driver_name || '') : null,
                 body.fault_inspector_name !== undefined ? String(body.fault_inspector_name || '') : null,
                 cleanInvoiceStamps(body.invoice_stamps).join(',') || null, id]);
            await cashAudit('invoice_close', Number(id), null, finalAmount,
                credit > 0 ? String(body.credit_reason).trim() : null,
                `فاتورة ${invNum} مستلم ${received} آجل ${credit} باقي ${change}`, actor);
            }
            await dbRun('COMMIT');
        } catch (e) {
            try { await dbRun('ROLLBACK'); } catch (ignored) {}
            throw e;
        }

        if (closeReplayRow) {
            return res.json({
                success: true, idempotent_replay: true,
                message: 'الفاتورة مقفلة أصلًا بنفس مفتاح الإغلاق؛ لم تُسجل قيود جديدة',
                id: Number(id), invoice_number: closeReplayRow.invoice_number,
                invoiced_at: closeReplayRow.invoiced_at, status: 'invoiced',
                vat_amount: Number(closeReplayRow.vat_amount) || 0,
                final_amount: Number(closeReplayRow.final_amount) || 0,
                paid_amount: Number(closeReplayRow.paid_amount) || 0,
                credit_amount: Number(closeReplayRow.remaining_amount) || 0,
                change_amount: 0,
                remaining_amount: Number(closeReplayRow.remaining_amount) || 0,
            });
        }
        if (tabbyPaymentRow) {
            await dbRun(`UPDATE tabby_payments SET invoice_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                [invNum, tabbyPaymentRow.id]).catch(() => {});
        }
        if (delegateWarnings.length && body.acknowledge_delegate_expense_warning) {
            for (const w of delegateWarnings) {
                await receiptHistory(w.id, cashActor(req), 'delegate_expense_warning_acknowledged',
                    `قُفل كرت #${id} فاتورة ${invNum} قبل اعتماد المدير مصروف فاتورة المندوب #${w.id} بمبلغ ${w.amount}، بقرار ${cashActor(req)}`);
            }
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('admin', 0, 'تقفل كرت قبل اعتماد مصروف مندوب', ?, 'warning')`,
                [`كرت #${id} فاتورة ${invNum} قُفل قبل اعتماد مصروف فاتورة مندوب، وسُجل التجاوز بواسطة ${cashActor(req)}`]).catch(() => {});
        }
        for (const inc of Object.values(incomeByTech)) {
            const tid = inc.technician_id || inc.id;
            const amt = inc.net_income || inc.income || inc.amount || 0;
            if (tid && amt > 0) await notifyEmployee(tid, 'زاد دخلك', 'أُضيف إلى دخلك ' + amt + ' ريال من فاتورة رقم ' + invNum + '.');
        }
        res.json({
            success: true,
            message: 'تم إغلاق الفاتورة وقفلها بنجاح',
            id: Number(id), invoice_number: invNum, invoiced_at: nowIso, status: 'invoiced',
            subtotal, discount_amount: generalDiscount, taxable_amount: taxable,
            vat_amount: vat, final_amount: finalAmount,
            received_amount: received, paid_amount: applied,
            change_amount: change, credit_amount: credit, remaining_amount: credit,
            technician_income: Object.values(incomeByTech),
            zatca: zatcaDocSummary(zatcaDoc),
        });
    } catch (error) {
        if (error.code === 'INVOICE_LOCKED') return lockedResponse(res);
        if (error.code === 'ORPHAN_INVOICE_ENTRIES') {
            return res.status(409).json({ success: false, code: error.code, message: error.message });
        }
        console.error("Close Invoice Error:", error);
        res.status(500).json({ message: "خطأ في إغلاق الفاتورة: " + error.message });
    }
}
// معاينة الفاتورة وتوقيع العميل: على جهاز الاستقبال أو جهاز العميل برابط
// موقّع مؤقت (7 أيام) لا يكشف إلا فاتورته هو، والتوقيع يُحفظ على الكرت.
function signLinkToken(inspectionId) {
    const body = base64UrlEncode(JSON.stringify({ insp: Number(inspectionId), exp: Date.now() + 7 * 24 * 3600 * 1000 }));
    return body + '.' + base64UrlEncode(authCrypto.createHmac('sha256', AUTH_SECRET).update('sign:' + body).digest());
}
function verifySignLinkToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const expected = base64UrlEncode(authCrypto.createHmac('sha256', AUTH_SECRET).update('sign:' + parts[0]).digest());
    const a = Buffer.from(parts[1]); const b = Buffer.from(expected);
    if (a.length !== b.length || !authCrypto.timingSafeEqual(a, b)) return null;
    try {
        const payload = JSON.parse(Buffer.from(parts[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        if (!payload.exp || payload.exp < Date.now()) return null;
        return payload;
    } catch (e) { return null; }
}
app.post('/api/inspections/:id/sign-link', async (req, res) => {
    try {
        const insp = await dbGet(`SELECT id, status, locked_at FROM inspections WHERE id = ?`, [req.params.id]);
        if (!insp) return res.status(404).json({ message: 'كرت العمل غير موجود' });
        if (!isInvoiceLocked(insp)) {
            return res.status(409).json({ success: false, code: 'SIGN_LINK_AFTER_CLOSE_ONLY',
                message: 'رابط توقيع العميل يصدر بعد تقفيل الفاتورة فقط' });
        }
        const token = signLinkToken(insp.id);
        res.json({ token, path: '/invoice_sign.html?token=' + token, expires_in_days: 7 });
    } catch (error) { res.status(500).json({ message: error.message }); }
});
// إلغاء توقيع العميل موثقًا بسبب، وهو الطريق الوحيد لإعادة التوقيع
app.post('/api/inspections/:id/void-signature', async (req, res) => {
    try {
        const reason = String((req.body || {}).reason || '').trim();
        if (!reason) return res.status(400).json({ success: false, message: 'سبب إلغاء التوقيع إلزامي للتوثيق' });
        const insp = await dbGet(`SELECT id, customer_signed_at, customer_sign_method FROM inspections WHERE id = ?`, [req.params.id]);
        if (!insp) return res.status(404).json({ message: 'كرت العمل غير موجود' });
        if (!insp.customer_signed_at) return res.status(409).json({ success: false, message: 'لا توقيع قائم على هذه الفاتورة لإلغائه' });
        const actor = cashActor(req);
        const nowIso = new Date().toISOString();
        const upd = await dbRun(`UPDATE inspections
            SET customer_signature = NULL, customer_signed_at = NULL, customer_sign_method = NULL,
                customer_signature_voided_at = ?, customer_signature_voided_by = ?,
                customer_signature_void_reason = ?
            WHERE id = ? AND customer_signed_at IS NOT NULL`,
            [nowIso, actor, reason, req.params.id]);
        if (!upd.changes) return res.status(409).json({ success: false, message: 'لا توقيع قائم على هذه الفاتورة لإلغائه' });
        await cashAudit('invoice_signature_void', Number(req.params.id), null, null, reason,
            `أُلغي توقيع العميل المؤرخ ${insp.customer_signed_at} (${insp.customer_sign_method || ''}) بواسطة ${actor}`, actor).catch(() => {});
        res.json({ success: true, message: 'أُلغي التوقيع وسُجل الإلغاء؛ يمكن للعميل التوقيع من جديد' });
    } catch (error) { res.status(500).json({ message: error.message }); }
});
app.get('/api/public/invoice/:token', async (req, res) => {
    try {
        const payload = verifySignLinkToken(req.params.token);
        if (!payload) return res.status(401).json({ message: 'رابط المعاينة غير صالح أو منتهٍ' });
        const insp = await dbGet(`SELECT id, customer_name, customer_phone, car_type, car_model, car_color, vin, odometer,
            plate_number, invoice_number, status, locked_at, invoice_stamps, total_amount, vat_amount, final_amount, discount_amount,
            paid_amount, remaining_amount, invoiced_at, customer_signed_at, customer_sign_method, deposit_amount, customer_type, customer_vat_number, customer_national_address, customer_cr_number, closed_by
            FROM inspections WHERE id = ?`, [payload.insp]);
        if (!insp) return res.status(404).json({ message: 'الفاتورة غير موجودة' });
        if (!isInvoiceLocked(insp)) return res.status(409).json({ message: 'الفاتورة لم تُقفل بعد؛ رابط التوقيع يصدر بعد التقفيل' });
        const items = await dbAll(`SELECT service_description, quantity, price, total, item_type, work_type, line_discount, category, inventory_item_id
            FROM inspection_items WHERE inspection_id = ? ORDER BY id`, [payload.insp]);
        const settings = await getSettingsMap().catch(() => ({}));
        const groups = { parts: 0, agency_parts: 0, fluids: 0, external: 0, mechanic: 0, electrical: 0, inspection: 0, services: 0, warehouse_parts: 0 };
        for (const item of items) {
            const net = (Number(item.total) || 0) - (parseFloat(item.line_discount) || 0);
            if (item.item_type === 'labor') { groups[item.work_type || 'mechanic'] = (groups[item.work_type || 'mechanic'] || 0) + net; groups.services += net; }
            else if (item.item_type === 'external') groups.external += net;
            else if (/وكالة/.test(String(item.category || '') + String(item.service_description || ''))) groups.agency_parts += net;
            else if (/زيت|محلول|محاليل|سائل|coolant|oil/i.test(String(item.service_description || ''))) groups.fluids += net;
            else groups.parts += net;
            if (item.inventory_item_id) groups.warehouse_parts += net;
        }
        Object.keys(groups).forEach(k => groups[k] = Math.round(groups[k] * 100) / 100);
        res.json({ invoice: insp, items, groups,
            stamps: (() => { const chosen = cleanInvoiceStamps(insp.invoice_stamps); return { chosen,
                warranty: chosen.includes('warranty') ? (settings.warranty_stamp || null) : null,
                extra: chosen.includes('extra') ? (settings.extra_stamp || null) : null,
                warranty_size: settings.warranty_stamp_size_px || null, extra_size: settings.extra_stamp_size_px || null,
                warranty_text: chosen.includes('warranty') ? (settings.warranty_stamp_text || 'ضمان الصيانة أسبوع دون قطع الغيار') : null,
                extra_text: chosen.includes('extra') ? (settings.extra_stamp_text || 'لا يوجد ضمان على الجيربوكس') : null }; })(),
            workshop_name: settings.workshop_name || settings.app_name || 'مركز صيانة السيارات',
            shop: { name: settings.workshop_name || settings.app_name || 'مركز صيانة السيارات',
                desc: settings.workshop_desc || '', phone: settings.workshop_phone || settings.company_phone || '',
                vat: settings.vat_number || '', cr: settings.commercial_register || '',
                logo: settings.workshop_logo ? ('/' + String(settings.workshop_logo).replace(/^\//, '')) : '', logo_size: settings.logo_size_px || null },
            signed: !!insp.customer_signed_at });
    } catch (error) { res.status(500).json({ message: error.message }); }
});
app.post('/api/public/invoice/:token/sign', async (req, res) => {
    try {
        const payload = verifySignLinkToken(req.params.token);
        if (!payload) return res.status(401).json({ message: 'رابط التوقيع غير صالح أو منتهٍ' });
        const sig = String((req.body || {}).signature || '');
        if (!sig.startsWith('data:image/png;base64,') || sig.length < 1000 || sig.length > 1500000) {
            return res.status(400).json({ message: 'التوقيع غير صالح: ارسم توقيعك داخل الإطار ثم اعتمد' });
        }
        const method = (req.body || {}).method === 'customer_device' ? 'customer_device' : 'workshop_device';
        const insp = await dbGet(`SELECT id, status, locked_at, customer_signed_at FROM inspections WHERE id = ?`, [payload.insp]);
        if (!insp) return res.status(404).json({ message: 'الفاتورة غير موجودة' });
        if (!isInvoiceLocked(insp)) return res.status(409).json({ message: 'الفاتورة لم تُقفل بعد؛ التوقيع بعد التقفيل فقط' });
        const upd = await dbRun(`UPDATE inspections SET customer_signature = ?, customer_signed_at = ?, customer_sign_method = ?
            WHERE id = ? AND (customer_signed_at IS NULL OR customer_signed_at = '')`,
            [sig, new Date().toISOString(), method, payload.insp]);
        if (!upd.changes) {
            return res.status(409).json({ success: false, code: 'ALREADY_SIGNED',
                message: 'هذه الفاتورة موقعة أصلًا؛ إعادة التوقيع تتطلب إلغاء التوقيع الحالي من الاستقبال بسبب موثق' });
        }
        res.json({ success: true, message: 'تم حفظ توقيع العميل على الفاتورة' });
    } catch (error) { res.status(500).json({ message: error.message }); }
});

// سند قبض لفاتورة مقفلة: قراءة فقط، متاح للاستقبال عبر بادئة /inspections
app.get('/api/inspections/:id/receipt-voucher', async (req, res) => {
    try {
        const insp = await dbGet(`SELECT id, customer_name, customer_phone, car_type, car_model, plate_number,
            invoice_number, status, total_amount, vat_amount, final_amount, paid_amount, remaining_amount,
            invoiced_at, locked_at, closed_by, payment_method FROM inspections WHERE id = ?`, [req.params.id]);
        if (!insp) return res.status(404).json({ message: 'الفاتورة غير موجودة' });
        if (!(insp.locked_at || insp.status === 'invoiced')) return res.status(409).json({ message: 'سند القبض يصدر بعد تقفيل الفاتورة' });
        const payments = await dbAll(`SELECT method, COALESCE(SUM(amount),0) AS total, MAX(created_at) AS last_at
            FROM invoice_payments WHERE inspection_id = ? GROUP BY method ORDER BY method`, [req.params.id]).catch(() => []);
        // الإشعارات الدائنة/المدينة على الفاتورة: دفعات الفاتورة صافية بعد رد
        // الإشعار الدائن، فيجب إظهاره في السند حتى يطابق المستلم + الإشعار = الإجمالي
        const creditNotes = await dbAll(`SELECT note_number, note_type, total_amount, created_at
            FROM credit_notes WHERE inspection_id = ? ORDER BY id`, [req.params.id]).catch(() => []);
        const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
        const credit_total = r2(creditNotes.filter(n => n.note_type !== 'debit')
            .reduce((s, n) => s + (Number(n.total_amount) || 0), 0));
        const debit_total = r2(creditNotes.filter(n => n.note_type === 'debit')
            .reduce((s, n) => s + (Number(n.total_amount) || 0), 0));
        const paidNet = r2(payments.filter(p => p.method !== 'credit').reduce((s, p) => s + (Number(p.total) || 0), 0));
        const netInvoice = r2((Number(insp.final_amount) || 0) - credit_total + debit_total);
        const remaining_amount = r2(Math.max(0, netInvoice - paidNet));
        const settings = await getSettingsMap().catch(() => ({}));
        res.json({ voucher_number: 'RV-' + String(insp.id).padStart(6, '0'), invoice: insp, payments,
            credit_notes: creditNotes, credit_total, debit_total,
            net_invoice_amount: netInvoice, remaining_amount,
            workshop_name: settings.workshop_name || settings.app_name || 'مركز صيانة السيارات',
            vat_number: settings.vat_number || settings.tax_number || null });
    } catch (error) { res.status(500).json({ message: error.message }); }
});

app.post('/api/inspections/:id/close-invoice', closeInvoiceHandler);
app.post('/api/inspections/:id/convert-to-invoice', closeInvoiceHandler);

// تحصيل ذمة عميل مخصص لفاتورة مقفلة: سند قبض يخفض الذمة والمتبقي
// ويسجل القيد مرة واحدة (idempotency_key اختياري من الواجهة).
// المتبقي من صافي الفاتورة بعد الإشعارات ناقص المقبوض الفعلي (دون الآجل نفسه)،
// وللفواتير القديمة بلا سجل دفعات يُعتمد عمود المتبقي كما هو معروض.
app.post('/api/inspections/:id/collect-receivable', async (req, res) => {
    const { id } = req.params;
    const body = req.body || {};
    const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
    const amount = r2(body.amount);
    const method = String(body.method || 'cash');
    const idempotencyKey = String(body.idempotency_key || '').trim().slice(0, 100) || null;
    if (!(amount > 0)) return res.status(400).json({ success: false, message: 'مبلغ التحصيل مطلوب وأكبر من الصفر' });
    if (!['cash', 'card', 'transfer'].includes(method)) {
        return res.status(400).json({ success: false, message: 'طريقة التحصيل كاش أو شبكة أو تحويل بنكي' });
    }
    try {
        await ensureCashBoxInitialized();
        const actor = cashActor(req);
        const result = await withTransaction(async () => {
            const insp = await dbGet(`SELECT * FROM inspections WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [id]);
            if (!insp) { const e = new Error('الفاتورة غير موجودة'); e.status = 404; throw e; }
            if (!isInvoiceLocked(insp)) {
                const e = new Error('تحصيل الذمة لفاتورة مقفلة فقط'); e.status = 409; throw e;
            }
            const remainingOf = async () => {
                const pays = await dbGet(`SELECT COUNT(*) AS cnt,
                    COALESCE(SUM(CASE WHEN method != 'credit' THEN amount ELSE 0 END), 0) AS paid
                    FROM invoice_payments WHERE inspection_id = ?`, [id]);
                if (!pays || Number(pays.cnt) === 0) {
                    return { remaining: r2(Math.max(0, Number(insp.remaining_amount) || 0)),
                        paid: r2(Number(insp.paid_amount) || 0) };
                }
                const notes = await dbAll(`SELECT note_type, COALESCE(SUM(total_amount), 0) AS total
                    FROM credit_notes WHERE inspection_id = ? GROUP BY note_type`, [id]);
                let net = Number(insp.final_amount) || 0;
                for (const n of notes) net += (n.note_type === 'debit' ? 1 : -1) * (Number(n.total) || 0);
                const paid = r2(pays.paid);
                return { remaining: r2(Math.max(0, net - paid)), paid };
            };
            const groupId = idempotencyKey ? `collect-${id}-${idempotencyKey}` : null;
            if (groupId) {
                const existing = await dbGet(`SELECT * FROM cash_box_entries
                    WHERE group_id = ? AND entry_type = 'receipt' ORDER BY id LIMIT 1`, [groupId]);
                if (existing) {
                    const now = await remainingOf();
                    return { replay: true, cash_entry_id: existing.id,
                        amount: r2(existing.signed_amount), method: existing.payment_method,
                        remaining_amount: now.remaining, paid_amount: now.paid,
                        invoice_number: insp.invoice_number || null };
                }
            }
            const before = await remainingOf();
            if (before.remaining <= 0.005) {
                const e = new Error('لا متبقي على هذه الفاتورة للتحصيل'); e.status = 409; throw e;
            }
            if (amount > before.remaining + 0.005) {
                const e = new Error(`مبلغ التحصيل ${amount} يتجاوز المتبقي ${before.remaining}`); e.status = 400; throw e;
            }
            const account = { cash: 'cash', card: 'card_pending', transfer: 'bank' }[method];
            const entryGroup = groupId || `collect-${id}-${Date.now()}`;
            const cashEntryId = await insertCashEntry({
                entry_type: 'receipt', payment_method: method, signed_amount: amount,
                account, category: 'تحصيل ذمة عميل',
                description: `تحصيل ذمة فاتورة ${insp.invoice_number || id} — ${insp.customer_name || 'عميل'}`,
                job_order_id: Number(id), created_by: actor,
                reference_type: 'receivable_collection',
                reference_id: insp.invoice_number || String(id),
                customer_name: insp.customer_name || null, group_id: entryGroup,
                settlement_status: method === 'card' ? 'pending' : null,
                total_amount: Number(insp.final_amount) || null,
            });
            // خفض ذمة العميل بقدر رصيدها المسجل لهذا الكرت (لا رصيد سالب لذمة قديمة بلا قيد)
            const recvRow = await dbGet(`SELECT COALESCE(SUM(signed_amount), 0) AS total
                FROM cash_box_entries WHERE account = 'customer_receivable' AND job_order_id = ?`, [id]);
            const receivableReduced = r2(Math.min(amount, Math.max(0, Number(recvRow && recvRow.total) || 0)));
            if (receivableReduced > 0) {
                await insertCashEntry({
                    entry_type: 'receivable_collection', payment_method: method,
                    signed_amount: -receivableReduced, account: 'customer_receivable',
                    category: 'تحصيل ذمة عميل',
                    description: `خفض ذمة فاتورة ${insp.invoice_number || id} — ${insp.customer_name || 'عميل'}`,
                    job_order_id: Number(id), created_by: actor,
                    reference_type: 'receivable_collection',
                    reference_id: insp.invoice_number || String(id),
                    customer_name: insp.customer_name || null, group_id: entryGroup,
                });
            }
            await dbRun(`INSERT INTO invoice_payments (inspection_id, method, amount, cash_entry_id, created_by)
                VALUES (?, ?, ?, ?, ?)`, [id, method, amount, cashEntryId, actor]);
            const remainingAfter = r2(before.remaining - amount);
            const paidAfter = r2(before.paid + amount);
            await dbRun(`UPDATE inspections SET remaining_amount = ?, paid_amount = ? WHERE id = ?`,
                [remainingAfter, paidAfter, id]);
            await cashAudit('receivable_collection', cashEntryId, account, amount, null,
                `فاتورة ${insp.invoice_number || id} متبقي بعد التحصيل ${remainingAfter}`, actor);
            return { replay: false, cash_entry_id: cashEntryId, amount, method,
                remaining_amount: remainingAfter, paid_amount: paidAfter,
                receivable_reduced: receivableReduced,
                invoice_number: insp.invoice_number || null };
        });
        res.json({ success: true, idempotent_replay: !!result.replay,
            message: result.replay ? 'التحصيل مسجل أصلًا بنفس المفتاح؛ لم يُسجل قيد جديد' : 'تم تحصيل الذمة وتسجيل سند القبض',
            voucher_number: 'RV-C' + String(result.cash_entry_id).padStart(6, '0'),
            ...result });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, message: error.message });
        console.error('Collect Receivable Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في تحصيل الذمة: ' + error.message });
    }
});

// ==========================
// المرحلة 4: إشعار دائن/مدين مرتبط بفاتورة مقفلة + تقرير دخل الفني.
// الفاتورة الأصلية لا تُعدَّل إطلاقًا؛ التصحيح مستند مستقل برقم
// وUUID وحالة ZATCA ‏not_sent (لا ربط فعلي)، وعكس محاسبي كامل
// Transaction واحدة: صندوق/ذمة بحسب طريقة الدفع، VAT، ودخل فني.
// ==========================
const noteRound = n => Math.round((Number(n) || 0) * 100) / 100;

async function noteItemRemaining(insp, items) {
    // قيمة كل بند دون VAT بعد خصم البند والخصم العام النسبي (كما في الإغلاق)
    let subtotal = 0;
    for (const item of items) {
        const gross = Number(item.total) || (Number(item.quantity) || 1) * (Number(item.price) || 0);
        item._net = noteRound(Math.max(0, gross - (parseFloat(item.line_discount) || 0)));
        subtotal = noteRound(subtotal + item._net);
    }
    const generalDiscount = noteRound(Math.min(subtotal, Math.max(0, parseFloat(insp.discount_amount) || 0)));
    const ratio = subtotal > 0 ? generalDiscount / subtotal : 0;
    const prior = await dbAll(
        `SELECT cni.inspection_item_id, cn.note_type, COALESCE(SUM(cni.amount_ex_vat), 0) AS total
         FROM credit_note_items cni JOIN credit_notes cn ON cn.id = cni.credit_note_id
         WHERE cn.inspection_id = ? GROUP BY cni.inspection_item_id, cn.note_type`, [insp.id]);
    for (const item of items) {
        item._ex_vat = noteRound(item._net * (1 - ratio));
        let credited = 0, debited = 0;
        for (const p of prior) {
            if (Number(p.inspection_item_id) !== Number(item.id)) continue;
            if (p.note_type === 'debit') debited += Number(p.total) || 0;
            else credited += Number(p.total) || 0;
        }
        item._remaining = noteRound(item._ex_vat + debited - credited);
    }
    return items;
}

app.get('/api/inspections/:id/credit-notes', async (req, res) => {
    try {
        const notes = await dbAll(
            `SELECT * FROM credit_notes WHERE inspection_id = ? ORDER BY id`, [req.params.id]);
        for (const n of notes) {
            n.items = await dbAll(
                `SELECT * FROM credit_note_items WHERE credit_note_id = ? ORDER BY id`, [n.id]);
        }
        res.json(notes);
    } catch (error) {
        console.error('List Credit Notes Error:', error);
        res.status(500).json({ message: 'خطأ في جلب الإشعارات: ' + error.message });
    }
});

// تفاصيل إشعار دائن/مدين للطباعة كفاتورة بمعلوماتها + جاهزية ZATCA
app.get('/api/credit-notes/:id', async (req, res) => {
    try {
        // الرابط يستخدم id؛ ونقبل رقم الإشعار أيضًا حتى لا تنكسر الروابط القديمة
        const note = await dbGet(
            `SELECT * FROM credit_notes WHERE id = ? OR note_number = ? ORDER BY (id = ?) DESC LIMIT 1`,
            [req.params.id, req.params.id, req.params.id]);
        if (!note) return res.status(404).json({ message: 'الإشعار غير موجود' });
        const items = await dbAll(
            `SELECT cni.*, ii.service_description, ii.quantity AS original_quantity, ii.price AS original_price
             FROM credit_note_items cni
             LEFT JOIN inspection_items ii ON ii.id = cni.inspection_item_id
             WHERE cni.credit_note_id = ? ORDER BY cni.id`, [note.id]);
        const invoice = await dbGet(
            `SELECT id, invoice_number, customer_name, customer_phone, car_type, car_model,
                    car_color, plate_number, total_amount, vat_amount, final_amount,
                    paid_amount, remaining_amount, invoiced_at, locked_at, payment_method,
                    customer_type, customer_vat_number, customer_cr_number
             FROM inspections WHERE id = ?`, [note.inspection_id]);
        const zatcaDoc = await dbGet(
            `SELECT id, sequence_number, document_type, document_number, uuid,
                    previous_hash, document_hash, zatca_status, invoice_type_code, issued_at
             FROM zatca_documents WHERE credit_note_id = ? ORDER BY sequence_number DESC LIMIT 1`,
            [note.id]).catch(() => null);
        const expenseEntry = await dbGet(
            `SELECT id, entry_type, category, description, signed_amount, account, entry_date, created_at
             FROM cash_box_entries
             WHERE entry_type = 'credit_note_expense' AND reference_type = 'credit_note'
               AND reference_id = ? ORDER BY id DESC LIMIT 1`, [note.note_number]).catch(() => null);
        const settings = await getSettingsMap().catch(() => ({}));
        const establishment = establishmentFromSettings(settings);
        res.json({
            note, items, invoice, establishment,
            workshop_name: settings.workshop_name || settings.app_name || establishment.name || 'مركز صيانة السيارات',
            expense_entry: expenseEntry || null,
            zatca: {
                document: zatcaDoc || null,
                type_code: note.note_type === 'debit' ? '383' : '381',
                status: (zatcaDoc && zatcaDoc.zatca_status) || note.zatca_status || 'not_sent',
                connected: false,
                ready_to_share: !!zatcaDoc,
                note: 'مهيأ للمشاركة مع هيئة الزكاة والضريبة والجمارك عند تفعيل الربط فقط؛ لم يُرسل الآن',
            },
        });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في جلب الإشعار: ' + error.message });
    }
});
// منع تكرار إصدار الإشعار بنفس مفتاح الواجهة (ضغطتان/إعادة بعد انقطاع):
// عمود + فهرس فريد، والإعادة ترجع الإشعار نفسه لا إشعارًا ثانيًا.
let creditNoteIdemReady = null;
function ensureCreditNoteIdempotency() {
    if (!creditNoteIdemReady) {
        creditNoteIdemReady = (async () => {
            try { await dbRun(`ALTER TABLE credit_notes ADD COLUMN idempotency_key VARCHAR(160)`); } catch (e) { /* موجود */ }
            try { await dbRun(`CREATE UNIQUE INDEX uq_credit_notes_idempotency ON credit_notes (idempotency_key)`); } catch (e) { /* موجود أو صيغة محرك */ }
        })().catch(e => { creditNoteIdemReady = null; throw e; });
    }
    return creditNoteIdemReady;
}
async function creditNoteByIdempotencyKey(key) {
    if (!key) return null;
    await ensureCreditNoteIdempotency();
    return dbGet(`SELECT * FROM credit_notes WHERE idempotency_key = ?`, [key]);
}
async function sendCreditNoteReplay(res, note) {
    note.items = await dbAll(
        `SELECT * FROM credit_note_items WHERE credit_note_id = ? ORDER BY id`, [note.id]);
    return res.status(200).json({
        success: true, replayed: true,
        message: 'هذا الإشعار صدر سابقًا بنفس الطلب: ' + note.note_number,
        note, subtotal: Number(note.subtotal), vat_amount: Number(note.vat_amount),
        total_amount: Number(note.total_amount),
    });
}
app.post('/api/inspections/:id/credit-notes', async (req, res) => {
    if (await licenseGate(res)) return;
    const { id } = req.params;
    const body = req.body || {};
    const noteType = body.note_type === 'debit' ? 'debit' : 'credit';
    try {
        const insp = await dbGet(`SELECT * FROM inspections WHERE id = ?`, [id]);
        if (!insp) return res.status(404).json({ message: 'أمر العمل غير موجود' });
        const idempotencyKey = String(body.tabby_idempotency_key || body.idempotency_key || '').trim().slice(0, 160) || null;
        if (idempotencyKey) {
            const priorNote = await creditNoteByIdempotencyKey(idempotencyKey);
            if (priorNote) {
                if (Number(priorNote.inspection_id) !== Number(id)) {
                    return res.status(409).json({ success: false, code: 'KEY_REUSED', message: 'مفتاح منع التكرار مستخدم لإشعار على فاتورة أخرى؛ حدّث الصفحة وحاول من جديد' });
                }
                return sendCreditNoteReplay(res, priorNote);
            }
        }
        if (!isInvoiceLocked(insp)) {
            return res.status(409).json({ success: false, message: 'الإشعار الدائن/المدين لفاتورة مقفلة فقط؛ الفاتورة غير مقفلة بعد' });
        }
        const reason = String(body.reason || '').trim();
        if (!reason) return res.status(400).json({ success: false, message: 'سبب الإشعار إلزامي' });
        if (!Array.isArray(body.items) || !body.items.length) {
            return res.status(400).json({ success: false, message: 'اختر بندًا واحدًا على الأقل للإشعار' });
        }
        const items = await noteItemRemaining(insp,
            await dbAll(`SELECT * FROM inspection_items WHERE inspection_id = ? ORDER BY id`, [id]));
        const byId = {};
        for (const i of items) byId[i.id] = i;

        const lines = [];
        const seen = new Set();
        for (const reqLine of body.items) {
            const item = byId[reqLine && reqLine.item_id];
            if (!item) return res.status(400).json({ success: false, message: 'بند غير موجود في هذه الفاتورة' });
            if (seen.has(item.id)) return res.status(400).json({ success: false, message: 'بند مكرر في الإشعار' });
            seen.add(item.id);
            let amount;
            const reqAmount = reqLine.amount !== undefined ? reqLine.amount : reqLine.amount_ex_vat;
            if (reqAmount === undefined || reqAmount === null || reqAmount === '') {
                if (noteType === 'debit') {
                    return res.status(400).json({ success: false, message: `مبلغ الزيادة إلزامي لبند «${item.service_description}» في الإشعار المدين` });
                }
                amount = item._remaining;
            } else {
                amount = noteRound(reqAmount);
            }
            if (!(amount > 0)) {
                return res.status(400).json({ success: false, message: `مبلغ بند «${item.service_description}» يجب أن يكون أكبر من صفر` });
            }
            if (noteType === 'credit' && amount > item._remaining + 0.005) {
                return res.status(409).json({ success: false, message: `مرتجع بند «${item.service_description}» (${amount}) يتجاوز المتبقي من أصله (${item._remaining})` });
            }
            const isLabor = cleanItemType(item.item_type) === 'labor';
            // عكس دخل الفني بنسبة المرتجع من أصل البند؛ المدين يعكس بالسالب (إضافة)
            const incomeShare = isLabor
                ? (item._ex_vat > 0
                    ? noteRound(amount * (Number(item.technician_net_income) || 0) / item._ex_vat)
                    : amount)
                : 0;
            // المرحلة 6: مرتجع قطعة مرتبطة بصنف يعيدها للمخزن افتراضيًا
            // (قابلة للإرجاع) ما لم يُعلَّم restock=false كتالفة؛ الكمية
            // صريحة أو مشتقة من المبلغ، ولا تتجاوز المصروف غير المرتجع
            let restockQty = 0;
            const wantRestock = noteType === 'credit'
                && cleanItemType(item.item_type) === 'parts' && item.part_id
                && reqLine.restock !== false;
            if (wantRestock) {
                if (reqLine.quantity !== undefined && reqLine.quantity !== null && reqLine.quantity !== '') {
                    restockQty = stockQty(reqLine.quantity);
                } else if (Number(item.price) > 0) {
                    restockQty = stockQty(amount / Number(item.price));
                }
                if (!(restockQty > 0)) {
                    return res.status(400).json({ success: false, message: `كمية مرتجع بند «${item.service_description}» إلزامية لإعادته للمخزن` });
                }
                const issuedRow = await dbGet(
                    `SELECT COALESCE(SUM(quantity), 0) AS total FROM stock_movements
                     WHERE inspection_item_id = ? AND status = 'approved'
                       AND movement_type IN ('job_issue', 'pos_sale')`, [item.id]);
                const returnedRow = await dbGet(
                    `SELECT COALESCE(SUM(quantity), 0) AS total FROM stock_movements
                     WHERE inspection_item_id = ? AND status = 'approved'
                       AND movement_type = 'credit_return'`, [item.id]);
                const returnable = stockQty(stockQty(issuedRow && issuedRow.total)
                    - stockQty(returnedRow && returnedRow.total));
                if (restockQty > returnable + 0.0005) {
                    return res.status(409).json({ success: false, message: `كمية مرتجع بند «${item.service_description}» (${restockQty}) تتجاوز المصروف غير المرتجع (${returnable})` });
                }
            }
            const lineVat = noteRound(amount * vatRateFor(item.vat_category));
            lines.push({
                item, amount_ex_vat: amount,
                vat_amount: lineVat,
                total_amount: noteRound(amount + lineVat),
                technician_income_reversal: noteType === 'credit' ? incomeShare : -incomeShare,
                restock_quantity: restockQty,
            });
        }
        const subtotal = noteRound(lines.reduce((s, l) => s + l.amount_ex_vat, 0));
        const vatAmount = noteRound(lines.reduce((s, l) => s + l.vat_amount, 0));
        const totalAmount = noteRound(subtotal + vatAmount);

        // توزيع الرد/القبض: صريح من الاستقبال أو افتراضيًا بحسب طرق دفع الأصل
        const METHODS = ['cash', 'card', 'transfer', 'tabby', 'credit'];
        const splitRaw = noteType === 'credit' ? body.refund : body.payments;
        let split = {};
        if (splitRaw && typeof splitRaw === 'object' && Object.keys(splitRaw).length) {
            for (const k of Object.keys(splitRaw)) {
                if (!METHODS.includes(k)) return res.status(400).json({ success: false, message: `طريقة دفع غير صالحة: ${k}` });
                if (isNaN(parseFloat(splitRaw[k])) || parseFloat(splitRaw[k]) < 0) {
                    return res.status(400).json({ success: false, message: `مبلغ طريقة الدفع ${k} غير صالح` });
                }
                split[k] = noteRound(splitRaw[k]);
            }
            const splitSum = noteRound(Object.values(split).reduce((s, v) => s + v, 0));
            if (Math.abs(splitSum - totalAmount) > 0.005) {
                return res.status(400).json({ success: false, message: `توزيع الرد/القبض (${splitSum}) لا يساوي إجمالي الإشعار (${totalAmount})` });
            }
        } else if (noteType === 'debit') {
            split = { credit: totalAmount }; // زيادة على ذمة العميل افتراضيًا
        } else {
            const pays = await dbAll(
                `SELECT method, COALESCE(SUM(amount), 0) AS total FROM invoice_payments
                 WHERE inspection_id = ? GROUP BY method`, [id]);
            const positive = pays.filter(p => Number(p.total) > 0 && METHODS.includes(p.method));
            const paidTotal = positive.reduce((s, p) => s + Number(p.total), 0);
            if (!positive.length || paidTotal <= 0) {
                split = { cash: totalAmount };
            } else {
                let allocated = 0;
                positive.forEach((p, idx) => {
                    const share = idx === positive.length - 1
                        ? noteRound(totalAmount - allocated)
                        : noteRound(totalAmount * Number(p.total) / paidTotal);
                    split[p.method] = share;
                    allocated = noteRound(allocated + share);
                });
            }
        }

        await ensureCashBoxInitialized();
        const establishment = await requireEstablishment(res);
        if (!establishment) return;
        const buyerResult = await resolveBuyer(insp, {});
        if (buyerResult.error) return res.status(400).json({ success: false, message: buyerResult.error });
        const actor = cashActor(req);
        // رد تابي: استرداد فعلي من تابي قبل إصدار الإشعار، وفشله أو غياب
        // عملية مرتبطة مغلقة كافية يمنع الإصدار فلا يبقى العميل مدينًا لتابي
        // بعد رد محاسبي. الرسوم ترد متناسبة للعميل، وقيد الإشعار أدناه يعكس
        // حصة الفاتورة فقط. يسري على التوزيع الافتراضي إن خصص حصة لتابي.
        let tabbyRefund = null;
        if (noteType === 'credit' && Number(split.tabby) > 0) {
            await ensureTabbyPaymentsTable();
            const linkedPending = await dbAll(
                `SELECT * FROM tabby_payments WHERE inspection_id = ? AND status IN ('created','authorized')`, [id]);
            const conn0 = await tabbyConnection();
            if (conn0.sec && conn0.enabled) for (const row of linkedPending || []) {
                try { await refreshTabbyPayment(row, conn0); } catch (e) { /* يحكم الاسترداد على الحالة المحفوظة */ }
            }
            try {
                tabbyRefund = await tabbyRefundService().refundForCreditNote({
                    inspectionId: Number(id), invoiceShare: split.tabby,
                    idempotencyKey, actor, reason, today: cashToday(),
                    isDayClosed: async day => !!(day && await closedDayRow(day)),
                });
            } catch (e) {
                // ضغطتان متزامنتان: الأولى أصدرت وربطت الاسترداد، فالثانية ترجع إشعارها
                if (idempotencyKey) {
                    const raced = await creditNoteByIdempotencyKey(idempotencyKey).catch(() => null);
                    if (raced && Number(raced.inspection_id) === Number(id)) {
                        return sendCreditNoteReplay(res, raced);
                    }
                }
                return res.status(e.status || 502).json({ success: false, code: e.code, message: e.message });
            }
        }
        // رقم الإشعار من تسلسل مستندات ZATCA الموحد بلا فجوات
        let noteNumber = null;
        let zatcaDoc = null;
        const nowIso = new Date().toISOString();
        const zatcaUuid = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID() : `urn:uuid:${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        const sign = noteType === 'credit' ? -1 : 1;
        let noteId = null;

        // DDL قبل المعاملة: داخلها في MySQL يسبب implicit commit
        await ensureCreditNoteIdempotency();
        await dbRun('BEGIN TRANSACTION');
        try {
            const ins = await dbRun(
                `INSERT INTO credit_notes
                 (note_number, note_type, inspection_id, original_invoice_number, reason,
                  subtotal, vat_amount, total_amount, zatca_uuid, zatca_status, created_by, idempotency_key)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_sent', ?, ?)`,
                ['PENDING-' + zatcaUuid, noteType, id, insp.invoice_number || null, reason,
                 subtotal, vatAmount, totalAmount, zatcaUuid, actor, idempotencyKey]);
            noteId = ins.lastID || ins.insertId;
            const noteVatAmounts = { standard: 0, zero: 0, exempt: 0 };
            for (const l of lines) {
                const c = cleanVatCategory(l.item.vat_category);
                noteVatAmounts[c] = noteRound(noteVatAmounts[c] + l.amount_ex_vat);
            }
            zatcaDoc = await archiveZatcaDocument({
                document_type: noteType === 'credit' ? 'credit_note' : 'debit_note',
                inspection_id: Number(id), credit_note_id: noteId,
                uuid: zatcaUuid, issued_at: nowIso,
                seller: establishment, buyer: buyerResult.buyer,
                lines: lines.map(l => ({
                    description: l.item.service_description, quantity: 1,
                    unit_price: l.amount_ex_vat, net_amount: l.amount_ex_vat,
                    vat_category: cleanVatCategory(l.item.vat_category),
                    vat_amount: l.vat_amount,
                })),
                amounts: noteVatAmounts, subtotal, vat_amount: vatAmount,
                total_amount: totalAmount, original_number: insp.invoice_number || null,
                reason, created_by: actor,
            });
            noteNumber = zatcaDoc.document_number;
            await dbRun(
                `UPDATE credit_notes SET note_number = ?, sequence_number = ?,
                        document_hash = ?, previous_hash = ? WHERE id = ?`,
                [noteNumber, zatcaDoc.sequence_number, zatcaDoc.document_hash,
                 zatcaDoc.previous_hash, noteId]);
            for (const l of lines) {
                await dbRun(
                    `INSERT INTO credit_note_items
                     (credit_note_id, inspection_item_id, item_type, work_type, technician_id,
                      amount_ex_vat, vat_amount, total_amount, technician_income_reversal,
                      quantity, part_id, restocked)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [noteId, l.item.id, cleanItemType(l.item.item_type),
                     cleanWorkType(l.item.work_type), l.item.technician_id || null,
                     l.amount_ex_vat, l.vat_amount, l.total_amount, l.technician_income_reversal,
                     l.restock_quantity || null, l.item.part_id || null,
                     l.restock_quantity > 0 ? 1 : 0]);
                if (l.restock_quantity > 0) {
                    const partRow = await dbGet(`SELECT * FROM parts WHERE id = ?`, [l.item.part_id]);
                    await insertStockMovement({
                        part_id: l.item.part_id, movement_type: 'credit_return',
                        quantity: l.restock_quantity, signed_quantity: l.restock_quantity,
                        unit_cost: partRow ? partRow.purchase_price : 0,
                        unit_price: l.item.price,
                        inspection_id: Number(id), inspection_item_id: l.item.id,
                        credit_note_id: noteId, reference: noteNumber, reason,
                        created_by: actor, approved_by: actor,
                        approved_at: new Date().toISOString(),
                    });
                }
            }
            const methodAccount = { cash: 'cash', card: 'card_pending', transfer: 'bank', tabby: 'tabby_receivable', credit: 'customer_receivable' };
            for (const method of METHODS) {
                const amount = split[method];
                if (!amount) continue;
                let account = methodAccount[method];
                // شبكة/تابي سُوّيت أصلًا: الرد من البنك لا من ذمة أُطفئت
                if (noteType === 'credit' && (method === 'card' || method === 'tabby')) {
                    const pending = await dbGet(
                        `SELECT COALESCE(SUM(signed_amount), 0) AS total FROM cash_box_entries
                         WHERE account = ? AND job_order_id = ? AND settlement_status = 'pending'`,
                        [account, id]);
                    if (!pending || Number(pending.total) <= 0) account = 'bank';
                }
                const cashEntryId = await insertCashEntry({
                    entry_type: noteType === 'credit' ? 'credit_note_refund' : 'debit_note_receipt',
                    payment_method: method, signed_amount: sign * amount, account,
                    category: noteType === 'credit' ? 'إشعار دائن' : 'إشعار مدين',
                    description: `${noteType === 'credit' ? 'إشعار دائن' : 'إشعار مدين'} ${noteNumber} على فاتورة ${insp.invoice_number || id} — ${insp.customer_name || 'عميل'}`,
                    job_order_id: Number(id), created_by: actor,
                    reference_type: noteType === 'credit' ? 'credit_note' : 'debit_note',
                    reference_id: noteNumber, customer_name: insp.customer_name || null,
                    group_id: noteNumber, reason,
                    settlement_status: (noteType === 'debit' && (method === 'card' || method === 'tabby')) ? 'pending' : null,
                });
                await dbRun(
                    `INSERT INTO invoice_payments (inspection_id, method, amount, cash_entry_id, created_by)
                     VALUES (?, ?, ?, ?, ?)`,
                    [id, method, sign * amount, cashEntryId, actor]);
            }
            if (noteType === 'credit') {
                // مديونية الإشعار الدائن تُسجل في المصاريف: أثرها مصروف/التزام
                // مستقل عن حركة الرد النقدية أعلاه، فتظهر في مصاريف الصندوق وP&L
                await insertCashEntry({
                    entry_type: 'credit_note_expense', payment_method: 'credit_note',
                    signed_amount: -totalAmount, account: 'expense',
                    category: 'مديونية إشعار دائن في المصاريف',
                    description: `مديونية إشعار دائن ${noteNumber} على فاتورة ${insp.invoice_number || id} — ${insp.customer_name || 'عميل'} (دون ضريبة ${subtotal} + ضريبة ${vatAmount})`,
                    job_order_id: Number(id), created_by: actor,
                    reference_type: 'credit_note', reference_id: noteNumber,
                    customer_name: insp.customer_name || null,
                    group_id: noteNumber, reason,
                });
            }
            await cashAudit(noteType === 'credit' ? 'credit_note' : 'debit_note',
                Number(id), null, sign * totalAmount, reason,
                `${noteNumber} على فاتورة ${insp.invoice_number || id}: دون ضريبة ${subtotal} VAT ${vatAmount} إجمالي ${totalAmount}`,
                actor);
            // ربط أحداث استرداد تابي برقم الإشعار داخل معاملته نفسها:
            // إما يصدران معًا أو لا يصدر شيء، فلا عكس ذمة مكرر عند الإعادة.
            if (tabbyRefund) await tabbyRefundService().markCreditNote(tabbyRefund.consumed, noteNumber);
            await dbRun('COMMIT');
        } catch (e) {
            try { await dbRun('ROLLBACK'); } catch (ignored) {}
            // سباق ضغطتين بنفس المفتاح: الفهرس الفريد منع الثاني، فيرجع الأول
            if (idempotencyKey) {
                const raced = await creditNoteByIdempotencyKey(idempotencyKey).catch(() => null);
                if (raced && Number(raced.inspection_id) === Number(id)) {
                    return sendCreditNoteReplay(res, raced);
                }
            }
            throw e;
        }

        const note = await dbGet(`SELECT * FROM credit_notes WHERE id = ?`, [noteId]);
        note.items = await dbAll(
            `SELECT * FROM credit_note_items WHERE credit_note_id = ? ORDER BY id`, [noteId]);
        res.status(201).json({
            success: true,
            message: noteType === 'credit' ? 'تم إصدار الإشعار الدائن' : 'تم إصدار الإشعار المدين',
            note, refund_split: split,
            tabby_refund: tabbyRefund ? {
                invoice_share: tabbyRefund.invoice_share,
                tabby_amount: tabbyRefund.tabby_amount,
            } : null,
            subtotal, vat_amount: vatAmount, total_amount: totalAmount,
            zatca: zatcaDocSummary(zatcaDoc),
        });
    } catch (error) {
        console.error('Credit Note Error:', error);
        res.status(500).json({ message: 'خطأ في إصدار الإشعار: ' + error.message });
    }
});

// تقرير دخل الفني والقسم: مستحق عند الإغلاق مطروحًا منه الإشعارات،
// ومحصّل بنسبة تحصيل كل فاتورة (صافي المقبوض / صافي الإجمالي بعد الإشعارات).
// القطع والمخارط خارج الدخل دائمًا؛ لا جدول دخل منفصل حتى لا تتباعد الحقيقة.
app.get('/api/reports/technician-income', async (req, res) => {
    try {
        const role = normalizeRole(req.authUser && req.authUser.role);
        const selfId = req.authUser && req.authUser.employee_id != null
            ? Number(req.authUser.employee_id) : null;
        let filterTech = req.query.technician_id ? Number(req.query.technician_id) : null;
        if (role === 'technician') {
            if (filterTech && filterTech !== selfId) {
                return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'الفني يرى تقرير دخله هو فقط' });
            }
            filterTech = selfId;
        }
        const from = req.query.from || '1970-01-01';
        const to = req.query.to || '2999-12-31';
        const inPeriod = d => {
            const day = String(d || '').slice(0, 10);
            return day >= from && day <= to;
        };

        // نسبة تحصيل كل فاتورة مقفلة: صافي مقبوض (دون ذمة الآجل) على صافي إجماليها
        const invoices = await dbAll(
            `SELECT id, final_amount FROM inspections
             WHERE locked_at IS NOT NULL OR status = 'invoiced'`);
        const ratioByInvoice = {};
        for (const inv of invoices) {
            const notes = await dbAll(
                `SELECT note_type, COALESCE(SUM(total_amount), 0) AS total FROM credit_notes
                 WHERE inspection_id = ? GROUP BY note_type`, [inv.id]);
            let netTotal = Number(inv.final_amount) || 0;
            for (const n of notes) {
                netTotal += (n.note_type === 'debit' ? 1 : -1) * (Number(n.total) || 0);
            }
            const pays = await dbGet(
                `SELECT COALESCE(SUM(amount), 0) AS total FROM invoice_payments
                 WHERE inspection_id = ? AND method != 'credit'`, [inv.id]);
            const netCollected = Number(pays && pays.total) || 0;
            ratioByInvoice[inv.id] = netTotal > 0
                ? Math.min(1, Math.max(0, netCollected / netTotal)) : 0;
        }

        const techRows = await dbAll(
            `SELECT DISTINCT e.id, e.name, e.specialty FROM employees e
             LEFT JOIN users u ON u.employee_id = e.id
             WHERE e.is_active = 1 AND (u.role = 'technician' OR e.specialty IN ('mechanic','inspection','electrical'))`);
        const byTech = {};
        const ensureTech = (tid, name, specialty) => {
            if (!byTech[tid]) {
                byTech[tid] = { technician_id: Number(tid), technician_name: name || null,
                    specialty: specialty || null, accrued: 0, collected: 0, by_work_type: {} };
            }
            return byTech[tid];
        };
        for (const t of techRows) ensureTech(t.id, t.name, t.specialty);
        const sections = {};
        for (const wt of ['mechanic', 'inspection', 'electrical']) {
            sections[wt] = { work_type: wt, accrued: 0, collected: 0 };
        }
        const addLine = (tid, name, workType, accrued, invoiceId) => {
            if (!tid) return;
            if (filterTech && Number(tid) !== filterTech) return;
            const collected = noteRound(accrued * (ratioByInvoice[invoiceId] || 0));
            const t = ensureTech(tid, name, null);
            t.accrued = noteRound(t.accrued + accrued);
            t.collected = noteRound(t.collected + collected);
            const wt = cleanWorkType(workType);
            if (wt) {
                if (!t.by_work_type[wt]) t.by_work_type[wt] = { accrued: 0, collected: 0 };
                t.by_work_type[wt].accrued = noteRound(t.by_work_type[wt].accrued + accrued);
                t.by_work_type[wt].collected = noteRound(t.by_work_type[wt].collected + collected);
                sections[wt].accrued = noteRound(sections[wt].accrued + accrued);
                sections[wt].collected = noteRound(sections[wt].collected + collected);
            }
        };

        // دخل الفني دون ضريبة: من حصص البند إن وجدت (أكثر من فني للخدمة)،
        // وإلا من الفني الواحد المسجل على البند في الفواتير الأقدم
        const splitLines = await dbAll(
            `SELECT iit.technician_id, iit.work_type, iit.net_income AS technician_net_income,
                    iit.inspection_id, iit.inspection_item_id, i.invoiced_at, i.locked_at,
                    e.name AS technician_name
             FROM inspection_item_technicians iit
             JOIN inspections i ON i.id = iit.inspection_id
             LEFT JOIN employees e ON e.id = iit.technician_id
             WHERE (i.locked_at IS NOT NULL OR i.status = 'invoiced')`);
        const splitItemIds = new Set(splitLines.map(l => l.inspection_item_id));
        for (const l of splitLines) {
            if (!inPeriod(l.invoiced_at || l.locked_at)) continue;
            addLine(l.technician_id, l.technician_name, l.work_type,
                Number(l.technician_net_income) || 0, l.inspection_id);
        }
        const laborLines = await dbAll(
            `SELECT ii.id AS item_id, ii.technician_id, ii.work_type, ii.technician_net_income,
                    ii.inspection_id, i.invoiced_at, i.locked_at, e.name AS technician_name
             FROM inspection_items ii
             JOIN inspections i ON i.id = ii.inspection_id
             LEFT JOIN employees e ON e.id = ii.technician_id
             WHERE ii.item_type = 'labor' AND ii.technician_id IS NOT NULL
               AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')`);
        for (const l of laborLines) {
            if (splitItemIds.has(l.item_id)) continue;
            if (!inPeriod(l.invoiced_at || l.locked_at)) continue;
            addLine(l.technician_id, l.technician_name, l.work_type,
                Number(l.technician_net_income) || 0, l.inspection_id);
        }
        const noteLines = await dbAll(
            `SELECT cni.technician_id, cni.work_type, cni.technician_income_reversal,
                    cn.inspection_id, cn.created_at, e.name AS technician_name
             FROM credit_note_items cni
             JOIN credit_notes cn ON cn.id = cni.credit_note_id
             LEFT JOIN employees e ON e.id = cni.technician_id
             WHERE cni.technician_id IS NOT NULL AND cni.item_type = 'labor'`);
        for (const l of noteLines) {
            if (!inPeriod(l.created_at)) continue;
            addLine(l.technician_id, l.technician_name, l.work_type,
                -(Number(l.technician_income_reversal) || 0), l.inspection_id);
        }

        let technicians = Object.values(byTech);
        if (filterTech) technicians = technicians.filter(t => t.technician_id === filterTech);
        technicians.sort((a, b) => b.accrued - a.accrued);
        res.json({ success: true, period: { from, to }, technicians,
            sections: Object.values(sections) });
    } catch (error) {
        console.error('Technician Income Report Error:', error);
        res.status(500).json({ message: 'خطأ في تقرير دخل الفني: ' + error.message });
    }
});



// ==========================
// استطلاع فواتير العميل (صفحة عامة بلا تسجيل دخول، بمفتاح مدير)
// التحقق: جوال + آخر 4 من اللوحة أو رقم فاتورة سابقة له.
// الجلسة موقعة ساعة ومرتبطة بالجوال؛ الجلب من الجلسة فقط.
// ==========================
const custInvAttempts = new Map();
function custInvNormPhone(v) {
    let d = String(v || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
    if (d.startsWith('00966')) d = d.slice(2);
    if (d.startsWith('966')) return d;
    if (d.startsWith('0')) return '966' + d.slice(1);
    if (d.length === 9 && d.startsWith('5')) return '966' + d;
    return d;
}
function custInvNormPlate(v) {
    return String(v || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
        .replace(/[\s\-_]/g, '').toUpperCase();
}
async function custInvEnabled() {
    return String(await getSettingValue('customer_invoices_enabled') || 'false') === 'true';
}
function custInvSign(phone) {
    const body = base64UrlEncode(JSON.stringify({ typ: 'custinv', phone, exp: Date.now() + 3600 * 1000 }));
    return body + '.' + base64UrlEncode(authCrypto.createHmac('sha256', AUTH_SECRET).update('custinv:' + body).digest());
}
function custInvVerifySession(req) {
    const token = String(req.headers['x-customer-session'] || '');
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const expected = base64UrlEncode(authCrypto.createHmac('sha256', AUTH_SECRET).update('custinv:' + parts[0]).digest());
    const a = Buffer.from(parts[1]); const b = Buffer.from(expected);
    if (a.length !== b.length || !authCrypto.timingSafeEqual(a, b)) return null;
    try {
        const payload = JSON.parse(Buffer.from(parts[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        if (payload.typ !== 'custinv' || !payload.phone || !payload.exp || payload.exp < Date.now()) return null;
        return payload;
    } catch (e) { return null; }
}
async function custInvInvoicesForPhone(phone) {
    const last9 = phone.slice(-9);
    const rows = await dbAll(`SELECT id, customer_name, customer_phone, car_type, car_model, plate_number,
        invoice_number, status, total_amount, vat_amount, final_amount, paid_amount, remaining_amount,
        discount_amount, invoiced_at, created_at
        FROM inspections
        WHERE customer_phone LIKE ? AND (status = 'invoiced' OR locked_at IS NOT NULL
            OR (invoice_number IS NOT NULL AND invoice_number <> ''))
        ORDER BY COALESCE(invoiced_at, created_at) DESC, id DESC`, ['%' + last9]);
    return rows.filter(r => custInvNormPhone(r.customer_phone) === phone);
}
function custInvSummary(r) {
    const total = Number(r.final_amount) || 0;
    const paid = Number(r.paid_amount) || 0;
    const remaining = r.remaining_amount != null ? Number(r.remaining_amount) : Math.max(0, total - paid);
    return {
        id: r.id, invoice_number: r.invoice_number || String(r.id),
        date: r.invoiced_at || r.created_at, car: [r.car_type, r.car_model].filter(Boolean).join(' '),
        plate_number: r.plate_number || '', total_amount: Number(r.total_amount) || 0,
        vat_amount: Number(r.vat_amount) || 0, discount_amount: Number(r.discount_amount) || 0,
        final_amount: total, paid_amount: paid, remaining_amount: remaining,
        payment_status: remaining <= 0.01 ? 'paid' : (paid > 0 ? 'partial' : 'unpaid')
    };
}
app.post('/api/customer-invoices/verify', async (req, res) => {
    try {
        if (!(await custInvEnabled())) return res.status(403).json({ success: false, disabled: true, message: 'خدمة استطلاع الفواتير متوقفة حاليًا' });
        const phone = custInvNormPhone((req.body || {}).phone);
        const proof = String((req.body || {}).proof || '').trim();
        if (!/^9665\d{8}$/.test(phone) || !proof) return res.status(400).json({ success: false, message: 'أدخل رقم جوال صحيحًا وآخر 4 من اللوحة أو رقم فاتورة سابقة' });
        const key = phone + '|' + (req.ip || '');
        const rec = custInvAttempts.get(key);
        if (rec && rec.lockedUntil > Date.now()) {
            return res.status(429).json({ success: false, message: 'تم قفل التحقق مؤقتًا لكثرة المحاولات، حاول بعد ساعة' });
        }
        const invoices = await custInvInvoicesForPhone(phone);
        const plateProof = custInvNormPlate(proof);
        const ok = invoices.some(r =>
            (plateProof.length === 4 && custInvNormPlate(r.plate_number).endsWith(plateProof)) ||
            (r.invoice_number && String(r.invoice_number).trim() === proof));
        if (!ok) {
            const next = rec && rec.lockedUntil <= Date.now() && Date.now() - rec.firstAt < 3600 * 1000
                ? { count: rec.count + 1, firstAt: rec.firstAt, lockedUntil: 0 }
                : { count: 1, firstAt: Date.now(), lockedUntil: 0 };
            if (next.count >= 5) next.lockedUntil = Date.now() + 3600 * 1000;
            custInvAttempts.set(key, next);
            return res.status(next.lockedUntil ? 429 : 401).json({ success: false, message: next.lockedUntil ? 'تم قفل التحقق مؤقتًا لكثرة المحاولات، حاول بعد ساعة' : 'بيانات التحقق غير مطابقة' });
        }
        custInvAttempts.delete(key);
        const settings = await getSettingsMap().catch(() => ({}));
        res.json({ success: true, session: custInvSign(phone),
            workshop_name: settings.workshop_name || settings.app_name || 'مركز صيانة السيارات',
            customer_name: invoices[0] ? invoices[0].customer_name : '',
            invoices: invoices.map(custInvSummary) });
    } catch (error) { res.status(500).json({ success: false, message: 'خطأ في التحقق' }); }
});
app.get('/api/customer-invoices', async (req, res) => {
    try {
        if (!(await custInvEnabled())) return res.status(403).json({ success: false, disabled: true, message: 'خدمة استطلاع الفواتير متوقفة حاليًا' });
        const session = custInvVerifySession(req);
        if (!session) return res.status(401).json({ success: false, message: 'انتهت الجلسة، تحقق من جديد' });
        const invoices = await custInvInvoicesForPhone(session.phone);
        res.json({ success: true, invoices: invoices.map(custInvSummary) });
    } catch (error) { res.status(500).json({ success: false, message: 'خطأ في جلب الفواتير' }); }
});
app.get('/api/customer-invoices/:id', async (req, res) => {
    try {
        if (!(await custInvEnabled())) return res.status(403).json({ success: false, disabled: true, message: 'خدمة استطلاع الفواتير متوقفة حاليًا' });
        const session = custInvVerifySession(req);
        if (!session) return res.status(401).json({ success: false, message: 'انتهت الجلسة، تحقق من جديد' });
        const insp = await dbGet(`SELECT id, customer_name, customer_phone, car_type, car_model, car_color, vin, odometer, plate_number,
            invoice_number, status, total_amount, vat_amount, final_amount, paid_amount, remaining_amount,
            discount_amount, deposit_amount, closed_by, invoiced_at, created_at,
            customer_type, customer_vat_number, customer_cr_number, customer_national_address
            FROM inspections WHERE id = ? AND (status = 'invoiced' OR locked_at IS NOT NULL
            OR (invoice_number IS NOT NULL AND invoice_number <> ''))`, [req.params.id]);
        if (!insp || custInvNormPhone(insp.customer_phone) !== session.phone) {
            return res.status(404).json({ success: false, message: 'الفاتورة غير موجودة' });
        }
        const items = await dbAll(`SELECT service_description, quantity, price, total, category, line_discount
            FROM inspection_items WHERE inspection_id = ? ORDER BY id`, [insp.id]);
        const settings = await getSettingsMap().catch(() => ({}));
        res.json({ success: true, workshop_name: settings.workshop_name || settings.app_name || 'مركز صيانة السيارات',
            shop: { name: settings.workshop_name || settings.app_name || 'مركز صيانة السيارات', desc: settings.workshop_desc || '',
                phone: settings.workshop_phone || settings.company_phone || '', vat: settings.vat_number || '',
                cr: settings.commercial_register || '', logo: settings.workshop_logo ? ('/' + String(settings.workshop_logo).replace(/^\//, '')) : '', logo_size: settings.logo_size_px || null },
            invoice: Object.assign(custInvSummary(insp), { customer_name: insp.customer_name || '', customer_phone: insp.customer_phone || '',
                car_type: insp.car_type || '', car_model: insp.car_model || '', car_color: insp.car_color || '',
                vin: insp.vin || '', odometer: insp.odometer || '', deposit_amount: Number(insp.deposit_amount) || 0, closed_by: insp.closed_by || '',
                customer_type: insp.customer_type || '', customer_vat_number: insp.customer_vat_number || '',
                customer_cr_number: insp.customer_cr_number || '', customer_national_address: insp.customer_national_address || '' }), items });
    } catch (error) { res.status(500).json({ success: false, message: 'خطأ في جلب الفاتورة' }); }
});

// ==========================
// 📱 مسار تتبع العميل المباشر (Public Customer Tracking)
// ==========================
app.get('/api/track/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const inspection = await dbGet(`
            SELECT id, customer_name, customer_phone, car_type, car_color, car_model, 
                   plate_number, odometer, status, car_status, total_amount, vat_amount, 
                   final_amount, paid_amount, remaining_amount, created_at
            FROM inspections
            WHERE id = ?
        `, [id]);

        if (!inspection) {
            return res.status(404).json({ message: "لم يتم العثور على سجل أمر العمل أو التسعيرة" });
        }

        const items = await dbAll(`
            SELECT id, category, service_description, quantity, price, total, is_completed, completed_at, completed_by
            FROM inspection_items
            WHERE inspection_id = ?
        `, [id]);

        const photos = await dbAll(`
            SELECT id, photo_type, file_path, caption, created_at
            FROM inspection_photos
            WHERE inspection_id = ?
            ORDER BY id ASC
        `, [id]);

        res.json({
            inspection,
            items,
            photos
        });
    } catch (error) {
        console.error("Track Error:", error);
        res.status(500).json({ message: "خطأ في جلب بيانات المتابعة" });
    }
});

// ==========================
// ☑️ مسار تأشير إنجاز الخدمة في قائمة الفحص (Interactive Service Checklist Toggle)
// ==========================
app.patch('/api/inspections/items/:item_id/toggle', async (req, res) => {
    const { item_id } = req.params;
    const { is_completed, completed_by } = req.body;
    const compVal = is_completed ? 1 : 0;
    const compAt = compVal ? new Date().toISOString() : null;
    const compBy = compVal ? (completed_by || 'فني') : null;

    try {
        const item = await dbGet(`SELECT * FROM inspection_items WHERE id = ?`, [item_id]);
        if (!item) return res.status(404).json({ message: "البند غير موجود" });
        const parent = await dbGet(`SELECT status, locked_at FROM inspections WHERE id = ?`, [item.inspection_id]);
        if (isInvoiceLocked(parent)) return lockedResponse(res);

        await dbRun(`
            UPDATE inspection_items
            SET is_completed = ?, completed_at = ?, completed_by = ?
            WHERE id = ?
        `, [compVal, compAt, compBy, item_id]);

        const stats = await dbGet(`
            SELECT 
                COUNT(*) as total_items,
                COUNT(CASE WHEN is_completed = 1 THEN 1 END) as completed_items
            FROM inspection_items
            WHERE inspection_id = ?
        `, [item.inspection_id]);

        const total = stats ? stats.total_items || 0 : 0;
        const completed = stats ? stats.completed_items || 0 : 0;
        const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
        const isAllDone = total > 0 && completed === total;

        // إذا اكتملت جميع الخدمات 100%، إرسال إشعار فوري للإدارة
        if (isAllDone) {
            try {
                const insp = await dbGet(`SELECT car_type, plate_number FROM inspections WHERE id = ?`, [item.inspection_id]);
                await dbRun(`
                    INSERT INTO sys_notifications (recipient_type, title, message, type)
                    VALUES ('admin', 'اكتمال بنود الصيانة 🏁', ?, 'success')
                `, [`تم إنجاز كافة خدمات السيارة (${insp ? formatPlateDisplayServer(insp.plate_number) : ''}) بأمر عمل #${item.inspection_id}`]);
            } catch (ne) { }
        }

        res.json({
            message: "تم تحديث حالة الخدمة بنجاح",
            item_id: Number(item_id),
            is_completed: compVal,
            completed_at: compAt,
            completed_by: compBy,
            completed_items: completed,
            total_items: total,
            percent,
            isAllDone
        });
    } catch (error) {
        console.error("Toggle Item Error:", error);
        res.status(500).json({ message: "خطأ في تحديث حالة البند" });
    }
});

// حذف كشف أو أمر عمل
app.delete('/api/inspections/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const existingRow = await dbGet(`SELECT status, locked_at FROM inspections WHERE id = ?`, [id]);
        if (isInvoiceLocked(existingRow)) return lockedResponse(res);
        await dbRun('BEGIN TRANSACTION');
        await dbRun(`DELETE FROM inspection_items WHERE inspection_id = ?`, [id]);
        await dbRun(`DELETE FROM inspection_technicians WHERE inspection_id = ?`, [id]);
        await dbRun(`DELETE FROM inspection_photos WHERE inspection_id = ?`, [id]);
        await dbRun(`DELETE FROM inspections WHERE id = ?`, [id]);
        await dbRun('COMMIT');
        res.json({ message: "تم حذف الكشف بنجاح" });
    } catch (error) {
        try { await dbRun('ROLLBACK'); } catch (e) { }
        console.error("Delete Inspection Error:", error);
        res.status(500).json({ message: "خطأ في الحذف" });
    }
});

// جلب قائمة الكشوفات وأوامر العمل مع الفلاتر المتقدمة
app.get('/api/inspections', async (req, res) => {
    const { status, car_status, from, to, inspector_id, technician_id, search, query, limit } = req.query;
    try {
        let whereClauses = [];
        let params = [];

        // فلترة نوع المستند (تسعيرة / أمر عمل)
        if (status && status !== 'all') {
            if (status === 'job_order') {
                whereClauses.push(`i.status = 'job_order'`);
            } else if (status === 'new' || status === 'quotation' || status === 'inspection') {
                whereClauses.push(`(i.status = 'new' OR i.status = 'quotation' OR i.status IS NULL OR i.status = '')`);
            } else {
                whereClauses.push(`i.status = ?`);
                params.push(status);
            }
        }

        // فلترة حالة السيارة في الورشة
        if (car_status && car_status !== 'all') {
            if (car_status === 'active_in_shop') {
                whereClauses.push(`i.status = 'job_order' AND (i.car_status != 'completed' OR i.car_status IS NULL)`);
            } else {
                whereClauses.push(`i.car_status = ?`);
                params.push(car_status);
            }
        }

        // فلترة التاريخ
        if (from) {
            whereClauses.push(`date(i.created_at) >= date(?)`);
            params.push(from);
        }
        if (to) {
            whereClauses.push(`date(i.created_at) <= date(?)`);
            params.push(to);
        }

        // فلترة الكشيف
        if (inspector_id) {
            whereClauses.push(`i.inspector_id = ?`);
            params.push(inspector_id);
        }

        // فلترة الفني المعين
        if (technician_id) {
            whereClauses.push(`i.id IN (SELECT inspection_id FROM inspection_technicians WHERE technician_id = ?)`);
            params.push(technician_id);
        }

        // البحث النصي
        const searchTerm = search || query;
        if (searchTerm && searchTerm.trim() !== '') {
            const term = `%${searchTerm.trim()}%`;
            whereClauses.push(`(
                CAST(i.id AS TEXT) LIKE ? OR
                i.customer_name LIKE ? OR
                i.customer_phone LIKE ? OR
                i.plate_number LIKE ? OR
                i.car_type LIKE ? OR
                i.car_model LIKE ? OR
                i.vin LIKE ?
            )`);
            params.push(term, term, term, term, term, term, term);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
        const limitCount = parseInt(limit) || 300;

        const sql = `
            SELECT 
                i.*,
                e.name as inspector_name,
                (SELECT COUNT(*) FROM inspection_items WHERE inspection_id = i.id) as items_count,
                (SELECT COUNT(CASE WHEN is_completed = 1 THEN 1 END) FROM inspection_items WHERE inspection_id = i.id) as completed_items_count,
                (
                    SELECT GROUP_CONCAT(t_emp.name, ', ')
                    FROM inspection_technicians it
                    JOIN employees t_emp ON it.technician_id = t_emp.id
                    WHERE it.inspection_id = i.id
                ) as technicians_names
            FROM inspections i
            LEFT JOIN employees e ON i.inspector_id = e.id
            ${whereSql}
            ORDER BY i.created_at DESC
            LIMIT ?
        `;
        params.push(limitCount);

        const rows = await dbAll(sql, params);
        res.json(rows);
    } catch (error) {
        console.error("Fetch Inspections List Error:", error);
        res.status(500).json({ message: "خطأ في جلب البيانات: " + error.message });
    }
});

// إحصائيات وملخص أوامر العمل والسيارات الموجودة في المركز
app.get('/api/job-orders/summary', async (req, res) => {
    try {
        const search = String(req.query.search || '').trim();
        const term = '%' + search + '%';
        const where = search ? `WHERE (CAST(id AS CHAR) LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?
                OR plate_number LIKE ? OR car_type LIKE ? OR car_model LIKE ? OR vin LIKE ?)` : '';
        const stats = await dbGet(`
            SELECT 
                COUNT(CASE WHEN status = 'job_order' AND (car_status != 'completed' OR car_status IS NULL) THEN 1 END) as total_in_shop,
                COUNT(CASE WHEN status = 'job_order' AND car_status = 'pending' THEN 1 END) as pending_count,
                COUNT(CASE WHEN status = 'job_order' AND (car_status = 'in_progress' OR car_status IS NULL OR car_status = '') THEN 1 END) as in_progress_count,
                COUNT(CASE WHEN status = 'job_order' AND car_status = 'waiting_parts' THEN 1 END) as waiting_parts_count,
                COUNT(CASE WHEN status = 'job_order' AND car_status = 'ready' THEN 1 END) as ready_count,
                COUNT(CASE WHEN status = 'job_order' AND car_status = 'completed' THEN 1 END) as completed_count,
                COUNT(CASE WHEN status = 'new' OR status = 'quotation' OR status IS NULL OR status = '' THEN 1 END) as total_quotations,
                COUNT(CASE WHEN status = 'job_order' THEN 1 END) as total_job_orders
            FROM inspections
            ${where}
        `, search ? [term, term, term, term, term, term, term] : []);
        res.json(stats);
    } catch (error) {
        console.error("Job Orders Summary Error:", error);
        res.status(500).json({ message: "خطأ في جلب ملخص أوامر العمل" });
    }
});

// جلب تفاصيل كشف أو أمر عمل محدد بالكامل
app.get('/api/inspections/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const inspection = await dbGet(`
            SELECT i.*, e.name as inspector_name
            FROM inspections i
            LEFT JOIN employees e ON i.inspector_id = e.id
            WHERE i.id = ?
        `, [id]);

        if (!inspection) return res.status(404).json({ message: "الكشف أو أمر العمل غير موجود" });

        const items = await dbAll(`SELECT * FROM inspection_items WHERE inspection_id = ?`, [id]);
        const technicians = await dbAll(`
            SELECT it.technician_id as id, emp.name, s.name as section_name
            FROM inspection_technicians it
            JOIN employees emp ON it.technician_id = emp.id
            LEFT JOIN sections s ON emp.section_id = s.id
            WHERE it.inspection_id = ?
        `, [id]);

        const photos = await dbAll(`
            SELECT * FROM inspection_photos
            WHERE inspection_id = ?
            ORDER BY id ASC
        `, [id]);

        res.json({ ...inspection, items, technicians, photos });
    } catch (error) {
        console.error("Fetch Inspection Details Error:", error);
        res.status(500).json({ message: "خطأ في جلب التفاصيل" });
    }
});

// جلب قائمة الفنيين للتعيين
app.get('/api/technicians', async (req, res) => {
    try {
        const specialty = cleanWorkType(req.query.specialty);
        const technicians = await dbAll(`
            SELECT e.id, e.name, e.specialty, s.name as section_name
            FROM employees e
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE e.is_active = 1 ${specialty ? 'AND e.specialty = ?' : ''}
            ORDER BY s.name, e.name
        `, specialty ? [specialty] : []);
        res.json(technicians);
    } catch (error) {
        console.error("Fetch Technicians Error:", error);
        res.status(500).json({ message: "خطأ في جلب قائمة الفنيين" });
    }
});

// جلب إحصائيات الكشوفات للمدير
app.get('/api/admin/inspection-stats', async (req, res) => {
    try {
        const stats = await dbAll(`
            SELECT 
                e.name as inspector_name,
                COUNT(i.id) as total_inspections,
                SUM(i.final_amount) as total_value
            FROM employees e
            LEFT JOIN inspections i ON e.id = i.inspector_id
            WHERE e.section_id = (SELECT id FROM sections WHERE name = 'كشف')
            GROUP BY e.id, e.name
        `);
        res.json(stats);
    } catch (error) {
        console.error("Admin Inspection Stats Error:", error);
        res.status(500).json({ message: "خطأ في جلب إحصائيات الكشوفات" });
    }
});

// ==========================
// 🛠️ إدارة الخدمات (Pricing & Services)
// ==========================

// جلب جميع الخدمات
app.get('/api/services', async (req, res) => {
    try {
        const services = await dbAll(`SELECT * FROM services ORDER BY category, service_name`);
        res.json(services);
    } catch (error) {
        console.error("Fetch Services Error:", error);
        res.status(500).json({ message: "خطأ في جلب الخدمات" });
    }
});

// إضافة خدمة جديدة
app.post('/api/services', async (req, res) => {
    const { category, service_name, price } = req.body;
    if (!String(category || '').trim() || !String(service_name || '').trim()) {
        return res.status(400).json({ message: "الفئة واسم الخدمة مطلوبان" });
    }
    const cleanPrice = Number(price);
    if (price === undefined || price === null || price === '' || !Number.isFinite(cleanPrice) || cleanPrice < 0) {
        return res.status(400).json({ message: "سعر الخدمة يجب أن يكون صفرًا أو أكثر" });
    }
    try {
        const result = await dbRun(`INSERT INTO services (category, service_name, price) VALUES (?, ?, ?)`, [String(category).trim(), String(service_name).trim(), cleanPrice]);
        res.status(201).json({ message: "تمت إضافة الخدمة بنجاح", id: result.lastID });
    } catch (error) {
        if (error.code === 'SQLITE_CONSTRAINT' || error.code === 'ER_DUP_ENTRY' || error.errno === 1062) {
            return res.status(409).json({ message: "هذه الخدمة موجودة بالفعل في هذه الفئة" });
        }
        console.error("Add Service Error:", error);
        res.status(500).json({ message: "خطأ في إضافة الخدمة" });
    }
});

// تحديث خدمة
app.put('/api/services/:id', async (req, res) => {
    const { id } = req.params;
    const { category, service_name, price } = req.body;
    if (!String(category || '').trim() || !String(service_name || '').trim()) {
        return res.status(400).json({ message: "الفئة واسم الخدمة مطلوبان" });
    }
    const cleanPrice = Number(price);
    if (price === undefined || price === null || price === '' || !Number.isFinite(cleanPrice) || cleanPrice < 0) {
        return res.status(400).json({ message: "سعر الخدمة يجب أن يكون صفرًا أو أكثر" });
    }
    try {
        await dbRun(`UPDATE services SET category = ?, service_name = ?, price = ? WHERE id = ?`, [String(category).trim(), String(service_name).trim(), cleanPrice, id]);
        res.json({ message: "تم تحديث الخدمة بنجاح" });
    } catch (error) {
        console.error("Update Service Error:", error);
        res.status(500).json({ message: "خطأ في تحديث الخدمة" });
    }
});

// حذف خدمة
app.delete('/api/services/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await dbRun(`DELETE FROM services WHERE id = ?`, [id]);
        res.json({ message: "تم حذف الخدمة بنجاح" });
    } catch (error) {
        console.error("Delete Service Error:", error);
        res.status(500).json({ message: "خطأ في حذف الخدمة" });
    }
});

// ==========================
// 🚀 باقات واختصارات الكشف (Inspection Bundles / Shortcuts)
// ==========================

// جلب جميع باقات الكشف مع بنودها
app.get('/api/inspection-bundles', async (req, res) => {
    try {
        const bundles = await dbAll(`SELECT * FROM inspection_bundles ORDER BY id ASC`);
        const result = [];
        for (const b of bundles) {
            const items = await dbAll(`SELECT * FROM inspection_bundle_items WHERE bundle_id = ? ORDER BY id ASC`, [b.id]);
            result.push({
                id: b.id,
                name: b.name,
                icon: b.icon || '🚀',
                items: items || []
            });
        }
        res.json(result);
    } catch (error) {
        console.error("Fetch Inspection Bundles Error:", error);
        res.status(500).json({ message: "خطأ في جلب باقات واختصارات الكشف" });
    }
});

// إضافة باقة كشف جديدة
app.post('/api/inspection-bundles', async (req, res) => {
    const { name, icon, items } = req.body;
    if (!name) {
        return res.status(400).json({ message: "اسم الباقة مطلوب" });
    }

    try {
        await dbRun('BEGIN TRANSACTION');
        const result = await dbRun(`INSERT INTO inspection_bundles (name, icon) VALUES (?, ?)`, [name, icon || '🚀']);
        const bundleId = result.lastID;

        if (items && Array.isArray(items)) {
            for (const item of items) {
                const desc = item.service_description || item.service;
                if (desc) {
                    await dbRun(
                        `INSERT INTO inspection_bundle_items (bundle_id, service_description, category) VALUES (?, ?, ?)`,
                        [bundleId, desc, item.category || 'كشف']
                    );
                }
            }
        }

        await dbRun('COMMIT');
        res.status(201).json({ message: "تمت إضافة الباقة بنجاح", id: bundleId });
    } catch (error) {
        try { await dbRun('ROLLBACK'); } catch (e) { }
        console.error("Add Bundle Error:", error);
        res.status(500).json({ message: "خطأ في إضافة الباقة: " + error.message });
    }
});

// تحديث باقة كشف موجودة
app.put('/api/inspection-bundles/:id', async (req, res) => {
    const { id } = req.params;
    const { name, icon, items } = req.body;

    try {
        await dbRun('BEGIN TRANSACTION');
        await dbRun(`UPDATE inspection_bundles SET name = ?, icon = ? WHERE id = ?`, [name, icon || '🚀', id]);
        await dbRun(`DELETE FROM inspection_bundle_items WHERE bundle_id = ?`, [id]);

        if (items && Array.isArray(items)) {
            for (const item of items) {
                const desc = item.service_description || item.service;
                if (desc) {
                    await dbRun(
                        `INSERT INTO inspection_bundle_items (bundle_id, service_description, category) VALUES (?, ?, ?)`,
                        [id, desc, item.category || 'كشف']
                    );
                }
            }
        }

        await dbRun('COMMIT');
        res.json({ message: "تم تحديث الباقة بنجاح" });
    } catch (error) {
        try { await dbRun('ROLLBACK'); } catch (e) { }
        console.error("Update Bundle Error:", error);
        res.status(500).json({ message: "خطأ في تحديث الباقة: " + error.message });
    }
});

// حذف باقة كشف
app.delete('/api/inspection-bundles/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await dbRun('BEGIN TRANSACTION');
        await dbRun(`DELETE FROM inspection_bundle_items WHERE bundle_id = ?`, [id]);
        await dbRun(`DELETE FROM inspection_bundles WHERE id = ?`, [id]);
        await dbRun('COMMIT');
        res.json({ message: "تم حذف الباقة بنجاح" });
    } catch (error) {
        try { await dbRun('ROLLBACK'); } catch (e) { }
        console.error("Delete Bundle Error:", error);
        res.status(500).json({ message: "خطأ في حذف الباقة" });
    }
});

// ==========================
// 💾 مسارات النسخ الاحتياطي واستعادة قاعدة البيانات
// ==========================

// تحميل نسخة احتياطية بصيغة JSON
app.get('/api/backup/download-json', async (req, res) => {
    try {
        const backupData = await exportDatabaseJson();
        res.setHeader('Content-type', 'application/json; charset=utf-8');
        return res.json(backupData);
    } catch (err) {
        console.error("Backup JSON Download Error:", err);
        res.status(500).json({ error: "Could not download JSON backup: " + err.message });
    }
});

// تحميل نسخة احتياطية: JSON دائمًا حتى لا يخرج ملف قاعدة البيانات
// الخام بمفاتيحه السرية (تابي والذكاء والجوال) في أي بيئة
app.get('/api/backup', async (req, res) => {
    try {
        const date = new Date().toISOString().split('T')[0];
        const backupData = await exportDatabaseJson();
        const backupJson = JSON.stringify(backupData, null, 2);
        res.setHeader('Content-disposition', `attachment; filename=backup_workshop_${date}.json`);
        res.setHeader('Content-type', 'application/json');
        return res.send(backupJson);
    } catch (err) {
        console.error("Backup Download Error:", err);
        res.status(500).send("Could not download backup: " + err.message);
    }
});

// رفع واستعادة نسخة احتياطية
const restoreUpload = multer({
    dest: 'uploads/',
    limits: { fileSize: 100 * 1024 * 1024 } // 100MB
});

const handleDbRestore = async (req, res) => {
    const file = req.file || (req.files && req.files[0]);
    if (!file) {
        return res.status(400).json({ message: "الرجاء اختيار ملف قاعدة البيانات (.json أو .sqlite أو .db)" });
    }

    const uploadedPath = file.path;
    try {
        // 1. فحص ما إذا كان الملف المرفوع JSON
        let isJson = false;
        let jsonData = null;
        try {
            let fileContentSample = fs.readFileSync(uploadedPath, { encoding: 'utf8', flag: 'r' }).trim();
            // إزالة علامة BOM (Byte Order Mark) إن وجدت في أول الملف
            if (fileContentSample.charCodeAt(0) === 0xFEFF) {
                fileContentSample = fileContentSample.slice(1).trim();
            }
            if (fileContentSample.startsWith('{') && fileContentSample.endsWith('}')) {
                jsonData = JSON.parse(fileContentSample);
                isJson = Boolean(jsonData && (jsonData.tables || (jsonData.manifest && jsonData.backup)));
            }
        } catch (e) { }

        if (isJson) {
            // المرحلة 8: أرشيف مؤرشف ببصمة: تحقق من السلامة قبل أي
            // استبدال، ونسخة قبل الاستعادة دائمًا حتى يمكن الرجوع.
            let restorePayload = jsonData;
            let archiveFiles = [];
            if (jsonData.manifest && jsonData.backup) {
                const sum = authCrypto.createHash('sha256')
                    .update(JSON.stringify(jsonData.backup)).digest('hex');
                if (jsonData.manifest.format !== 'workshop-backup-archive' || sum !== jsonData.manifest.sha256) {
                    if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
                    return res.status(400).json({ success: false, message: 'بصمة سلامة النسخة الاحتياطية لا تطابق محتواها؛ رُفضت الاستعادة ولم تتغير البيانات' });
                }
                restorePayload = jsonData.backup;
                archiveFiles = Array.isArray(jsonData.files) ? jsonData.files : [];
            }
            if (!restorePayload.tables || typeof restorePayload.tables !== 'object'
                || !Array.isArray(restorePayload.tables.settings) || !Array.isArray(restorePayload.tables.users)) {
                if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
                return res.status(400).json({ success: false, message: 'ملف النسخة الاحتياطية ناقص الجداول الأساسية؛ رُفضت الاستعادة' });
            }
            const preRestoreSnapshot = await writeBackupArchiveFile('pre-restore');
            console.log('جاري استعادة البيانات من ملف JSON...');
            const { totalRestored, tableStats } = await restoreDatabaseFromJson(restorePayload);
            for (const f of archiveFiles) {
                const rel = String(f.path || '').replace(/\\/g, '/');
                if (!rel || rel.includes('..') || path.isAbsolute(rel)) continue;
                const dest = path.join(uploadsDir, rel);
                if (!dest.startsWith(uploadsDir)) continue;
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                fs.writeFileSync(dest, Buffer.from(String(f.content_base64 || ''), 'base64'));
            }
            if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);

            const tableCount = Object.keys(tableStats || {}).length;
            console.log(`✅ اكتملت استعادة JSON: تم استيراد ${totalRestored} سجل في ${tableCount} جدول.`);

            return res.json({
                success: true,
                message: totalRestored > 0 
                    ? `تمت استعادة قاعدة البيانات بنجاح! تم استيراد وتحديث ${totalRestored} سجل في ${tableCount} جدولاً 🚀`
                    : "تم فحص الملف ولكن لم يتم العثور على سجلات جديدة لتحديثها.",
                stats: tableStats,
                total: totalRestored,
                pre_restore_snapshot: preRestoreSnapshot
            });
        }

        // 2. فحص ما إذا كان الملف المرفوع SQLite (.sqlite أو .db)
        const buffer = Buffer.alloc(16);
        const fd = fs.openSync(uploadedPath, 'r');
        fs.readSync(fd, buffer, 0, 16, 0);
        fs.closeSync(fd);

        const headerStr = buffer.toString('utf8');
        if (!headerStr.startsWith('SQLite format 3')) {
            if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
            return res.status(400).json({ message: "الملف المرفوع ليس ملف قاعدة بيانات صالح (.json أو .sqlite أو .db)!" });
        }

        const preRestoreSnapshot = await writeBackupArchiveFile('pre-restore');
        console.log('جاري استعادة وتحديث البيانات من ملف SQLite...');
        const { totalRestored, tableStats } = await restoreFromSqliteDatabase(uploadedPath);
        if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);

        const tableCount = Object.keys(tableStats || {}).length;
        console.log(`✅ اكتملت استعادة SQLite: تم استيراد ${totalRestored} سجل في ${tableCount} جدول.`);

        return res.json({
            success: true,
            message: totalRestored > 0 
                ? `تمت استعادة كافة البيانات بنجاح! تم استيراد وتحديث ${totalRestored} سجل في ${tableCount} جدولاً 🚀`
                : "تم فحص ملف SQLite ولكن لم يتم العثور على سجلات مطابقة لترحيلها.",
            stats: tableStats,
            total: totalRestored,
            pre_restore_snapshot: preRestoreSnapshot
        });
    } catch (error) {
        console.error("Restore DB Error:", error);
        if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
        res.status(500).json({ message: "حدث خطأ أثناء استعادة قاعدة البيانات: " + error.message });
    }
};

app.post('/api/backup/restore', restoreUpload.any(), handleDbRestore);
app.post('/api/backup/restore-file', restoreUpload.any(), handleDbRestore);

// ==========================
// 👥 إدارة واستيراد وتصدير العملاء (Clients Management)
// ==========================

// دالة مساعدة لحفظ أو تحديث العميل تلقائياً
async function upsertClient(name, phone, intl_phone = '', notes = '') {
    if (!name && !phone) return;
    try {
        const { phone: cleanPhone, intl_phone: autoIntl } = normalizePhone(phone, intl_phone);
        if (!cleanPhone && !name) return;

        let existing = null;
        if (cleanPhone) {
            existing = await dbGet(`SELECT id, name, phone FROM clients WHERE phone = ?`, [cleanPhone]);
        }
        if (!existing && name && name.trim()) {
            existing = await dbGet(`SELECT id, name, phone FROM clients WHERE name = ?`, [name.trim()]);
        }

        if (existing) {
            if (name && (!existing.name || existing.name.length < name.length || existing.name === 'عميل غير مسجل')) {
                await dbRun(`UPDATE clients SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [name.trim(), existing.id]);
            }
        } else {
            await dbRun(`INSERT INTO clients (name, phone, intl_phone, notes) VALUES (?, ?, ?, ?)`, 
                [name ? name.trim() : 'عميل غير مسجل', cleanPhone || '', autoIntl || '', notes || '']);
        }
    } catch (e) {
        console.error("Error in upsertClient:", e.message);
    }
}

// 1. البحث السريع الذكي للعملاء (بالرقم أو الاسم مع جلب آخر سيارة)
app.get('/api/clients/search', async (req, res) => {
    try {
        const query = String(req.query.q || '').trim();
        if (!query || query.length < 2) {
            return res.json([]);
        }

        const digitsOnly = query.replace(/\D/g, '');
        let rows = [];

        if (digitsOnly.length >= 2) {
            // البحث بالأرقام (يدعم البحث بالرقم المباشر أو بصفر البداية أو بالصيغة الدولية)
            const p1 = `%${digitsOnly}%`;
            const p2 = digitsOnly.startsWith('0') ? `%${digitsOnly.substring(1)}%` : `%0${digitsOnly}%`;
            rows = await dbAll(`
                SELECT id, name, phone, intl_phone, notes 
                FROM clients 
                WHERE phone LIKE ? OR phone LIKE ? OR intl_phone LIKE ? OR name LIKE ?
                ORDER BY 
                    CASE 
                        WHEN phone = ? THEN 1 
                        WHEN phone LIKE ? THEN 2
                        WHEN phone LIKE ? THEN 3
                        ELSE 4 
                    END
                LIMIT 15
            `, [p1, p2, p1, `%${query}%`, digitsOnly, `${digitsOnly}%`, p2]);
        } else {
            // البحث بالاسم مع دعم مرونة الهمزات (أ, إ, آ, ا)
            const normQuery = query.replace(/[أإآ]/g, 'ا');
            rows = await dbAll(`
                SELECT id, name, phone, intl_phone, notes 
                FROM clients 
                WHERE name LIKE ? OR name LIKE ?
                ORDER BY 
                    CASE 
                        WHEN name = ? THEN 1
                        WHEN name LIKE ? THEN 2
                        ELSE 3
                    END
                LIMIT 15
            `, [`%${query}%`, `%${normQuery}%`, query, `${query}%`]);
        }

        // إثراء النتائج بآخر سيارة مسجلة للعميل في الكشوفات السابقة إن وجدت
        const enriched = await Promise.all(rows.map(async (client) => {
            let lastCar = null;
            if (client.phone) {
                const phoneAlt = client.phone.startsWith('0') ? client.phone.substring(1) : ('0' + client.phone);
                lastCar = await dbGet(`
                    SELECT car_type, car_color, car_model, plate_number, odometer, vin 
                    FROM inspections 
                    WHERE (customer_phone = ? OR customer_phone = ?)
                      AND ((car_type IS NOT NULL AND car_type != '') OR (plate_number IS NOT NULL AND plate_number != ''))
                    ORDER BY id DESC 
                    LIMIT 1
                `, [client.phone, phoneAlt]);
            }
            return {
                id: client.id,
                name: client.name,
                phone: client.phone,
                intl_phone: client.intl_phone,
                notes: client.notes,
                last_car: lastCar || null
            };
        }));

        res.json(enriched);
    } catch (error) {
        console.error('Error searching clients:', error);
        res.status(500).json({ error: error.message });
    }
});

// 2. استعراض العملاء مع البحث والترقيم (Pagination)
app.get('/api/clients', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(10, parseInt(req.query.limit) || 25));
        const offset = (page - 1) * limit;
        const search = String(req.query.search || '').trim();

        let countSql = `SELECT COUNT(*) as total FROM clients`;
        let dataSql = `SELECT * FROM clients`;
        let params = [];

        if (search) {
            const digits = search.replace(/\D/g, '');
            if (digits.length >= 2) {
                const p1 = `%${digits}%`;
                const p2 = digits.startsWith('0') ? `%${digits.substring(1)}%` : `%0${digits}%`;
                countSql += ` WHERE phone LIKE ? OR phone LIKE ? OR intl_phone LIKE ? OR name LIKE ?`;
                dataSql += ` WHERE phone LIKE ? OR phone LIKE ? OR intl_phone LIKE ? OR name LIKE ?`;
                params = [p1, p2, p1, `%${search}%`];
            } else {
                countSql += ` WHERE name LIKE ?`;
                dataSql += ` WHERE name LIKE ?`;
                params = [`%${search}%`];
            }
        }

        dataSql += ` ORDER BY id DESC LIMIT ? OFFSET ?`;

        const countRow = await dbGet(countSql, params);
        const total = countRow ? countRow.total : 0;
        const clients = await dbAll(dataSql, [...params, limit, offset]);

        res.json({
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit) || 1,
            clients
        });
    } catch (error) {
        console.error("Error fetching clients:", error);
        res.status(500).json({ message: "خطأ في جلب بيانات العملاء: " + error.message });
    }
});

// 3. إضافة أو تعديل عميل يدوياً
app.post('/api/clients', async (req, res) => {
    try {
        const { id, name, phone, intl_phone, notes } = req.body;
        // المرحلة 7: بيانات عميل B2B مع تحقق الرقم الضريبي
        const customerType = String(req.body.customer_type || 'b2c').toLowerCase() === 'b2b' ? 'b2b' : 'b2c';
        const clientVat = String(req.body.vat_number || '').trim();
        const clientAddress = String(req.body.national_address || '').trim();
        if (clientVat && !/^\d{15}$/.test(clientVat)) {
            return res.status(400).json({ message: 'الرقم الضريبي للعميل يجب أن يكون 15 رقمًا بالضبط' });
        }
        if (customerType === 'b2b' && (!clientVat || !clientAddress)) {
            return res.status(400).json({ message: 'عميل B2B يشترط الرقم الضريبي (15 رقمًا) والعنوان الوطني' });
        }
        if (!String(name || '').trim() && !String(phone || '').trim() && !String(intl_phone || '').trim()) {
            return res.status(400).json({ message: "يجب إدخال اسم العميل أو رقم الجوال." });
        }

        const { phone: cleanPhone, intl_phone: autoIntl } = normalizePhone(phone, intl_phone);
        // جوال قصير مرفوض؛ الاسم وحده بلا جوال يبقى مسموحًا كما كان
        const phoneDigits = String(cleanPhone || '').replace(/\D/g, '');
        const intlDigits = String(autoIntl || '').replace(/\D/g, '');
        if ((String(phone || '').trim() || String(intl_phone || '').trim())
            && !(phoneDigits.length >= 9 && phoneDigits.length <= 15)
            && !(intlDigits.length >= 11 && intlDigits.length <= 15)) {
            return res.status(400).json({ message: "رقم جوال العميل غير مكتمل؛ أدخل رقمًا صحيحًا أو اتركه فارغًا" });
        }

        if (id) {
            await dbRun(`
                UPDATE clients
                SET name = ?, phone = ?, intl_phone = ?, notes = ?,
                    customer_type = ?, vat_number = ?, national_address = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, [name ? name.trim() : 'عميل غير مسجل', cleanPhone || '', autoIntl || '', notes || '',
                customerType, clientVat || null, clientAddress || null, id]);
            res.json({ success: true, message: "تم تحديث بيانات العميل بنجاح." });
        } else {
            const result = await dbRun(`
                INSERT INTO clients (name, phone, intl_phone, notes, customer_type, vat_number, national_address)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [name ? name.trim() : 'عميل غير مسجل', cleanPhone || '', autoIntl || '', notes || '',
                customerType, clientVat || null, clientAddress || null]);
            res.status(201).json({ success: true, message: "تمت إضافة العميل بنجاح.", id: result.lastID });
        }
    } catch (error) {
        console.error("Error saving client:", error);
        res.status(500).json({ message: "خطأ في حفظ العميل: " + error.message });
    }
});

// 4. حذف عميل
app.delete('/api/clients/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await dbRun(`DELETE FROM clients WHERE id = ?`, [id]);
        res.json({ success: true, message: "تم حذف العميل بنجاح." });
    } catch (error) {
        console.error("Error deleting client:", error);
        res.status(500).json({ message: "خطأ في حذف العميل: " + error.message });
    }
});

// 5. استيراد الملف الافتراضي CLIENTS NO.xls
app.post('/api/clients/import-default', async (req, res) => {
    try {
        const defaultPath = path.join(__dirname, 'CLIENTS NO.xls');
        if (!fs.existsSync(defaultPath)) {
            return res.status(404).json({ message: "ملف CLIENTS NO.xls غير موجود في المجلد الرئيسي." });
        }

        const result = await importClients(defaultPath);
        res.json({
            success: true,
            message: `تم استيراد ${result.importedCount} عميل بنجاح من أصل ${result.totalRows} سجل.`,
            details: result
        });
    } catch (error) {
        console.error("Error importing default clients:", error);
        res.status(500).json({ message: "خطأ في استيراد ملف العملاء: " + error.message });
    }
});

// 6. استيراد ملف Excel خارجي (.xls أو .xlsx)
app.post('/api/clients/import', upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ message: "الرجاء اختيار ملف Excel صالح (.xls أو .xlsx)." });
    }

    const filePath = req.file.path;
    try {
        const result = await importClients(filePath);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.json({
            success: true,
            message: `تم استيراد ${result.importedCount} عميل بنجاح من أصل ${result.totalRows} سجل في الملف.`,
            details: result
        });
    } catch (error) {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        console.error("Error importing uploaded clients file:", error);
        res.status(500).json({ message: "فشل استيراد الملف: " + error.message });
    }
});

// 7. تصدير قاعدة بيانات العملاء إلى ملف Excel
app.get('/api/clients/export', async (req, res) => {
    try {
        const rows = await dbAll(`SELECT name, phone, intl_phone, notes, created_at FROM clients ORDER BY id ASC`);
        
        const wb = xlsx.utils.book_new();
        const exportData = rows.map(r => ({
            'اسم العميل': r.name,
            'رقم الجوال': r.phone,
            'الرقم بالصيغة الدوليه': r.intl_phone || '',
            'تاريخ التسجيل': r.created_at || '',
            'ملاحظات': r.notes || ''
        }));

        const ws = xlsx.utils.json_to_sheet(exportData);
        xlsx.utils.book_append_sheet(wb, ws, 'QR_Transfer_Mobile');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        
        const timestamp = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Disposition', `attachment; filename="CLIENTS_${timestamp}.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (error) {
        console.error("Error exporting clients:", error);
        res.status(500).json({ message: "خطأ في تصدير ملف العملاء: " + error.message });
    }
});

// ==========================
// 🧩 تشغيل السيرفر
// ==========================
// لا نستمع للطلبات قبل اكتمال تهيئة الجداول والترحيلات،
// وإلا فشل أول طلب (مثل معالج أول تشغيل) بأعمدة لم تُنشأ بعد.
dbReady.then(() => app.listen(PORT, () => {
    console.log('\n🎉 ====================================');
    console.log('🚀 تم تشغيل السيرفر بنجاح!');
    console.log(`📍 العنوان: http://localhost:${PORT}`);
    console.log('📋 الأقسام المتاحة: مكانيكا, كهرباء, كشف, ادارة');
    console.log('====================================\n');
}));

// ==========================
// 📊 استيراد وتحديث الرواتب والموظفين من Excel (ذكي)
// ==========================
app.post('/api/employees/import-salaries-detailed/preview', async (req, res) => {
    try {
        const employees = Array.isArray(req.body.employees) ? req.body.employees : [];
        const previews = [];
        for (const entry of employees) {
            const period = salaryPeriodFromEntry(entry);
            const emp = await findSalaryImportEmployee(entry.name);
            const excel = (entry.withdrawals || [])
                .filter(w => String(w.date || '').startsWith(period) && Number(w.amount) > 0)
                .map(w => ({ date: w.date, amount: Math.round(Number(w.amount)) }));
            if (!emp) { previews.push({ name: entry.name, period, matched: false, added: excel, removed: [], manual_total: 0, total_after: excel.reduce((a,w)=>a+w.amount,0), remaining_after: null }); continue; }
            const existing = await dbAll(`SELECT date, amount, reason, status FROM withdrawals
                WHERE employee_id = ? AND substr(date, 1, 7) = ? ORDER BY date, id`, [emp.id, period]);
            const imported = existing.filter(w => String(w.reason || '').startsWith('استيراد مسير رواتب'))
                .map(w => ({ date: String(w.date).slice(0,10), amount: Math.round(Number(w.amount)||0) }));
            const manualTotal = existing.filter(w => w.status === 'approved' && !String(w.reason || '').startsWith('استيراد مسير رواتب'))
                .reduce((a,w)=>a+(Number(w.amount)||0),0);
            const key = w => w.date + '|' + w.amount;
            const importedCounts = {}; imported.forEach(w=>importedCounts[key(w)]=(importedCounts[key(w)]||0)+1);
            const added = [];
            for (const w of excel) { if (importedCounts[key(w)] > 0) importedCounts[key(w)]--; else added.push(w); }
            const excelCounts = {}; excel.forEach(w=>excelCounts[key(w)]=(excelCounts[key(w)]||0)+1);
            const removed = [];
            for (const w of imported) { if (excelCounts[key(w)] > 0) excelCounts[key(w)]--; else removed.push(w); }
            const excelTotal = excel.reduce((a,w)=>a+w.amount,0);
            const totalAfter = excelTotal + manualTotal;
            const base = Number(entry.base_salary) || Number(emp.base_salary) || 0;
            const remainingAfter = Math.max(0, base - totalAfter - (Number(entry.absence_deduction)||0)
                - (Number(entry.institution_deposit)||0) + (Number(entry.target_incentive)||0));
            previews.push({ name: entry.name, employee_id: emp.id, period, matched: true,
                added, removed, manual_total: manualTotal, excel_total: excelTotal,
                total_after: totalAfter, remaining_after: remainingAfter });
        }
        res.json({ success: true, previews });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/employees/import-salaries-detailed', async (req, res) => {
    try {
        const employees = Array.isArray(req.body.employees) ? req.body.employees : [];
        let matched = 0, withdrawals = 0, absences = 0, unmatched = [];
        const notifyIds = [];
        // الحفظ كله معاملة واحدة: فشل أي موظف يرجع بالكل ولا يترك
        // نصف المسير محفوظًا ونصفه قديمًا بصمت.
        await withTransaction(async () => {
        for (const entry of employees) {
            const emp = await findSalaryImportEmployee(entry.name);
            if (!emp) { unmatched.push(entry.name); continue; }
            matched++;
            notifyIds.push(emp.id);
            const period = salaryPeriodFromEntry(entry);
            await dbRun(`UPDATE employees SET base_salary = COALESCE(?, base_salary), deposit_amount = ?, target_amount = ?, absence_deduction_amount = ?, salary_period = ? WHERE id = ?`,
                [entry.base_salary || null, entry.institution_deposit || 0, entry.target_incentive || 0, entry.absence_deduction || 0, period, emp.id]);
            // إعادة استيراد نفس الشهر تستبدل بنود الاستيراد لذلك الشهر فقط:
            // تُحذف سحوبات/غيابات الاستيراد القديمة داخل الفترة ثم تُدخل
            // بنود الملف الحالية، وتبقى السحوبات اليدوية المعتمدة كما هي.
            // هذا يزيل أيضًا بنودًا قديمة رُحّلت تواريخها يومًا داخل الشهر.
            await dbRun(`DELETE FROM withdrawals WHERE employee_id = ? AND substr(date, 1, 7) = ?
                AND reason LIKE 'استيراد مسير رواتب%'`, [emp.id, period]);
            await dbRun(`DELETE FROM absences WHERE employee_id = ? AND substr(date, 1, 7) = ?
                AND reason LIKE 'غياب مستورد من مسير الرواتب%'`, [emp.id, period]).catch(() => {});
            for (const w of entry.withdrawals || []) {
                if (!String(w.date || '').startsWith(period) || !(Number(w.amount) > 0)) continue;
                await dbRun(`INSERT INTO withdrawals (employee_id, amount, reason, status, date, payment_method)
                    VALUES (?, ?, ?, 'approved', ?, 'cash')`,
                    [emp.id, Math.round(w.amount), 'استيراد مسير رواتب ' + period, w.date]);
                withdrawals++;
            }
            for (const a of entry.absences || []) {
                if (!String(a.date || '').startsWith(period)) continue;
                await dbRun(`INSERT INTO absences (employee_id, date, reason) VALUES (?, ?, ?)`,
                    [emp.id, a.date, 'غياب مستورد من مسير الرواتب ' + period + ' (خلية حمراء)' + (a.amount ? ' خصم ' + a.amount : '')]);
                absences++;
            }
            await syncSalaryTotals(emp.id, period);
            const notes = [];
            if (entry.absence_deduction) notes.push('خصم غيابات ' + entry.absence_deduction);
            if (entry.institution_deposit) notes.push('إيداع مؤسسة ' + entry.institution_deposit);
            if (entry.target_incentive) notes.push('حافز تارجت ' + entry.target_incentive);
            // Re-import must replace, not duplicate: remove the previous
            // imported incentive action for this period (approved only;
            // posted/paid actions stay). Old imports had no marker, so
            // their note prefixes are matched too.
            await dbRun(`DELETE FROM employee_actions WHERE employee_id = ? AND period = ? AND action_type = 'incentive' AND status = 'approved'
                AND (note LIKE 'استيراد مسير رواتب%' OR note LIKE 'خصم غيابات %' OR note LIKE 'إيداع مؤسسة %' OR note LIKE 'حافز تارجت %')`,
                [emp.id, period]).catch(() => {});
            if (notes.length) {
                await dbRun(`INSERT INTO employee_actions (employee_id, action_type, amount, period, note, status, created_by)
                    VALUES (?, 'incentive', ?, ?, ?, 'approved', ?)`,
                    [emp.id, (entry.target_incentive || 0) - (entry.institution_deposit || 0) - (entry.absence_deduction || 0),
                     period, 'استيراد مسير رواتب: ' + notes.join(' | '), cashActor(req)]).catch(() => {});
            }
        }
        });
        for (const id of notifyIds)
            await notifyEmployee(id, 'تم تحديث راتبك وسحبياتك', 'تم استيراد مسير الرواتب وتحديث سحبياتك وغياباتك وحافزك. افتح صفحة المالية لمراجعة التفاصيل.');
        res.json({ success: true, matched, withdrawals, absences, unmatched,
            message: 'استوردت سحبيات وغيابات ' + matched + ' موظف' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/employees/import-salaries', upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ message: "الرجاء اختيار ملف Excel." });
    const filePath = req.file.path;
    try {
        const result = await handleSmartEmployeeImport(filePath);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.json(result);
    } catch (error) {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        res.status(500).json({ success: false, message: "خطأ: " + error.message });
    }
});

// ==========================================
// 🏷️ إدارة أكواد الخصم والتسويق (PROMO CODES & MARKETING)
// ==========================================

// دالة مساعدة لتحديد الأقسام والبنود المستثناة من الخصم (مخرطة وأخرى / قطع غيار)
function isDiscountExemptCategory(category) {
    if (!category) return false;
    const cat = String(category).trim().toLowerCase();
    return cat.includes('مخرطة') || cat.includes('أخرى') || cat.includes('قطع غيار') || cat.includes('قطع');
}

// 1. جلب كافة أكواد الخصم
app.get('/api/promo-codes', async (req, res) => {
    try {
        const codes = await dbAll(`
            SELECT * FROM promo_codes 
            ORDER BY id DESC
        `);
        res.json(codes);
    } catch (error) {
        console.error("Fetch Promo Codes Error:", error);
        res.status(500).json({ message: "خطأ في جلب أكواد الخصم: " + error.message });
    }
});

// 2. إضافة كود خصم جديد
app.post('/api/promo-codes', async (req, res) => {
    const {
        code, discount_type, discount_value, min_order_amount,
        max_discount_amount, usage_limit, is_active, start_date,
        end_date, description
    } = req.body;

    if (!code || !code.trim()) {
        return res.status(400).json({ message: "رمز كود الخصم مطلوب" });
    }

    const cleanCode = code.trim().toUpperCase();
    const type = discount_type === 'fixed' ? 'fixed' : 'percentage';
    const value = parseFloat(discount_value) || 0;

    if (value <= 0) {
        return res.status(400).json({ message: "قيمة الخصم يجب أن تكون أكبر من الصفر" });
    }

    if (type === 'percentage' && (value <= 0 || value > 100)) {
        return res.status(400).json({ message: "نسبة الخصم يجب أن تكون بين 1% و 100%" });
    }

    try {
        // التحقق من عدم تكرار الكود
        const existing = await dbGet('SELECT id FROM promo_codes WHERE UPPER(code) = ?', [cleanCode]);
        if (existing) {
            return res.status(400).json({ message: `كود الخصم (${cleanCode}) مسجل مسبقاً` });
        }

        const result = await dbRun(`
            INSERT INTO promo_codes (
                code, discount_type, discount_value, min_order_amount,
                max_discount_amount, usage_limit, times_used, is_active,
                start_date, end_date, description
            )
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
        `, [
            cleanCode,
            type,
            value,
            parseFloat(min_order_amount) || 0,
            max_discount_amount ? parseFloat(max_discount_amount) : null,
            usage_limit ? parseInt(usage_limit) : null,
            is_active !== undefined ? (is_active ? 1 : 0) : 1,
            start_date || null,
            end_date || null,
            description || ''
        ]);

        res.status(201).json({ 
            message: "تم إنشاء كود الخصم بنجاح 🎉", 
            id: result.lastID,
            code: cleanCode 
        });
    } catch (error) {
        console.error("Create Promo Code Error:", error);
        res.status(500).json({ message: "خطأ في إنشاء كود الخصم: " + error.message });
    }
});

// 3. تعديل كود خصم
app.put('/api/promo-codes/:id', async (req, res) => {
    const { id } = req.params;
    const {
        code, discount_type, discount_value, min_order_amount,
        max_discount_amount, usage_limit, is_active, start_date,
        end_date, description
    } = req.body;

    if (!code || !code.trim()) {
        return res.status(400).json({ message: "رمز كود الخصم مطلوب" });
    }

    const cleanCode = code.trim().toUpperCase();
    const type = discount_type === 'fixed' ? 'fixed' : 'percentage';
    const value = parseFloat(discount_value) || 0;

    if (value <= 0) {
        return res.status(400).json({ message: "قيمة الخصم يجب أن تكون أكبر من الصفر" });
    }

    if (type === 'percentage' && (value <= 0 || value > 100)) {
        return res.status(400).json({ message: "نسبة الخصم يجب أن تكون بين 1% و 100%" });
    }

    try {
        // التحقق من عدم التكرار مع كود آخر
        const existing = await dbGet('SELECT id FROM promo_codes WHERE UPPER(code) = ? AND id != ?', [cleanCode, id]);
        if (existing) {
            return res.status(400).json({ message: `كود الخصم (${cleanCode}) مستخدم لكود آخر` });
        }

        await dbRun(`
            UPDATE promo_codes
            SET code = ?,
                discount_type = ?,
                discount_value = ?,
                min_order_amount = ?,
                max_discount_amount = ?,
                usage_limit = ?,
                is_active = ?,
                start_date = ?,
                end_date = ?,
                description = ?
            WHERE id = ?
        `, [
            cleanCode,
            type,
            value,
            parseFloat(min_order_amount) || 0,
            max_discount_amount ? parseFloat(max_discount_amount) : null,
            usage_limit ? parseInt(usage_limit) : null,
            is_active ? 1 : 0,
            start_date || null,
            end_date || null,
            description || '',
            id
        ]);

        res.json({ message: "تم تحديث كود الخصم بنجاح ✅" });
    } catch (error) {
        console.error("Update Promo Code Error:", error);
        res.status(500).json({ message: "خطأ في تعديل كود الخصم: " + error.message });
    }
});

// 4. تفعيل / تعطيل كود الخصم
app.patch('/api/promo-codes/:id/toggle', async (req, res) => {
    const { id } = req.params;
    try {
        const promo = await dbGet('SELECT is_active FROM promo_codes WHERE id = ?', [id]);
        if (!promo) return res.status(404).json({ message: "كود الخصم غير موجود" });

        const newState = promo.is_active ? 0 : 1;
        await dbRun('UPDATE promo_codes SET is_active = ? WHERE id = ?', [newState, id]);

        res.json({ message: newState ? "تم تفعيل كود الخصم 🟢" : "تم تعطيل كود الخصم 🔴", is_active: newState });
    } catch (error) {
        console.error("Toggle Promo Code Error:", error);
        res.status(500).json({ message: "خطأ في تغيير حالة الكود: " + error.message });
    }
});

// 5. حذف كود خصم
app.delete('/api/promo-codes/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await dbRun('DELETE FROM promo_codes WHERE id = ?', [id]);
        res.json({ message: "تم حذف كود الخصم بنجاح 🗑️" });
    } catch (error) {
        console.error("Delete Promo Code Error:", error);
        res.status(500).json({ message: "خطأ في حذف كود الخصم: " + error.message });
    }
});

// 6. فحص وتطبيق كود الخصم (مع استثناء أقسام المخرطة وأخرى/قطع غيار)
app.post('/api/promo-codes/validate', async (req, res) => {
    try {
        const { code, items } = req.body;
        if (!code || typeof code !== 'string') {
            return res.status(400).json({ valid: false, message: 'الرجاء إدخال كود الخصم' });
        }

        const cleanCode = code.trim().toUpperCase();
        const promo = await dbGet('SELECT * FROM promo_codes WHERE UPPER(code) = ?', [cleanCode]);

        if (!promo) {
            return res.status(404).json({ valid: false, message: `كود الخصم (${cleanCode}) غير صحيح أو غير موجود` });
        }

        if (!promo.is_active) {
            return res.status(400).json({ valid: false, message: 'كود الخصم غير مفعّل حالياً' });
        }

        const now = new Date();
        const todayStr = now.toISOString().split('T')[0];

        if (promo.start_date && promo.start_date > todayStr) {
            return res.status(400).json({ valid: false, message: `كود الخصم لم يبدأ تفعيله بعد (يبدأ في ${promo.start_date})` });
        }

        if (promo.end_date && promo.end_date < todayStr) {
            return res.status(400).json({ valid: false, message: `عذراً، كود الخصم انتهت صلاحيته في (${promo.end_date})` });
        }

        if (promo.usage_limit !== null && promo.usage_limit !== undefined && promo.usage_limit > 0) {
            if (promo.times_used >= promo.usage_limit) {
                return res.status(400).json({ valid: false, message: 'تم استنفاد الحد الأقصى لمرات استخدام هذا الكود' });
            }
        }

        // احتساب المبالغ الخاضعة للخصم والمستثناة (مخرطة وأخرى / قطع غيار)
        let rawSubtotal = 0;
        let eligibleSubtotal = 0;
        let exemptSubtotal = 0;
        let exemptItemsCount = 0;
        const itemsList = Array.isArray(items) ? items : [];

        itemsList.forEach(item => {
            const price = parseFloat(item.price) || 0;
            const qty = parseFloat(item.quantity) || 1;
            const rowTotal = parseFloat(item.total) || (price * qty);
            rawSubtotal += rowTotal;

            if (isDiscountExemptCategory(item.category)) {
                exemptSubtotal += rowTotal;
                exemptItemsCount++;
            } else {
                eligibleSubtotal += rowTotal;
            }
        });

        if (promo.min_order_amount && rawSubtotal < promo.min_order_amount) {
            return res.status(400).json({ 
                valid: false, 
                message: `الحد الأدنى لقيمة الفاتورة لتطبيق هذا الكود هو ${promo.min_order_amount} ﷼ (الإجمالي الحالي: ${rawSubtotal.toFixed(2)} ﷼)` 
            });
        }

        if (eligibleSubtotal <= 0) {
            return res.status(400).json({
                valid: false,
                message: 'لا توجد خدمات خاضعة للخصم (الخصم لا يشمل بنود المخرطة وقطع الغيار)'
            });
        }

        let discountAmount = 0;
        if (promo.discount_type === 'percentage') {
            discountAmount = +(eligibleSubtotal * (promo.discount_value / 100)).toFixed(2);
            if (promo.max_discount_amount && discountAmount > promo.max_discount_amount) {
                discountAmount = promo.max_discount_amount;
            }
        } else {
            // Fixed amount discount
            discountAmount = Math.min(eligibleSubtotal, promo.discount_value);
        }

        discountAmount = +discountAmount.toFixed(2);
        const subtotalAfterDiscount = +(Math.max(0, rawSubtotal - discountAmount)).toFixed(2);
        const vatAmount = +(subtotalAfterDiscount * 0.15).toFixed(2);
        const finalAmount = +(subtotalAfterDiscount + vatAmount).toFixed(2);

        res.json({
            valid: true,
            code: promo.code,
            description: promo.description || '',
            discount_type: promo.discount_type,
            discount_value: promo.discount_value,
            raw_subtotal: rawSubtotal,
            eligible_subtotal: eligibleSubtotal,
            exempt_subtotal: exemptSubtotal,
            exempt_items_count: exemptItemsCount,
            discount_amount: discountAmount,
            subtotal_after_discount: subtotalAfterDiscount,
            vat_amount: vatAmount,
            final_amount: finalAmount,
            message: `تم تطبيق كود (${promo.code}) بنجاح! خصم: ${promo.discount_type === 'percentage' ? promo.discount_value + '%' : promo.discount_value + ' ﷼'} ${exemptSubtotal > 0 ? `(تم استثناء ${exemptSubtotal.toFixed(2)} ﷼ مخرطة/قطع)` : ''}`
        });

    } catch (error) {
        console.error('Validate Promo Code Error:', error);
        res.status(500).json({ valid: false, message: 'خطأ في فحص كود الخصم: ' + error.message });
    }
});

// ==========================================
// إجراءات الموظف ومسيرة الرواتب (المرحلة 5)
// إجراء واحد بجدول واحد على نمط حاتم مبسطًا: سحبية/حسمية/غياب/
// خارج دوام/حوافز، بأقساط واعتماد مدير. لا أثر مالي قبل الاعتماد:
// السحبية المعتمدة حركة صندوق وذمة تستقطع أقساطًا، والحسمية
// والغياب خصم راتب، والإضافي والحوافز إضافة راتب. مسيرة شهرية
// واحدة: أساسي + إضافي + حوافز + عمولة - غياب - حسميات - أقساط.
// العمولة نسبة يضبطها المدير لكل فني وافتراضيها صفر، على صافي
// دخل الفني التشغيلي في الشهر (بنود أجور مقفلة ناقص مرتجعاتها).
// افتراضات موثقة: الغياب = الأساسي/30 × أيام، والإضافي بساعات
// = الأساسي/240 × 1.5 ساعة ما لم يُدخل مبلغ صريح؛ اعتماد
// الإجراءات وقفل المسيرة للمدير، والإنشاء والصرف للاستقبال/المحاسب.
// ==========================================
const ACTION_TYPES = ['advance', 'deduction', 'absence', 'overtime', 'incentive'];
const payrollRound = n => Math.round((Number(n) || 0) * 100) / 100;
const validPeriod = p => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p || ''));
function periodIndex(p) {
    const [y, m] = String(p).split('-').map(Number);
    return y * 12 + (m - 1);
}
function installmentDue(action, period) {
    const count = Math.max(1, parseInt(action.installments) || 1);
    const first = action.first_period || action.period;
    const idx = periodIndex(period) - periodIndex(first);
    if (idx < 0 || idx >= count) return 0;
    const each = payrollRound(action.amount / count);
    return idx === count - 1 ? payrollRound(action.amount - each * (count - 1)) : each;
}
async function technicianNetIncome(employeeId, period) {
    const gross = await dbGet(
        `SELECT COALESCE(SUM(ii.technician_net_income), 0) AS total
         FROM inspection_items ii JOIN inspections i ON i.id = ii.inspection_id
         WHERE ii.technician_id = ? AND ii.item_type = 'labor'
           AND i.locked_at IS NOT NULL AND SUBSTR(i.locked_at, 1, 7) = ?`,
        [employeeId, period]);
    const reversed = await dbGet(
        `SELECT COALESCE(SUM(cni.technician_income_reversal), 0) AS total
         FROM credit_note_items cni JOIN credit_notes cn ON cn.id = cni.credit_note_id
         WHERE cni.technician_id = ? AND SUBSTR(cn.created_at, 1, 7) = ?`,
        [employeeId, period]);
    return payrollRound((gross.total || 0) - (reversed.total || 0));
}

app.post('/api/employee-actions', async (req, res) => {
    try {
        const { employee_id, type, amount, quantity, period, installments, first_period, note } = req.body || {};
        if (!ACTION_TYPES.includes(type)) {
            return res.status(400).json({ success: false, message: 'نوع الإجراء غير صالح' });
        }
        if (!employee_id || !validPeriod(period)) {
            return res.status(400).json({ success: false, message: 'الموظف وشهر الاستحقاق (YYYY-MM) مطلوبان' });
        }
        const emp = await dbGet('SELECT * FROM employees WHERE id = ?', [employee_id]);
        if (!emp) return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
        let finalAmount = payrollRound(amount);
        const qty = quantity !== undefined && quantity !== null ? parseFloat(quantity) : null;
        if (!(finalAmount > 0) && qty > 0 && type === 'absence') {
            finalAmount = payrollRound((parseFloat(emp.base_salary) || 0) / 30 * qty);
        }
        if (!(finalAmount > 0) && qty > 0 && type === 'overtime') {
            finalAmount = payrollRound((parseFloat(emp.base_salary) || 0) / 240 * 1.5 * qty);
        }
        if (!(finalAmount > 0)) {
            return res.status(400).json({ success: false, message: 'المبلغ أو الكمية مطلوب' });
        }
        const count = type === 'advance' ? Math.max(1, parseInt(installments) || 1) : 1;
        const first = type === 'advance' ? (validPeriod(first_period) ? first_period : period) : period;
        const result = await dbRun(
            `INSERT INTO employee_actions
             (employee_id, action_type, amount, quantity, period, installments, first_period, note, status, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
            [employee_id, type, finalAmount, qty, period, count, first, note || null,
             (req.authUser && req.authUser.username) || null]);
        const action = await dbGet('SELECT * FROM employee_actions WHERE id = ?',
            [result.insertId || result.lastID]);
        res.status(201).json({ success: true, action });
    } catch (e) {
        console.error('Create Employee Action Error:', e);
        res.status(500).json({ success: false, message: e.message });
    }
});

app.get('/api/salaries-summary', async (req, res) => {
    try {
        const employees = await dbAll(`SELECT id, name, base_salary, target_amount, deposit_amount, absence_deduction_amount, target, salary_period FROM employees WHERE is_active = 1 ORDER BY name`);
        const out = [];
        for (const e of employees) {
            e.salary_period = await currentSalaryPeriod(e.id, e.salary_period);
            const withdrawals = await dbAll(`SELECT amount, reason, date FROM withdrawals WHERE employee_id = ? AND status = 'approved' AND substr(date, 1, 7) = ? ORDER BY date`, [e.id, e.salary_period]).catch(() => []);
            const absences = await dbAll(`SELECT date, reason FROM absences WHERE employee_id = ? AND substr(date, 1, 7) = ? ORDER BY date`, [e.id, e.salary_period]).catch(() => []);
            const totalW = withdrawals.reduce((a, w) => a + Number(w.amount || 0), 0);
            out.push({ ...e, withdrawals, absences, total_withdrawals: totalW,
                absence_deduction_amount: Number(e.absence_deduction_amount || 0),
                net_remaining: Number(e.base_salary || 0) - totalW - Number(e.absence_deduction_amount || 0)
                    - Number(e.deposit_amount || 0) + Number(e.target_amount || 0) });
        }
        res.json({ success: true, employees: out });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/my-finance', async (req, res) => {
    try {
        const empId = req.query.employee_id || req.auth?.employee_id;
        if (!empId) return res.status(400).json({ success: false, message: 'employee_id مطلوب' });
        const employee = await dbGet('SELECT id, name, base_salary, target, target_amount, deposit_amount, absence_deduction_amount, salary_period FROM employees WHERE id = ?', [empId]);
        const salaryPeriod = await currentSalaryPeriod(empId, employee?.salary_period);
        if (employee) employee.salary_period = salaryPeriod;
        const withdrawals = await dbAll(`SELECT id, amount, reason, status, date, created_at FROM withdrawals WHERE employee_id = ? AND substr(date, 1, 7) = ? ORDER BY date DESC, id DESC`, [empId, salaryPeriod]).catch(() => []);
        const actions = await dbAll(`SELECT * FROM employee_actions WHERE employee_id = ? ORDER BY id DESC LIMIT 100`, [empId]).catch(() => []);
        const absences = await dbAll(`SELECT id, date, reason AS note, 0 AS amount FROM absences WHERE employee_id = ? AND substr(date, 1, 7) = ? ORDER BY date DESC`, [empId, salaryPeriod]).catch(() => actions.filter(a => a.action_type === 'absence'));
        const incentive = actions.find(a => a.action_type === 'incentive');
        const totalWithdrawals = withdrawals.filter(w => w.status === 'approved').reduce((a, w) => a + Number(w.amount || 0), 0);
        const base = Number(employee?.base_salary || 0);
        res.json({ success: true, employee, withdrawals, absences, actions,
            summary: { period: salaryPeriod, base_salary: base, total_withdrawals: totalWithdrawals,
                target_incentive: Number(employee?.target_amount || incentive?.amount || 0),
                target_goal: Number(employee?.target || 0),
                institution_deposit: Number(employee?.deposit_amount || 0),
                absence_deduction: Number(employee?.absence_deduction_amount || 0),
                net_remaining: base - totalWithdrawals - Number(employee?.absence_deduction_amount || 0)
                      - Number(employee?.deposit_amount || 0) + Number(employee?.target_amount || 0) } });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/employee-actions', async (req, res) => {
    try {
        const clauses = [], params = [];
        if (req.query.employee_id) { clauses.push('a.employee_id = ?'); params.push(req.query.employee_id); }
        if (req.query.period) { clauses.push('a.period = ?'); params.push(req.query.period); }
        if (req.query.status) { clauses.push('a.status = ?'); params.push(req.query.status); }
        const actions = await dbAll(
            `SELECT a.*, e.name AS employee_name FROM employee_actions a
             JOIN employees e ON e.id = a.employee_id
             ${clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''}
             ORDER BY a.id DESC`, params);
        res.json({ success: true, actions });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

app.post('/api/employee-actions/:id/approve', async (req, res) => {
    try {
        const action = await dbGet('SELECT * FROM employee_actions WHERE id = ?', [req.params.id]);
        if (!action) return res.status(404).json({ success: false, message: 'الإجراء غير موجود' });
        if (action.status !== 'draft') {
            return res.status(409).json({ success: false, message: 'الإجراء ليس مسودة' });
        }
        const actor = (req.authUser && req.authUser.username) || 'admin';
        let cashEntryId = null, paidAccount = null;
        await dbRun('BEGIN TRANSACTION');
        try {
            if (action.action_type === 'advance') {
                paidAccount = ['cash', 'bank'].includes(req.body && req.body.account)
                    ? req.body.account : 'cash';
                await ensureCashBoxInitialized();
                cashEntryId = await insertCashEntry({
                    entry_type: 'advance', payment_method: paidAccount,
                    signed_amount: -payrollRound(action.amount), account: paidAccount,
                    category: 'سحبية موظف',
                    description: `سحبية موظف #${action.employee_id} على ${action.installments} قسط`,
                    created_by: actor, reference_type: 'employee_action',
                    reference_id: String(action.id),
                });
            }
            await dbRun(
                `UPDATE employee_actions SET status = 'approved', approved_by = ?,
                 approved_at = CURRENT_TIMESTAMP, cash_entry_id = ?, paid_account = ?
                 WHERE id = ?`,
                [actor, cashEntryId, paidAccount, action.id]);
            await cashAudit('employee_action_approve', cashEntryId, paidAccount,
                action.amount, action.note, `action=${action.id} type=${action.action_type}`, actor);
            await dbRun('COMMIT');
        } catch (txErr) {
            await dbRun('ROLLBACK').catch(() => {});
            throw txErr;
        }
        const updated = await dbGet('SELECT * FROM employee_actions WHERE id = ?', [action.id]);
        const typeAr = { advance: 'سحبية', deduction: 'خصم', absence: 'غياب', overtime: 'إضافي', incentive: 'حافز' }[action.action_type] || action.action_type;
        await notifyEmployee(action.employee_id, 'تم اعتماد ' + typeAr, 'تم اعتماد ' + typeAr + ' بمبلغ ' + action.amount + ' ريال.');
        res.json({ success: true, action: updated });
    } catch (e) {
        console.error('Approve Employee Action Error:', e);
        res.status(500).json({ success: false, message: e.message });
    }
});

app.post('/api/employee-actions/:id/reject', async (req, res) => {
    try {
        const action = await dbGet('SELECT * FROM employee_actions WHERE id = ?', [req.params.id]);
        if (!action) return res.status(404).json({ success: false, message: 'الإجراء غير موجود' });
        if (action.status !== 'draft') {
            return res.status(409).json({ success: false, message: 'الإجراء ليس مسودة' });
        }
        await dbRun(`UPDATE employee_actions SET status = 'rejected', approved_by = ? WHERE id = ?`,
            [(req.authUser && req.authUser.username) || 'admin', action.id]);
        const updated = await dbGet('SELECT * FROM employee_actions WHERE id = ?', [action.id]);
        res.json({ success: true, action: updated });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

async function computePayrollItems(run) {
    const employees = await dbAll(
        'SELECT * FROM employees WHERE is_active = 1 OR is_active IS NULL ORDER BY id');
    const items = [];
    for (const emp of employees) {
        const actions = await dbAll(
            `SELECT * FROM employee_actions WHERE employee_id = ?
             AND status IN ('approved', 'posted')`, [emp.id]);
        let overtime = 0, incentive = 0, absence = 0, deductions = 0, advanceDue = 0;
        for (const a of actions) {
            if (a.action_type === 'advance') {
                advanceDue = payrollRound(advanceDue + installmentDue(a, run.period));
            } else if (a.period === run.period && !(a.posted_run_id && a.posted_run_id !== run.id)) {
                if (a.action_type === 'overtime') overtime = payrollRound(overtime + a.amount);
                if (a.action_type === 'incentive') incentive = payrollRound(incentive + a.amount);
                if (a.action_type === 'absence') absence = payrollRound(absence + a.amount);
                if (a.action_type === 'deduction') deductions = payrollRound(deductions + a.amount);
            }
        }
        const techIncome = await technicianNetIncome(emp.id, run.period);
        const rate = parseFloat(emp.commission_rate) || 0;
        const commission = payrollRound(techIncome * rate / 100);
        const base = payrollRound(emp.base_salary);
        const net = payrollRound(base + overtime + incentive + commission
            - absence - deductions - advanceDue);
        items.push({
            run_id: run.id, employee_id: emp.id, employee_name: emp.name,
            base_salary: base, overtime, incentive,
            technician_net_income: techIncome, commission_rate: rate, commission,
            absence_deduction: absence, deductions,
            advance_installments: advanceDue, net_salary: net,
        });
    }
    return items;
}

app.post('/api/payroll-runs', async (req, res) => {
    try {
        const period = req.body && req.body.period;
        if (!validPeriod(period)) {
            return res.status(400).json({ success: false, message: 'شهر المسيرة (YYYY-MM) مطلوب' });
        }
        let run = await dbGet('SELECT * FROM payroll_runs WHERE period = ?', [period]);
        if (run && run.status === 'locked') {
            return res.status(409).json({ success: false, message: 'المسيرة مقفلة' });
        }
        if (run) {
            const paid = await dbGet(
                'SELECT COUNT(*) AS c FROM payroll_items WHERE run_id = ? AND paid_at IS NOT NULL',
                [run.id]);
            if (paid.c > 0) {
                return res.status(409).json({ success: false, message: 'بدأ صرف المسيرة، لا إعادة حساب' });
            }
        } else {
            const result = await dbRun(
                `INSERT INTO payroll_runs (period, status, created_by) VALUES (?, 'draft', ?)`,
                [period, (req.authUser && req.authUser.username) || null]);
            run = await dbGet('SELECT * FROM payroll_runs WHERE id = ?',
                [result.insertId || result.lastID]);
        }
        const items = await computePayrollItems(run);
        await dbRun('BEGIN TRANSACTION');
        try {
            await dbRun('DELETE FROM payroll_items WHERE run_id = ?', [run.id]);
            for (const it of items) {
                await dbRun(
                    `INSERT INTO payroll_items
                     (run_id, employee_id, base_salary, overtime, incentive,
                      technician_net_income, commission_rate, commission,
                      absence_deduction, deductions, advance_installments, net_salary)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [it.run_id, it.employee_id, it.base_salary, it.overtime, it.incentive,
                     it.technician_net_income, it.commission_rate, it.commission,
                     it.absence_deduction, it.deductions, it.advance_installments, it.net_salary]);
            }
            await dbRun('COMMIT');
        } catch (txErr) {
            await dbRun('ROLLBACK').catch(() => {});
            throw txErr;
        }
        const saved = await dbAll(
            `SELECT pi.*, e.name AS employee_name FROM payroll_items pi
             JOIN employees e ON e.id = pi.employee_id WHERE pi.run_id = ? ORDER BY pi.employee_id`,
            [run.id]);
        res.status(201).json({ success: true, run, items: saved });
    } catch (e) {
        console.error('Payroll Run Error:', e);
        res.status(500).json({ success: false, message: e.message });
    }
});

app.get('/api/payroll-runs/:period', async (req, res) => {
    try {
        const run = await dbGet('SELECT * FROM payroll_runs WHERE period = ?', [req.params.period]);
        if (!run) return res.status(404).json({ success: false, message: 'المسيرة غير موجودة' });
        const items = await dbAll(
            `SELECT pi.*, e.name AS employee_name FROM payroll_items pi
             JOIN employees e ON e.id = pi.employee_id WHERE pi.run_id = ? ORDER BY pi.employee_id`,
            [run.id]);
        res.json({ success: true, run, items });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

app.get('/api/payroll-runs/:period/items/:employeeId', async (req, res) => {
    try {
        const run = await dbGet('SELECT * FROM payroll_runs WHERE period = ?', [req.params.period]);
        if (!run) return res.status(404).json({ success: false, message: 'المسيرة غير موجودة' });
        const item = await dbGet(
            `SELECT pi.*, e.name AS employee_name FROM payroll_items pi
             JOIN employees e ON e.id = pi.employee_id
             WHERE pi.run_id = ? AND pi.employee_id = ?`,
            [run.id, req.params.employeeId]);
        if (!item) return res.status(404).json({ success: false, message: 'كشف الراتب غير موجود' });
        res.json({ success: true, run, item });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

app.post('/api/payroll-runs/:period/pay', async (req, res) => {
    try {
        const run = await dbGet('SELECT * FROM payroll_runs WHERE period = ?', [req.params.period]);
        if (!run) return res.status(404).json({ success: false, message: 'المسيرة غير موجودة' });
        if (run.status === 'locked') {
            return res.status(409).json({ success: false, message: 'المسيرة مقفلة' });
        }
        const employeeId = req.body && req.body.employee_id;
        const item = await dbGet(
            'SELECT * FROM payroll_items WHERE run_id = ? AND employee_id = ?',
            [run.id, employeeId]);
        if (!item) return res.status(404).json({ success: false, message: 'كشف الراتب غير موجود' });
        if (item.paid_at) {
            return res.status(409).json({ success: false, message: 'راتب هذا الشهر مصروف لهذا الموظف' });
        }
        const account = ['cash', 'bank'].includes(req.body && req.body.account)
            ? req.body.account : 'cash';
        const actor = (req.authUser && req.authUser.username) || 'admin';
        let cashEntryId = null;
        await dbRun('BEGIN TRANSACTION');
        try {
            await ensureCashBoxInitialized();
            cashEntryId = await insertCashEntry({
                entry_type: 'salary', payment_method: account,
                signed_amount: -payrollRound(item.net_salary), account,
                category: 'رواتب',
                description: `راتب ${run.period} موظف #${employeeId}`,
                created_by: actor, reference_type: 'payroll_run',
                reference_id: String(run.id),
            });
            await dbRun(
                `UPDATE payroll_items SET paid_at = CURRENT_TIMESTAMP,
                 paid_account = ?, cash_entry_id = ? WHERE id = ?`,
                [account, cashEntryId, item.id]);
            await dbRun(
                `UPDATE employee_actions SET status = 'posted', posted_run_id = ?
                 WHERE employee_id = ? AND period = ? AND status = 'approved'
                   AND action_type != 'advance'`,
                [run.id, employeeId, run.period]);
            await cashAudit('payroll_pay', cashEntryId, account, item.net_salary,
                null, `run=${run.id} period=${run.period} employee=${employeeId}`, actor);
            await dbRun('COMMIT');
        } catch (txErr) {
            await dbRun('ROLLBACK').catch(() => {});
            throw txErr;
        }
        const updated = await dbGet('SELECT * FROM payroll_items WHERE id = ?', [item.id]);
        res.json({ success: true, item: updated });
    } catch (e) {
        console.error('Payroll Pay Error:', e);
        res.status(500).json({ success: false, message: e.message });
    }
});

app.post('/api/payroll-runs/:period/lock', async (req, res) => {
    try {
        const run = await dbGet('SELECT * FROM payroll_runs WHERE period = ?', [req.params.period]);
        if (!run) return res.status(404).json({ success: false, message: 'المسيرة غير موجودة' });
        if (run.status === 'locked') {
            return res.status(409).json({ success: false, message: 'المسيرة مقفلة أصلًا' });
        }
        await dbRun(
            `UPDATE payroll_runs SET status = 'locked', locked_by = ?,
             locked_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [(req.authUser && req.authUser.username) || 'admin', run.id]);
        const updated = await dbGet('SELECT * FROM payroll_runs WHERE id = ?', [run.id]);
        res.json({ success: true, run: updated });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// ==========================
// المرحلة 6: مخزون قطع الغيار وبيع POS.
// الرصيد محسوب من الحركات المعتمدة فقط، لا تعديل مباشر للرصيد،
// ولا رصيد سالب: الصرف فوق المتاح يُرفض في الخادم. صرف بلا كرت
// وتسوية الجرد ينتظران اعتماد المدير (إنشاء المدير نفسه معتمد).
// بيع POS فاتورة مبسطة مقفلة بنودها parts: تدخل الصندوق وتنقص
// المخزون ولا تدخل دخل أي فني، وهامشها تقرير منفصل عن الأجور.
// ==========================
const stockRound = n => Math.round((Number(n) || 0) * 100) / 100;
const stockQty = n => Math.round((Number(n) || 0) * 1000) / 1000;

async function partBalance(partId) {
    const row = await dbGet(
        `SELECT COALESCE(SUM(signed_quantity), 0) AS total FROM stock_movements
         WHERE part_id = ? AND status = 'approved'`, [partId]);
    return stockQty(row && row.total);
}

async function insertStockMovement(f) {
    const result = await dbRun(
        `INSERT INTO stock_movements
         (part_id, movement_type, quantity, signed_quantity, unit_cost, unit_price, status,
          inspection_id, inspection_item_id, credit_note_id, counted_quantity, book_quantity,
          reference, reason, created_by, approved_by, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [f.part_id, f.movement_type, stockQty(Math.abs(f.quantity)), stockQty(f.signed_quantity),
         stockRound(f.unit_cost), stockRound(f.unit_price), f.status || 'approved',
         f.inspection_id || null, f.inspection_item_id || null, f.credit_note_id || null,
         f.counted_quantity != null ? stockQty(f.counted_quantity) : null,
         f.book_quantity != null ? stockQty(f.book_quantity) : null,
         f.reference || null, f.reason || null, f.created_by,
         f.approved_by || null, f.approved_at || null]);
    return result.lastID || result.insertId;
}

function partWithBalance(part, balance) {
    return { ...part, balance, low_stock: balance <= (Number(part.min_stock) || 0) ? 1 : 0 };
}

app.get('/api/parts', async (req, res) => {
    try {
        const search = String(req.query.search || '').trim();
        const parts = await dbAll(
            `SELECT p.*, COALESCE(SUM(CASE WHEN sm.status = 'approved' THEN sm.signed_quantity ELSE 0 END), 0) AS balance
             FROM parts p LEFT JOIN stock_movements sm ON sm.part_id = p.id
             WHERE p.is_active = 1 ${search ? 'AND (p.sku LIKE ? OR p.name LIKE ? OR p.oem_number LIKE ?)' : ''}
             GROUP BY p.id ORDER BY p.name`,
            search ? [`%${search}%`, `%${search}%`, `%${search}%`] : []);
        res.json(parts.map(p => partWithBalance(p, stockQty(p.balance))));
    } catch (error) {
        console.error('List Parts Error:', error);
        res.status(500).json({ message: 'خطأ في جلب الأصناف: ' + error.message });
    }
});

app.post('/api/parts/import', async (req, res) => {
    try {
        const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
        let imported = 0, updated = 0, skipped = 0;
        for (const row of rows) {
            const name = String(row.name || row['الصنف'] || '').trim();
            if (!name) { skipped++; continue; }
            const sku = String(row.sku || name).trim().slice(0, 60);
            const purchase = Math.max(0, parseFloat(row.purchase_price ?? row['التكلفة']) || 0);
            const sale = Math.max(0, parseFloat(row.sale_price ?? row['بيع المقترح بدون.ض']) || 0);
            const category = row.category || row['نوع الزيت'] || 'محاليل';
            const existing = await dbGet(`SELECT id FROM parts WHERE sku = ? OR name = ?`, [sku, name]);
            if (existing) {
                await dbRun(`UPDATE parts SET purchase_price = ?, sale_price = ?, category = ? WHERE id = ?`,
                    [purchase, sale, category, existing.id]);
                updated++;
            } else {
                await dbRun(`INSERT INTO parts (sku, name, category, unit, purchase_price, sale_price, min_stock, created_by)
                    VALUES (?, ?, ?, 'حبة', ?, ?, 0, ?)`,
                    [sku, name, category, purchase, sale, cashActor(req)]);
                imported++;
            }
        }
        res.json({ success: true, imported, updated, skipped });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/parts', async (req, res) => {
    const b = req.body || {};
    try {
        const sku = String(b.sku || '').trim();
        const name = String(b.name || '').trim();
        if (!sku || !name) return res.status(400).json({ success: false, message: 'رمز الصنف واسمه إلزاميان' });
        if (parseFloat(b.sale_price) < 0 || parseFloat(b.purchase_price) < 0 || parseFloat(b.min_stock) < 0) {
            return res.status(400).json({ success: false, message: 'الأسعار والحد الأدنى لا تكون سالبة' });
        }
        const dup = await dbGet(`SELECT id FROM parts WHERE sku = ?`, [sku]);
        if (dup) return res.status(409).json({ success: false, message: `رمز الصنف ${sku} مستخدم أصلًا` });
        const ins = await dbRun(
            `INSERT INTO parts (sku, name, oem_number, category, unit, purchase_price, sale_price,
                                min_stock, supplier_name, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [sku, name, b.oem_number || null, b.category || null, b.unit || 'حبة',
             stockRound(b.purchase_price), stockRound(b.sale_price), stockQty(b.min_stock),
             b.supplier_name || null, cashActor(req)]);
        const part = await dbGet(`SELECT * FROM parts WHERE id = ?`, [ins.lastID || ins.insertId]);
        await cashAudit('part_create', part.id, null, null, null,
            `صنف ${sku} ${name} شراء ${part.purchase_price} بيع ${part.sale_price}`, cashActor(req));
        res.status(201).json({ success: true, part: partWithBalance(part, 0) });
    } catch (error) {
        console.error('Create Part Error:', error);
        res.status(500).json({ message: 'خطأ في إنشاء الصنف: ' + error.message });
    }
});

app.put('/api/parts/:id', async (req, res) => {
    const b = req.body || {};
    try {
        const part = await dbGet(`SELECT * FROM parts WHERE id = ?`, [req.params.id]);
        if (!part) return res.status(404).json({ message: 'الصنف غير موجود' });
        await dbRun(
            `UPDATE parts SET name = ?, oem_number = ?, category = ?, unit = ?,
                    purchase_price = ?, sale_price = ?, min_stock = ?, supplier_name = ?
             WHERE id = ?`,
            [String(b.name || part.name).trim(), b.oem_number !== undefined ? b.oem_number : part.oem_number,
             b.category !== undefined ? b.category : part.category, b.unit || part.unit,
             b.purchase_price !== undefined ? stockRound(b.purchase_price) : part.purchase_price,
             b.sale_price !== undefined ? stockRound(b.sale_price) : part.sale_price,
             b.min_stock !== undefined ? stockQty(b.min_stock) : part.min_stock,
             b.supplier_name !== undefined ? b.supplier_name : part.supplier_name, part.id]);
        const updated = await dbGet(`SELECT * FROM parts WHERE id = ?`, [part.id]);
        res.json({ success: true, part: partWithBalance(updated, await partBalance(part.id)) });
    } catch (error) {
        console.error('Update Part Error:', error);
        res.status(500).json({ message: 'خطأ في تعديل الصنف: ' + error.message });
    }
});

app.get('/api/parts/:id/movements', async (req, res) => {
    try {
        const part = await dbGet(`SELECT * FROM parts WHERE id = ?`, [req.params.id]);
        if (!part) return res.status(404).json({ message: 'الصنف غير موجود' });
        const movements = await dbAll(
            `SELECT * FROM stock_movements WHERE part_id = ? ORDER BY id`, [part.id]);
        res.json({ part: partWithBalance(part, await partBalance(part.id)), movements });
    } catch (error) {
        console.error('Part Movements Error:', error);
        res.status(500).json({ message: 'خطأ في جلب الحركات: ' + error.message });
    }
});

app.get('/api/stock-movements', async (req, res) => {
    try {
        const status = req.query.status;
        const movements = await dbAll(
            `SELECT sm.*, p.sku, p.name AS part_name FROM stock_movements sm
             JOIN parts p ON p.id = sm.part_id
             ${status ? 'WHERE sm.status = ?' : ''} ORDER BY sm.id DESC LIMIT 300`,
            status ? [status] : []);
        res.json(movements);
    } catch (error) {
        console.error('Stock Movements Error:', error);
        res.status(500).json({ message: 'خطأ في جلب حركات المخزون: ' + error.message });
    }
});

// حركات يدوية: توريد، صرف لكرت، صرف بلا كرت، إرجاع، جرد.
// بيع POS ومرتجع الإشعار الدائن حركتان داخليتان من مساريهما فقط.
app.post('/api/parts/:id/movements', async (req, res) => {
    const b = req.body || {};
    const type = String(b.type || '');
    const actor = cashActor(req);
    const isAdmin = normalizeRole(req.authUser && req.authUser.role) === 'admin';
    try {
        const part = await dbGet(`SELECT * FROM parts WHERE id = ? AND is_active = 1`, [req.params.id]);
        if (!part) return res.status(404).json({ message: 'الصنف غير موجود' });
        const balance = await partBalance(part.id);
        let movement = null;

        if (type === 'purchase') {
            const qty = stockQty(b.quantity);
            if (!(qty > 0)) return res.status(400).json({ success: false, message: 'كمية التوريد يجب أن تكون أكبر من صفر' });
            const unitCost = b.unit_cost !== undefined ? stockRound(b.unit_cost) : Number(part.purchase_price) || 0;
            if (unitCost < 0) return res.status(400).json({ success: false, message: 'تكلفة الشراء لا تكون سالبة' });
            await dbRun('BEGIN TRANSACTION');
            try {
                const id = await insertStockMovement({
                    part_id: part.id, movement_type: type, quantity: qty, signed_quantity: qty,
                    unit_cost: unitCost, unit_price: part.sale_price,
                    reference: b.reference || null, reason: b.reason || null, created_by: actor,
                    approved_by: actor, approved_at: new Date().toISOString(),
                });
                // آخر تكلفة شراء تحدّث بطاقة الصنف (موثقة بالحركة نفسها)
                await dbRun(`UPDATE parts SET purchase_price = ? WHERE id = ?`, [unitCost, part.id]);
                await cashAudit('stock_purchase', id, null, stockRound(qty * unitCost), b.reason || null,
                    `توريد ${qty} × ${part.sku} بتكلفة ${unitCost}`, actor);
                await dbRun('COMMIT');
                movement = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [id]);
            } catch (e) { try { await dbRun('ROLLBACK'); } catch (ignored) {} throw e; }
        } else if (type === 'job_issue') {
            const qty = stockQty(b.quantity);
            if (!(qty > 0)) return res.status(400).json({ success: false, message: 'كمية الصرف يجب أن تكون أكبر من صفر' });
            if (!b.inspection_id || !b.inspection_item_id) {
                return res.status(400).json({ success: false, message: 'صرف الكرت يرتبط بكرت عمل وبند قطع فيه' });
            }
            const item = await dbGet(
                `SELECT * FROM inspection_items WHERE id = ? AND inspection_id = ?`,
                [b.inspection_item_id, b.inspection_id]);
            if (!item) return res.status(404).json({ message: 'بند الكرت غير موجود' });
            if (cleanItemType(item.item_type) !== 'parts') {
                return res.status(400).json({ success: false, message: 'الصرف لكرت يرتبط ببند قطع فقط' });
            }
            if (item.part_id && Number(item.part_id) !== Number(part.id)) {
                return res.status(400).json({ success: false, message: 'بند الكرت مرتبط بصنف آخر' });
            }
            const issuedRow = await dbGet(
                `SELECT COALESCE(SUM(quantity), 0) AS total FROM stock_movements
                 WHERE inspection_item_id = ? AND movement_type = 'job_issue' AND status = 'approved'`,
                [item.id]);
            const already = stockQty(issuedRow && issuedRow.total);
            if (qty > stockQty((Number(item.quantity) || 0) - already) + 0.0005) {
                return res.status(409).json({ success: false, message: `الصرف (${qty}) يتجاوز كمية بند الكرت المتبقية (${stockQty((Number(item.quantity) || 0) - already)})` });
            }
            if (qty > balance + 0.0005) {
                return res.status(409).json({ success: false, message: `الرصيد المتاح ${balance} لا يكفي صرف ${qty}: لا رصيد سالب` });
            }
            await dbRun('BEGIN TRANSACTION');
            try {
                if (!item.part_id) {
                    await dbRun(`UPDATE inspection_items SET part_id = ? WHERE id = ?`, [part.id, item.id]);
                }
                const id = await insertStockMovement({
                    part_id: part.id, movement_type: type, quantity: qty, signed_quantity: -qty,
                    unit_cost: part.purchase_price, unit_price: item.price,
                    inspection_id: Number(b.inspection_id), inspection_item_id: Number(item.id),
                    reference: b.reference || `كرت ${b.inspection_id}`, reason: b.reason || null,
                    created_by: actor, approved_by: actor, approved_at: new Date().toISOString(),
                });
                await cashAudit('stock_job_issue', id, null, null, b.reason || null,
                    `صرف ${qty} × ${part.sku} لكرت ${b.inspection_id}`, actor);
                await dbRun('COMMIT');
                movement = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [id]);
            } catch (e) { try { await dbRun('ROLLBACK'); } catch (ignored) {} throw e; }
        } else if (type === 'issue_no_job' || type === 'count_adjustment') {
            const reason = String(b.reason || '').trim();
            if (!reason) return res.status(400).json({ success: false, message: 'السبب إلزامي للصرف بلا كرت وللجرد' });
            let qty, signed, counted = null;
            if (type === 'issue_no_job') {
                qty = stockQty(b.quantity);
                if (!(qty > 0)) return res.status(400).json({ success: false, message: 'كمية الصرف يجب أن تكون أكبر من صفر' });
                signed = -qty;
            } else {
                counted = stockQty(b.counted_quantity);
                if (b.counted_quantity === undefined || counted < 0) {
                    return res.status(400).json({ success: false, message: 'الكمية المعدودة إلزامية ولا تكون سالبة' });
                }
                signed = stockQty(counted - balance);
                qty = Math.abs(signed);
                if (qty === 0) return res.status(400).json({ success: false, message: 'لا فرق جرد: المعدود يساوي الدفتري' });
            }
            // لا أثر على الرصيد قبل اعتماد المدير؛ إنشاء المدير نفسه معتمد
            const id = await insertStockMovement({
                part_id: part.id, movement_type: type, quantity: qty, signed_quantity: signed,
                unit_cost: part.purchase_price, unit_price: part.sale_price,
                counted_quantity: counted, book_quantity: balance,
                reference: b.reference || null, reason,
                status: isAdmin ? 'approved' : 'pending',
                created_by: actor,
                approved_by: isAdmin ? actor : null,
                approved_at: isAdmin ? new Date().toISOString() : null,
            });
            if (isAdmin && balance + signed < -0.0005) {
                await dbRun(`DELETE FROM stock_movements WHERE id = ?`, [id]);
                return res.status(409).json({ success: false, message: `الرصيد المتاح ${balance} لا يكفي: لا رصيد سالب` });
            }
            await cashAudit('stock_' + type, id, null, null, reason,
                `${type === 'count_adjustment' ? `جرد دفتري ${balance} معدود ${counted}` : `صرف بلا كرت ${qty}`} × ${part.sku} (${isAdmin ? 'معتمد' : 'بانتظار اعتماد المدير'})`, actor);
            movement = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [id]);
        } else if (type === 'return_to_stock') {
            const qty = stockQty(b.quantity);
            if (!(qty > 0)) return res.status(400).json({ success: false, message: 'كمية الإرجاع يجب أن تكون أكبر من صفر' });
            if (!String(b.reason || '').trim() && !b.reference) {
                return res.status(400).json({ success: false, message: 'سبب أو مرجع الإرجاع إلزامي' });
            }
            const id = await insertStockMovement({
                part_id: part.id, movement_type: type, quantity: qty, signed_quantity: qty,
                unit_cost: part.purchase_price, unit_price: part.sale_price,
                inspection_id: b.inspection_id || null, inspection_item_id: b.inspection_item_id || null,
                reference: b.reference || null, reason: b.reason || null, created_by: actor,
                approved_by: actor, approved_at: new Date().toISOString(),
            });
            await cashAudit('stock_return', id, null, null, b.reason || null,
                `إرجاع ${qty} × ${part.sku} للمخزن`, actor);
            movement = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [id]);
        } else {
            return res.status(400).json({ success: false, message: `نوع حركة غير صالح: ${type}` });
        }
        res.status(201).json({ success: true, movement, balance: await partBalance(part.id) });
    } catch (error) {
        console.error('Stock Movement Error:', error);
        res.status(500).json({ message: 'خطأ في حركة المخزون: ' + error.message });
    }
});

app.post('/api/stock-movements/:id/approve', async (req, res) => {
    try {
        const movement = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [req.params.id]);
        if (!movement) return res.status(404).json({ message: 'الحركة غير موجودة' });
        if (movement.status !== 'pending') {
            return res.status(409).json({ success: false, message: 'الحركة ليست بانتظار الاعتماد' });
        }
        const balance = await partBalance(movement.part_id);
        if (balance + Number(movement.signed_quantity) < -0.0005) {
            return res.status(409).json({ success: false, message: `الرصيد المتاح ${balance} لا يكفي اعتماد الحركة: لا رصيد سالب` });
        }
        const actor = cashActor(req);
        await dbRun(
            `UPDATE stock_movements SET status = 'approved', approved_by = ?, approved_at = ?
             WHERE id = ?`, [actor, new Date().toISOString(), movement.id]);
        await cashAudit('stock_approve', movement.id, null, null, movement.reason,
            `اعتماد حركة ${movement.movement_type} للصنف ${movement.part_id}: رصيد ${balance} ← ${stockQty(balance + Number(movement.signed_quantity))}`, actor);
        const updated = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [movement.id]);
        res.json({ success: true, movement: updated, balance: await partBalance(movement.part_id) });
    } catch (error) {
        console.error('Approve Stock Movement Error:', error);
        res.status(500).json({ message: 'خطأ في اعتماد الحركة: ' + error.message });
    }
});

app.post('/api/stock-movements/:id/reject', async (req, res) => {
    try {
        const movement = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [req.params.id]);
        if (!movement) return res.status(404).json({ message: 'الحركة غير موجودة' });
        if (movement.status !== 'pending') {
            return res.status(409).json({ success: false, message: 'الحركة ليست بانتظار الاعتماد' });
        }
        const actor = cashActor(req);
        await dbRun(
            `UPDATE stock_movements SET status = 'rejected', approved_by = ?, approved_at = ?
             WHERE id = ?`, [actor, new Date().toISOString(), movement.id]);
        await cashAudit('stock_reject', movement.id, null, null,
            String((req.body || {}).reason || movement.reason || ''),
            `رفض حركة ${movement.movement_type} للصنف ${movement.part_id} دون أثر على الرصيد`, actor);
        const updated = await dbGet(`SELECT * FROM stock_movements WHERE id = ?`, [movement.id]);
        res.json({ success: true, movement: updated, balance: await partBalance(movement.part_id) });
    } catch (error) {
        console.error('Reject Stock Movement Error:', error);
        res.status(500).json({ message: 'خطأ في رفض الحركة: ' + error.message });
    }
});

// بيع قطع POS: فاتورة مبسطة مقفلة بلا كرت عمل، بنودها parts فقط،
// تنقص المخزون وتدخل الصندوق Transaction واحدة ولا دخل فني فيها.
app.post('/api/pos/sales', async (req, res) => {
    if (await licenseGate(res)) return;
    const b = req.body || {};
    try {
        if (!Array.isArray(b.items) || !b.items.length) {
            return res.status(400).json({ success: false, message: 'اختر صنفًا واحدًا على الأقل للبيع' });
        }
        if (b.received_amount === undefined || b.received_amount === null || b.received_amount === ''
            || isNaN(parseFloat(b.received_amount)) || parseFloat(b.received_amount) < 0) {
            return res.status(400).json({ success: false, message: 'المبلغ المستلم إلزامي قبل البيع' });
        }
        const received = stockRound(b.received_amount);
        const payments = b.payments || {};
        const METHODS = ['cash', 'card', 'transfer', 'tabby', 'credit'];
        for (const k of Object.keys(payments)) {
            if (!METHODS.includes(k)) return res.status(400).json({ success: false, message: `طريقة دفع غير صالحة: ${k}` });
            if (isNaN(parseFloat(payments[k])) || parseFloat(payments[k]) < 0) {
                return res.status(400).json({ success: false, message: `مبلغ طريقة الدفع ${k} غير صالح` });
            }
        }
        const paidNow = stockRound(['cash', 'card', 'transfer', 'tabby']
            .reduce((sum, k) => sum + (parseFloat(payments[k]) || 0), 0));
        if (Math.abs(paidNow - received) > 0.005) {
            return res.status(400).json({ success: false, message: `توزيع طرق الدفع (${paidNow}) لا يساوي المبلغ المستلم (${received})` });
        }
        const lines = [];
        const seen = new Set();
        for (const reqLine of b.items) {
            const part = await dbGet(`SELECT * FROM parts WHERE id = ? AND is_active = 1`,
                [reqLine && reqLine.part_id]);
            if (!part) return res.status(400).json({ success: false, message: 'صنف غير موجود في بيع POS' });
            if (seen.has(part.id)) return res.status(400).json({ success: false, message: 'صنف مكرر في بيع POS' });
            seen.add(part.id);
            const qty = stockQty(reqLine.quantity);
            if (!(qty > 0)) return res.status(400).json({ success: false, message: `كمية «${part.name}» يجب أن تكون أكبر من صفر` });
            const balance = await partBalance(part.id);
            if (qty > balance + 0.0005) {
                return res.status(409).json({ success: false, message: `الرصيد المتاح من «${part.name}» ${balance} لا يكفي بيع ${qty}: لا رصيد سالب` });
            }
            const unitPrice = reqLine.unit_price !== undefined
                ? stockRound(reqLine.unit_price) : Number(part.sale_price) || 0;
            if (unitPrice < 0) return res.status(400).json({ success: false, message: 'سعر البيع لا يكون سالبًا' });
            lines.push({ part, qty, unitPrice, total: stockRound(qty * unitPrice) });
        }
        const subtotal = stockRound(lines.reduce((s, l) => s + l.total, 0));
        const vat = stockRound(subtotal * 0.15);
        const finalAmount = stockRound(subtotal + vat);
        const applied = Math.min(received, finalAmount);
        const change = stockRound(received - applied);
        const credit = stockRound(finalAmount - applied);
        if (change > 0 && (parseFloat(payments.cash) || 0) < change) {
            return res.status(400).json({ success: false, message: 'الدفع الزائد عن الإجمالي يكون كاشًا فقط ليُرد الباقي' });
        }
        if (credit > 0 && !String(b.credit_reason || '').trim()) {
            return res.status(400).json({ success: false, message: 'يوجد آجل على العميل: سبب الآجل إلزامي' });
        }
        const inspector = await dbGet(
            `SELECT id FROM employees WHERE is_active = 1 ORDER BY id LIMIT 1`);
        if (!inspector) return res.status(400).json({ success: false, message: 'لا يوجد موظفون في النظام' });

        await ensureCashBoxInitialized();
        const establishment = await requireEstablishment(res);
        if (!establishment) return;
        const buyerResult = await resolveBuyer(
            { customer_name: b.customer_name || 'عميل POS', customer_phone: b.customer_phone || '' }, b);
        if (buyerResult.error) return res.status(400).json({ success: false, message: buyerResult.error });
        const actor = cashActor(req);
        const nowIso = new Date().toISOString();
        const zatcaUuid = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID() : `urn:uuid:${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        let saleId = null, invNum = null, zatcaDoc = null;
        const margin = stockRound(lines.reduce(
            (s, l) => s + l.qty * (l.unitPrice - (Number(l.part.purchase_price) || 0)), 0));

        await dbRun('BEGIN TRANSACTION');
        try {
            const ins = await dbRun(
                `INSERT INTO inspections
                 (inspector_id, customer_name, customer_phone, status, car_status, invoice_kind,
                  total_amount, vat_amount, final_amount, paid_amount, remaining_amount,
                  zatca_uuid, zatca_status, invoiced_at, locked_at, closed_by,
                  received_amount, change_amount, credit_amount, payment_method)
                 VALUES (?, ?, ?, 'invoiced', 'completed', 'pos', ?, ?, ?, ?, ?, ?, 'not_sent', ?, ?, ?, ?, ?, ?, ?)`,
                [inspector.id, b.customer_name || 'عميل POS', b.customer_phone || '',
                 subtotal, vat, finalAmount, applied, credit, zatcaUuid, nowIso, nowIso, actor,
                 received, change, credit,
                 METHODS.filter(m => (m === 'credit' ? credit : parseFloat(payments[m]) || 0) > 0).join('+') || 'credit']);
            saleId = ins.lastID || ins.insertId;
            zatcaDoc = await archiveZatcaDocument({
                document_type: buyerResult.buyer.invoice_type === 'standard'
                    ? 'standard_invoice' : 'simplified_invoice',
                inspection_id: saleId, uuid: zatcaUuid, issued_at: nowIso,
                seller: establishment, buyer: buyerResult.buyer,
                lines: lines.map(l => ({
                    description: l.part.name, quantity: l.qty, unit_price: l.unitPrice,
                    net_amount: l.total, vat_category: 'standard',
                    vat_amount: stockRound(l.total * 0.15),
                })),
                amounts: { standard: subtotal, zero: 0, exempt: 0 },
                subtotal, vat_amount: vat, total_amount: finalAmount,
                created_by: actor,
            });
            invNum = zatcaDoc.document_number;
            await dbRun(`UPDATE inspections SET invoice_number = ?, zatca_hash = ?,
                    client_id = ?, customer_type = ?, customer_vat_number = ?,
                    customer_national_address = ? WHERE id = ?`,
                [invNum, zatcaDoc.document_hash, buyerResult.buyer.client_id,
                 buyerResult.buyer.customer_type, buyerResult.buyer.vat_number || null,
                 buyerResult.buyer.national_address || null, saleId]);
            for (const l of lines) {
                const itemIns = await dbRun(
                    `INSERT INTO inspection_items
                     (inspection_id, category, service_description, quantity, price, total,
                      item_type, technician_net_income, part_id)
                     VALUES (?, ?, ?, ?, ?, ?, 'parts', 0, ?)`,
                    [saleId, l.part.category || 'قطع غيار', l.part.name, l.qty, l.unitPrice, l.total, l.part.id]);
                await insertStockMovement({
                    part_id: l.part.id, movement_type: 'pos_sale', quantity: l.qty,
                    signed_quantity: -l.qty, unit_cost: l.part.purchase_price, unit_price: l.unitPrice,
                    inspection_id: saleId, inspection_item_id: itemIns.lastID || itemIns.insertId,
                    reference: invNum, created_by: actor,
                    approved_by: actor, approved_at: nowIso,
                });
            }
            const methodAccount = { cash: 'cash', card: 'card_pending', transfer: 'bank', tabby: 'tabby_receivable', credit: 'customer_receivable' };
            const appliedPayments = {
                cash: stockRound((parseFloat(payments.cash) || 0) - change),
                card: stockRound(payments.card), transfer: stockRound(payments.transfer),
                tabby: stockRound(payments.tabby), credit,
            };
            for (const method of METHODS) {
                const amount = appliedPayments[method];
                if (!amount) continue;
                const cashEntryId = await insertCashEntry({
                    entry_type: 'receipt', payment_method: method, signed_amount: amount,
                    account: methodAccount[method], category: 'بيع قطع POS',
                    description: `فاتورة POS ${invNum} — ${b.customer_name || 'عميل POS'}`,
                    job_order_id: saleId, created_by: actor,
                    reference_type: 'pos_invoice', reference_id: invNum,
                    customer_name: b.customer_name || null, group_id: 'invoice-' + saleId,
                    settlement_status: (method === 'card' || method === 'tabby') ? 'pending' : null,
                    note: method === 'credit' ? String(b.credit_reason).trim() : null,
                });
                await dbRun(
                    `INSERT INTO invoice_payments (inspection_id, method, amount, cash_entry_id, created_by)
                     VALUES (?, ?, ?, ?, ?)`, [saleId, method, amount, cashEntryId, actor]);
            }
            await cashAudit('pos_sale', saleId, null, finalAmount,
                credit > 0 ? String(b.credit_reason).trim() : null,
                `فاتورة POS ${invNum} مستلم ${received} آجل ${credit} هامش قطع ${margin}`, actor);
            await dbRun('COMMIT');
        } catch (e) {
            try { await dbRun('ROLLBACK'); } catch (ignored) {}
            throw e;
        }
        res.status(201).json({
            success: true, message: 'تم بيع القطع وإقفال فاتورة POS',
            id: saleId, invoice_number: invNum, invoice_kind: 'pos', status: 'invoiced',
            subtotal, vat_amount: vat, final_amount: finalAmount,
            received_amount: received, change_amount: change, credit_amount: credit,
            parts_margin: margin, zatca: zatcaDocSummary(zatcaDoc),
            items: lines.map(l => ({ part_id: l.part.id, sku: l.part.sku, name: l.part.name,
                quantity: l.qty, unit_price: l.unitPrice, total: l.total })),
        });
    } catch (error) {
        console.error('POS Sale Error:', error);
        res.status(500).json({ message: 'خطأ في بيع POS: ' + error.message });
    }
});

// هامش القطع منفصل عن أجور العمل: بيع POS وصرف كرت مفوتر،
// مطروحًا منه مرتجعات الإشعارات الدائنة المعادة للمخزن.
app.get('/api/reports/parts-margin', async (req, res) => {
    try {
        const from = req.query.from || '1970-01-01';
        const to = req.query.to || '2999-12-31';
        const rows = await dbAll(
            `SELECT sm.*, p.sku, p.name AS part_name FROM stock_movements sm
             JOIN parts p ON p.id = sm.part_id
             LEFT JOIN inspections i ON i.id = sm.inspection_id
             WHERE sm.status = 'approved'
               AND (sm.movement_type != 'job_issue' OR i.locked_at IS NOT NULL OR i.status = 'invoiced')
               AND sm.movement_type IN ('pos_sale', 'job_issue', 'credit_return')
             ORDER BY sm.id`);
        const summary = { pos_sales: 0, pos_cost: 0, pos_margin: 0,
            job_sales: 0, job_cost: 0, job_margin: 0,
            returns_sales: 0, returns_cost: 0, returns_margin: 0, total_margin: 0 };
        const byPart = {};
        for (const r of rows) {
            const day = String(r.created_at || '').slice(0, 10);
            if (day < from || day > to) continue;
            const qty = Number(r.quantity) || 0;
            const sales = stockRound(qty * (Number(r.unit_price) || 0));
            const cost = stockRound(qty * (Number(r.unit_cost) || 0));
            const sign = r.movement_type === 'credit_return' ? -1 : 1;
            if (r.movement_type === 'pos_sale') {
                summary.pos_sales = stockRound(summary.pos_sales + sales);
                summary.pos_cost = stockRound(summary.pos_cost + cost);
            } else if (r.movement_type === 'job_issue') {
                summary.job_sales = stockRound(summary.job_sales + sales);
                summary.job_cost = stockRound(summary.job_cost + cost);
            } else {
                summary.returns_sales = stockRound(summary.returns_sales + sales);
                summary.returns_cost = stockRound(summary.returns_cost + cost);
            }
            if (!byPart[r.part_id]) {
                byPart[r.part_id] = { part_id: r.part_id, sku: r.sku, name: r.part_name,
                    quantity_sold: 0, sales: 0, cost: 0, margin: 0 };
            }
            const bp = byPart[r.part_id];
            bp.quantity_sold = stockQty(bp.quantity_sold + sign * qty);
            bp.sales = stockRound(bp.sales + sign * sales);
            bp.cost = stockRound(bp.cost + sign * cost);
            bp.margin = stockRound(bp.sales - bp.cost);
        }
        summary.pos_margin = stockRound(summary.pos_sales - summary.pos_cost);
        summary.job_margin = stockRound(summary.job_sales - summary.job_cost);
        summary.returns_margin = stockRound(summary.returns_sales - summary.returns_cost);
        summary.total_margin = stockRound(
            summary.pos_margin + summary.job_margin - summary.returns_margin);
        res.json({ from, to, summary, parts: Object.values(byPart) });
    } catch (error) {
        console.error('Parts Margin Error:', error);
        res.status(500).json({ message: 'خطأ في تقرير هامش القطع: ' + error.message });
    }
});


// ==========================================
// 💰 صندوق المصاريف والإيرادات اليومية (CASH BOX & TREASURY API)
// ==========================================

// المرحلة 2: صندوق بحسابات لا رصيد واحد مختلط.
// الحسابات: cash (درج) / card_pending (شبكة قيد التسوية) /
// bank (محصّل) / tabby_receivable + customer_receivable (ذمم).
// كل حركة سطر واحد بحساب ومبلغ موقّع signed_amount، والرصيد
// يُعاد حسابه من الحركات وحدها. لا حذف صامت: التصحيح بعكس
// مرتبط بالأصل وسبب، والافتتاحي يدخله admin ويُعدَّل بقيد موثق.
const CASH_ACCOUNTS = ['cash', 'card_pending', 'bank', 'tabby_receivable', 'customer_receivable'];
const CASH_METHOD_ACCOUNT = {
    cash: 'cash', card: 'card_pending', bank: 'bank', transfer: 'bank',
    tabby: 'tabby_receivable', credit: 'customer_receivable'
};
const cashRound = n => Math.round((Number(n) || 0) * 100) / 100;
const cashActor = req => (req.authUser && req.authUser.username) || 'admin';
// تاريخ القيد بتوقيت الرياض (UTC+3 بلا توقيت صيفي) لا UTC،
// فمصروف فجرًا بتوقيت الرياض يظهر في كرت يومه لا اليوم السابق.
const cashToday = (now = new Date()) => new Date(now.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
// فترة مسير الراتب YYYY-MM: العرض والمجاميع لشهر المسير الحالي فقط،
// لا مجموع كل الشهور. إعادة استيراد الشهر تستبدل بنود الاستيراد
// لذلك الشهر وحده وتبقي السحوبات اليدوية المعتمدة.
function validSalaryPeriod(v) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || '')) ? String(v) : null; }
function salaryPeriodFromEntry(entry) {
    const given = validSalaryPeriod(entry && entry.period);
    if (given) return given;
    const counts = {};
    for (const x of [...(entry?.withdrawals || []), ...(entry?.absences || [])]) {
        const period = validSalaryPeriod(String(x.date || '').slice(0, 7));
        if (period) counts[period] = (counts[period] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || cashToday().slice(0, 7);
}
async function findSalaryImportEmployee(name) {
    // مطابقة بالاسم الكامل أو مفتاحه المعياري فقط. المطابقة السابقة
    // بأول كلمة (LIKE 'Abdul%') كانت تنسب عمود "Abdul Taib" إلى
    // abdulelah فيكتب فوق سحوباته بعد حفظها (500 بدل 1060).
    const rows = await dbAll(`SELECT e.id, e.name, e.base_salary, e.is_active,
        EXISTS (SELECT 1 FROM users u WHERE u.employee_id = e.id) AS has_user
        FROM employees e ORDER BY e.is_active DESC, has_user DESC, e.id`);
    const clean = cleanArabicText(name);
    const exact = rows.filter(e => cleanArabicText(e.name) === clean);
    if (exact.length) return exact[0];
    const key = getNormalizedEmployeeKey(name);
    if (!key) return null;
    const normalized = rows.filter(e => getNormalizedEmployeeKey(e.name) === key);
    return normalized[0] || null;
}
async function currentSalaryPeriod(employeeId, storedPeriod) {
    const stored = validSalaryPeriod(storedPeriod);
    if (stored) return stored;
    const row = await dbGet(`SELECT MAX(substr(date, 1, 7)) AS period FROM withdrawals
        WHERE employee_id = ? AND reason LIKE 'استيراد مسير رواتب%'`, [employeeId]).catch(() => null);
    return validSalaryPeriod(row && row.period) || cashToday().slice(0, 7);
}
async function syncSalaryTotals(employeeId, period) {
    const row = await dbGet(`SELECT e.base_salary, e.absence_deduction_amount, e.deposit_amount, e.target_amount,
        (SELECT COALESCE(SUM(amount), 0) FROM withdrawals
         WHERE employee_id = e.id AND status = 'approved' AND substr(date, 1, 7) = ?) AS actual_withdrawals
        FROM employees e WHERE e.id = ?`, [period, employeeId]);
    if (!row) return null;
    const total = Number(row.actual_withdrawals) || 0;
    const net = Math.max(0, (Number(row.base_salary) || 0) - total
        - (Number(row.absence_deduction_amount) || 0)
        - (Number(row.deposit_amount) || 0) + (Number(row.target_amount) || 0));
    await dbRun(`UPDATE employees SET total_withdrawals = ?, net_remaining = ?, salary_period = ? WHERE id = ?`,
        [total, net, period, employeeId]);
    return { total, net };
}
const cashNowTime = () => new Date(Date.now() + 3 * 3600 * 1000).toLocaleTimeString('en-US', { timeZone: 'UTC' });
let cashBoxReady = false;

async function ensureCashBoxInitialized() {
    if (cashBoxReady) return;
    // الجداول والأعمدة تُنشأ في db.js؛ هنا ترحيل بيانات قديمة فقط:
    // اشتقاق الحساب والمبلغ الموقّع لحركات ما قبل المرحلة 2،
    // وفكّ إيداع بنكي قديم (سطر واحد) إلى سطرَي تحويل كاش/بنك.
    // الرصيد الافتتاحي الثابت القديم أُلغي: يدخله admin لكل حساب.
    const legacy = await dbAll(
        `SELECT * FROM cash_box_entries WHERE account IS NULL OR signed_amount IS NULL ORDER BY id ASC`);
    for (const e of legacy) {
        const amt = Math.abs(Number(e.amount) || 0);
        if (e.entry_type === 'bank_deposit' && !e.group_id) {
            const groupId = 'legacy-transfer-' + e.id;
            await dbRun(`UPDATE cash_box_entries SET account = 'bank', signed_amount = ?,
                entry_type = 'transfer', group_id = ?, entry_date = COALESCE(entry_date, DATE(created_at))
                WHERE id = ?`, [amt, groupId, e.id]);
            await dbRun(`INSERT INTO cash_box_entries
                (entry_type, payment_method, amount, signed_amount, account, category, description,
                 created_by, entry_date, entry_time, group_id, reference_type, reference_id)
                VALUES ('transfer', 'cash', ?, ?, 'cash', 'إيداع بنكي', ?, ?, ?, ?, ?, 'legacy_entry', ?)`,
                [amt, -amt, e.description, e.created_by || 'admin',
                 e.entry_date || cashToday(), e.entry_time, groupId, String(e.id)]);
            continue;
        }
        const account = CASH_METHOD_ACCOUNT[e.payment_method] || 'cash';
        const signed = (e.entry_type === 'expense' || e.entry_type === 'advance' || e.entry_type === 'salary')
            ? -amt : amt;
        await dbRun(`UPDATE cash_box_entries SET account = ?, signed_amount = ?,
            entry_date = COALESCE(entry_date, DATE(created_at)) WHERE id = ?`,
            [account, signed, e.id]);
    }
    cashBoxReady = true;
}

async function cashBalances() {
    const rows = await dbAll(
        `SELECT account, COALESCE(SUM(signed_amount), 0) AS total
         FROM cash_box_entries GROUP BY account`);
    const balances = { cash: 0, card_pending: 0, bank: 0, tabby_receivable: 0, customer_receivable: 0, expense: 0 };
    for (const r of rows) if (r.account in balances) balances[r.account] = cashRound(r.total);
    return balances;
}

async function cashAudit(action, entryId, account, amount, reason, details, actor) {
    await dbRun(`INSERT INTO audit_log (action, entry_id, account, amount, reason, details, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [action, entryId || null, account || null, amount != null ? cashRound(amount) : null,
         reason || null, details || null, actor]);
}

async function closedDayRow(dateStr) {
    return dbGet(`SELECT * FROM cash_day_closes WHERE close_date = ?`, [dateStr]);
}

async function insertCashEntry(f) {
    const balances = await cashBalances();
    const result = await dbRun(`INSERT INTO cash_box_entries
        (entry_type, payment_method, amount, signed_amount, account, category, description,
         job_order_id, created_by, balance_before, entry_date, entry_time,
         reference_type, reference_id, customer_name, note, group_id,
         reverses_id, reason, settlement_status, expected_settlement_date, approved_by, total_amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [f.entry_type, f.payment_method || 'cash', Math.abs(cashRound(f.signed_amount)),
         cashRound(f.signed_amount), f.account, f.category || null, f.description,
         f.job_order_id || null, f.created_by, balances[f.account] || 0,
         f.entry_date || cashToday(), f.entry_time || cashNowTime(),
         f.reference_type || null, f.reference_id != null ? String(f.reference_id) : null,
         f.customer_name || null, f.note || null, f.group_id || null,
         f.reverses_id || null, f.reason || null, f.settlement_status || null,
         f.expected_settlement_date || null, f.approved_by || f.created_by || null,
         f.total_amount != null && Number(f.total_amount) > 0 ? cashRound(f.total_amount) : null]);
    return result.lastID || result.insertId;
}


// بنود الصرف والإيراد قابلة للضبط من الإعدادات فقط، مع إضافة يدوية
// من الصندوق أو كرت العمل تحفظ ليعاد استخدامها في مكانها. بنود الجرد
// الشهري مصاريف عامة في الصندوق فقط، ولا تظهر في نافذة بند صرف الكرت.
const CASH_EXPENSE_JARD_ITEMS = [
    'الرواتب', 'تارقت فنين + مكتب', 'رسوم جهاز الشبكة / pos', 'بنزين + غداء',
    'مستلزمات المركز', 'مشتريات قسم كهرباء 1/2', 'رسوم بنكية', 'مصاريف التسويق',
    'مدفوعات حكومية مؤسسات', 'كهرباء + فاتورة شريحة', 'فواتير الماء', 'صيانة الورشة',
    'عدد وأجهزة', 'إقامات + رخص عمل', 'علاجات + تأمينات طبية',
    'قروض موظفين + جمعيات', 'مواد نظافة', 'رجيعيات'
];
// بنود المصاريف اليومية كما في برنامج حاتم (صور عمر 2026-12-21):
// مصاريف عامة في الصندوق فقط تسجل في الكرت اليومي، لا في كرت العمل.
const CASH_EXPENSE_HATEM_ITEMS = [
    'تجديد إقامات', 'فواتير الكهرباء + الإنترنت', 'إيجار المحل', 'غداء',
    'عدة ورشة', 'محاليل', 'بنزين سيارة', 'تارقت فنين',
    'تأمينات + سدادات حكومية', 'مشروبات + ضيافة عملاء', 'الضريبة الإجمالية',
    'أبو عزام', 'مكافآت', 'مستشفى', 'نسبة تحمل كهرباء', 'بنزين ورشة',
    'مطالبات عسفان', 'مطالبات اختيار الذكي'
];
const CASH_CATEGORY_SEED_VERSION = 4;
const CASH_CATEGORY_DEFAULTS = {
    expense: [...CASH_EXPENSE_JARD_ITEMS, ...CASH_EXPENSE_HATEM_ITEMS,
        'مشتريات وقطع غيار', 'إيجار وفواتير', 'ضيافة ونظافة',
        'رواتب وسلف', 'صيانة ومعدات', 'مصروفات أخرى'],
    cardExpense: ['مشتريات وقطع غيار', 'إيجار وفواتير', 'ضيافة ونظافة',
        'رواتب وسلف', 'صيانة ومعدات', 'مصروفات أخرى'],
    receipt: ['إيراد متنوع', 'فاتورة أمر عمل']
};
function cleanCashCategoryName(v) {
    return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}
async function readCashCategories() {
    let custom = { expense: [], receipt: [] };
    try {
        const row = await dbGet(`SELECT value FROM settings WHERE key = 'cash_categories'`);
        if (row && row.value) { const parsed = JSON.parse(row.value); if (parsed && typeof parsed === 'object') custom = parsed; }
    } catch (e) { /* قائمة افتراضية عند أي خلل */ }
    // ترحيل مرة واحدة: القوائم المحفوظة قبل بنود الجرد تستقبلها في قائمة
    // الصندوق العامة فقط، مع بقاء بنودها الحالية، ولا تعود إن حذفها المدير.
    const needsJardSeed = Number(custom._seedVersion || 0) < 2;
    const needsHatemSeed = Number(custom._seedVersion || 0) < 4;
    const dedupe = names => {
        const out = [];
        for (const name of names) {
            const clean = cleanCashCategoryName(name);
            if (clean && !out.some(x => x.toLowerCase() === clean.toLowerCase())) out.push(clean);
        }
        return out.slice(0, 100);
    };
    const merge = type => dedupe([
        ...(!custom._full ? (CASH_CATEGORY_DEFAULTS[type] || [])
            : (type === 'expense' ? [...(needsJardSeed ? CASH_EXPENSE_JARD_ITEMS : []),
                ...(needsHatemSeed ? CASH_EXPENSE_HATEM_ITEMS : [])] : [])),
        ...(Array.isArray(custom[type]) ? custom[type] : [])
    ]);
    // قائمة الكرت منفصلة: إن لم تحفظ بعد، تستخرج من القائمة القديمة
    // المشتركة باستبعاد بنود الجرد، فلا يضيع بند يدوي ولا يدخل الجرد الكرت.
    let cardExpense;
    if (Array.isArray(custom.cardExpense)) {
        cardExpense = dedupe([...(custom._full ? [] : CASH_CATEGORY_DEFAULTS.cardExpense), ...custom.cardExpense]);
    } else if (Array.isArray(custom.expense) && custom.expense.length) {
        const legacy = custom.expense.filter(name => !CASH_EXPENSE_JARD_ITEMS.includes(cleanCashCategoryName(name)) && !CASH_EXPENSE_HATEM_ITEMS.includes(cleanCashCategoryName(name)));
        cardExpense = dedupe(custom._full ? legacy : [...CASH_CATEGORY_DEFAULTS.cardExpense, ...legacy]);
        if (!cardExpense.length) cardExpense = [...CASH_CATEGORY_DEFAULTS.cardExpense];
    } else {
        cardExpense = [...CASH_CATEGORY_DEFAULTS.cardExpense];
    }
    return { expense: merge('expense'), cardExpense, receipt: merge('receipt'), _seedVersion: CASH_CATEGORY_SEED_VERSION };
}
async function saveCashCategories(lists) {
    await dbRun(`INSERT OR REPLACE INTO settings (key, value) VALUES ('cash_categories', ?)`,
        [JSON.stringify({ expense: lists.expense || [], cardExpense: lists.cardExpense || [], receipt: lists.receipt || [], _full: !!lists._full, _seedVersion: Number(lists._seedVersion || CASH_CATEGORY_SEED_VERSION) })]);
}
app.get('/api/cash-box/categories', async (req, res) => {
    try { res.json({ success: true, categories: await readCashCategories() }); }
    catch (error) { res.status(500).json({ success: false, message: 'خطأ في جلب بنود الصرف والإيراد: ' + error.message }); }
});
app.post('/api/cash-box/categories', async (req, res) => {
    try {
        const type = ['expense', 'cardExpense', 'receipt'].includes(req.body && req.body.type) ? req.body.type : 'expense';
        const name = cleanCashCategoryName(req.body && req.body.name);
        if (name.length < 2) return res.status(400).json({ success: false, message: 'اسم البند مطلوب (حرفان على الأقل)' });
        const lists = await readCashCategories();
        if (!lists[type].some(x => x.toLowerCase() === name.toLowerCase())) {
            if (lists[type].length >= 100) return res.status(400).json({ success: false, message: 'وصلت قائمة البنود حدها الأقصى' });
            lists[type].push(name);
            lists._full = true;
            await saveCashCategories(lists);
        }
        res.json({ success: true, type, name, categories: lists });
    } catch (error) { res.status(500).json({ success: false, message: 'خطأ في حفظ البند: ' + error.message }); }
});
app.put('/api/cash-box/categories', async (req, res) => {
    try {
        const cleanList = v => {
            const out = [];
            for (const name of (Array.isArray(v) ? v : [])) {
                const clean = cleanCashCategoryName(name);
                if (clean.length >= 2 && !out.some(x => x.toLowerCase() === clean.toLowerCase())) out.push(clean);
            }
            return out.slice(0, 100);
        };
        const current = await readCashCategories();
        const lists = {
            expense: cleanList(req.body && req.body.expense),
            cardExpense: req.body && Array.isArray(req.body.cardExpense) ? cleanList(req.body.cardExpense) : current.cardExpense,
            receipt: cleanList(req.body && req.body.receipt),
            _full: true, _seedVersion: CASH_CATEGORY_SEED_VERSION
        };
        if (!lists.expense.length || !lists.cardExpense.length || !lists.receipt.length) return res.status(400).json({ success: false, message: 'لا تترك أي قائمة بنود فارغة' });
        await saveCashCategories(lists);
        res.json({ success: true, categories: lists });
    } catch (error) { res.status(500).json({ success: false, message: 'خطأ في حفظ قائمة البنود: ' + error.message }); }
});

// 1. أرصدة حية + حركات (مع فلاتر الفترة/الطريقة/النوع/الحساب)
app.get('/api/cash-box', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const { start_date, end_date, payment_method, entry_type, account, search } = req.query;
        let whereClause = ' WHERE 1=1 ';
        const params = [];
        if (start_date) { whereClause += ' AND entry_date >= ? '; params.push(start_date); }
        if (end_date) { whereClause += ' AND entry_date <= ? '; params.push(end_date); }
        if (payment_method && payment_method !== 'all') { whereClause += ' AND payment_method = ? '; params.push(payment_method); }
        if (entry_type && entry_type !== 'all') { whereClause += ' AND entry_type = ? '; params.push(entry_type); }
        if (account && account !== 'all') { whereClause += ' AND account = ? '; params.push(account); }
        if (search && search.trim()) {
            whereClause += ' AND (description LIKE ? OR reference_id LIKE ? OR customer_name LIKE ? OR created_by LIKE ?) ';
            const s = `%${search.trim()}%`;
            params.push(s, s, s, s);
        }
        const entries = await dbAll(
            `SELECT * FROM cash_box_entries ${whereClause} ORDER BY id DESC`, params);
        const balances = await cashBalances();
        const openingRows = await dbAll(
            `SELECT account, COALESCE(SUM(signed_amount), 0) AS total FROM cash_box_entries
             WHERE entry_type IN ('opening', 'opening_adjustment') GROUP BY account`);
        const openingBalances = {};
        let openingTotal = 0;
        for (const r of openingRows) { openingBalances[r.account] = cashRound(r.total); openingTotal += Number(r.total) || 0; }

        let periodReceipts = 0, periodExpenses = 0, periodBankDeposits = 0;
        for (const e of entries) {
            const amt = Math.abs(Number(e.signed_amount) || 0);
            if (e.entry_type === 'receipt') periodReceipts += amt;
            else if (['expense', 'advance', 'salary', 'fee_expense', 'credit_note_expense'].includes(e.entry_type)) periodExpenses += amt;
            else if (e.entry_type === 'transfer' && e.account === 'bank') periodBankDeposits += amt;
        }
        const dailyCloses = await dbAll(
            `SELECT * FROM cash_day_closes ORDER BY close_date DESC LIMIT 31`);
        res.json({
            success: true,
            entries,
            daily_closes: dailyCloses,
            summary: {
                balances,
                cash_balance: balances.cash,
                card_pending_balance: balances.card_pending,
                bank_balance: balances.bank,
                tabby_receivable_balance: balances.tabby_receivable,
                customer_receivable_balance: balances.customer_receivable,
                receivables_balance: cashRound(balances.tabby_receivable + balances.customer_receivable),
                fees_expense: cashRound(-balances.expense),
                opening_balance: cashRound(openingTotal),
                opening_balances: openingBalances,
                // أسماء قديمة للواجهات/التقارير القائمة
                total_current_balance: cashRound(balances.cash + balances.card_pending + balances.bank),
                total_cash_drawer: balances.cash,
                total_card_pos: balances.card_pending,
                total_bank_balance: balances.bank,
                period_receipts: cashRound(periodReceipts),
                period_expenses: cashRound(periodExpenses),
                period_bank_deposits: cashRound(periodBankDeposits),
                net_balance: cashRound(periodReceipts - periodExpenses),
                transactions_count: entries.length
            }
        });
    } catch (error) {
        console.error('Fetch Cash Box Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في جلب بيانات الصندوق: ' + error.message });
    }
});

// 2. حركة جديدة: قبض/مصروف/سحبية/راتب. المنشئ من الجلسة لا من الجسم.
app.post('/api/cash-box', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const b = req.body || {};
        const entryType = b.entry_type;
        if (!['receipt', 'expense', 'advance', 'salary'].includes(entryType)) {
            return res.status(400).json({ success: false, message: 'نوع العملية يجب أن يكون receipt أو expense أو advance أو salary' });
        }
        const amount = Number(b.amount);
        if (!amount || amount <= 0) {
            return res.status(400).json({ success: false, message: 'المبلغ مطلوب وأكبر من الصفر' });
        }
        if (!b.description || !String(b.description).trim()) {
            return res.status(400).json({ success: false, message: 'بيان العملية مطلوب' });
        }
        const paymentMethod = b.payment_method || 'cash';
        const account = b.account || CASH_METHOD_ACCOUNT[paymentMethod];
        if (!CASH_ACCOUNTS.includes(account)) {
            return res.status(400).json({ success: false, message: 'طريقة دفع/حساب غير معروف: ' + paymentMethod });
        }
        const dateStr = b.entry_date || cashToday();
        if (await closedDayRow(dateStr)) {
            return res.status(409).json({ success: false, code: 'DAY_CLOSED',
                message: 'هذا اليوم مقفل؛ سجّل القيد بتاريخ اليوم مع مرجع لليوم المقفل' });
        }
        const totalAmount = b.total_amount != null && b.total_amount !== '' ? Number(b.total_amount) : null;
        if (entryType === 'receipt' && totalAmount != null && (!Number.isFinite(totalAmount) || totalAmount < amount)) {
            return res.status(400).json({ success: false, message: 'المبلغ الكامل لا يقل عن مبلغ القبض الحالي' });
        }
        const signed = entryType === 'receipt' ? amount : -amount;
        const id = await insertCashEntry({
            entry_type: entryType, payment_method: paymentMethod, signed_amount: signed,
            account, category: b.category || (entryType === 'receipt' ? 'إيراد متنوع' : 'مصروف عام'),
            description: String(b.description).trim(), job_order_id: b.job_order_id || null,
            created_by: cashActor(req), approved_by: b.approved_by || cashActor(req), entry_date: dateStr, entry_time: b.entry_time,
            reference_type: b.reference_type, reference_id: b.reference_id,
            customer_name: b.customer_name, note: b.note, total_amount: totalAmount,
            settlement_status: entryType === 'receipt' && ['card_pending', 'tabby_receivable'].includes(account)
                ? 'pending' : null,
            expected_settlement_date: b.expected_settlement_date
        });
        res.json({ success: true, id, message: 'تم تسجيل العملية في الصندوق بنجاح' });
    } catch (error) {
        console.error('Add Cash Box Entry Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في حفظ قيد الصندوق: ' + error.message });
    }
});

// 3. رصيد افتتاحي لكل حساب (admin فقط عبر مصفوفة المرحلة 1).
// أول إدخال = opening، وأي تعديل لاحق = قيد opening_adjustment
// بالفرق مع سبب إلزامي، وكلاهما في Audit Trail.
app.post('/api/cash-box/opening', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const b = req.body || {};
        if (!CASH_ACCOUNTS.includes(b.account)) {
            return res.status(400).json({ success: false, message: 'حساب غير معروف: ' + b.account });
        }
        const amount = Number(b.amount);
        if (!Number.isFinite(amount)) {
            return res.status(400).json({ success: false, message: 'مبلغ الرصيد الافتتاحي مطلوب' });
        }
        const dateStr = b.entry_date || cashToday();
        if (await closedDayRow(dateStr)) {
            return res.status(409).json({ success: false, code: 'DAY_CLOSED', message: 'هذا اليوم مقفل' });
        }
        const row = await dbGet(
            `SELECT COALESCE(SUM(signed_amount), 0) AS total, COUNT(*) AS cnt FROM cash_box_entries
             WHERE account = ? AND entry_type IN ('opening', 'opening_adjustment')`, [b.account]);
        const isFirst = !row || Number(row.cnt) === 0;
        const current = cashRound(row ? row.total : 0);
        if (!isFirst && (!b.reason || !String(b.reason).trim())) {
            return res.status(400).json({ success: false, message: 'تعديل الرصيد الافتتاحي يتطلب سببًا موثقًا' });
        }
        const delta = isFirst ? amount : cashRound(amount - current);
        if (!isFirst && delta === 0) {
            return res.status(400).json({ success: false, message: 'لا تغيير عن الرصيد الافتتاحي الحالي' });
        }
        const id = await insertCashEntry({
            entry_type: isFirst ? 'opening' : 'opening_adjustment',
            payment_method: b.account === 'cash' ? 'cash' : 'bank',
            signed_amount: delta, account: b.account, category: 'رصيد افتتاحي',
            description: isFirst ? `رصيد افتتاحي ${b.account}` : `تعديل رصيد افتتاحي ${b.account}: ${current} ← ${cashRound(amount)}`,
            created_by: cashActor(req), entry_date: dateStr,
            reason: b.reason ? String(b.reason).trim() : 'إدخال أولي'
        });
        await cashAudit(isFirst ? 'opening' : 'opening_adjustment', id, b.account, amount,
            b.reason ? String(b.reason).trim() : 'إدخال أولي',
            isFirst ? `افتتاحي ${cashRound(amount)}` : `${current} ← ${cashRound(amount)} (فرق ${delta})`,
            cashActor(req));
        res.json({ success: true, id, account: b.account, opening_balance: cashRound(amount),
            message: isFirst ? 'تم إدخال الرصيد الافتتاحي' : 'تم تعديل الرصيد الافتتاحي بقيد موثق' });
    } catch (error) {
        console.error('Cash Opening Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في الرصيد الافتتاحي: ' + error.message });
    }
});


// سند قبض لقيد صندوق (حتى بلا فاتورة): بالمبلغ الحالي أو الكامل.
// قراءة فقط، والاستقبال مسموح عبر بادئة /cash-box دون صلاحية إدارية.
app.get('/api/cash-box/:id/receipt-voucher', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const entry = await dbGet(`SELECT * FROM cash_box_entries WHERE id = ?`, [req.params.id]);
        if (!entry) return res.status(404).json({ success: false, message: 'قيد الصندوق غير موجود' });
        if (entry.entry_type !== 'receipt' || !(Number(entry.signed_amount) > 0) || entry.reversed_by_id) {
            return res.status(409).json({ success: false, message: 'سند القبض يصدر لقيد قبض موجب غير معكوس فقط' });
        }
        const scope = req.query.scope === 'full' ? 'full' : 'current';
        let group = [entry];
        if (entry.group_id) {
            group = await dbAll(`SELECT * FROM cash_box_entries
                WHERE group_id = ? AND entry_type = 'receipt' AND signed_amount > 0 AND reversed_by_id IS NULL
                ORDER BY id ASC`, [entry.group_id]);
            if (!group.length) group = [entry];
        }
        const paidSoFar = cashRound(group.reduce((sum, e) => sum + (Number(e.signed_amount) || 0), 0));
        let invoice = null;
        if (entry.job_order_id) {
            invoice = await dbGet(`SELECT id, invoice_number, customer_name, customer_phone, car_type, car_model,
                plate_number, final_amount, paid_amount, remaining_amount FROM inspections WHERE id = ?`,
                [entry.job_order_id]).catch(() => null);
        }
        const fullAmount = cashRound(
            Number(entry.total_amount) > 0 ? Number(entry.total_amount)
            : invoice && Number(invoice.final_amount) > 0 ? Number(invoice.final_amount)
            : paidSoFar);
        const currentAmount = cashRound(entry.signed_amount);
        const settings = await getSettingsMap().catch(() => ({}));
        res.json({
            success: true, scope,
            voucher_number: 'RV-C' + String(entry.id).padStart(6, '0'),
            entry, payments: group.map(e => ({ method: e.payment_method, total: cashRound(e.signed_amount), entry_id: e.id })),
            current_amount: currentAmount, paid_so_far: paidSoFar, full_amount: fullAmount,
            voucher_amount: scope === 'full' ? fullAmount : currentAmount,
            remaining_amount: invoice ? cashRound(Math.max(0, Number(invoice.remaining_amount) || 0))
                : cashRound(Math.max(0, fullAmount - paidSoFar)),
            customer_name: entry.customer_name || (invoice && invoice.customer_name) || null,
            customer_phone: invoice ? invoice.customer_phone : null,
            invoice: invoice || null,
            received_by: entry.created_by || null,
            workshop_name: settings.workshop_name || settings.app_name || 'مركز صيانة السيارات',
            vat_number: settings.vat_number || settings.tax_number || null
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'خطأ في سند قبض الصندوق: ' + error.message });
    }
});

// 4. لا حذف صامت إطلاقًا: يُرفض ويُوجَّه للعكس، والمحاولة تُوثق.
app.delete('/api/cash-box/:id', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        await cashAudit('delete_refused', Number(req.params.id) || null, null, null,
            'محاولة حذف حركة صندوق رُفضت', null, cashActor(req));
    } catch (e) { /* الرفض نفسه هو الجواب */ }
    res.status(405).json({ success: false, code: 'NO_DELETE',
        message: 'حذف حركات الصندوق ممنوع؛ صحّح بقيد عكسي مرتبط بالأصل مع سبب' });
});

// 5. عكس حركة (أو مجموعة تحويل/تسوية كاملة) بقيد مرتبط وسبب.
app.post('/api/cash-box/:id/reverse', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const b = req.body || {};
        if (!b.reason || !String(b.reason).trim()) {
            return res.status(400).json({ success: false, message: 'سبب العكس مطلوب' });
        }
        const original = await dbGet(`SELECT * FROM cash_box_entries WHERE id = ?`, [req.params.id]);
        if (!original) return res.status(404).json({ success: false, message: 'الحركة غير موجودة' });
        if (original.reversed_by_id) {
            return res.status(409).json({ success: false, message: 'هذه الحركة معكوسة أصلًا' });
        }
        const dateStr = b.entry_date || cashToday();
        if (await closedDayRow(dateStr)) {
            return res.status(409).json({ success: false, code: 'DAY_CLOSED',
                message: 'تاريخ العكس في يوم مقفل؛ اعكس بتاريخ اليوم مع مرجع' });
        }
        const legs = original.group_id
            ? await dbAll(`SELECT * FROM cash_box_entries WHERE group_id = ? AND reversed_by_id IS NULL ORDER BY id ASC`, [original.group_id])
            : [original];
        // قيد مستند (فاتورة/إشعار/تحصيل ذمة) لا يُعكس مباشرة: العكس يصفّر
        // الصندوق وتبقى الفاتورة مدفوعة وVAT والمخزون كما هي. التصحيح بإشعار
        // دائن/مدين على الفاتورة نفسها.
        const documentLinked = legs.some(leg =>
            ['invoice', 'credit_note', 'debit_note', 'receivable_collection', 'daily_card_import'].includes(leg.reference_type)
            || ['credit_note_refund', 'debit_note_receipt', 'credit_note_expense', 'receivable_collection'].includes(leg.entry_type)
            || (leg.job_order_id && leg.entry_type === 'receipt'));
        if (documentLinked) {
            await cashAudit('reversal_refused', original.id, original.account, original.amount,
                String(b.reason).trim(), 'محاولة عكس قيد مرتبط بمستند رُفضت', cashActor(req)).catch(() => {});
            return res.status(409).json({ success: false, code: 'DOCUMENT_ENTRY_NO_REVERSE',
                message: 'هذا القيد مرتبط بفاتورة أو إشعار ولا يُعكس مباشرة؛ صحّح بإشعار دائن أو مدين على الفاتورة' });
        }
        const groupId = 'reversal-' + Date.now() + '-' + original.id;
        const reversalIds = [];
        for (const leg of legs) {
            const rid = await insertCashEntry({
                entry_type: 'reversal', payment_method: leg.payment_method,
                signed_amount: -Number(leg.signed_amount), account: leg.account,
                category: leg.category, description: `عكس قيد #${leg.id}: ${leg.description}`,
                job_order_id: leg.job_order_id, created_by: cashActor(req), entry_date: dateStr,
                reference_type: leg.reference_type, reference_id: leg.reference_id,
                customer_name: leg.customer_name, group_id: groupId,
                reverses_id: leg.id, reason: String(b.reason).trim()
            });
            await dbRun(`UPDATE cash_box_entries SET reversed_by_id = ?,
                settlement_status = CASE WHEN account = 'tabby_receivable' AND entry_type = 'receipt'
                    THEN 'returned' ELSE settlement_status END WHERE id = ?`, [rid, leg.id]);
            reversalIds.push(rid);
        }
        await cashAudit('reversal', original.id, original.account, original.amount,
            String(b.reason).trim(), `قيود عكسية: ${reversalIds.join(', ')}`, cashActor(req));
        res.json({ success: true, id: reversalIds[0], reversal_ids: reversalIds,
            message: 'تم عكس الحركة بقيد مرتبط بالأصل' });
    } catch (error) {
        console.error('Cash Reverse Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في عكس الحركة: ' + error.message });
    }
});

// 6. تسوية شبكة/تابي: إطفاء قيد التسوية/الذمة بالإجمالي،
// بنك محصّل بالصافي، ورسوم مصروف منفصل ظاهر لا خصم خفي.
app.post('/api/cash-box/settle', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const b = req.body || {};
        const source = { card: 'card_pending', card_pending: 'card_pending',
            tabby: 'tabby_receivable', tabby_receivable: 'tabby_receivable' }[b.source];
        if (!source) return res.status(400).json({ success: false, message: 'مصدر التسوية يجب أن يكون card_pending أو tabby_receivable' });
        const gross = Number(b.gross_amount), net = Number(b.net_amount);
        const fee = b.fee_amount != null ? Number(b.fee_amount) : cashRound(gross - net);
        if (!(gross > 0) || !(net >= 0) || !(fee >= 0) || Math.abs(cashRound(net + fee) - cashRound(gross)) > 0.01) {
            return res.status(400).json({ success: false, message: 'الصافي + الرسوم يجب أن يساوي الإجمالي' });
        }
        const balances = await cashBalances();
        if (gross > balances[source] + 0.01) {
            return res.status(400).json({ success: false,
                message: `إجمالي التسوية ${cashRound(gross)} أكبر من رصيد ${source} الحالي ${balances[source]}` });
        }
        const dateStr = b.entry_date || cashToday();
        if (await closedDayRow(dateStr)) {
            return res.status(409).json({ success: false, code: 'DAY_CLOSED', message: 'هذا اليوم مقفل' });
        }
        const label = source === 'card_pending' ? 'تسوية شبكة' : 'تسوية تابي';
        const groupId = 'settlement-' + Date.now();
        const common = { category: label, created_by: cashActor(req), entry_date: dateStr,
            reference_type: 'settlement', reference_id: b.reference_id || null, group_id: groupId };
        const ids = [];
        ids.push(await insertCashEntry({ ...common, entry_type: 'settlement',
            payment_method: source === 'card_pending' ? 'card' : 'tabby',
            signed_amount: -gross, account: source,
            description: `${label}: إطفاء ${cashRound(gross)} قيد التسوية` }));
        ids.push(await insertCashEntry({ ...common, entry_type: 'settlement', payment_method: 'bank',
            signed_amount: net, account: 'bank',
            description: `${label}: صافي محصّل في البنك ${cashRound(net)}` }));
        if (fee > 0) {
            ids.push(await insertCashEntry({ ...common, entry_type: 'fee_expense', payment_method: 'bank',
                signed_amount: -fee, account: 'expense',
                description: `رسوم ${source === 'card_pending' ? 'شبكة' : 'تابي'} ${cashRound(fee)}` }));
        }
        // تعليم مقبوضات المصدر المعلقة FIFO بقدر الإجمالي المسوّى
        const pending = await dbAll(
            `SELECT id, amount FROM cash_box_entries WHERE account = ? AND entry_type = 'receipt'
             AND settlement_status = 'pending' AND reversed_by_id IS NULL ORDER BY id ASC`, [source]);
        let remaining = cashRound(gross);
        for (const p of pending) {
            if (cashRound(p.amount) <= remaining + 0.01) {
                await dbRun(`UPDATE cash_box_entries SET settlement_status = 'settled', settled_at = ? WHERE id = ?`,
                    [dateStr, p.id]);
                remaining = cashRound(remaining - Number(p.amount));
            }
        }
        await cashAudit('settlement', ids[0], source, gross, b.reason || null,
            `إجمالي ${cashRound(gross)} صافي ${cashRound(net)} رسوم ${cashRound(fee)}`, cashActor(req));
        res.json({ success: true, ids, message: `تمت ${label}: بنك +${cashRound(net)} ورسوم ${cashRound(fee)}` });
    } catch (error) {
        console.error('Cash Settle Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في التسوية: ' + error.message });
    }
});

// 7. تحويل كاش إلى بنك: سطرا تحويل، لا إيراد ولا مصروف.
app.post('/api/cash-box/bank-transfer', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const b = req.body || {};
        const amount = Number(b.amount);
        if (!amount || amount <= 0) {
            return res.status(400).json({ success: false, message: 'مبلغ التحويل غير صحيح' });
        }
        const dateStr = b.entry_date || cashToday();
        if (await closedDayRow(dateStr)) {
            return res.status(409).json({ success: false, code: 'DAY_CLOSED', message: 'هذا اليوم مقفل' });
        }
        const bankTitle = b.bank_name || 'الحساب البنكي الرئيسي';
        const groupId = 'transfer-' + Date.now();
        const common = { entry_type: 'transfer', category: 'إيداع بنكي',
            description: `تحويل كاش إلى بنك (${bankTitle})${b.notes ? ' - ' + b.notes : ''}`,
            created_by: cashActor(req), entry_date: dateStr, group_id: groupId,
            reference_type: 'bank_transfer', reference_id: b.reference_id || null, note: b.notes || null };
        const outId = await insertCashEntry({ ...common, payment_method: 'cash',
            signed_amount: -amount, account: 'cash' });
        const inId = await insertCashEntry({ ...common, payment_method: 'bank',
            signed_amount: amount, account: 'bank' });
        res.json({ success: true, ids: [outId, inId],
            message: `تم تحويل ${cashRound(amount)} ﷼ من الكاش إلى ${bankTitle}` });
    } catch (error) {
        console.error('Bank Transfer Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في إجراء التحويل: ' + error.message });
    }
});

// 8. إغلاق يومي: عدّ كاش فعلي مقابل الدفتري والفرق ظاهر.
// ترحيل الفرق قيدًا باعتماد admin فقط (approve_difference).
app.post('/api/cash-box/daily-close', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const b = req.body || {};
        const closeDate = b.close_date || cashToday();
        const counted = Number(b.counted_cash);
        if (!Number.isFinite(counted) || counted < 0) {
            return res.status(400).json({ success: false, message: 'العدّ الفعلي للكاش مطلوب' });
        }
        if (await closedDayRow(closeDate)) {
            return res.status(409).json({ success: false, code: 'DAY_CLOSED', message: 'هذا اليوم مقفل أصلًا' });
        }
        const row = await dbGet(
            `SELECT COALESCE(SUM(signed_amount), 0) AS total FROM cash_box_entries
             WHERE account = 'cash' AND entry_date <= ?`, [closeDate]);
        const book = cashRound(row ? row.total : 0);
        const difference = cashRound(counted - book);
        let adjustmentId = null;
        if (b.approve_difference && difference !== 0) {
            if (normalizeRole(req.authUser && req.authUser.role) !== 'admin') {
                return res.status(403).json({ success: false, message: 'ترحيل فرق العدّ باعتماد admin فقط' });
            }
            adjustmentId = await insertCashEntry({
                entry_type: 'cash_difference', payment_method: 'cash', signed_amount: difference,
                account: 'cash', category: 'فرق عدّ كاش',
                description: `فرق إغلاق يومي ${closeDate}: دفتري ${book} فعلي ${cashRound(counted)}`,
                created_by: cashActor(req), entry_date: closeDate,
                reason: b.note || 'اعتماد فرق عدّ' });
        }
        const result = await dbRun(
            `INSERT INTO cash_day_closes (close_date, book_cash, counted_cash, difference, note, created_by)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [closeDate, book, cashRound(counted), difference, b.note || null, cashActor(req)]);
        await cashAudit('daily_close', result.lastID || result.insertId, 'cash', difference,
            b.note || null, `يوم ${closeDate}: دفتري ${book} فعلي ${cashRound(counted)} فرق ${difference}`,
            cashActor(req));
        res.json({ success: true, close_date: closeDate, book_cash: book,
            counted_cash: cashRound(counted), difference, adjustment_id: adjustmentId,
            message: difference === 0 ? 'أُقفل اليوم والعدّ مطابق' : `أُقفل اليوم بفرق ${difference} ﷼ ظاهر للمراجعة` });
    } catch (error) {
        console.error('Daily Close Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في الإغلاق اليومي: ' + error.message });
    }
});

// 9. تقرير عملاء تابي: قيد التسوية / سُوّيت / مرتجعة بتواريخها.
app.get('/api/cash-box/tabby-report', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const rows = await dbAll(
            `SELECT * FROM cash_box_entries WHERE account = 'tabby_receivable'
             AND entry_type = 'receipt' ORDER BY id DESC`);
        const entries = rows.map(e => ({
            ...e,
            settlement_status: e.reversed_by_id ? 'returned' : (e.settlement_status || 'pending')
        }));
        const totals = { pending: 0, settled: 0, returned: 0 };
        for (const e of entries) totals[e.settlement_status] = cashRound((totals[e.settlement_status] || 0) + Number(e.amount));
        res.json({ success: true, entries, totals });
    } catch (error) {
        console.error('Tabby Report Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في تقرير تابي: ' + error.message });
    }
});

// 10. Audit Trail للمدير فقط (مصفوفة المرحلة 1).
app.get('/api/cash-box/audit', async (req, res) => {
    try {
        await ensureCashBoxInitialized();
        const entries = await dbAll(`SELECT * FROM audit_log ORDER BY id DESC LIMIT 200`);
        res.json({ success: true, entries });
    } catch (error) {
        console.error('Cash Audit Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في سجل التدقيق: ' + error.message });
    }
});

// ==========================================
// 📊 شاشة التقارير الشاملة (COMPREHENSIVE WORKSHOP REPORTS API)
// ==========================================

// استيراد كرت يومي PDF بعد معاينته وتأكيده في الواجهة
app.post('/api/reports/daily-card/import', async (req, res) => {
    try {
        const b = req.body || {};
        const date = String(b.date || cashToday()).slice(0, 10);
        const rows = Array.isArray(b.rows) ? b.rows : [];
        const expenses = Array.isArray(b.expenses) ? b.expenses : [];
        if (!rows.length && !expenses.length) return res.status(400).json({ message: 'لا صفوف للاستيراد' });
        const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
        const actor = cashActor(req);
        let imported = 0, skipped = 0, expensesImported = 0, expensesSkipped = 0;
        const employees = await dbAll(`SELECT id, name, specialty FROM employees WHERE is_active = 1`).catch(() => []);
        const findTech = name => employees.find(e => String(e.name).trim() === String(name || '').trim())
            || employees.find(e => String(e.name).includes(String(name || '').trim()) && String(name || '').trim().length > 2);
        await ensureCashBoxInitialized();
        for (const row of rows) {
            const invoiceNumber = String(row.invoice_number || '').trim();
            const grand = r2(row.grand_total);
            if (!invoiceNumber || grand <= 0) { skipped++; continue; }
            const existing = await dbGet(`SELECT id FROM inspections WHERE invoice_number = ?`, [invoiceNumber]);
            if (existing) { skipped++; continue; }
            const exVat = r2(grand / 1.15);
            const vat = r2(grand - exVat);
            const mech = r2(row.mech), elec = r2(row.electrical), inspAmt = r2(row.inspection);
            const parts = r2(row.parts), external = r2(row.external), fluids = r2(row.fluids);
            const known = r2(mech + elec + inspAmt + parts + external + fluids);
            const other = r2(Math.max(0, exVat - known));
            // قرار عمر 2026-12-21: فاتورة الاستيراد بلا مستند مؤرشف وتستبعد
            // مقصودًا من تقرير VAT دون أرشفة تاريخية، وقيودها موسومة
            // daily_card_import ليخرج أي مستند مرتبط بها من التقرير صراحة.
            const ins = await dbRun(`INSERT INTO inspections
                (inspector_id, customer_name, car_type, status, car_status, invoice_kind, invoice_number,
                 total_amount, vat_amount, final_amount, paid_amount, remaining_amount,
                 invoiced_at, locked_at, closed_by, received_amount, payment_method, zatca_status)
                VALUES (?, ?, ?, 'invoiced', 'completed', 'job', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'not_sent')`,
                [employees.length ? employees[0].id : null, row.customer_name || 'عميل مستورد', row.car_type || '', invoiceNumber,
                 exVat, vat, grand, grand, date + 'T12:00:00', date + 'T12:00:00', actor, grand,
                 ['cash','card','transfer','tabby'].filter(m => Number(row[m]) > 0).join('+') || 'cash']);
            const inspId = ins.lastID || ins.insertId;
            const itemDefs = [
                ['أجور ميكانيكا', mech, 'labor', 'mechanic', row.worker_mech],
                ['أجور كهرباء', elec, 'labor', 'electrical', row.worker_elec],
                ['أجور كشف', inspAmt, 'labor', 'inspection', row.worker_inspection],
                [row.parts_detail || 'قطع غيار', parts, 'parts', null, null],
                ['مخارط وخارجي', external, 'external', null, null],
                ['محاليل', fluids, 'parts', null, null],
                ['بنود أخرى مستوردة', other, 'other', null, null],
            ];
            for (const [desc, amount, type, workType, worker] of itemDefs) {
                if (amount <= 0) continue;
                const tech = worker ? findTech(worker) : null;
                const itemIns = await dbRun(`INSERT INTO inspection_items
                    (inspection_id, service_description, quantity, price, total, item_type, work_type, technician_id, technician_net_income)
                    VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)`,
                    [inspId, desc, amount, amount, type, workType, tech ? tech.id : null, type === 'labor' ? amount : 0]);
                if (type === 'labor' && tech) {
                    await dbRun(`INSERT INTO inspection_item_technicians
                        (inspection_item_id, inspection_id, technician_id, work_type, share_percent, net_income)
                        VALUES (?, ?, ?, ?, 100, ?)`,
                        [itemIns.lastID || itemIns.insertId, inspId, tech.id, workType, amount]).catch(() => {});
                }
            }
            const methodAccount = { cash: 'cash', card: 'card_pending', transfer: 'bank', tabby: 'tabby_receivable' };
            for (const method of ['cash','card','transfer','tabby']) {
                const amount = r2(row[method]);
                if (amount <= 0) continue;
                const cashEntryId = await insertCashEntry({
                    entry_type: 'receipt', payment_method: method, signed_amount: amount,
                    account: methodAccount[method], category: 'إيراد فاتورة مستوردة',
                    description: `فاتورة مستوردة ${invoiceNumber} — ${row.customer_name || ''}`,
                    job_order_id: inspId, created_by: actor, approved_by: actor, entry_date: date,
                    reference_type: 'daily_card_import', reference_id: invoiceNumber,
                    customer_name: row.customer_name || null,
                    settlement_status: (method === 'card' || method === 'tabby') ? 'pending' : null,
                });
                await dbRun(`INSERT INTO invoice_payments (inspection_id, method, amount, cash_entry_id, created_by)
                    VALUES (?, ?, ?, ?, ?)`, [inspId, method, amount, cashEntryId, actor]);
            }
            imported++;
        }
        for (const exp of expenses) {
            const amount = r2(exp.amount);
            const description = String(exp.description || '').trim();
            if (amount <= 0 || !description) { expensesSkipped++; continue; }
            const method = ['cash','card','transfer','tabby'].includes(exp.method) ? exp.method : 'cash';
            const account = { cash: 'cash', card: 'card_pending', transfer: 'bank', tabby: 'tabby_receivable' }[method];
            const expDate = /^\d{4}-\d{2}-\d{2}/.test(String(exp.date || '')) ? String(exp.date).slice(0, 10) : date;
            // منع التكرار بمفتاح التاريخ والوصف والمبلغ والطريقة: إعادة رفع
            // الملف نفسه لا تضاعف المصاريف، والمصروف اليدوي المطابق يمنعها أيضًا.
            const dup = await dbGet(`SELECT id FROM cash_box_entries
                WHERE entry_type = 'expense' AND entry_date = ? AND description = ?
                  AND ABS(signed_amount) = ? AND payment_method = ? AND reversed_by_id IS NULL
                LIMIT 1`, [expDate, description, amount, method]);
            if (dup) { expensesSkipped++; continue; }
            await insertCashEntry({
                entry_type: 'expense', payment_method: method, signed_amount: -amount, account,
                category: exp.category || 'مصروف يومي مستورد', description,
                created_by: actor, approved_by: exp.approved_by || actor, entry_date: expDate,
                reference_type: 'daily_card_import',
            });
            expensesImported++;
        }
        res.json({ success: true, imported, skipped, expenses_imported: expensesImported,
            expenses_skipped: expensesSkipped,
            vat_excluded_daily_card_import: true, vat_note: VAT_DAILY_IMPORT_NOTE,
            message: `استُوردت ${imported} فاتورة و${expensesImported} مصروف، وتُخطي ${skipped} فاتورة و${expensesSkipped} مصروف مكرر أو ناقص. ${VAT_DAILY_IMPORT_NOTE}` });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في استيراد الكرت اليومي: ' + error.message });
    }
});
// الكرت اليومي القابل للطباعة: فواتير اليوم ومحاليل وقطع ومخارط ودخل كل
// فني لكل فاتورة وطرق الدفع ورسوم تابي ومصاريف اليوم بمعتمدها والإجماليات.
// تصنيف مصروف الكرت اليومي حسب حسابه الحقيقي لا افتراض الكاش:
// البنك تحويل، رسوم تابي على تابي، رسوم الشبكة على الشبكة،
// ومديونية الإشعار الدائن التزام بلا حساب نقدي فلا تخصم من درج.
function dailyExpenseBucket(e) {
    if (e.entry_type === 'credit_note_expense') return null;
    const text = String(e.description || '') + ' ' + String(e.category || '');
    if (e.entry_type === 'fee_expense' && /تابي|tabby/i.test(text)) return 'tabby';
    if (e.entry_type === 'fee_expense' && /شبكة|مدى|card|network/i.test(text)) return 'card';
    if (e.account === 'bank' || e.payment_method === 'bank' || e.payment_method === 'transfer') return 'transfer';
    if (e.account === 'card_pending' || e.payment_method === 'card') return 'card';
    if (e.account === 'tabby_receivable' || e.payment_method === 'tabby') return 'tabby';
    // آجل على العميل ذمة لا درج: لا يصنف كاشًا ولا يخصم من كاش المتبقي.
    if (e.account === 'customer_receivable' || e.payment_method === 'credit') return 'credit';
    return 'cash';
}
app.get('/api/reports/daily-card', async (req, res) => {
    try {
        const date = String(req.query.date || cashToday()).slice(0, 10);
        const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
        const invoices = await dbAll(
            `SELECT * FROM inspections WHERE (locked_at IS NOT NULL OR status = 'invoiced')
             AND date(COALESCE(invoiced_at, locked_at)) = date(?) ORDER BY id`, [date]);
        const rows = [];
        const totals = { mech: 0, electrical: 0, inspection: 0, parts: 0, external: 0, fluids: 0,
            cash: 0, card: 0, transfer: 0, tabby: 0, credit: 0, grand: 0, vat: 0, ex_vat: 0 };
        const techDay = {};
        for (const inv of invoices) {
            const items = await dbAll(`SELECT * FROM inspection_items WHERE inspection_id = ? ORDER BY id`, [inv.id]);
            const row = { id: inv.id, invoice_number: inv.invoice_number, customer_name: inv.customer_name,
                car_type: [inv.car_type, inv.car_model].filter(Boolean).join(' '), plate_number: inv.plate_number,
                mech: 0, electrical: 0, inspection: 0, parts: 0, external: 0, fluids: 0,
                parts_detail: [], technicians: [], payments: { cash: 0, card: 0, transfer: 0, tabby: 0, credit: 0 },
                vat: r2(inv.vat_amount), grand: r2(inv.final_amount) };
            for (const item of items) {
                const net = r2((Number(item.total) || 0) - (parseFloat(item.line_discount) || 0));
                const type = cleanItemType(item.item_type);
                const desc = String(item.service_description || '');
                const isFluid = /زيت|محلول|محاليل|سائل|coolant|oil/i.test(desc);
                if (type === 'labor') {
                    const wt = cleanWorkType(item.work_type) || 'mechanic';
                    if (wt === 'electrical') row.electrical = r2(row.electrical + net);
                    else if (wt === 'inspection') row.inspection = r2(row.inspection + net);
                    else row.mech = r2(row.mech + net);
                } else if (type === 'external') { row.external = r2(row.external + net); row.parts_detail.push(desc + ' = ' + net); }
                else if (isFluid) { row.fluids = r2(row.fluids + net); row.parts_detail.push(desc + ' = ' + net); }
                else { row.parts = r2(row.parts + net); row.parts_detail.push(desc + ' = ' + net); }
            }
            const splits = await dbAll(
                `SELECT iit.technician_id, iit.work_type, iit.net_income, e.name
                 FROM inspection_item_technicians iit LEFT JOIN employees e ON e.id = iit.technician_id
                 WHERE iit.inspection_id = ?`, [inv.id]).catch(() => []);
            if (splits.length) {
                for (const sp of splits) {
                    row.technicians.push({ name: sp.name, work_type: sp.work_type, income: r2(sp.net_income) });
                    const k = sp.technician_id;
                    if (!techDay[k]) techDay[k] = { technician_id: Number(k), name: sp.name, income: 0, invoices: 0 };
                    techDay[k].income = r2(techDay[k].income + Number(sp.net_income));
                }
            } else {
                for (const item of items.filter(i => cleanItemType(i.item_type) === 'labor' && i.technician_id)) {
                    const tech = await dbGet(`SELECT name FROM employees WHERE id = ?`, [item.technician_id]);
                    row.technicians.push({ name: tech && tech.name, work_type: item.work_type, income: r2(item.technician_net_income) });
                    const k = item.technician_id;
                    if (!techDay[k]) techDay[k] = { technician_id: Number(k), name: tech && tech.name, income: 0, invoices: 0 };
                    techDay[k].income = r2(techDay[k].income + Number(item.technician_net_income || 0));
                }
            }
            const seenTech = new Set(row.technicians.map(t => t.name));
            seenTech.forEach(n => { const t = Object.values(techDay).find(x => x.name === n); if (t) t.invoices++; });
            const pays = await dbAll(`SELECT method, COALESCE(SUM(amount),0) AS total FROM invoice_payments
                WHERE inspection_id = ? GROUP BY method`, [inv.id]);
            for (const p of pays) if (row.payments[p.method] !== undefined) row.payments[p.method] = r2(p.total);
            for (const k of ['mech','electrical','inspection','parts','external','fluids']) totals[k] = r2(totals[k] + row[k]);
            for (const k of Object.keys(row.payments)) totals[k] = r2(totals[k] + row.payments[k]);
            totals.grand = r2(totals.grand + row.grand);
            totals.vat = r2(totals.vat + row.vat);
            totals.ex_vat = r2(totals.ex_vat + Number(inv.total_amount || 0));
            rows.push(row);
        }
        // سندات قبض نوع فاتورة بلا فاتورة مقفلة مقابلة تظهر إيرادًا في الكرت
        // مثل كرت Day-28، وسند الفاتورة المقفلة نفسه لا يتكرر معها.
        const lockedIds = new Set(invoices.map(i => String(i.id)));
        const lockedNums = new Set(invoices.map(i => String(i.invoice_number || '')).filter(Boolean));
        const receiptEntries = await dbAll(
            `SELECT id, description, category, payment_method, account, signed_amount, amount,
                    customer_name, job_order_id, reference_type, reference_id, entry_date
             FROM cash_box_entries
             WHERE entry_type = 'receipt' AND reversed_by_id IS NULL
               AND date(COALESCE(entry_date, created_at)) = date(?)
             ORDER BY id`, [date]).catch(() => []);
        for (const e of receiptEntries) {
            const desc = String(e.description || '');
            const isInvoiceReceipt = /فاتورة/.test(String(e.category || '')) || /فاتورة/.test(desc)
                || e.reference_type === 'invoice';
            if (!isInvoiceReceipt) continue;
            if (e.job_order_id != null && lockedIds.has(String(e.job_order_id))) continue;
            if (e.reference_id != null && lockedNums.has(String(e.reference_id))) continue;
            if ([...lockedNums].some(n => n && new RegExp('(^|[^0-9A-Za-z-])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^0-9A-Za-z-]|$)').test(desc))) continue;
            const grand = r2(Math.abs(Number(e.signed_amount) || Number(e.amount) || 0));
            if (!grand) continue;
            const numAfter = label => {
                const m = desc.match(new RegExp(label + '[^0-9]*([0-9]+(?:\\.[0-9]+)?)'));
                return m ? r2(m[1]) : 0;
            };
            const mech = numAfter('ميكانيكا|مكانيكا');
            const electrical = numAfter('كهرباء');
            const inspectionAmt = numAfter('كشف');
            const parts = numAfter('قطع');
            const external = numAfter('مخارط|مخرطة');
            const fluids = numAfter('محاليل|محلول');
            const invMatch = desc.match(/فاتورة\s*([0-9]{3,})/) || desc.match(/\b(INV-[0-9]+)\b/i);
            const bucket = dailyExpenseBucket(e) || 'cash';
            const row = { id: 'receipt-' + e.id, source: 'receipt_voucher',
                invoice_number: e.reference_id || (invMatch && invMatch[1]) || ('سند ' + e.id),
                customer_name: e.customer_name || desc, car_type: '', plate_number: '',
                mech, electrical, inspection: inspectionAmt, parts, external, fluids,
                parts_detail: [desc], technicians: [],
                payments: { cash: 0, card: 0, transfer: 0, tabby: 0, credit: 0 },
                vat: r2(grand * 15 / 115), grand };
            if (row.payments[bucket] !== undefined) row.payments[bucket] = grand;
            for (const k of ['mech','electrical','inspection','parts','external','fluids']) totals[k] = r2(totals[k] + row[k]);
            for (const k of Object.keys(row.payments)) totals[k] = r2(totals[k] + row.payments[k]);
            totals.grand = r2(totals.grand + grand);
            totals.vat = r2(totals.vat + row.vat);
            totals.ex_vat = r2(totals.ex_vat + grand - row.vat);
            rows.push(row);
        }
        const expenses = await dbAll(
            `SELECT id, entry_type, description, category, payment_method, account, signed_amount, amount,
                    created_by, approved_by, entry_date, note, reference_type, reference_id
             FROM cash_box_entries
             WHERE entry_type IN ('expense','advance','salary','fee_expense','credit_note_expense','credit_note_refund','tabby_refund')
               AND reversed_by_id IS NULL
               AND date(COALESCE(entry_date, created_at)) = date(?)
             ORDER BY id`, [date]).catch(() => []);
        const tabbyFees = r2(expenses.filter(e => e.entry_type === 'fee_expense' && dailyExpenseBucket(e) === 'tabby')
            .reduce((sum, e) => sum + Math.abs(Number(e.signed_amount) || Number(e.amount) || 0), 0));
        const expenseTotals = { cash: 0, card: 0, transfer: 0, tabby: 0, credit: 0, total: 0 };
        // رد الإشعار الدائن يخصم من متبقي طريقته، لكن إجمالي المصاريف
        // لا يعدّه مرتين إذا مديونية الإشعار نفسه محسوبة في اليوم ذاته.
        const creditExpenseRefs = new Set(expenses
            .filter(e => e.entry_type === 'credit_note_expense' && e.reference_id != null)
            .map(e => String(e.reference_id)));
        for (const e of expenses) {
            const amt = Math.abs(Number(e.signed_amount) || Number(e.amount) || 0);
            const method = dailyExpenseBucket(e);
            if (method) expenseTotals[method] = r2(expenseTotals[method] + amt);
            const countedInTotal = e.entry_type === 'credit_note_refund'
                && e.reference_id != null && creditExpenseRefs.has(String(e.reference_id));
            if (!countedInTotal) expenseTotals.total = r2(expenseTotals.total + amt);
        }
        const balances = await cashBalances().catch(() => ({}));
        res.json({ date, rows, totals, technicians: Object.values(techDay),
            expenses: expenses.map(e => ({ ...e, bucket: dailyExpenseBucket(e), amount_abs: Math.abs(Number(e.signed_amount) || Number(e.amount) || 0) })),
            expense_totals: expenseTotals, tabby_fees: tabbyFees,
            remaining: { cash: r2(totals.cash - expenseTotals.cash),
                bank: r2(totals.transfer - expenseTotals.transfer),
                card: r2(totals.card - expenseTotals.card),
                tabby: r2(totals.tabby - expenseTotals.tabby),
                credit: r2(totals.credit - expenseTotals.credit) },
            balances });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في الكرت اليومي: ' + error.message });
    }
});
async function ensureAppointmentsTable() {
    await dbRun(`CREATE TABLE IF NOT EXISTS appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, customer_name VARCHAR(191) NOT NULL,
        customer_phone VARCHAR(30) NULL, car_type VARCHAR(100) NULL, plate_number VARCHAR(50) NULL,
        appointment_at DATETIME NOT NULL, service_description TEXT NULL,
        status VARCHAR(30) DEFAULT 'booked', created_by VARCHAR(100) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
}
async function ensureSupplierTables() {
    await dbRun(`CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(191) NOT NULL,
        phone VARCHAR(30) NULL, notes TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS supplier_quotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER NOT NULL,
        part_id INTEGER NULL, item_name VARCHAR(191) NOT NULL,
        price DECIMAL(12,2) NOT NULL, valid_until DATE NULL, notes TEXT NULL,
        created_by VARCHAR(100) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
}
async function ensureReceiptUploads() {
    await dbRun(`CREATE TABLE IF NOT EXISTS receipt_uploads (
        id INTEGER PRIMARY KEY AUTOINCREMENT, file_path VARCHAR(255) NOT NULL,
        receipt_type VARCHAR(100) NULL, title VARCHAR(191) NULL, amount DECIMAL(12,2) NULL,
        cash_entry_id INTEGER NULL, ocr_text TEXT NULL, created_by VARCHAR(100) NULL,
        status VARCHAR(20) DEFAULT 'pending', employee_id INTEGER NULL,
        reviewed_by VARCHAR(100) NULL, reviewed_at VARCHAR(40) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`).catch(() => {});
    for (const col of ["status VARCHAR(20) DEFAULT 'pending'", 'employee_id INTEGER NULL',
                       'reviewed_by VARCHAR(100) NULL', 'reviewed_at VARCHAR(40) NULL',
                       'review_note TEXT NULL', 'delegate_reply TEXT NULL',
                       'original_file_path VARCHAR(255) NULL', 'supplier_name VARCHAR(191) NULL',
                       'purchase_date VARCHAR(20) NULL', 'delegate_note TEXT NULL',
                       'payment_method VARCHAR(30) NULL',
                       'linked_inspection_id INTEGER NULL', 'linked_item_id INTEGER NULL',
                       'linked_by VARCHAR(100) NULL', 'linked_at VARCHAR(40) NULL',
                       'linked_sale_price DECIMAL(12,2) NULL',
                       'reception_reject_reason TEXT NULL', 'reception_rejected_by VARCHAR(100) NULL',
                       'reception_rejected_at VARCHAR(40) NULL',
                       'proposed_inspection_id INTEGER NULL', 'proposed_by VARCHAR(100) NULL',
                       'proposed_at VARCHAR(40) NULL',
                       'daily_registered_by VARCHAR(100) NULL', 'daily_registered_at VARCHAR(40) NULL',
                       'daily_entry_date VARCHAR(20) NULL', 'expense_tab VARCHAR(20) NULL', 'expense_item_id INTEGER NULL',
                       'reception_accepted_by VARCHAR(100) NULL', 'reception_accepted_at VARCHAR(40) NULL',
                       'deleted_at VARCHAR(40) NULL', 'deleted_by VARCHAR(100) NULL']) {
        await dbRun(`ALTER TABLE receipt_uploads ADD COLUMN ${col}`).catch(() => {});
    }
    await dbRun(`CREATE TABLE IF NOT EXISTS receipt_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_id INTEGER NOT NULL,
        actor VARCHAR(100) NULL, action VARCHAR(40) NOT NULL, note TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`).catch(() => {});
}

// بنود مصاريف المندوب: عامة للورشة كلها (لا لكل مندوب) حتى يرى الاستقبال
// والأدمن البند نفسه الذي اختاره المندوب، ولكل بند تبويبه: قطع أو أخرى.
// تبويب الفاتورة يُحفظ معها، فتعديل اسم البند لاحقًا لا يكسر تصنيفها.
async function ensureDelegateExpenseItems() {
    await dbRun(`CREATE TABLE IF NOT EXISTS delegate_expense_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(100) NOT NULL,
        tab VARCHAR(20) NOT NULL DEFAULT 'other', sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1, is_system INTEGER NOT NULL DEFAULT 0,
        system_key VARCHAR(50) NULL, created_by VARCHAR(100) NULL,
        updated_by VARCHAR(100) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at VARCHAR(40) NULL)`).catch(() => {});
    await dbRun(`CREATE TABLE IF NOT EXISTS delegate_expense_item_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL,
        actor VARCHAR(100) NULL, action VARCHAR(30) NOT NULL, note TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`).catch(() => {});
    const defaults = [
        ['قطع سيارات', 'parts', 1, 'parts_cars'],
        ['مستلزمات', 'other', 1, 'supplies'],
        ['غداء', 'other', 2, 'food'],
        ['بنزين', 'other', 3, 'fuel'],
        ['أخرى', 'other', 4, 'other']
    ];
    for (const [name, tab, sort, key] of defaults) {
        const exists = await dbGet(`SELECT id FROM delegate_expense_items WHERE system_key = ?`, [key]).catch(() => null);
        if (!exists) await dbRun(`INSERT INTO delegate_expense_items (name, tab, sort_order, is_active, is_system, system_key)
            VALUES (?, ?, ?, 1, 1, ?)`, [name, tab, sort, key]).catch(() => {});
    }
}
const normalizeExpenseItemName = v => String(v || '').trim().replace(/\s+/g, ' ').replace(/[\u064B-\u0652\u0640]/g, '').toLowerCase();
function isPartsReceiptRow(row) {
    if (row && row.expense_tab) return row.expense_tab === 'parts';
    return /قطع سيارات|قطع غيار|فاتورة مورد|عرض سعر/.test(String((row && row.receipt_type) || ''));
}
async function delegateExpenseItemHistory(itemId, actor, action, note) {
    await dbRun(`INSERT INTO delegate_expense_item_history (item_id, actor, action, note) VALUES (?, ?, ?, ?)`,
        [itemId, actor || null, action, note || null]).catch(() => {});
}
async function receiptHistory(receiptId, actor, action, note) {
    await dbRun(`INSERT INTO receipt_history (receipt_id, actor, action, note) VALUES (?, ?, ?, ?)`,
        [receiptId, actor || null, action, note || null]).catch(() => {});
}
// يوم الرياض لفاتورة مصورة: created_at من CURRENT_TIMESTAMP بتوقيت UTC،
// فيُحوَّل لليوم المحلي حتى لا يُحرم المندوب حذف فاتورة أرسلها بعد منتصف الليل.
function receiptRiyadhDay(value) {
    if (!value) return null;
    let text = String(value).trim().replace(' ', 'T');
    if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(text)) text += 'Z';
    const d = new Date(text);
    if (isNaN(d)) return String(value).slice(0, 10);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function receiptDeleteBlock(row) {
    if (row.deleted_at) return 'الفاتورة محذوفة مسبقًا';
    if (row.linked_inspection_id) return `لا تُحذف: مسجلة في كرت عمل #${row.linked_inspection_id} كبند قطع وكالة، وحذفها يكسر مجموع الكرت. عدّل الربط أو راجع المدير لعكس البند بمسار واضح`;
    if (row.daily_registered_by || row.daily_entry_date) return 'لا تُحذف: سُجلت في الكرت اليومي والمصاريف ونُقصت من الصندوق، وحذفها يكسر الصندوق. راجع المدير لعكس القيد بمسار واضح';
    if (row.cash_entry_id || row.status === 'approved') return 'لا تُحذف: اعتُمد مصروفها وسُجل قيد صندوق، وحذفها يكسر المحاسبة. راجع المدير لعكس القيد بمسار واضح';
    return null;
}
function receiptCanDelete(req, row) {
    const role = normalizeRole(req.authUser && req.authUser.role);
    if (receiptDeleteBlock(row)) return { ok: false, reason: receiptDeleteBlock(row) };
    if (role === 'admin' || role === 'reception') return { ok: true, reason: null };
    if (role === 'technician') {
        const own = (row.employee_id != null && String(row.employee_id) === String(req.authUser && req.authUser.employee_id))
            || row.created_by === cashActor(req);
        if (!own) return { ok: false, reason: 'لا تُحذف: ليست فاتورتك' };
        if (receiptRiyadhDay(row.created_at) !== receiptRiyadhDay(new Date().toISOString()))
            return { ok: false, reason: 'لا تُحذف من المندوب إلا في نفس اليوم فقط بتوقيت الرياض؛ اطلب الحذف من الاستقبال أو الأدمن' };
        return { ok: true, reason: null };
    }
    return { ok: false, reason: 'صلاحية غير كافية لحذف الفاتورة المصورة' };
}
async function validateProposedJob(inspectionId) {
    if (!inspectionId) return null;
    const card = await dbGet(`SELECT * FROM inspections WHERE id = ?`, [inspectionId]);
    if (!card) { const e = new Error('كرت العمل المرتبط غير موجود'); e.status = 404; throw e; }
    if (isInvoiceLocked(card)) { const e = new Error('كرت العمل المرتبط مقفل كفاتورة، اختر كرتًا مفتوحًا أو أرسل دون ربط'); e.status = 409; throw e; }
    return card;
}
async function delegateExpenseWarnings(inspectionId) {
    await ensureReceiptUploads();
    return dbAll(`SELECT r.id, r.receipt_type, r.title, r.amount, r.status, r.created_by, r.created_at,
            r.linked_inspection_id, r.proposed_inspection_id, i.plate_number, i.customer_name
        FROM receipt_uploads r LEFT JOIN inspections i ON i.id = COALESCE(r.linked_inspection_id, r.proposed_inspection_id)
        WHERE (r.linked_inspection_id = ? OR (r.linked_inspection_id IS NULL AND r.proposed_inspection_id = ?))
          AND (r.status IS NULL OR r.status <> 'approved' OR r.cash_entry_id IS NULL)
        ORDER BY r.id`, [inspectionId, inspectionId]).catch(() => []);
}
app.get('/api/inspections/:id/delegate-expense-warning', async (req, res) => {
    try {
        const warnings = await delegateExpenseWarnings(Number(req.params.id));
        res.json({ success: true, delegate_expense_warning: warnings.length > 0, warnings,
            message: warnings.length ? 'يوجد فاتورة مندوب مرتبطة بهذا الكرت لم يعتمد المدير مصروفها بعد' : '' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.get('/api/receipts/job-search', async (req, res) => {
    try {
        const q = String(req.query.search || '').trim();
        const term = '%' + q + '%';
        const rows = await dbAll(`SELECT id, customer_name, plate_number, car_type, car_model, status, locked_at
            FROM inspections
            WHERE (locked_at IS NULL AND (status IS NULL OR status <> 'invoiced'))
              AND (? = '' OR CAST(id AS CHAR) LIKE ? OR customer_name LIKE ? OR plate_number LIKE ? OR customer_phone LIKE ?)
            ORDER BY id DESC LIMIT 30`, [q, term, term, term, term]);
        res.json({ jobs: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/receipts/upload', uploadDocument.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, message: 'اختر صورة الإيصال' });
        await ensureReceiptUploads(); await ensureDelegateExpenseItems();
        let receiptType = String(req.body.receipt_type || '').trim();
        let expenseTab = ['parts', 'other'].includes(req.body.expense_tab) ? req.body.expense_tab : null;
        let expenseItemId = Number(req.body.expense_item_id) || null;
        if (expenseItemId) {
            const item = await dbGet(`SELECT * FROM delegate_expense_items WHERE id = ? AND is_active = 1`, [expenseItemId]);
            if (!item) return res.status(400).json({ success: false, message: 'بند المصاريف المختار غير موجود أو معطّل، اختر بندًا آخر من إعدادات المندوب' });
            expenseTab = item.tab; receiptType = item.name;
        }
        if (!expenseTab) expenseTab = /قطع سيارات|قطع غيار|فاتورة مورد|عرض سعر/.test(receiptType) ? 'parts' : 'other';
        const isPartsReceipt = expenseTab === 'parts';
        const proposedJobId = isPartsReceipt ? (Number(req.body.proposed_inspection_id) || null) : null;
        const proposedCard = await validateProposedJob(proposedJobId);
        const proposedAt = proposedCard ? new Date().toISOString() : null;
        const filePath = 'uploads/documents/' + req.file.filename;
        const actor = cashActor(req);
        const r = await dbRun(`INSERT INTO receipt_uploads (file_path, receipt_type, title, amount, cash_entry_id, ocr_text, created_by, status, employee_id, supplier_name, purchase_date, delegate_note, payment_method, proposed_inspection_id, proposed_by, proposed_at, expense_tab, expense_item_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [filePath, receiptType || null,
             req.body.title || [receiptType, req.body.supplier_name].filter(Boolean).join(' — ') || null,
             Number(req.body.amount) || null, req.body.cash_entry_id || null,
             req.body.ocr_text || null, actor,
             (req.authUser && req.authUser.employee_id) || null,
             req.body.supplier_name || null, req.body.purchase_date || null,
             req.body.delegate_note || req.body.note || null, ['cash','card','transfer'].includes(req.body.payment_method) ? req.body.payment_method : 'card', proposedJobId, proposedCard ? actor : null, proposedAt, expenseTab, expenseItemId]);
        if (!isPartsReceipt) {
            const methodAr = { card: 'شبكة', cash: 'كاش', transfer: 'تحويل' }[req.body.payment_method] || 'شبكة';
            for (const recipient of ['admin', 'reception']) {
                await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                    VALUES (?, 0, 'مصروف مندوب آخر بانتظار التسجيل', ?, 'warning')`,
                    [recipient, `مصروف ${receiptType || 'أخرى'} #${r.lastID} من ${actor} بمبلغ ${Number(req.body.amount || 0).toFixed(2)} ريال شامل الضريبة، دفع ${methodAr}${req.body.supplier_name ? ' — ' + req.body.supplier_name : ''}. عاين الصورة وسجله في الكرت اليومي والمصاريف أو ارفض بسبب. #delegate-expense-${r.lastID}`]).catch(() => {});
            }
        } else {
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('admin', 0, 'صورة مندوب القطع بانتظار الاعتماد', ?, 'warning')`,
                [`${receiptType || 'صورة'} من ${actor}${req.body.title ? ': ' + req.body.title : ''}${proposedCard ? ` — مرتبطة بكرت #${proposedCard.id} لوحة ${proposedCard.plate_number || ''} ${proposedCard.customer_name || ''}` : ''} — راجعها في صفحة فواتير قطع الغيار المصورة من المندوب`]).catch(() => {});
        }
        if (proposedCard) {
            const incl = Number(req.body.amount) || 0;
            const exVat = incl ? Math.round((incl / 1.15) * 100) / 100 : 0;
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('reception', 0, 'مراجعة فاتورة مسجلة باسم كرت من المندوب', ?, 'warning')`,
                [`فاتورة مندوب #${r.lastID} من ${actor} مرتبطة بكرت #${proposedCard.id} لوحة ${proposedCard.plate_number || ''} ${proposedCard.customer_name || ''} — شامل الضريبة ${incl.toFixed(2)}، قبل الضريبة ${exVat.toFixed(2)}. عاين الصورة واقبل اعتماد التسجيل في الكرت أو ارفض بسبب. #delegate-receipt-${r.lastID}`]).catch(() => {});
        }
        await receiptHistory(r.lastID, actor, 'uploaded', (receiptType || '') + (proposedCard ? ` — مرتبطة بكرت #${proposedCard.id} لوحة ${proposedCard.plate_number || ''}` : ' — دون ربط بكرت'));
        res.json({ success: true, id: r.lastID, file_path: filePath, url: '/' + filePath, status: 'pending', is_parts: isPartsReceipt, expense_tab: expenseTab, expense_item_id: expenseItemId, receipt_type: receiptType, proposed_inspection_id: proposedJobId, proposed_plate_number: proposedCard ? proposedCard.plate_number : null });
    } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});
app.get('/api/receipts', async (req, res) => {
    try {
        await ensureReceiptUploads();
        const role = normalizeRole(req.authUser && req.authUser.role);
        let rows;
        if (role === 'technician') {
            rows = await dbAll(`SELECT r.*, i.customer_name AS linked_customer_name,
                    i.plate_number AS linked_plate_number, i.car_type AS linked_car_type,
                    i.car_model AS linked_car_model, p.customer_name AS proposed_customer_name,
                    p.plate_number AS proposed_plate_number, p.car_type AS proposed_car_type, p.car_model AS proposed_car_model
                FROM receipt_uploads r LEFT JOIN inspections i ON i.id = r.linked_inspection_id
                LEFT JOIN inspections p ON p.id = r.proposed_inspection_id
                WHERE r.deleted_at IS NULL AND (r.employee_id = ? OR r.created_by = ?) ORDER BY r.id DESC LIMIT 200`,
                [(req.authUser && req.authUser.employee_id) || -1, cashActor(req)]);
        } else {
            rows = await dbAll(`SELECT r.*, i.customer_name AS linked_customer_name,
                    i.plate_number AS linked_plate_number, i.car_type AS linked_car_type,
                    i.car_model AS linked_car_model, p.customer_name AS proposed_customer_name,
                    p.plate_number AS proposed_plate_number, p.car_type AS proposed_car_type, p.car_model AS proposed_car_model
                FROM receipt_uploads r LEFT JOIN inspections i ON i.id = r.linked_inspection_id
                LEFT JOIN inspections p ON p.id = r.proposed_inspection_id
                WHERE r.deleted_at IS NULL ORDER BY r.id DESC LIMIT 200`);
        }
        const hist = await dbAll(`SELECT * FROM receipt_history ORDER BY id ASC LIMIT 1000`).catch(() => []);
        rows.forEach(r => { r.history = hist.filter(h => h.receipt_id === r.id); const del = receiptCanDelete(req, r); r.can_delete = del.ok; r.delete_block_reason = del.reason; });
        res.json({ receipts: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// تسجيل فاتورة قطع مصورة من المندوب في كرت عمل: بند قطع وكالة قبل الضريبة فقط،
// ولا ينشئ مصروف صندوق؛ اعتماد المدير وحده يسجل مصروف المشتريات مرة واحدة.
app.post('/api/receipts/:id/register-to-job', async (req, res) => {
    try {
        const role = normalizeRole(req.authUser && req.authUser.role);
        if (role !== 'admin' && role !== 'reception') {
            return res.status(403).json({ success: false, message: 'صلاحية غير كافية: التسجيل في كرت العمل للاستقبال والمدير فقط' });
        }
        await ensureReceiptUploads();
        let inspectionId = Number(req.body && req.body.inspection_id) || null;
        const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
        const result = await withTransaction(async () => {
            const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [req.params.id]);
            if (!row) { const e = new Error('فاتورة المندوب غير موجودة'); e.status = 404; throw e; }
            inspectionId = inspectionId || Number(row.proposed_inspection_id) || null;
            if (!inspectionId) { const e = new Error('اختر كرت العمل أولًا'); e.status = 400; throw e; }
            if (row.linked_inspection_id) {
                const e = new Error(`هذه الفاتورة مسجلة مسبقًا في كرت عمل #${row.linked_inspection_id} بواسطة ${row.linked_by || 'الاستقبال'}، ولا تُسجل مرتين`);
                e.status = 409; e.code = 'RECEIPT_ALREADY_LINKED'; throw e;
            }
            if (row.status === 'rejected' || row.status === 'reception_rejected') { const e = new Error('الفاتورة مرفوضة، لا تُسجل في كرت عمل قبل رد المندوب وتصحيحها'); e.status = 409; throw e; }
            if (!isPartsReceiptRow(row) && !/قطع|مورد/.test(String(row.receipt_type || '') + ' ' + String(row.title || ''))) {
                const e = new Error('هذه ليست فاتورة قطع غيار، فلا تُسجل كبند قطع في كرت العمل'); e.status = 400; throw e;
            }
            const card = await dbGet(`SELECT * FROM inspections WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [inspectionId]);
            if (!card) { const e = new Error('كرت العمل غير موجود'); e.status = 404; throw e; }
            if (isInvoiceLocked(card)) { const e = new Error('كرت العمل مقفل كفاتورة، اختر كرتًا مفتوحًا'); e.status = 409; throw e; }
            const purchaseAmount = r2(row.amount);
            // فاتورة المندوب شاملة الضريبة، وبنود كرت العمل قبلها: يُضاف
            // قبل الضريبة فقط حتى لا تُدبل عند التقفيل. نسبة النظام 15%.
            const vatRate = vatRateFor('standard');
            const salePrice = purchaseAmount > 0 ? r2(purchaseAmount / (1 + vatRate)) : 0;
            if (!(salePrice > 0)) { const e = new Error('مبلغ فاتورة المندوب الشامل للضريبة مطلوب قبل تسجيلها في الكرت'); e.status = 400; throw e; }
            const vatAdd = r2(purchaseAmount - salePrice);
            const description = String((req.body && req.body.description) || '').trim()
                || [row.title || 'قطع غيار من المندوب', row.supplier_name ? '— ' + row.supplier_name : '', `(فاتورة مندوب #${row.id})`].join(' ').trim();
            const item = { category: 'قطع وكالة', service_description: description, quantity: 1,
                price: salePrice, item_type: 'parts' };
            const ins = await dbRun(`INSERT INTO inspection_items
                (inspection_id, category, service_description, quantity, price, total, item_type, work_type, technician_id, line_discount, part_id, vat_category, vat_exemption_reason)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [inspectionId, item.category, item.service_description, 1, salePrice, salePrice,
                 item.item_type, null, null, 0, null, cleanVatCategory(null), null]);
            const newFinal = r2((Number(card.final_amount) || 0) + salePrice + vatAdd);
            await dbRun(`UPDATE inspections SET total_amount = ?, vat_amount = ?, final_amount = ?, remaining_amount = ? WHERE id = ?`,
                [r2((Number(card.total_amount) || 0) + salePrice),
                 r2((Number(card.vat_amount) || 0) + vatAdd), newFinal,
                 r2(Math.max(0, newFinal - (Number(card.paid_amount) || 0))), inspectionId]);
            const linkedAt = new Date().toISOString();
            await dbRun(`UPDATE receipt_uploads SET linked_inspection_id = ?, linked_item_id = ?,
                linked_by = ?, linked_at = ?, linked_sale_price = ?, proposed_inspection_id = ?,
                reception_accepted_by = ?, reception_accepted_at = ? WHERE id = ?`,
                [inspectionId, ins.lastID, cashActor(req), linkedAt, salePrice, inspectionId, cashActor(req), linkedAt, row.id]);
            if (row.employee_id) {
                await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                    VALUES ('employee', ?, 'قُبلت فاتورتك من الاستقبال', ?, 'info')`,
                    [row.employee_id, `فاتورة القطع #${row.id} مقبول من الاستقبال: سجلها ${cashActor(req)} في كرت عمل #${inspectionId} كبند قطع وكالة قبل الضريبة ${salePrice} ريال. اعتماد مصروف الشراء من المدير خطوة منفصلة`]).catch(() => {});
            }
            await receiptHistory(row.id, cashActor(req), 'linked_to_job',
                `كرت عمل #${inspectionId} — بند قطع وكالة: شامل ${purchaseAmount}، قبل الضريبة ${salePrice}، الضريبة ${vatAdd}`);
            return { receipt_id: row.id, inspection_id: inspectionId, item_id: ins.lastID,
                sale_price: salePrice, vat: vatAdd, final_amount: newFinal, linked_at: linkedAt };
        });
        res.json({ success: true, ...result,
            message: `سُجلت الفاتورة في كرت عمل #${result.inspection_id} كبند قطع وكالة قبل الضريبة، دون مصروف صندوق جديد` });
    } catch (e) { res.status(e.status || 500).json({ success: false, code: e.code || null, message: e.message }); }
});


// تعديل ربط فاتورة المندوب بكرت آخر إن أخطأ المندوب: قبل التسجيل يغيّر
// الربط المقترح فقط، وبعده ينقل البند نفسه بين كرتين مفتوحين دون تكرار.
async function moveRegisteredReceiptItem(row, target, actor) {
    const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
    const source = await dbGet(`SELECT * FROM inspections WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [row.linked_inspection_id]);
    if (!source) { const e = new Error('الكرت الخاطئ غير موجود'); e.status = 404; throw e; }
    if (isInvoiceLocked(source)) {
        const e = new Error('الكرت الخاطئ مقفل كفاتورة، فلا يُنقل البند بصمت؛ يحتاج مراجعة مدير وإشعار دائن أو تصحيح فاتورة بحسب النظام');
        e.status = 409; e.code = 'SOURCE_JOB_LOCKED'; throw e;
    }
    const item = await dbGet(`SELECT * FROM inspection_items WHERE id = ? AND inspection_id = ?`, [row.linked_item_id, source.id]);
    if (!item) { const e = new Error('بند القطعة المسجل غير موجود في الكرت الخاطئ'); e.status = 409; throw e; }
    const salePrice = r2(row.linked_sale_price || item.total || item.price);
    const vatAdd = r2((Number(row.amount) || 0) - salePrice);
    await dbRun(`UPDATE inspection_items SET inspection_id = ? WHERE id = ?`, [target.id, item.id]);
    const adjust = async (card, sign) => {
        const total = r2((Number(card.total_amount) || 0) + sign * salePrice);
        const vat = r2((Number(card.vat_amount) || 0) + sign * vatAdd);
        const finalAmount = r2((Number(card.final_amount) || 0) + sign * (salePrice + vatAdd));
        await dbRun(`UPDATE inspections SET total_amount = ?, vat_amount = ?, final_amount = ?, remaining_amount = ? WHERE id = ?`,
            [total, vat, finalAmount, r2(Math.max(0, finalAmount - (Number(card.paid_amount) || 0))), card.id]);
    };
    await adjust(source, -1);
    await adjust(target, 1);
    return { source, item, salePrice, vatAdd };
}
app.post('/api/receipts/:id/change-job-link', async (req, res) => {
    try {
        const role = normalizeRole(req.authUser && req.authUser.role);
        if (role !== 'admin' && role !== 'reception') {
            return res.status(403).json({ success: false, message: 'صلاحية غير كافية: تعديل ربط القطعة للاستقبال والمدير فقط' });
        }
        await ensureReceiptUploads();
        const rawTarget = req.body && req.body.inspection_id;
        const targetId = rawTarget === null || rawTarget === '' || rawTarget === 0 ? null : Number(rawTarget);
        const result = await withTransaction(async () => {
            const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [req.params.id]);
            if (!row) { const e = new Error('فاتورة المندوب غير موجودة'); e.status = 404; throw e; }
            const beforeId = Number(row.linked_inspection_id || row.proposed_inspection_id) || null;
            const beforeCard = beforeId ? await dbGet(`SELECT * FROM inspections WHERE id = ?`, [beforeId]) : null;
            if (beforeId === targetId) return { unchanged: true, receipt_id: row.id, inspection_id: targetId };
            if (row.linked_inspection_id && !targetId) {
                const e = new Error('الفاتورة مسجلة في كرت، فاختر الكرت الصحيح لنقل البند إليه ولا تتركها دون ربط');
                e.status = 400; throw e;
            }
            let target = null;
            if (targetId) {
                target = await dbGet(`SELECT * FROM inspections WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [targetId]);
                if (!target) { const e = new Error('الكرت الصحيح غير موجود'); e.status = 404; throw e; }
                if (isInvoiceLocked(target)) {
                    const e = new Error('الكرت الصحيح مقفل كفاتورة، اختر كرتًا مفتوحًا أو راجع المدير لتصحيح الفاتورة');
                    e.status = 409; e.code = 'TARGET_JOB_LOCKED'; throw e;
                }
            }
            const actor = cashActor(req), at = new Date().toISOString();
            let moved = null;
            if (row.linked_inspection_id) {
                moved = await moveRegisteredReceiptItem(row, target, actor);
                await dbRun(`UPDATE receipt_uploads SET linked_inspection_id = ?, proposed_inspection_id = ?,
                    proposed_by = ?, proposed_at = ? WHERE id = ?`, [targetId, targetId, actor, at, row.id]);
            } else {
                await dbRun(`UPDATE receipt_uploads SET proposed_inspection_id = ?, proposed_by = ?, proposed_at = ? WHERE id = ?`,
                    [targetId, targetId ? actor : null, targetId ? at : null, row.id]);
            }
            const beforeText = beforeCard ? `كرت #${beforeCard.id} لوحة ${beforeCard.plate_number || ''} ${beforeCard.customer_name || ''}` : 'دون ربط';
            const afterText = target ? `كرت #${target.id} لوحة ${target.plate_number || ''} ${target.customer_name || ''}` : 'دون ربط';
            await receiptHistory(row.id, actor, 'job_link_changed',
                `قبل: كرت ${beforeText} — بعد: كرت ${afterText}${moved ? ` — نُقل البند نفسه #${moved.item.id} قبل الضريبة ${moved.salePrice} دون مصروف جديد` : ''}`);
            if (row.employee_id) {
                await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                    VALUES ('employee', ?, 'عُدّل ربط فاتورتك', ?, 'info')`,
                    [row.employee_id, `فاتورة القطع #${row.id}: كان الربط ${beforeText}، وأصبح ${afterText} بواسطة ${actor}`]).catch(() => {});
            }
            return { receipt_id: row.id, before_inspection_id: beforeId, inspection_id: targetId,
                plate_number: target ? target.plate_number : null, moved_item_id: moved ? moved.item.id : null };
        });
        res.json({ success: true, ...result,
            message: result.unchanged ? 'الربط كما هو دون تغيير' : 'عُدّل ربط القطعة وأُشعر المندوب، دون تكرار مبلغ أو مصروف' });
    } catch (e) { res.status(e.status || 500).json({ success: false, code: e.code || null, message: e.message }); }
});

// تسجيل مصروف مندوب آخر (مستلزمات/غداء/بنزين/أخرى) في الكرت اليومي:
// قيد صندوق واحد حسب البند وطريقة الدفع، ويظهر تلقائيًا في الكرت اليومي
// لأنه يقرأ قيود الصندوق. هذا هو الاعتماد نفسه، فلا ينشئ اعتماد الأدمن
// اللاحق قيدًا ثانيًا لوجود cash_entry_id.
app.post('/api/receipts/:id/register-other-expense', async (req, res) => {
    try {
        const role = normalizeRole(req.authUser && req.authUser.role);
        if (role !== 'admin' && role !== 'reception') {
            return res.status(403).json({ success: false, message: 'صلاحية غير كافية: تسجيل مصاريف المندوب الأخرى للاستقبال والمدير فقط' });
        }
        await ensureReceiptUploads(); await ensureCashBoxInitialized();
        const result = await withTransaction(async () => {
            const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?${isMySQL ? ' FOR UPDATE' : ''}`, [req.params.id]);
            if (!row) { const e = new Error('مصروف المندوب غير موجود'); e.status = 404; throw e; }
            if (isPartsReceiptRow(row)) {
                const e = new Error('هذه فاتورة قطع غيار، وتُسجل من تبويب قطع الغيار في كرت العمل لا كمصروف آخر'); e.status = 400; throw e;
            }
            if (row.cash_entry_id) {
                const e = new Error(`هذا المصروف مسجل مسبقًا في الكرت اليومي والمصاريف بواسطة ${row.daily_registered_by || row.reviewed_by || 'المدير'}، ولا يُسجل مرتين`);
                e.status = 409; e.code = 'EXPENSE_ALREADY_REGISTERED'; throw e;
            }
            if (row.status === 'rejected' || row.status === 'reception_rejected') {
                const e = new Error('المصروف مرفوض، لا يُسجل قبل رد المندوب وتصحيحه'); e.status = 409; throw e;
            }
            const amount = cashRound(row.amount);
            if (!(amount > 0)) { const e = new Error('مبلغ المصروف الشامل مطلوب قبل تسجيله'); e.status = 400; throw e; }
            const method = ['cash', 'card', 'transfer'].includes(row.payment_method) ? row.payment_method : 'card';
            const expenseCategory = String(row.receipt_type || 'أخرى').trim() || 'أخرى';
            const wantedDate = /^\d{4}-\d{2}-\d{2}$/.test(row.purchase_date || '') ? row.purchase_date : cashToday();
            const entryDate = (await closedDayRow(wantedDate)) ? cashToday() : wantedDate;
            const actor = cashActor(req), at = new Date().toISOString();
            const cashEntryId = await insertCashEntry({
                entry_type: 'expense', payment_method: method, signed_amount: -amount,
                account: CASH_METHOD_ACCOUNT[method] || 'card_pending',
                category: expenseCategory,
                description: 'مصروف مندوب: ' + (row.title || expenseCategory) + (row.supplier_name ? ' — ' + row.supplier_name : ''),
                created_by: row.created_by || actor, approved_by: actor,
                entry_date: entryDate, reference_type: 'receipt_upload', reference_id: row.id,
                note: [row.delegate_note, entryDate !== wantedDate ? 'تاريخ الفاتورة ' + wantedDate : ''].filter(Boolean).join(' | ') || null
            });
            await dbRun(`UPDATE receipt_uploads SET status = 'approved', cash_entry_id = ?,
                reviewed_by = ?, reviewed_at = ?, daily_registered_by = ?, daily_registered_at = ?,
                daily_entry_date = ? WHERE id = ?`,
                [cashEntryId, actor, at, actor, at, entryDate, row.id]);
            await receiptHistory(row.id, actor, 'daily_expense_registered',
                `سُجل في الكرت اليومي والمصاريف بتاريخ ${entryDate} — بند ${expenseCategory} — دفع ${method} — مبلغ شامل ${amount} — قيد صندوق #${cashEntryId}`);
            if (row.employee_id) {
                await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                    VALUES ('employee', ?, 'سُجل مصروفك في الكرت اليومي', ?, 'info')`,
                    [row.employee_id, `مصروف ${expenseCategory} #${row.id} بمبلغ ${amount.toFixed(2)} ريال سجله ${actor} في الكرت اليومي والمصاريف`]).catch(() => {});
            }
            return { receipt_id: row.id, cash_entry_id: cashEntryId, entry_date: entryDate,
                category: expenseCategory, payment_method: method, amount, registered_by: actor, registered_at: at };
        });
        res.json({ success: true, ...result,
            message: `سُجل المصروف في الكرت اليومي والمصاريف ونُقص من الصندوق حسب بند ${result.category} وطريقة الدفع، مرة واحدة فقط` });
    } catch (e) { res.status(e.status || 500).json({ success: false, code: e.code || null, message: e.message }); }
});

// رفض الاستقبال لفاتورة قطع المندوب: حالة مستقلة عن رفض المدير، بسبب
// إلزامي يصل للمندوب، ولا يلغي اعتماد مصروف صندوق تم بموافقة المدير.
app.post('/api/receipts/:id/reception-reject', async (req, res) => {
    try {
        const role = normalizeRole(req.authUser && req.authUser.role);
        if (role !== 'admin' && role !== 'reception') {
            return res.status(403).json({ success: false, message: 'صلاحية غير كافية: رفض الفاتورة للاستقبال والمدير فقط' });
        }
        const reason = String((req.body && req.body.reason) || '').trim();
        if (!reason) return res.status(400).json({ success: false, message: 'سبب رفض الاستقبال مطلوب حتى يعرف المندوب ما يصححه' });
        await ensureReceiptUploads();
        const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'فاتورة المندوب غير موجودة' });
        if (row.status === 'approved' || row.cash_entry_id) {
            return res.status(409).json({ success: false, message: 'الفاتورة معتمدة من المدير وسُجل مصروفها، فلا يستطيع الاستقبال إلغاء اعتماد مصروف تم؛ راجع المدير لعكس القيد بمسار واضح' });
        }
        if (row.linked_inspection_id) {
            return res.status(409).json({ success: false, message: `الفاتورة مسجلة في كرت عمل #${row.linked_inspection_id}، فلا تُرفض من الاستقبال قبل مراجعة المدير للبند المسجل` });
        }
        if (row.status === 'reception_rejected') {
            return res.status(409).json({ success: false, message: 'الفاتورة مرفوضة من الاستقبال مسبقًا وبانتظار رد المندوب' });
        }
        const at = new Date().toISOString();
        await dbRun(`UPDATE receipt_uploads SET status = 'reception_rejected',
            reception_reject_reason = ?, reception_rejected_by = ?, reception_rejected_at = ? WHERE id = ?`,
            [reason, cashActor(req), at, row.id]);
        await receiptHistory(row.id, cashActor(req), 'reception_rejected', reason);
        if (row.employee_id) {
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('employee', ?, 'رفض الاستقبال فاتورتك', ?, 'warning')`,
                [row.employee_id, `فاتورة ${row.receipt_type || 'قطع'} #${row.id}${row.title ? ': ' + row.title : ''} — السبب: ${reason}. رد وصحح ثم أعد الإرسال من صفحة المندوب`]).catch(() => {});
        }
        res.json({ success: true, id: row.id, status: 'reception_rejected',
            message: 'رُفضت الفاتورة من الاستقبال ووصل السبب للمندوب' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/receipts/:id/review', async (req, res) => {
    try {
        await ensureReceiptUploads();
        const status = req.body && req.body.status === 'approved' ? 'approved'
            : req.body && req.body.status === 'rejected' ? 'rejected' : null;
        if (!status) return res.status(400).json({ success: false, message: 'الحالة يجب أن تكون اعتمادًا أو رفضًا' });
        const note = String((req.body && req.body.note) || '').trim();
        if (status === 'rejected' && !note) return res.status(400).json({ success: false, message: 'سبب الرفض مطلوب حتى يعرف المندوب ما يصححه' });
        const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'الصورة غير موجودة' });
        let cashEntryId = row.cash_entry_id || null;
        if (status === 'approved' && !cashEntryId && Number(row.amount) > 0) {
            await ensureCashBoxInitialized();
            const method = ['cash', 'card', 'transfer'].includes(row.payment_method) ? row.payment_method : 'cash';
            const wantedDate = /^\d{4}-\d{2}-\d{2}$/.test(row.purchase_date || '') ? row.purchase_date : cashToday();
            const entryDate = (await closedDayRow(wantedDate)) ? cashToday() : wantedDate;
            cashEntryId = await insertCashEntry({
                entry_type: 'expense', payment_method: method, signed_amount: -Number(row.amount),
                account: CASH_METHOD_ACCOUNT[method] || 'cash',
                category: row.receipt_type || 'مشتريات',
                description: 'فاتورة مشتريات معتمدة: ' + (row.title || row.receipt_type || 'مشتريات') + (row.supplier_name ? ' — ' + row.supplier_name : ''),
                created_by: row.created_by || cashActor(req), approved_by: cashActor(req),
                entry_date: entryDate, reference_type: 'receipt_upload', reference_id: row.id,
                note: [row.delegate_note, entryDate !== wantedDate ? 'تاريخ الفاتورة ' + wantedDate : ''].filter(Boolean).join(' | ') || null
            });
        }
        const reviewedAt = new Date().toISOString();
        await dbRun(`UPDATE receipt_uploads SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?, cash_entry_id = ?,
            daily_registered_by = COALESCE(daily_registered_by, ?), daily_registered_at = COALESCE(daily_registered_at, ?)
            WHERE id = ?`,
            [status, cashActor(req), reviewedAt, note || row.review_note || null, cashEntryId,
             status === 'approved' && cashEntryId ? cashActor(req) : null,
             status === 'approved' && cashEntryId ? reviewedAt : null, req.params.id]);
        await receiptHistory(req.params.id, cashActor(req), status, note || null);
        if (row.employee_id) {
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('employee', ?, ?, ?, 'info')`,
                [row.employee_id, status === 'approved' ? 'اعتُمدت صورتك' : 'رُفضت صورتك',
                 `${row.receipt_type || 'الصورة'}${row.title ? ': ' + row.title : ''} — ${status === 'approved' ? 'اعتمدها المدير' : 'رفضها المدير'}${note ? ': ' + note : ''}`]).catch(() => {});
        }
        res.json({ success: true, id: Number(req.params.id), status });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/receipts/:id', async (req, res) => {
    try {
        await ensureReceiptUploads();
        const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'الصورة غير موجودة' });
        const b = req.body || {};
        await dbRun(`UPDATE receipt_uploads SET receipt_type = ?, title = ?, amount = ?, review_note = ?,
                supplier_name = ?, purchase_date = ?, delegate_note = ?, payment_method = ? WHERE id = ?`,
            [b.receipt_type != null ? b.receipt_type : row.receipt_type,
             b.title != null ? b.title : row.title,
             b.amount != null && b.amount !== '' ? Number(b.amount) : row.amount,
             b.note != null ? String(b.note) : row.review_note,
             b.supplier_name != null ? b.supplier_name : row.supplier_name,
             b.purchase_date != null ? b.purchase_date : row.purchase_date,
             b.delegate_note != null ? b.delegate_note : row.delegate_note,
             b.payment_method != null ? b.payment_method : row.payment_method, req.params.id]);
        await receiptHistory(req.params.id, cashActor(req), 'edited', b.note || null);
        res.json({ success: true, id: Number(req.params.id) });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
// حذف آمن للفاتورة المصورة: الاستقبال والأدمن كل الأيام، والمندوب فواتيره
// في نفس اليوم فقط بتوقيت الرياض. حذف ناعم بسجل وإشعار، ولا حذف لمقيدة محاسبيًا.
app.delete('/api/receipts/:id', async (req, res) => {
    try {
        await ensureReceiptUploads();
        const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'فاتورة المندوب غير موجودة' });
        const del = receiptCanDelete(req, row);
        if (!del.ok) return res.status(409).json({ success: false, code: 'RECEIPT_DELETE_BLOCKED', message: del.reason });
        const actor = cashActor(req), at = new Date().toISOString();
        const role = normalizeRole(req.authUser && req.authUser.role);
        await dbRun(`UPDATE receipt_uploads SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL`, [at, actor, row.id]);
        await receiptHistory(row.id, actor, 'deleted', `حذف ${role === 'technician' ? 'المندوب' : role === 'reception' ? 'الاستقبال' : 'الأدمن'} فاتورة ${row.receipt_type || ''} #${row.id} بمبلغ ${Number(row.amount || 0).toFixed(2)} ريال`);
        if (role === 'technician') {
            for (const recipient of ['admin', 'reception']) {
                await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                    VALUES (?, 0, 'حذف المندوب فاتورة مصورة', ?, 'info')`,
                    [recipient, `حذف ${actor} فاتورة ${row.receipt_type || 'مصورة'} #${row.id} بمبلغ ${Number(row.amount || 0).toFixed(2)} ريال في نفس يوم إرسالها`]).catch(() => {});
            }
        } else if (row.employee_id) {
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('employee', ?, 'حُذفت فاتورتك المصورة', ?, 'warning')`,
                [row.employee_id, `حذف ${actor} فاتورة ${row.receipt_type || 'مصورة'} #${row.id} بمبلغ ${Number(row.amount || 0).toFixed(2)} ريال من قائمة فواتير المندوب`]).catch(() => {});
        }
        res.json({ success: true, id: row.id, deleted_at: at, deleted_by: actor,
            message: 'حُذفت الفاتورة المصورة من القائمة مع حفظ سجل الحذف وإشعار الطرف الآخر' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/receipts/:id/reply', uploadDocument.single('file'), async (req, res) => {
    try {
        await ensureReceiptUploads();
        const row = await dbGet(`SELECT * FROM receipt_uploads WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'الصورة غير موجودة' });
        const role = normalizeRole(req.authUser && req.authUser.role);
        const own = row.employee_id != null && String(row.employee_id) === String(req.authUser && req.authUser.employee_id);
        if (role === 'technician' && !own && row.created_by !== cashActor(req)) {
            return res.status(403).json({ success: false, message: 'صلاحية غير كافية: دورك لا يسمح بهذه العملية' });
        }
        const note = String((req.body && req.body.note) || '').trim();
        if (!note && !req.file) return res.status(400).json({ success: false, message: 'اكتب ردك أو ارفع صورة معدلة' });
        const newPath = req.file ? 'uploads/documents/' + req.file.filename : row.file_path;
        await dbRun(`UPDATE receipt_uploads SET status = 'pending', delegate_reply = ?, file_path = ?,
            original_file_path = COALESCE(original_file_path, ?),
            title = ?, amount = ?, supplier_name = ?, purchase_date = ?,
            delegate_note = ?, payment_method = ?, reception_reject_reason = NULL,
            reception_rejected_by = NULL, reception_rejected_at = NULL WHERE id = ?`,
            [note || row.delegate_reply, newPath, row.file_path,
             (req.body && req.body.title) || row.title,
             req.body && req.body.amount ? Number(req.body.amount) : row.amount,
             (req.body && req.body.supplier_name) || row.supplier_name,
             (req.body && req.body.purchase_date) || row.purchase_date,
             (req.body && req.body.delegate_note) || row.delegate_note,
             (req.body && req.body.payment_method) || row.payment_method, req.params.id]);
        await receiptHistory(req.params.id, cashActor(req), 'replied', note || 'صورة معدلة');
        const replyIsParts = isPartsReceiptRow(row);
        if (replyIsParts) {
            await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('admin', 0, 'صورة مندوب القطع بانتظار الاعتماد', ?, 'warning')`,
                [`رد ${cashActor(req)} على الرفض وأعاد الإرسال${note ? ': ' + note : ''} — راجعها في صفحة فواتير قطع الغيار المصورة من المندوب`]).catch(() => {});
        } else {
            for (const recipient of ['admin', 'reception']) {
                await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                    VALUES (?, 0, 'مصروف مندوب آخر بانتظار التسجيل', ?, 'warning')`,
                    [recipient, `رد ${cashActor(req)} على رفض مصروف ${row.receipt_type || 'أخرى'} #${row.id} وأعاد الإرسال${note ? ': ' + note : ''}. عاين الصورة وسجله في الكرت اليومي والمصاريف أو ارفض بسبب. #delegate-expense-${row.id}`]).catch(() => {});
            }
        }
        res.json({ success: true, id: Number(req.params.id), status: 'pending' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
const normalizeSupplierName = value => String(value || '').trim().replace(/\s+/g, ' ').replace(/[\u064B-\u0652\u0640]/g, '').toLowerCase();
app.get('/api/suppliers', async (req, res) => {
    try {
        await ensureSupplierTables(); await ensureReceiptUploads();
        res.json({ suppliers: await dbAll(`SELECT s.*,
            (SELECT COUNT(*) FROM receipt_uploads r WHERE TRIM(r.supplier_name) = TRIM(s.name)) AS usage_count
            FROM suppliers s ORDER BY usage_count DESC, s.name`) });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/suppliers', async (req, res) => {
    try {
        await ensureSupplierTables();
        const name = String((req.body && req.body.name) || '').trim().replace(/\s+/g, ' ');
        if (!name) return res.status(400).json({ success: false, message: 'اسم المورد مطلوب' });
        const existingSupplier = (await dbAll(`SELECT * FROM suppliers`))
            .find(s => normalizeSupplierName(s.name) === normalizeSupplierName(name));
        if (existingSupplier) return res.json({ success: true, id: existingSupplier.id, name: existingSupplier.name, already_exists: true });
        const r = await dbRun(`INSERT INTO suppliers (name, phone, notes) VALUES (?, ?, ?)`,
            [name, req.body.phone || null, req.body.notes || null]);
        res.json({ success: true, id: r.lastID, name, already_exists: false });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.put('/api/suppliers/:id', async (req, res) => {
    try {
        await ensureSupplierTables();
        const row = await dbGet(`SELECT * FROM suppliers WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'المورد غير موجود' });
        const name = String((req.body && req.body.name) || row.name).trim().replace(/\s+/g, ' ');
        if (!name) return res.status(400).json({ success: false, message: 'اسم المورد مطلوب' });
        const dup = (await dbAll(`SELECT * FROM suppliers WHERE id <> ?`, [req.params.id]))
            .find(x => normalizeSupplierName(x.name) === normalizeSupplierName(name));
        if (dup) return res.status(409).json({ success: false, message: 'يوجد مورد آخر بالاسم نفسه، فلا يتكرر المورد' });
        await dbRun(`UPDATE suppliers SET name = ?, phone = ?, notes = ? WHERE id = ?`,
            [name, req.body.phone != null ? req.body.phone : row.phone,
             req.body.notes != null ? req.body.notes : row.notes, req.params.id]);
        res.json({ success: true, id: Number(req.params.id), name });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
// بنود مصاريف المندوب العامة للورشة: المندوب والأدمن يضيفان ويعدلان،
// والاستقبال يراها، والفني العادي لا يصلها أصلًا من قائمة السماح.
function canManageDelegateItems(req) {
    const role = normalizeRole(req.authUser && req.authUser.role);
    return role === 'admin' || (role === 'technician' && req.authUser && req.authUser.cmp);
}
app.get('/api/delegate-expense-items', async (req, res) => {
    try {
        await ensureDelegateExpenseItems();
        const includeInactive = req.query.include_inactive === '1';
        const items = await dbAll(`SELECT * FROM delegate_expense_items
            ${includeInactive ? '' : 'WHERE is_active = 1'}
            ORDER BY tab, sort_order, id`);
        const history = await dbAll(`SELECT * FROM delegate_expense_item_history ORDER BY id DESC LIMIT 100`).catch(() => []);
        res.json({ items, history });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/delegate-expense-items', async (req, res) => {
    try {
        if (!canManageDelegateItems(req)) return res.status(403).json({ success: false, message: 'صلاحية غير كافية: بنود مصاريف المندوب للمندوب والمدير فقط' });
        await ensureDelegateExpenseItems();
        const name = String((req.body && req.body.name) || '').trim().replace(/\s+/g, ' ');
        const tab = req.body && req.body.tab === 'parts' ? 'parts' : req.body && req.body.tab === 'other' ? 'other' : null;
        if (!name) return res.status(400).json({ success: false, message: 'اسم بند المصاريف مطلوب' });
        if (!tab) return res.status(400).json({ success: false, message: 'اختر مكان البند: تبويب قطع الغيار أو تبويب المصاريف الأخرى' });
        const dup = (await dbAll(`SELECT * FROM delegate_expense_items WHERE tab = ? AND is_active = 1`, [tab]))
            .find(x => normalizeExpenseItemName(x.name) === normalizeExpenseItemName(name));
        if (dup) return res.status(409).json({ success: false, message: 'يوجد بند بالاسم نفسه في هذا التبويب، فلا يتكرر' });
        const sort = Number(req.body.sort_order) || ((await dbGet(
            `SELECT COALESCE(MAX(sort_order),0) AS m FROM delegate_expense_items WHERE tab = ?`, [tab])).m + 1);
        const r = await dbRun(`INSERT INTO delegate_expense_items (name, tab, sort_order, is_active, is_system, created_by, updated_by, updated_at)
            VALUES (?, ?, ?, 1, 0, ?, ?, ?)`, [name, tab, sort, cashActor(req), cashActor(req), new Date().toISOString()]);
        await delegateExpenseItemHistory(r.lastID, cashActor(req), 'created',
            `أُضيف بند «${name}» في ${tab === 'parts' ? 'تبويب قطع الغيار' : 'تبويب المصاريف الأخرى'}`);
        res.json({ success: true, id: r.lastID, name, tab, sort_order: sort,
            message: `أُضيف بند «${name}» وسيظهر زره في ${tab === 'parts' ? 'تبويب قطع الغيار' : 'تبويب المصاريف الأخرى'}` });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/delegate-expense-items/:id', async (req, res) => {
    try {
        if (!canManageDelegateItems(req)) return res.status(403).json({ success: false, message: 'صلاحية غير كافية: بنود مصاريف المندوب للمندوب والمدير فقط' });
        await ensureDelegateExpenseItems();
        const row = await dbGet(`SELECT * FROM delegate_expense_items WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'بند المصاريف غير موجود' });
        const b = req.body || {};
        const name = b.name != null ? String(b.name).trim().replace(/\s+/g, ' ') : row.name;
        const tab = b.tab === 'parts' || b.tab === 'other' ? b.tab : row.tab;
        const sort = b.sort_order != null && b.sort_order !== '' ? Number(b.sort_order) : row.sort_order;
        const active = b.is_active != null ? (b.is_active ? 1 : 0) : row.is_active;
        if (!name) return res.status(400).json({ success: false, message: 'اسم بند المصاريف مطلوب' });
        // البند الأساسي لقطع السيارات لا يُنقل ولا يُعطّل حتى لا ينكسر مسار
        // قطع وكالة والضريبة واعتماد الاستقبال؛ اسمه وترتيبه قابلان للتعديل.
        if (row.system_key === 'parts_cars' && (tab !== 'parts' || !active)) {
            return res.status(409).json({ success: false, message: 'بند قطع السيارات الأساسي لا يُنقل من تبويب قطع الغيار ولا يُعطّل، ويمكنك تعديل اسمه وترتيبه فقط' });
        }
        const dup = (await dbAll(`SELECT * FROM delegate_expense_items WHERE tab = ? AND is_active = 1 AND id <> ?`, [tab, req.params.id]))
            .find(x => normalizeExpenseItemName(x.name) === normalizeExpenseItemName(name));
        if (active && dup) return res.status(409).json({ success: false, message: 'يوجد بند آخر بالاسم نفسه في هذا التبويب، فلا يتكرر' });
        await dbRun(`UPDATE delegate_expense_items SET name = ?, tab = ?, sort_order = ?, is_active = ?,
            updated_by = ?, updated_at = ? WHERE id = ?`,
            [name, tab, sort, active, cashActor(req), new Date().toISOString(), req.params.id]);
        await delegateExpenseItemHistory(row.id, cashActor(req), 'edited',
            `قبل: «${row.name}» في ${row.tab === 'parts' ? 'قطع الغيار' : 'المصاريف الأخرى'} ترتيب ${row.sort_order} ${row.is_active ? 'مفعّل' : 'معطّل'} — بعد: «${name}» في ${tab === 'parts' ? 'قطع الغيار' : 'المصاريف الأخرى'} ترتيب ${sort} ${active ? 'مفعّل' : 'معطّل'} — الفواتير السابقة لم تتغير`);
        res.json({ success: true, id: Number(req.params.id), name, tab, sort_order: sort, is_active: active,
            message: 'حُفظ تعديل البند، والفواتير السابقة المرتبطة به لم تتغير' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/supplier-quotes', async (req, res) => {
    try {
        await ensureSupplierTables();
        res.json({ quotes: await dbAll(`SELECT q.*, s.name AS supplier_name FROM supplier_quotes q
            JOIN suppliers s ON s.id = q.supplier_id ORDER BY q.item_name, q.price`) });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/supplier-quotes', async (req, res) => {
    try {
        await ensureSupplierTables();
        const b = req.body;
        if (!b.supplier_id || !b.item_name || !(Number(b.price) >= 0)) {
            return res.status(400).json({ success: false, message: 'المورد والصنف والسعر مطلوبة' });
        }
        const r = await dbRun(`INSERT INTO supplier_quotes
            (supplier_id, part_id, item_name, price, valid_until, notes, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [b.supplier_id, b.part_id || null, b.item_name, Number(b.price),
             b.valid_until || null, b.notes || null, cashActor(req)]);
        res.json({ success: true, id: r.lastID });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// إعادة استهداف العملاء: صيانة دورية، نائمون، عروض موسمية
app.get('/api/retargeting', async (req, res) => {
    try {
        const settings = await getSettingsMap();
        const maintDays = Number(settings.retarget_maintenance_days || 75);
        const sleepDays = Number(settings.retarget_sleep_days || 180);
        const rows = await dbAll(`SELECT customer_name, customer_phone, car_type, car_model, plate_number, MAX(odometer) AS odometer, MAX(created_at) AS last_visit, COUNT(*) AS visits FROM inspections WHERE customer_phone IS NOT NULL AND customer_phone != '' GROUP BY customer_phone, customer_name, car_type, car_model, plate_number ORDER BY last_visit DESC LIMIT 1000`);
        const now = Date.now();
        const normPhone = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '966' + d.slice(1); else if (d.length === 9 && d.startsWith('5')) d = '966' + d; return d; };
        await dbRun(`CREATE TABLE IF NOT EXISTS retargeting_log (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_phone TEXT, plan TEXT, message TEXT, sent_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`).catch(() => {});
        const logs = await dbAll(`SELECT customer_phone, plan, MAX(created_at) AS last_sent FROM retargeting_log GROUP BY customer_phone, plan`).catch(() => []);
        const sentMap = {};
        (logs || []).forEach(l => { const key = normPhone(l.customer_phone) + '|' + String(l.plan || '').replace(':openwa', ''); if (!sentMap[key] || String(l.last_sent) > String(sentMap[key])) sentMap[key] = l.last_sent; });
        const seenPhones = new Set();
        const list = (rows || []).map(r => ({ ...r, days_since: Math.floor((now - new Date(r.last_visit).getTime()) / 86400000), sent: { maintenance: sentMap[normPhone(r.customer_phone) + '|maintenance'] || null, sleeping: sentMap[normPhone(r.customer_phone) + '|sleeping'] || null, seasonal: sentMap[normPhone(r.customer_phone) + '|seasonal'] || null, rating: sentMap[normPhone(r.customer_phone) + '|rating'] || null } })).filter(r => { const ph = normPhone(r.customer_phone); if (seenPhones.has(ph)) return false; seenPhones.add(ph); return true; });
        res.json({
            settings: { discount_percent: Number(settings.retarget_discount_percent || 15), offer_text: settings.retarget_offer_text || '', maintenance_days: maintDays, sleep_days: sleepDays, openwa_url: settings.openwa_url || '', openwa_session: settings.openwa_session || 'default', openwa_key_set: !!settings.openwa_api_key, cooldown_days: Number(settings.retarget_cooldown_days ?? 30) },
            maintenance: list.filter(r => r.days_since >= maintDays && r.days_since < sleepDays),
            sleeping: list.filter(r => r.days_since >= sleepDays),
            seasonal: list.filter(r => r.days_since <= 365),
            rating: list.filter(r => r.days_since >= 2 && r.days_since <= 7)
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/retargeting/log', async (req, res) => {
    try {
        await dbRun(`CREATE TABLE IF NOT EXISTS retargeting_log (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_phone TEXT, plan TEXT, message TEXT, sent_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        await dbRun(`INSERT INTO retargeting_log (customer_phone, plan, message, sent_by) VALUES (?, ?, ?, ?)`, [req.body.phone || '', req.body.plan || '', plainTextMessage(req.body.message || ''), cashActor(req)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// النصوص الخارجية (واتساب/SMS) نص صِرف: لا SVG ولا HTML من أي قالب أو إعداد
function plainTextMessage(message) {
    return String(message || '')
        .replace(/<svg[\s\S]*?<\/svg>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/ {2,}/g, ' ')
        .trim();
}

app.post('/api/retargeting/send-openwa', async (req, res) => {
    try {
        const settings = await getSettingsMap();
        const base = (settings.openwa_url || '').replace(/\/$/, '');
        const apiKey = settings.openwa_api_key || '';
        const session = settings.openwa_session || 'default';
        if (!base) return res.status(400).json({ success: false, message: 'لم يُضبط رابط OpenWA بعد في شاشة إعادة الاستهداف' });
        const plan = String(req.body.plan || '').trim().replace(/:openwa$/, '');
        if (!String(req.body.phone || '').replace(/\D/g, '') || !plainTextMessage(req.body.message || '')) {
            return res.status(400).json({ success: false, message: 'جوال العميل ونص الرسالة مطلوبان' });
        }
        // تهدئة خادمية: لا يعتمد المنع على المتصفح وحده، حماية لرقم الإرسال من الحظر
        const cooldownDays = Number(settings.retarget_cooldown_days ?? 30);
        await dbRun(`CREATE TABLE IF NOT EXISTS retargeting_log (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_phone TEXT, plan TEXT, message TEXT, sent_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
        if (cooldownDays > 0) {
            const normPhone = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '966' + d.slice(1); else if (d.length === 9 && d.startsWith('5')) d = '966' + d; return d; };
            const target = normPhone(req.body.phone);
            const prior = await dbAll(`SELECT customer_phone, created_at FROM retargeting_log WHERE plan IN (?, ?)`, [plan, plan + ':openwa']).catch(() => []);
            let lastSent = 0;
            (prior || []).forEach(row => {
                if (normPhone(row.customer_phone) !== target) return;
                const t = Date.parse(String(row.created_at || '').replace(' ', 'T') + (/Z$|[+-]\d\d:?\d\d$/.test(String(row.created_at || '')) ? '' : 'Z'));
                if (t > lastSent) lastSent = t;
            });
            const elapsedDays = lastSent ? Math.floor((Date.now() - lastSent) / 86400000) : null;
            if (elapsedDays !== null && elapsedDays < cooldownDays) {
                return res.status(429).json({ success: false, message: 'أُرسلت لهذا العميل لنفس الخطة قبل ' + elapsedDays + ' يوم، ومهلة منع التكرار ' + cooldownDays + ' يوم. انتظر ' + (cooldownDays - elapsedDays) + ' يوم أو عدّل المهلة من إعدادات إعادة الاستهداف' });
            }
        }
        let phone = String(req.body.phone || '').replace(/\D/g, '');
        if (phone.startsWith('0')) phone = '966' + phone.slice(1);
        else if (phone.length === 9 && phone.startsWith('5')) phone = '966' + phone;
        const chatId = phone + '@c.us';
        const r = await fetch(base + '/api/sessions/' + encodeURIComponent(session) + '/messages/send-text', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-API-Key': apiKey } : {}) },
            body: JSON.stringify({ chatId, text: plainTextMessage(req.body.message || '') })
        });
        const text = await r.text();
        if (!r.ok) return res.status(502).json({ success: false, message: 'OpenWA رفض الإرسال (' + r.status + '): ' + text.slice(0, 200) });
        await dbRun(`INSERT INTO retargeting_log (customer_phone, plan, message, sent_by) VALUES (?, ?, ?, ?)`, [req.body.phone || '', plan + ':openwa', plainTextMessage(req.body.message || ''), cashActor(req)]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: 'تعذر الوصول إلى OpenWA: ' + e.message }); }
});


// معلومات الموظف للمدير: جوال، هوية وصورتها وانتهاؤها، مؤسسة، تأمين طبي
app.get('/api/employee-info', async (req, res) => {
    try {
        const rows = await dbAll(`SELECT e.id, e.name, e.phone, e.national_id, e.id_photo, e.id_expiry, e.establishment_name, e.insurance_company, e.insurance_class, e.insurance_expiry, s.name AS section_name FROM employees e LEFT JOIN sections s ON s.id = e.section_id WHERE e.is_active = 1 OR e.is_active IS NULL ORDER BY e.name`);
        res.json(rows || []);
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/employee-info/:id', async (req, res) => {
    try {
        const b = req.body || {};
        await dbRun(`UPDATE employees SET phone = ?, national_id = ?, id_expiry = ?, establishment_name = ?, insurance_company = ?, insurance_class = ?, insurance_expiry = ? WHERE id = ?`,
            [b.phone || null, b.national_id || null, b.id_expiry || null, b.establishment_name || null, b.insurance_company || null, b.insurance_class || null, b.insurance_expiry || null, req.params.id]);
        await notifyEmployee(req.params.id, 'تم تحديث معلوماتك', 'تم تحديث معلوماتك الشخصية أو التأمين الطبي في النظام.');
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/employee-info/:id/id-photo', uploadDocument.single('photo'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, message: 'لم تصل صورة' });
        const filePath = '/uploads/documents/' + req.file.filename;
        await dbRun(`UPDATE employees SET id_photo = ? WHERE id = ?`, [filePath, req.params.id]);
        res.json({ success: true, id_photo: filePath });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});


// معلوماتي: الموظف يعبئ اسمه وجواله ورقم هويته وتاريخ انتهائها بنفسه
// الهوية لا تظهر لزملائه: القراءة والتعديل لنفسه فقط من التوكن، والمدير يراها في معلومات الموظفين
function normalizeDigits(v) {
    return String(v == null ? '' : v).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^0-9]/g, '');
}
app.get('/api/my-info', async (req, res) => {
    try {
        const empId = req.authUser && req.authUser.employee_id;
        if (!empId) return res.status(403).json({ success: false, message: 'هذا الحساب غير مرتبط بموظف' });
        const row = await dbGet(`SELECT e.id, e.name, e.phone, e.national_id, e.id_expiry, s.name AS section_name FROM employees e LEFT JOIN sections s ON s.id = e.section_id WHERE e.id = ?`, [empId]);
        if (!row) return res.status(404).json({ success: false, message: 'لم يوجد سجل الموظف' });
        res.json({ success: true, info: row });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/my-info', async (req, res) => {
    try {
        const empId = req.authUser && req.authUser.employee_id;
        if (!empId) return res.status(403).json({ success: false, message: 'هذا الحساب غير مرتبط بموظف' });
        const b = req.body || {};
        const name = String(b.name || '').trim();
        const phone = normalizeDigits(b.phone);
        const nationalId = normalizeDigits(b.national_id);
        const idExpiry = String(b.id_expiry || '').trim().slice(0, 10);
        if (!name) return res.status(400).json({ success: false, message: 'الاسم مطلوب' });
        if (phone.length < 9 || phone.length > 15) return res.status(400).json({ success: false, message: 'رقم الجوال غير صحيح' });
        if (nationalId.length !== 10) return res.status(400).json({ success: false, message: 'رقم الهوية يجب أن يكون 10 أرقام' });
        if (!/^\d{4}-\d{2}-\d{2}$/.test(idExpiry)) return res.status(400).json({ success: false, message: 'تاريخ انتهاء الهوية غير صحيح' });
        const [ey, em, ed] = idExpiry.split('-').map(Number);
        if (ey < 1900) return res.status(400).json({ success: false, message: 'أدخل تاريخ انتهاء الهوية بالميلادي لا الهجري' });
        const expiryDate = new Date(Date.UTC(ey, em - 1, ed));
        if (expiryDate.getUTCFullYear() !== ey || expiryDate.getUTCMonth() !== em - 1 || expiryDate.getUTCDate() !== ed)
            return res.status(400).json({ success: false, message: 'تاريخ انتهاء الهوية غير صحيح' });
        const dupId = await dbGet(`SELECT id FROM employees WHERE national_id = ? AND id != ?`, [nationalId, empId]).catch(() => null);
        if (dupId) return res.status(400).json({ success: false, message: 'رقم الهوية مسجل لموظف آخر، راجع الإدارة' });
        const oldInfo = await dbGet(`SELECT name, phone, national_id, id_expiry FROM employees WHERE id = ?`, [empId]).catch(() => null);
        await dbRun(`UPDATE employees SET name = ?, phone = ?, national_id = ?, id_expiry = ? WHERE id = ?`, [name, phone, nationalId, idExpiry, empId]);
        // إشعار فوري للمدير عند أي تغيير يبين القديم والجديد، والحفظ فوري بلا اعتماد مسبق
        if (oldInfo) {
            const changes = [];
            const cmp = (label, oldV, newV) => { if (String(oldV == null ? '' : oldV).slice(0, 10) !== String(newV == null ? '' : newV).slice(0, 10)) changes.push(label + ': القديم «' + (oldV || 'غير مسجل') + '» الجديد «' + newV + '»'); };
            cmp('الاسم', oldInfo.name, name); cmp('الجوال', oldInfo.phone, phone);
            cmp('رقم الهوية', oldInfo.national_id, nationalId); cmp('تاريخ انتهاء الهوية', oldInfo.id_expiry, idExpiry);
            if (changes.length) await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('admin', 0, 'تعديل معلومات موظف', ?, 'info')`,
                ['عدل ' + name + ' معلوماته: ' + changes.join('؛ ')]).catch(() => {});
        }
        // تنبيه المدير فورًا إن كانت الهوية قريبة الانتهاء أو منتهية (دون تكرار في اليوم نفسه)
        const left = Math.ceil((new Date(idExpiry) - new Date(new Date().toDateString())) / 86400000);
        if (left <= 30) {
            const msg = left < 0 ? 'هوية ' + name + ' منتهية منذ ' + (-left) + ' يوم' : 'هوية ' + name + ' تنتهي بعد ' + left + ' يوم';
            const dup = await dbGet(`SELECT id FROM sys_notifications WHERE recipient_type = 'admin' AND message = ? AND date(created_at) = date('now')`, [msg]).catch(() => null);
            if (!dup) await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('admin', 0, 'تنبيه انتهاء هوية', ?, 'warning')`, [msg]).catch(() => {});
        }
        res.json({ success: true, days_left: left });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});



// مفاتيح الذكاء الاصطناعي: تُحفظ في الإعدادات ولا تعود كاملة للمتصفح أبدًا،
// تظهر مقنّعة فقط، والحذف صريح، وترك الخانة فارغة عند الحفظ لا يمسح المحفوظ.
const AI_PROVIDERS = ['gemini', 'groq', 'openrouter', 'deepseek'];
function maskAiKey(v) { const s = String(v || ''); return s ? s.slice(0, 6) + '••••' + s.slice(-4) : ''; }
async function aiKeysPayload() {
    const keys = {};
    for (const p of AI_PROVIDERS) {
        const v = await getSettingValue('ai_key_' + p);
        keys[p] = { configured: !!v, masked: maskAiKey(v) };
    }
    return {
        success: true, keys,
        primary_provider: (await getSettingValue('ai_primary_provider')) || 'gemini',
        auto_add_services: String(await getSettingValue('ai_auto_add_services')) !== 'false'
    };
}
app.get('/api/ai/keys', async (req, res) => {
    try { res.json(await aiKeysPayload()); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/ai/keys', async (req, res) => {
    try {
        const b = req.body || {};
        for (const p of AI_PROVIDERS) {
            const v = String(b[p] || '').trim();
            if (v) await setSettingValue('ai_key_' + p, v);
        }
        if (AI_PROVIDERS.includes(b.primary_provider)) await setSettingValue('ai_primary_provider', b.primary_provider);
        if (b.auto_add_services !== undefined) await setSettingValue('ai_auto_add_services', b.auto_add_services ? 'true' : 'false');
        res.json(await aiKeysPayload());
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/ai/keys/all', async (req, res) => {
    try {
        for (const p of AI_PROVIDERS) await dbRun(`DELETE FROM settings WHERE key = ?`, ['ai_key_' + p]);
        res.json(await aiKeysPayload());
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/ai/keys/:provider', async (req, res) => {
    try {
        if (!AI_PROVIDERS.includes(req.params.provider)) return res.status(400).json({ success: false, message: 'مزود غير معروف' });
        await dbRun(`DELETE FROM settings WHERE key = ?`, ['ai_key_' + req.params.provider]);
        res.json(await aiKeysPayload());
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/ai/keys/test', async (req, res) => {
    const prov = String((req.body || {}).provider || '');
    if (!AI_PROVIDERS.includes(prov)) return res.status(400).json({ success: false, message: 'مزود غير معروف' });
    const key = String((req.body || {}).api_key || '').trim() || (await getSettingValue('ai_key_' + prov)) || '';
    if (!key) return res.json({ success: false, results: { [prov]: { ok: false, message: 'لا مفتاح مدخل أو محفوظ لهذا المزود' } } });
    const urls = {
        gemini: 'https://generativelanguage.googleapis.com/v1beta/models',
        groq: 'https://api.groq.com/openai/v1/models',
        openrouter: 'https://openrouter.ai/api/v1/models',
        deepseek: 'https://api.deepseek.com/models'
    };
    try {
        const headers = prov === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key };
        const r = await fetch(urls[prov], { headers, signal: AbortSignal.timeout(15000) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
            const msg = (data.error && (data.error.message || data.error)) || ('رفض المزود المفتاح (' + r.status + ')');
            return res.json({ success: false, results: { [prov]: { ok: false, message: String(msg).slice(0, 200) } } });
        }
        const models = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
        const first = models.length ? String(models[0].id || models[0].name || 'متصل') : 'متصل';
        res.json({ success: true, results: { [prov]: { ok: true, message: 'الاتصال ناجح', used_model: first } } });
    } catch (e) {
        res.json({ success: false, results: { [prov]: { ok: false, message: 'تعذر الوصول للمزود: ' + e.message } } });
    }
});

// ربط تابي: المفاتيح تُحفظ في الإعدادات للمدير فقط ولا تعود كاملة
// للمتصفح أبدًا، تظهر مقنّعة فقط، وترك الخانة فارغة لا يمسح المحفوظ.
// رسوم تابي قابلة للضبط هنا وتستخدمها حاسبة تابي عبر /api/tabby/config
// الذي يرجع الرسوم فقط دون أي مفتاح.
const TABBY_FEE_DEFAULTS = { fee_percent: 8.5, fee_vat_percent: 15, cycle_fee: 28.75 };
async function tabbyFees() {
    const num = async (key, def) => { const v = parseFloat(await getSettingValue(key)); return isFinite(v) && v >= 0 ? v : def; };
    return {
        fee_percent: await num('tabby_fee_percent', TABBY_FEE_DEFAULTS.fee_percent),
        fee_vat_percent: await num('tabby_fee_vat_percent', TABBY_FEE_DEFAULTS.fee_vat_percent),
        cycle_fee: await num('tabby_cycle_fee', TABBY_FEE_DEFAULTS.cycle_fee)
    };
}
async function tabbySettingsPayload() {
    const pub = await getSettingValue('tabby_public_key');
    const sec = await getSettingValue('tabby_secret_key');
    return {
        success: true,
        public_key: { configured: !!pub, masked: maskAiKey(pub) },
        secret_key: { configured: !!sec, masked: maskAiKey(sec) },
        merchant_code: (await getSettingValue('tabby_merchant_code')) || 'default',
        enabled: String(await getSettingValue('tabby_enabled')) !== 'false',
        fees: await tabbyFees()
    };
}
app.get('/api/tabby/settings', async (req, res) => {
    try { res.json(await tabbySettingsPayload()); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/tabby/settings', async (req, res) => {
    try {
        const b = req.body || {};
        const pub = String(b.public_key || '').trim();
        const sec = String(b.secret_key || '').trim();
        if (pub && !/^pk(_test)?_/.test(pub)) return res.status(400).json({ success: false, message: 'المفتاح العام يجب أن يبدأ بـ pk_' });
        if (sec && !/^sk(_test)?_/.test(sec)) return res.status(400).json({ success: false, message: 'المفتاح السري يجب أن يبدأ بـ sk_' });
        // التحقق من كل القيم قبل حفظ أي شيء، فلا يظهر فشل الحفظ
        // بينما المفاتيح أو بعض الرسوم انحفظت فعلًا
        const feeFields = [['fee_percent', 'tabby_fee_percent', 100], ['fee_vat_percent', 'tabby_fee_vat_percent', 100], ['cycle_fee', 'tabby_cycle_fee', 100000]];
        const feesToSave = [];
        for (const [field, key, max] of feeFields) {
            if (b[field] === undefined || b[field] === '') continue;
            const v = parseFloat(String(b[field]).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
            if (!isFinite(v) || v < 0 || v > max) return res.status(400).json({ success: false, message: 'قيمة رسوم غير صحيحة: ' + field });
            feesToSave.push([key, String(v)]);
        }
        if (pub) await setSettingValue('tabby_public_key', pub);
        if (sec) await setSettingValue('tabby_secret_key', sec);
        if (b.merchant_code !== undefined) await setSettingValue('tabby_merchant_code', String(b.merchant_code || 'default').trim() || 'default');
        if (b.enabled !== undefined) await setSettingValue('tabby_enabled', b.enabled ? 'true' : 'false');
        for (const [key, value] of feesToSave) await setSettingValue(key, value);
        res.json(await tabbySettingsPayload());
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/tabby/settings/keys', async (req, res) => {
    try {
        await dbRun(`DELETE FROM settings WHERE key IN ('tabby_public_key','tabby_secret_key')`);
        await setSettingValue('tabby_enabled', 'false');
        res.json(await tabbySettingsPayload());
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/tabby/config', async (req, res) => {
    try {
        const sec = await getSettingValue('tabby_secret_key');
        res.json({ success: true, enabled: String(await getSettingValue('tabby_enabled')) !== 'false', configured: !!sec, fees: await tabbyFees() });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/tabby/test', async (req, res) => {
    const b = req.body || {};
    const sec = String(b.secret_key || '').trim() || (await getSettingValue('tabby_secret_key')) || '';
    const merchant = String(b.merchant_code || '').trim() || (await getSettingValue('tabby_merchant_code')) || 'default';
    if (!sec) return res.json({ success: false, message: 'لا مفتاح سري مدخل أو محفوظ لتابي' });
    try {
        // السعودية على api.tabby.sa، وقائمة الويبهوك قراءة فقط لا تنشئ عملية دفع
        const r = await fetch('https://api.tabby.sa/api/v1/webhooks', {
            headers: { Authorization: 'Bearer ' + sec, 'X-Merchant-Code': merchant },
            signal: AbortSignal.timeout(15000)
        });
        if (r.status === 401 || r.status === 403) return res.json({ success: false, message: 'تابي رفض المفتاح السري أو رمز التاجر (' + r.status + ')' });
        if (!r.ok) return res.json({ success: false, message: 'تابي رد بخطأ (' + r.status + ')، تحقق من المفاتيح ورمز التاجر' });
        res.json({ success: true, message: 'الاتصال بتابي ناجح والمفتاح مقبول' });
    } catch (e) {
        res.json({ success: false, message: 'تعذر الوصول لتابي: ' + e.message });
    }
});

// إنشاء عملية تابي من تقفيل الفاتورة (روابط دفع مخصصة): جلسة دفع
// بالمبلغ النهائي مع الرسوم من الإعدادات، رابط للعميل وإرساله لجوال
// العميل من تابي نفسها، ومتابعة الحالة حتى تكتمل أو تلغى. الفاتورة
// والصندوق يسجلان حصة الفاتورة قبل الرسوم ذمة تابي قيد التسوية كما هو
// قائم، ولا تظهر الرسوم في الفاتورة.
const tabbyCheckout = require('./tabby-checkout');
const tabbyRefundCore = require('./tabby-refund-core');
const TABBY_API_BASE = (process.env.TABBY_API_BASE || 'https://api.tabby.sa').replace(/\/+$/, '');
let tabbyTablesReady = null;
function ensureTabbyPaymentsTable() {
    if (!tabbyTablesReady) {
        tabbyTablesReady = ensureTabbyPaymentsTableInner()
            .catch(e => { tabbyTablesReady = null; throw e; });
    }
    return tabbyTablesReady;
}
async function ensureTabbyPaymentsTableInner() {
    await dbRun(`CREATE TABLE IF NOT EXISTS tabby_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inspection_id INTEGER,
        reference_id VARCHAR(80),
        session_id VARCHAR(120),
        payment_id VARCHAR(120),
        invoice_amount DECIMAL(12,2) DEFAULT 0,
        fees_total DECIMAL(12,2) DEFAULT 0,
        total_amount DECIMAL(12,2) DEFAULT 0,
        status VARCHAR(32) DEFAULT 'created',
        checkout_url TEXT,
        buyer_name TEXT,
        buyer_phone VARCHAR(32),
        rejection_reason VARCHAR(64),
        invoice_number VARCHAR(40),
        created_by TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    // طلب تابي من الصفحة الكاملة بلا كرت: وصف العملية وبريد العميل
    try { await dbRun(`ALTER TABLE tabby_payments ADD COLUMN description TEXT`); } catch (e) { /* موجود */ }
    try { await dbRun(`ALTER TABLE tabby_payments ADD COLUMN buyer_email TEXT`); } catch (e) { /* موجود */ }
    try { await dbRun(`ALTER TABLE tabby_payments ADD COLUMN cash_entry_id INTEGER`); } catch (e) { /* موجود */ }
    // الدفعة 2: مجاميع الاسترداد على العملية وجدول أحداثه مصدر الحقيقة
    for (const col of [
        'refunded_invoice_amount DECIMAL(12,2) DEFAULT 0',
        'refunded_total_amount DECIMAL(12,2) DEFAULT 0',
        'needs_credit_note INTEGER DEFAULT 0',
        'refund_synced_at DATETIME',
        'closed_at DATETIME',
    ]) {
        try { await dbRun(`ALTER TABLE tabby_payments ADD COLUMN ${col}`); } catch (e) { /* موجود */ }
    }
    await dbRun(`CREATE TABLE IF NOT EXISTS tabby_refunds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tabby_payment_id INTEGER NOT NULL,
        reference_id VARCHAR(160) UNIQUE,
        tabby_refund_id VARCHAR(120) UNIQUE,
        idempotency_key VARCHAR(160) UNIQUE,
        invoice_amount DECIMAL(12,2) DEFAULT 0,
        tabby_amount DECIMAL(12,2) DEFAULT 0,
        accounted_invoice_amount DECIMAL(12,2) DEFAULT 0,
        source VARCHAR(32),
        status VARCHAR(32) DEFAULT 'pending',
        reason TEXT,
        cash_entry_id INTEGER,
        credit_note_number VARCHAR(40),
        consumed_by_key TEXT,
        refunded_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
}
async function tabbyConnection() {
    const sec = await getSettingValue('tabby_secret_key');
    const enabled = String(await getSettingValue('tabby_enabled')) !== 'false';
    const merchant = (await getSettingValue('tabby_merchant_code')) || 'default';
    return { sec, enabled, merchant };
}
async function tabbyApi(method, apiPath, sec, merchant, body) {
    const r = await fetch(TABBY_API_BASE + apiPath, {
        method,
        headers: { Authorization: 'Bearer ' + sec, 'X-Merchant-Code': merchant, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000)
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
}
function tabbyPaymentPayload(row) {
    if (!row) return null;
    return {
        id: row.id, inspection_id: row.inspection_id, reference_id: row.reference_id,
        session_id: row.session_id, payment_id: row.payment_id,
        invoice_amount: Number(row.invoice_amount) || 0,
        fees_total: Number(row.fees_total) || 0,
        total_amount: Number(row.total_amount) || 0,
        status: row.status, checkout_url: row.checkout_url,
        buyer_name: row.buyer_name, buyer_phone: row.buyer_phone,
        buyer_email: row.buyer_email, description: row.description,
        rejection_reason: row.rejection_reason,
        invoice_number: row.invoice_number, created_by: row.created_by,
        created_at: row.created_at, updated_at: row.updated_at,
        refunded_invoice_amount: Number(row.refunded_invoice_amount) || 0,
        refunded_total_amount: Number(row.refunded_total_amount) || 0,
        remaining_invoice_amount: Math.round(((Number(row.invoice_amount) || 0)
            - (Number(row.refunded_invoice_amount) || 0)) * 100) / 100,
        needs_credit_note: !!(Number(row.needs_credit_note) || row.needs_credit_note === true),
        refundable: row.status === 'closed' && !row.inspection_id
            && (Number(row.invoice_amount) || 0) - (Number(row.refunded_invoice_amount) || 0) > 0.004,
        success: tabbyCheckout.isTabbySuccess(row.status),
        terminal: tabbyCheckout.isTabbyTerminal(row.status),
        message: row.status === 'rejected'
            ? (tabbyCheckout.REJECTION_MESSAGES[row.rejection_reason] || 'تابي رفضت العملية، استخدم طريقة دفع أخرى')
            : row.status === 'expired' ? 'انتهت جلسة تابي أو أُلغيت، أنشئ عملية جديدة أو استخدم طريقة دفع أخرى'
            : row.status === 'authorized' ? 'وافقت تابي على العملية، بانتظار تأكيد الالتقاط حتى تتم التسوية'
            : row.status === 'closed' ? 'اكتملت عملية تابي والتُقطت، قفّل الفاتورة الآن'
            : 'بانتظار إكمال العميل الدفع من رابط تابي'
    };
}
// تحديث حالة عملية تابي من تابي نفسها، والتقاطها كاملة فور موافقتها
// (AUTHORIZED) لأن التسوية لا تتم إلا للملتقطة؛ الالتقاط بمفتاح ثابت
// مشتق من مرجع العملية فإعادة المحاولة لا تكرره.
async function captureTabbyPayment(row, conn) {
    const r = await tabbyApi('POST',
        '/api/v2/payments/' + encodeURIComponent(row.payment_id) + '/captures',
        conn.sec, conn.merchant,
        tabbyCheckout.buildCapturePayload(row.total_amount, row.reference_id));
    if (!r.ok) return row;
    const status = tabbyCheckout.mapPaymentStatus(r.data && r.data.status);
    if (status !== row.status) {
        await dbRun(`UPDATE tabby_payments SET status = ?, closed_at = CASE WHEN ? = 'closed' AND closed_at IS NULL THEN ? ELSE closed_at END, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [status, status, cashToday(), row.id]);
        row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [row.id]);
    }
    return row;
}

// عملية تابي مباشرة من صفحة تابي بلا كرت عمل: تقفيل فاتورة لن ينشئ
// قيدها، فعند اكتمالها والتقاطها يُنشأ قيد ذمة تابي قيد التسوية بمبلغ
// الفاتورة قبل الرسوم مرة واحدة فقط، حتى تظهر في الكرت اليومي وتُسوّى
// عند تحويل تابي للبنك. العملية المرتبطة بكرت يستثنى: قيدها من تقفيل
// فاتورتها حتى لا يتكرر.
async function ensureTabbyStandaloneCashEntry(row) {
    if (!row || row.status !== 'closed' || row.inspection_id || row.cash_entry_id) return row;
    const amount = Math.round((Number(row.invoice_amount) || 0) * 100) / 100;
    if (!(amount > 0)) return row;
    await ensureCashBoxInitialized();
    const refIds = [row.payment_id, row.reference_id, String(row.id)].filter(Boolean).map(String);
    const placeholders = refIds.map(() => '?').join(',');
    let existing = await dbGet(
        `SELECT id FROM cash_box_entries WHERE reference_type = 'tabby_payment'
         AND reference_id IN (${placeholders}) ORDER BY id ASC LIMIT 1`, refIds);
    if (!existing && row.payment_id) {
        existing = await dbGet(
            `SELECT id FROM cash_box_entries WHERE account = 'tabby_receivable'
             AND entry_type = 'receipt' AND description LIKE ? ORDER BY id ASC LIMIT 1`,
            ['%' + row.payment_id + '%']);
    }
    if (!existing && row.buyer_name) {
        // قيد يدوي سابق لنفس العميل والمبلغ في يوم العملية: يُربط ولا يُكرر
        existing = await dbGet(
            `SELECT id FROM cash_box_entries WHERE account = 'tabby_receivable'
             AND entry_type = 'receipt' AND reversed_by_id IS NULL
             AND ABS(amount - ?) < 0.01 AND customer_name = ?
             AND entry_date = date(?) ORDER BY id ASC LIMIT 1`,
            [amount, row.buyer_name, row.created_at]);
    }
    let entryId = existing && existing.id;
    if (!entryId) {
        const closedDay = String(row.closed_at || row.created_at || '').slice(0, 10);
        const dayChoice = tabbyRefundCore.chooseEntryDate({
            closedAt: row.closed_at, createdAt: row.created_at, today: cashToday(),
            isDayClosed: !!(closedDay && await closedDayRow(closedDay)),
        });
        entryId = await insertCashEntry({
            entry_type: 'receipt', payment_method: 'tabby',
            signed_amount: amount, account: 'tabby_receivable',
            category: 'تابي مباشر',
            description: 'عملية تابي مباشرة — ' + (row.buyer_name || 'عميل') +
                ' — ذمة تابي قيد التسوية بمبلغ الفاتورة قبل الرسوم' +
                (row.payment_id ? ' — عملية تابي ' + row.payment_id : '') +
                (dayChoice.dayWasClosed ? ' — اكتملت في يوم مقفل (' + dayChoice.originalDay + ') فأُرخت بيوم الاكتشاف' : ''),
            entry_date: dayChoice.entry_date,
            created_by: row.created_by || 'admin',
            reference_type: 'tabby_payment',
            reference_id: row.payment_id || row.reference_id || String(row.id),
            customer_name: row.buyer_name || null,
            note: row.description || null,
            settlement_status: 'pending',
            total_amount: Number(row.total_amount) || null
        });
    }
    await dbRun(`UPDATE tabby_payments SET cash_entry_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [entryId, row.id]);
    row.cash_entry_id = entryId;
    return row;
}
async function refreshTabbyPayment(row, conn) {
    if (!row || !row.payment_id || tabbyCheckout.isTabbyTerminal(row.status)) return row;
    const r = await tabbyApi('GET', '/api/v2/payments/' + encodeURIComponent(row.payment_id), conn.sec, conn.merchant);
    if (!r.ok) return row;
    const status = tabbyCheckout.mapPaymentStatus(r.data && r.data.status);
    if (status !== row.status) {
        await dbRun(`UPDATE tabby_payments SET status = ?, closed_at = CASE WHEN ? = 'closed' AND closed_at IS NULL THEN ? ELSE closed_at END, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [status, status, cashToday(), row.id]);
        row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [row.id]);
    }
    if (row.status === 'authorized') row = await captureTabbyPayment(row, conn);
    if (row.status === 'closed') row = await ensureTabbyStandaloneCashEntry(row);
    return row;
}
// خدمة استرداد تابي (الدفعة 2): مثيل واحد حتى يعمل قفل كل عملية ضد
// الضغطتين، والمفاتيح تُقرأ من الإعدادات عند كل نداء ولا تصل للمتصفح.
// الصلاحية خادميًا: الاستقبال كامل في عمليات تابي واستردادها وإشعارها
// (قرار عمر 2026-12-21) عبر بادئة /tabby في مصفوفة الأدوار، والمفاتيح
// وإعدادات الربط (/tabby/settings و/tabby/test) للمدير فقط، والموظف
// العادي (technician) مرفوض من كل مسارات تابي.
const tabbyRefundStore = {
    getPayment: id => dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [id]),
    listPaymentsByInspection: id => dbAll(
        `SELECT * FROM tabby_payments WHERE inspection_id = ? ORDER BY id DESC`, [id]),
    updatePayment: async (id, f) => {
        const keys = Object.keys(f);
        if (keys.length) await dbRun(
            `UPDATE tabby_payments SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [...keys.map(k => f[k]), id]);
    },
    listRefunds: pid => dbAll(`SELECT * FROM tabby_refunds WHERE tabby_payment_id = ? ORDER BY id`, [pid]),
    getRefund: id => dbGet(`SELECT * FROM tabby_refunds WHERE id = ?`, [id]),
    getRefundByKey: key => dbGet(`SELECT * FROM tabby_refunds WHERE idempotency_key = ?`, [key]),
    createRefund: async f => {
        try {
            const ins = await dbRun(
                `INSERT INTO tabby_refunds (tabby_payment_id, reference_id, tabby_refund_id, idempotency_key,
                    invoice_amount, tabby_amount, accounted_invoice_amount, source, status, reason,
                    consumed_by_key, refunded_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [f.tabby_payment_id, f.reference_id, f.tabby_refund_id || null, f.idempotency_key,
                 f.invoice_amount, f.tabby_amount, f.accounted_invoice_amount || 0, f.source, f.status,
                 f.reason || null, f.consumed_by_key || null, f.refunded_at || null]);
            return dbGet(`SELECT * FROM tabby_refunds WHERE id = ?`, [ins.lastID || ins.insertId]);
        } catch (e) { // سباق ضغطتين: القيد الفريد يرجع الحدث نفسه
            const dup = await dbGet(`SELECT * FROM tabby_refunds WHERE idempotency_key = ?`, [f.idempotency_key])
                .catch(() => null);
            if (dup) return dup;
            throw e;
        }
    },
    updateRefund: async (id, f) => {
        const keys = Object.keys(f);
        if (keys.length) await dbRun(
            `UPDATE tabby_refunds SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [...keys.map(k => f[k]), id]);
    },
    getCashEntry: id => dbGet(`SELECT * FROM cash_box_entries WHERE id = ?`, [id]),
};
let tabbyRefundServiceInstance = null;
function tabbyRefundService() {
    if (!tabbyRefundServiceInstance) {
        tabbyRefundServiceInstance = tabbyRefundCore.createTabbyRefundService({
            store: tabbyRefundStore,
            insertCashEntry,
            withTransaction,
            tabbyApi: async (method, apiPath, body) => {
                const conn = await tabbyConnection();
                if (!conn.enabled || !conn.sec) {
                    // المزامنة القرائية تتخطى بهدوء، والاسترداد الفعلي يفشل بوضوح
                    if (method === 'GET') return { ok: false, status: 409, data: {} };
                    throw new tabbyRefundCore.RefundError(
                        conn.enabled ? 'NO_KEYS' : 'DISABLED', 409,
                        conn.enabled ? 'مفاتيح تابي غير مدخلة في الإعدادات بعد'
                            : 'ربط تابي معطّل من الإعدادات');
                }
                return tabbyApi(method, apiPath, conn.sec, conn.merchant, body);
            },
        });
    }
    return tabbyRefundServiceInstance;
}
// مزامنة استرداد تم من لوحة تابي: العملية المغلقة تُحدّث، وعكس ذمة
// المباشرة مرة واحدة، والمرتبطة بكرت توسم بحاجتها لإشعار دائن.
async function syncTabbyDashboardRefunds(row, actor) {
    if (!row || row.status !== 'closed' || !row.payment_id) return row;
    try {
        await ensureTabbyPaymentsTable();
        await ensureCashBoxInitialized();
        if (!row.inspection_id) row = await ensureTabbyStandaloneCashEntry(row);
        await tabbyRefundService().syncDashboardRefunds(row, {
            actor, today: cashToday(),
            isDayClosed: async day => !!(day && await closedDayRow(day)),
        });
        return await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [row.id]);
    } catch (e) {
        return row; // فشل المزامنة لا يعطل عرض العملية أو التقرير
    }
}

app.post('/api/tabby/checkout', async (req, res) => {
    try {
        const b = req.body || {};
        const inspectionId = Number(b.inspection_id) || null;
        const invoiceAmount = tabbyCheckout.round2(b.amount);
        if (!(invoiceAmount > 0)) return res.status(400).json({ success: false, message: 'أدخل مبلغ الفاتورة أولًا' });
        // كرت العمل اختياري: من تقفيل الفاتورة يرتبط بها، ومن صفحة
        // تابي الكاملة طلب مستقل ببيانات العميل والمبلغ والوصف
        const insp = inspectionId ? await dbGet(`SELECT * FROM inspections WHERE id = ?`, [inspectionId]) : null;
        if (inspectionId && !insp) return res.status(404).json({ success: false, message: 'كرت العمل غير موجود' });
        if (insp && isInvoiceLocked(insp)) return res.status(409).json({ success: false, message: 'الفاتورة مقفلة، لا عملية تابي جديدة عليها' });
        const phone = String(b.phone || (insp && insp.customer_phone) || '').trim();
        if (!tabbyCheckout.isValidSaudiMobile(phone)) {
            return res.status(400).json({ success: false, message: 'رقم جوال العميل السعودي مطلوب لعملية تابي (05xxxxxxxx)' });
        }
        const conn = await tabbyConnection();
        if (!conn.enabled) return res.status(409).json({ success: false, message: 'ربط تابي معطّل من الإعدادات' });
        if (!conn.sec) return res.status(409).json({ success: false, message: 'مفاتيح تابي غير مدخلة في الإعدادات بعد' });
        const calc = tabbyCheckout.calcTabbyTotal(invoiceAmount, await tabbyFees(), !!b.include_cycle_fee);
        const referenceId = 'WS-' + (inspectionId || 'T') + '-' + Date.now().toString(36);
        const origin = (req.protocol || 'https') + '://' + req.get('host');
        const description = String(b.description || '').trim().slice(0, 200);
        const payload = tabbyCheckout.buildCheckoutPayload({
            total: calc.total, merchantCode: conn.merchant, referenceId,
            buyerName: b.customer_name || (insp && insp.customer_name), buyerPhone: phone,
            buyerEmail: b.email, inspectionId, description, origin
        });
        const r = await tabbyApi('POST', '/api/v2/checkout', conn.sec, conn.merchant, payload);
        if (!r.ok) {
            const msg = (r.data && (r.data.errorMessage || r.data.message || r.data.error)) || ('تابي رد بخطأ (' + r.status + ')');
            return res.status(502).json({ success: false, message: 'تعذر إنشاء عملية تابي: ' + String(msg).slice(0, 200) });
        }
        const parsed = tabbyCheckout.parseCheckoutResponse(r.data);
        const status = parsed.status === 'rejected' ? 'rejected' : 'created';
        await ensureTabbyPaymentsTable();
        const actor = (req.authUser && (req.authUser.username || req.authUser.name)) || 'reception';
        const ins = await dbRun(
            `INSERT INTO tabby_payments (inspection_id, reference_id, session_id, payment_id, invoice_amount, fees_total, total_amount, status, checkout_url, buyer_name, buyer_phone, buyer_email, description, rejection_reason, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [inspectionId, referenceId, parsed.session_id, parsed.payment_id, calc.invoice_amount,
             calc.fees_total, calc.total, status, parsed.checkout_url,
             String(b.customer_name || (insp && insp.customer_name) || ''), tabbyCheckout.normalizeSaudiPhone(phone),
             String(b.email || '').trim(), description || payload.payment.description,
             parsed.rejection_reason, actor]);
        const row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [ins.lastID || ins.insertId]);
        res.json({ success: status !== 'rejected', payment: tabbyPaymentPayload(row),
            message: status === 'rejected' ? tabbyPaymentPayload(row).message : 'أُنشئت عملية تابي، أرسل الرابط للعميل وتابع الحالة' });
    } catch (e) { res.status(500).json({ success: false, message: 'تعذر إنشاء عملية تابي: ' + e.message }); }
});
app.get('/api/tabby/checkout', async (req, res) => {
    try {
        await ensureTabbyPaymentsTable();
        const inspectionId = Number(req.query.inspection_id) || null;
        if (!inspectionId) return res.status(400).json({ success: false, message: 'inspection_id مطلوب' });
        const row = await dbGet(`SELECT * FROM tabby_payments WHERE inspection_id = ? ORDER BY id DESC LIMIT 1`, [inspectionId]);
        res.json({ success: true, payment: tabbyPaymentPayload(row) });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
// تقرير عمليات تابي: كل طلب مرفوع من الصفحة الكاملة أو تقفيل فاتورة
// محفوظ هنا بحالته، والمعلقة تُحدّث من تابي قبل العرض حتى يظهر
// تمت أو رفضت دون فتح كل عملية على حدة.
app.get('/api/tabby/payments', async (req, res) => {
    try {
        await ensureTabbyPaymentsTable();
        const conn = await tabbyConnection();
        if (conn.sec) {
            const pending = await dbAll(
                `SELECT * FROM tabby_payments WHERE status IN ('created','authorized') AND payment_id IS NOT NULL ORDER BY id DESC LIMIT 15`);
            for (const row of pending || []) {
                try { await refreshTabbyPayment(row, conn); } catch (e) { /* تبقى الحالة المحفوظة */ }
            }
        }
        // عمليات مباشرة اكتملت قبل هذا الإصلاح: قيد ذمتها عند أول فتح للتقرير
        const standaloneDone = await dbAll(
            `SELECT * FROM tabby_payments WHERE status = 'closed'
             AND inspection_id IS NULL AND cash_entry_id IS NULL ORDER BY id DESC LIMIT 15`);
        for (const row of standaloneDone || []) {
            try { await ensureTabbyStandaloneCashEntry(row); } catch (e) { /* يعاد في الفتح التالي */ }
        }
        // مزامنة استردادات لوحة تابي للمغلقة غير المستردة كليًا إن لم
        // تُزامن منذ 30 دقيقة، حتى 15 عملية، وفشل واحدة لا يعطل التقرير
        if (conn.sec && conn.enabled) {
            const closedRows = await dbAll(
                `SELECT * FROM tabby_payments WHERE status = 'closed' AND payment_id IS NOT NULL
                 ORDER BY refund_synced_at ASC, id ASC LIMIT 50`);
            const staleBefore = Date.now() - 30 * 60 * 1000;
            let synced = 0;
            for (const row of closedRows || []) {
                if (synced >= 15) break;
                if ((Number(row.refunded_invoice_amount) || 0) >= (Number(row.invoice_amount) || 0) - 0.004) continue;
                const last = row.refund_synced_at ? new Date(String(row.refund_synced_at).replace(' ', 'T')).getTime() : 0;
                if (last && last > staleBefore) continue;
                await syncTabbyDashboardRefunds(row, cashActor(req));
                synced++;
            }
        }
        const where = ['1=1'], params = [];
        const statusFilter = String(req.query.status || '').trim();
        if (['created', 'authorized', 'closed', 'rejected', 'expired'].includes(statusFilter)) {
            where.push('status = ?'); params.push(statusFilter);
        } else if (statusFilter === 'success') {
            where.push(`status IN ('authorized','closed')`);
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || ''))) {
            where.push('date(created_at) >= ?'); params.push(req.query.from);
        }
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || ''))) {
            where.push('date(created_at) <= ?'); params.push(req.query.to);
        }
        const q = String(req.query.q || '').trim();
        if (q) {
            where.push('(buyer_name LIKE ? OR buyer_phone LIKE ? OR reference_id LIKE ? OR invoice_number LIKE ? OR description LIKE ?)');
            for (let i = 0; i < 5; i++) params.push('%' + q + '%');
        }
        const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
        const rows = await dbAll(
            `SELECT * FROM tabby_payments WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ${limit}`, params);
        const payments = (rows || []).map(tabbyPaymentPayload);
        res.json({
            success: true, payments,
            // ملخص صافٍ بعد الاستردادات مع الإجمالي والمسترد ظاهرين
            summary: tabbyRefundCore.summarizePayments(payments)
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/tabby/checkout/:id/status', async (req, res) => {
    try {
        await ensureTabbyPaymentsTable();
        let row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'عملية تابي غير موجودة' });
        if (!tabbyCheckout.isTabbyTerminal(row.status) && row.payment_id) {
            const conn = await tabbyConnection();
            if (conn.sec) row = await refreshTabbyPayment(row, conn);
        }
        if (row.status === 'closed') row = await syncTabbyDashboardRefunds(row, cashActor(req));
        res.json({ success: true, payment: tabbyPaymentPayload(row) });
    } catch (e) { res.status(500).json({ success: false, message: 'تعذر متابعة حالة تابي: ' + e.message }); }
});
app.post('/api/tabby/checkout/:id/send-link', async (req, res) => {
    try {
        await ensureTabbyPaymentsTable();
        const row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'عملية تابي غير موجودة' });
        if (!row.session_id || row.status !== 'created') {
            return res.status(409).json({ success: false, message: 'لا رابط يُرسل إلا لعملية بانتظار العميل' });
        }
        const conn = await tabbyConnection();
        if (!conn.sec) return res.status(409).json({ success: false, message: 'مفاتيح تابي غير مدخلة في الإعدادات بعد' });
        const r = await tabbyApi('POST', '/api/v2/checkout/' + encodeURIComponent(row.session_id) + '/send_hpp_link', conn.sec, conn.merchant, {});
        if (!r.ok) return res.status(502).json({ success: false, message: 'تعذر إرسال رابط تابي لجوال العميل (' + r.status + ')، انسخ الرابط وأرسله يدويًا' });
        res.json({ success: true, message: 'أرسلت تابي رابط الدفع لجوال العميل' });
    } catch (e) { res.status(500).json({ success: false, message: 'تعذر إرسال رابط تابي: ' + e.message }); }
});
app.post('/api/tabby/checkout/:id/cancel', async (req, res) => {
    try {
        await ensureTabbyPaymentsTable();
        let row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'عملية تابي غير موجودة' });
        if (row.status === 'created' && row.session_id) {
            const conn = await tabbyConnection();
            if (conn.sec) await tabbyApi('POST', '/api/v2/checkout/' + encodeURIComponent(row.session_id) + '/cancel', conn.sec, conn.merchant, {});
            await dbRun(`UPDATE tabby_payments SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [row.id]);
            row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [row.id]);
        }
        res.json({ success: true, payment: tabbyPaymentPayload(row) });
    } catch (e) { res.status(500).json({ success: false, message: 'تعذر إلغاء عملية تابي: ' + e.message }); }
});

// استرداد عملية تابي مباشرة مغلقة من صفحة تابي (كامل أو جزئي بحصة
// الفاتورة، والرسوم ترد متناسبة للعميل). الاستقبال كالمدير هنا،
// والمرتبطة بكرت تُرفض وتُسترد بإشعار دائن على فاتورتها.
app.post('/api/tabby/checkout/:id/refund', async (req, res) => {
    try {
        await ensureTabbyPaymentsTable();
        await ensureCashBoxInitialized();
        let row = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [req.params.id]);
        if (!row) return res.status(404).json({ success: false, message: 'عملية تابي غير موجودة' });
        if (row.status === 'closed' && !row.inspection_id) row = await ensureTabbyStandaloneCashEntry(row);
        const b = req.body || {};
        const out = await tabbyRefundService().refundStandalone({
            paymentId: row.id,
            invoiceShare: b.invoice_share,
            idempotencyKey: b.idempotency_key,
            actor: cashActor(req),
            reason: String(b.reason || '').slice(0, 200) || null,
            today: cashToday(),
            isDayClosed: async day => !!(day && await closedDayRow(day)),
        });
        const fresh = await dbGet(`SELECT * FROM tabby_payments WHERE id = ?`, [row.id]);
        res.json({
            success: true, payment: tabbyPaymentPayload(fresh),
            refund: {
                invoice_amount: Number(out.event.invoice_amount),
                tabby_amount: Number(out.event.tabby_amount),
                replayed: !!out.replayed,
            },
            message: 'تم استرداد تابي: حصة فاتورة ' + Number(out.event.invoice_amount).toFixed(2) +
                ' من نهائي ' + Number(out.event.tabby_amount).toFixed(2) +
                '، وعُكس قيد الذمة بحصة الفاتورة فقط',
        });
    } catch (e) {
        res.status(e.status || 500).json({ success: false, code: e.code, message: e.message });
    }
});

// الموارد البشرية: جداولها الخاصة تُنشأ عند أول استخدام، والحضور نفسه
// يبقى في جدول attendance الحالي حتى لا تتفرع الحقيقة.
async function ensureHrTables() {
    await dbRun(`CREATE TABLE IF NOT EXISTS hr_biometric_map (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, biometric_code VARCHAR(64), biometric_name TEXT, department TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS hr_disciplinary (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, record_type VARCHAR(32) DEFAULT 'notice', severity VARCHAR(32) DEFAULT 'low', incident_date DATE, title TEXT, reason TEXT, action_taken TEXT, acknowledged TINYINT DEFAULT 0, created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS hr_announcements (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, body TEXT, target_section_id INTEGER, priority VARCHAR(32) DEFAULT 'normal', created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS hr_custody (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, item_name TEXT, item_category VARCHAR(64) DEFAULT 'other', serial_number VARCHAR(128), condition_note TEXT, handed_date DATE, returned_date DATE, status VARCHAR(32) DEFAULT 'handed', created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    try { await dbRun(`ALTER TABLE employee_documents ADD COLUMN expiry_date DATE NULL`); } catch (e) { /* موجود */ }
}
function hrTodayRiyadh() { return new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10); }
app.get('/api/hr/summary', async (req, res) => {
    try {
        await ensureHrTables();
        const cnt = async (sql, params) => { const r = await dbGet(sql, params || []).catch(() => null); return r ? Number(r.c || 0) : 0; };
        const soon = new Date(Date.now() + 3 * 3600000 + 30 * 86400000).toISOString().slice(0, 10);
        res.json({
            success: true,
            alerts_total: await cnt(`SELECT COUNT(*) AS c FROM employee_documents WHERE expiry_date IS NOT NULL AND expiry_date <= ?`, [soon]),
            disciplinary_count: await cnt(`SELECT COUNT(*) AS c FROM hr_disciplinary WHERE record_type <> 'praise'`),
            praise_count: await cnt(`SELECT COUNT(*) AS c FROM hr_disciplinary WHERE record_type = 'praise'`),
            announcements_count: await cnt(`SELECT COUNT(*) AS c FROM hr_announcements`),
            active_custody_count: await cnt(`SELECT COUNT(*) AS c FROM hr_custody WHERE status = 'handed'`),
            biometric_mappings_count: await cnt(`SELECT COUNT(*) AS c FROM hr_biometric_map`)
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/hr/biometric-map', async (req, res) => {
    try {
        await ensureHrTables();
        const rows = await dbAll(`SELECT m.*, e.name AS employee_name, s.name AS section_name FROM hr_biometric_map m LEFT JOIN employees e ON e.id = m.employee_id LEFT JOIN sections s ON s.id = e.section_id ORDER BY m.id DESC`);
        res.json(rows || []);
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/hr/biometric-map/:id', async (req, res) => {
    try { await ensureHrTables(); await dbRun(`DELETE FROM hr_biometric_map WHERE id = ?`, [req.params.id]); res.json({ success: true }); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/hr/employee/:id/profile', async (req, res) => {
    try {
        await ensureHrTables();
        const emp = await dbGet(`SELECT e.id, e.name, e.base_salary, s.name AS section_name, s.shift_start, s.shift_end FROM employees e LEFT JOIN sections s ON s.id = e.section_id WHERE e.id = ?`, [req.params.id]);
        if (!emp) return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
        const attendance = await dbAll(`SELECT date, check_in, check_out, status, COALESCE(delay_minutes,0) AS delay_minutes, COALESCE(early_departure_minutes,0) AS early_departure_minutes, COALESCE(overtime_minutes,0) AS overtime_minutes FROM attendance WHERE employee_id = ? ORDER BY date DESC LIMIT 60`, [emp.id]).catch(() => []);
        const sum = (rows, k) => (rows || []).reduce((a, r) => a + Number(r[k] || 0), 0);
        const present = (attendance || []).filter(a => a.check_in).length;
        const absent = (attendance || []).filter(a => a.status === 'absent').length;
        const delay = sum(attendance, 'delay_minutes') + sum(attendance, 'early_departure_minutes');
        const overtime = sum(attendance, 'overtime_minutes');
        const disciplinary = await dbAll(`SELECT * FROM hr_disciplinary WHERE employee_id = ? ORDER BY incident_date DESC, id DESC`, [emp.id]);
        const custody = await dbAll(`SELECT * FROM hr_custody WHERE employee_id = ? ORDER BY id DESC`, [emp.id]);
        const documents = await dbAll(`SELECT id, document_type, title, file_path, expiry_date FROM employee_documents WHERE employee_id = ? ORDER BY id DESC`, [emp.id]).catch(() => []);
        const biometric = await dbAll(`SELECT biometric_code, biometric_name FROM hr_biometric_map WHERE employee_id = ?`, [emp.id]);
        res.json({
            success: true,
            employee: { id: emp.id, name: emp.name, section_name: emp.section_name || 'عام', shift_start: emp.shift_start || '08:30', shift_end: emp.shift_end || '17:30' },
            attendance_summary: { present_days: present, absent_days: absent, total_delay_minutes: delay, total_overtime_minutes: overtime, net_financial_impact: 0 },
            attendance: attendance || [], disciplinary: disciplinary || [], custody: custody || [],
            documents: documents || [], biometric: biometric || []
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/hr/disciplinary', async (req, res) => {
    try {
        await ensureHrTables();
        let sql = `SELECT d.*, e.name AS employee_name, s.name AS section_name FROM hr_disciplinary d LEFT JOIN employees e ON e.id = d.employee_id LEFT JOIN sections s ON s.id = e.section_id WHERE 1=1`;
        const params = [];
        if (req.query.employee_id) { sql += ` AND d.employee_id = ?`; params.push(req.query.employee_id); }
        if (req.query.record_type) { sql += ` AND d.record_type = ?`; params.push(req.query.record_type); }
        sql += ` ORDER BY d.incident_date DESC, d.id DESC`;
        res.json(await dbAll(sql, params) || []);
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/hr/disciplinary', async (req, res) => {
    try {
        await ensureHrTables();
        const b = req.body || {};
        if (!b.employee_id || !String(b.title || '').trim()) return res.status(400).json({ success: false, message: 'الموظف والعنوان مطلوبان' });
        const r = await dbRun(`INSERT INTO hr_disciplinary (employee_id, record_type, severity, incident_date, title, reason, action_taken, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [b.employee_id, b.record_type || 'notice', b.severity || 'low', b.incident_date || hrTodayRiyadh(), String(b.title).trim(), b.reason || '', b.action_taken || '', (req.authUser && req.authUser.username) || '']);
        res.json({ success: true, id: r.lastID || r.insertId, message: 'تم حفظ السجل' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/hr/disciplinary/:id', async (req, res) => {
    try { await ensureHrTables(); await dbRun(`DELETE FROM hr_disciplinary WHERE id = ?`, [req.params.id]); res.json({ success: true }); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/hr/announcements', async (req, res) => {
    try {
        await ensureHrTables();
        const rows = await dbAll(`SELECT a.*, s.name AS section_name FROM hr_announcements a LEFT JOIN sections s ON s.id = a.target_section_id ORDER BY a.id DESC`);
        res.json(rows || []);
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/hr/announcements', async (req, res) => {
    try {
        await ensureHrTables();
        const b = req.body || {};
        if (!String(b.title || '').trim() || !String(b.body || '').trim()) return res.status(400).json({ success: false, message: 'العنوان والنص مطلوبان' });
        const r = await dbRun(`INSERT INTO hr_announcements (title, body, target_section_id, priority, created_by) VALUES (?, ?, ?, ?, ?)`,
            [String(b.title).trim(), String(b.body).trim(), b.target_section_id || null, b.priority || 'normal', (req.authUser && req.authUser.username) || '']);
        res.json({ success: true, id: r.lastID || r.insertId, message: 'تم نشر التعميم' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/hr/announcements/:id', async (req, res) => {
    try { await ensureHrTables(); await dbRun(`DELETE FROM hr_announcements WHERE id = ?`, [req.params.id]); res.json({ success: true }); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/hr/documents/expiring', async (req, res) => {
    try {
        await ensureHrTables();
        const rows = await dbAll(`SELECT d.id, d.document_type, d.title, d.file_path, d.expiry_date, e.name AS employee_name, s.name AS section_name FROM employee_documents d LEFT JOIN employees e ON e.id = d.employee_id LEFT JOIN sections s ON s.id = e.section_id ORDER BY d.expiry_date IS NULL, d.expiry_date ASC`).catch(() => []);
        const today = new Date(hrTodayRiyadh() + 'T00:00:00Z').getTime();
        res.json((rows || []).map(d => {
            const days = d.expiry_date ? Math.round((new Date(String(d.expiry_date).slice(0, 10) + 'T00:00:00Z').getTime() - today) / 86400000) : null;
            return { ...d, days_remaining: days, expiry_status: days === null ? 'unknown' : days < 0 ? 'expired' : days <= 7 ? 'critical' : days <= 30 ? 'soon' : 'valid' };
        }));
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/hr/documents/:id/expiry', async (req, res) => {
    try {
        await ensureHrTables();
        const v = (req.body || {}).expiry_date || null;
        if (v && !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return res.status(400).json({ success: false, message: 'تاريخ غير صالح' });
        await dbRun(`UPDATE employee_documents SET expiry_date = ? WHERE id = ?`, [v, req.params.id]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/hr/custody', async (req, res) => {
    try {
        await ensureHrTables();
        let sql = `SELECT c.*, e.name AS employee_name, s.name AS section_name FROM hr_custody c LEFT JOIN employees e ON e.id = c.employee_id LEFT JOIN sections s ON s.id = e.section_id WHERE 1=1`;
        const params = [];
        if (req.query.employee_id) { sql += ` AND c.employee_id = ?`; params.push(req.query.employee_id); }
        if (req.query.status) { sql += ` AND c.status = ?`; params.push(req.query.status); }
        sql += ` ORDER BY c.id DESC`;
        res.json(await dbAll(sql, params) || []);
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/hr/custody', async (req, res) => {
    try {
        await ensureHrTables();
        const b = req.body || {};
        if (!b.employee_id || !String(b.item_name || '').trim()) return res.status(400).json({ success: false, message: 'الموظف واسم العهدة مطلوبان' });
        const r = await dbRun(`INSERT INTO hr_custody (employee_id, item_name, item_category, serial_number, condition_note, handed_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [b.employee_id, String(b.item_name).trim(), b.item_category || 'other', b.serial_number || '', b.condition_note || '', b.handed_date || hrTodayRiyadh(), (req.authUser && req.authUser.username) || '']);
        res.json({ success: true, id: r.lastID || r.insertId, message: 'تم تسجيل العهدة' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/hr/custody/:id', async (req, res) => {
    try {
        await ensureHrTables();
        const st = String((req.body || {}).status || 'returned');
        if (!['handed', 'returned', 'damaged'].includes(st)) return res.status(400).json({ success: false, message: 'حالة غير معروفة' });
        await dbRun(`UPDATE hr_custody SET status = ?, returned_date = ? WHERE id = ?`, [st, st === 'returned' ? hrTodayRiyadh() : null, req.params.id]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/hr/custody/:id', async (req, res) => {
    try { await ensureHrTables(); await dbRun(`DELETE FROM hr_custody WHERE id = ?`, [req.params.id]); res.json({ success: true }); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ===== حضور: دوال مشتركة للاستيراد والعرض والحفظ =====
function attNorm(v){return String(v||'').trim().toLowerCase().replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/\s+/g,' ');}
function attPad(n){return String(n).padStart(2,'0');}
function attWall(v){
    if(v===null||v===undefined||v==='')return null;
    if(v instanceof Date&&!isNaN(v))return v.getFullYear()+'-'+attPad(v.getMonth()+1)+'-'+attPad(v.getDate())+' '+attPad(v.getHours())+':'+attPad(v.getMinutes())+':'+attPad(v.getSeconds());
    if(typeof v==='number'&&v>20000){const d=new Date(Math.round((v-25569)*86400000));return d.toISOString().slice(0,10)+' '+d.toISOString().slice(11,19);}
    const m=String(v).trim().match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|ص|م)?/i);
    if(m){let h=+m[4];const mer=(m[7]||'').toUpperCase();if((mer==='PM'||mer==='م')&&h<12)h+=12;if((mer==='AM'||mer==='ص')&&h===12)h=0;
        return m[1]+'-'+attPad(m[2])+'-'+attPad(m[3])+' '+attPad(h)+':'+m[5]+':'+(m[6]||'00');}
    const m2=String(v).trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|ص|م)?/i);
    if(m2){let h=+m2[4];const mer=(m2[7]||'').toUpperCase();if((mer==='PM'||mer==='م')&&h<12)h+=12;if((mer==='AM'||mer==='ص')&&h===12)h=0;
        return m2[3]+'-'+attPad(m2[2])+'-'+attPad(m2[1])+' '+attPad(h)+':'+m2[5]+':'+(m2[6]||'00');}
    return null;
}
function attWallOut(v){ // إخراج جداري ثابت بلا إزاحة منطقة زمنية مهما رجع من MySQL/SQLite
    if(!v)return null;
    if(v instanceof Date&&!isNaN(v))return attWall(v);
    const w=attWall(v); if(w)return w;
    const d=String(v).match(/^\d{4}-\d{2}-\d{2}/); return d?d[0]:String(v);
}
function attDateOut(v){const w=attWallOut(v);return w?String(w).slice(0,10):null;}
function attMin(w){return w?(+String(w).slice(11,13))*60+(+String(w).slice(14,16)):null;}
function attDaily(date,times){
    const t=[...new Set(times)].sort();
    const first=t[0],last=t[t.length-1];
    let check_in=null,check_out=null,missing_punch=null;
    if(t.length>=2&&attMin(last)-attMin(first)>=30){check_in=first;check_out=last;}
    else if(attMin(first)<13*60){check_in=first;missing_punch='checkout';}
    else{check_out=last;missing_punch='checkin';}
    return {date,check_in,check_out,missing_punch,punches:t.length,
        check_in_time:check_in?check_in.slice(11,16):null,check_out_time:check_out?check_out.slice(11,16):null};
}
async function attSaveMapping(empId,code,name,dept){
    code=String(code||'').trim(); name=String(name||'').trim();
    if(!code&&!name)return;
    await ensureHrTables();
    let row=code?await dbGet(`SELECT id FROM hr_biometric_map WHERE biometric_code = ?`,[code]).catch(()=>null):null;
    if(!row&&name)row=await dbGet(`SELECT id FROM hr_biometric_map WHERE biometric_name = ?`,[name]).catch(()=>null);
    if(row)await dbRun(`UPDATE hr_biometric_map SET employee_id=?,biometric_code=?,biometric_name=?,department=? WHERE id=?`,
        [empId,code||'',name,dept||'',row.id]).catch(()=>{});
    else await dbRun(`INSERT INTO hr_biometric_map (employee_id,biometric_code,biometric_name,department) VALUES (?,?,?,?)`,
        [empId,code||'',name,dept||'']).catch(()=>{});
}
async function attUpsertDay(empId,d,shiftStart,shiftEnd,grace){
    const toMin=t=>{const[h,m]=String(t||'08:00').split(':').map(Number);return(h||0)*60+(m||0);};
    const inMin=attMin(d.check_in),outMin=attMin(d.check_out);
    const late=inMin!==null?Math.max(0,inMin-toMin(shiftStart)-grace):0;
    const early=outMin!==null?Math.max(0,toMin(shiftEnd)-outMin-grace):0;
    const overtime=outMin!==null?Math.max(0,outMin-toMin(shiftEnd)):0;
    const hours=(inMin!==null&&outMin!==null&&outMin>inMin)?Math.round(((outMin-inMin)/60)*100)/100:0;
    const incomplete=!!d.missing_punch||!d.check_in||!d.check_out;
    const status=incomplete?'incomplete':(late>0?'late':'present');
    const vals=[d.check_in||null,d.check_out||null,d.check_in?d.check_in.slice(11,16):null,d.check_out?d.check_out.slice(11,16):null,
        status,late,late,early,early,overtime,hours,shiftStart,shiftEnd];
    const existing=await dbGet('SELECT id FROM attendance WHERE employee_id = ? AND date = ?',[empId,d.date]);
    if(existing)await dbRun(`UPDATE attendance SET check_in=?,check_out=?,check_in_time=?,check_out_time=?,status=?,delay_minutes=?,late_minutes=?,early_departure_minutes=?,early_leaving_minutes=?,overtime_minutes=?,total_hours=?,shift_start=?,shift_end=? WHERE id=?`,
        [...vals,existing.id]);
    else await dbRun(`INSERT INTO attendance (employee_id,date,check_in,check_out,check_in_time,check_out_time,status,delay_minutes,late_minutes,early_departure_minutes,early_leaving_minutes,overtime_minutes,total_hours,shift_start,shift_end) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [empId,d.date,...vals]);
    return {late,early,overtime,incomplete};
}

// معاينة استيراد بصمات Excel: قراءة فقط، الاعتماد في مسار commit أدناه
// ويكتب في جدول attendance الحالي بنفس قواعد الاستيراد القائم.
app.post('/api/attendance/import-excel/preview', upload.single('file'), async (req, res) => {
    try {
        await ensureHrTables();
        if (!req.file) return res.status(400).json({ success: false, message: 'اختر ملف البصمات أولًا' });
        const wb = xlsx.readFile(req.file.path, { cellDates: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = xlsx.utils.sheet_to_json(ws, { header: 1, raw: true });
        try { fs.unlinkSync(req.file.path); } catch (e) {}
        const employees = await dbAll(`SELECT e.id, e.name, u.username, s.name AS section_name, s.shift_start, s.shift_end FROM employees e LEFT JOIN users u ON u.employee_id = e.id LEFT JOIN sections s ON s.id = e.section_id WHERE e.is_active = 1`);
        const maps = await dbAll(`SELECT * FROM hr_biometric_map`).catch(() => []);
        const empById = new Map((employees || []).map(e => [Number(e.id), e]));
        const byName = new Map(), firstCount = new Map();
        for (const e of employees || []) { const f = attNorm(String(e.name || '').split(' ')[0]); firstCount.set(f, (firstCount.get(f) || 0) + 1); }
        for (const e of employees || []) {
            byName.set(attNorm(e.name), e);
            if (e.username) byName.set(attNorm(e.username), e);
            const f = attNorm(String(e.name || '').split(' ')[0]);
            if (f && firstCount.get(f) === 1 && !byName.has(f)) byName.set(f, e);
        }
        const mapByCode = new Map(), mapByName = new Map();
        for (const m of maps || []) {
            if (String(m.biometric_code || '').trim()) mapByCode.set(String(m.biometric_code).trim(), m);
            if (m.biometric_name) mapByName.set(attNorm(m.biometric_name), m);
        }
        // اكتشاف الأعمدة بنوع البيانات لا بالعناوين: عناوين attends.xls العربية
        // مشوّشة الترميز، وترتيبه (الاسم، التاريخ والوقت، رقم البصمة) يختلف عن ZKTeco.
        const dataRows = (rows || []).filter(r => Array.isArray(r) && r.some(c => attWall(c)));
        if (!dataRows.length) return res.status(400).json({ success: false, message: 'لم أجد بصمات صالحة في الملف. تأكد أنه ملف بصمات فيه اسم وتاريخ ووقت.' });
        const maxCols = Math.max(...dataRows.map(r => r.length));
        const colScore = Array.from({ length: maxCols }, (_, i) => {
            let wall = 0, code = 0, text = 0;
            for (const r of dataRows) {
                const c = r[i];
                if (attWall(c)) wall++;
                else if (c !== null && c !== undefined && String(c).trim() !== '') {
                    if (/^\d{1,10}$/.test(String(c).trim())) code++; else text++;
                }
            }
            return { i, wall, code, text };
        });
        const dtCol = [...colScore].sort((a, b) => b.wall - a.wall)[0].i;
        const rest = colScore.filter(c => c.i !== dtCol);
        // رقم البصمة: عمود قيمه أرقام قصيرة متكررة؛ الاسم: عمود نصي؛ الباقي قسم إن وجد
        const codeCol = [...rest].sort((a, b) => b.code - a.code)[0];
        const hasCode = codeCol && codeCol.code >= dataRows.length * 0.5;
        const nameCandidates = rest.filter(c => !hasCode || c.i !== codeCol.i);
        const nameCol = [...nameCandidates].sort((a, b) => (b.text + b.code) - (a.text + a.code))[0];
        const deptCol = nameCandidates.find(c => nameCol && c.i !== nameCol.i && c.text > 0);
        const peopleMap = new Map();
        let totalPunches = 0, minDate = null, maxDate = null;
        for (const row of dataRows) {
            const wall = attWall(row[dtCol]);
            if (!wall) continue;
            const name = nameCol ? String(row[nameCol.i] ?? '').trim() : '';
            const code = hasCode ? String(row[codeCol.i] ?? '').trim() : '';
            const dept = deptCol ? String(row[deptCol.i] ?? '').trim() : '';
            if (!name && !code) continue;
            totalPunches++;
            const date = wall.slice(0, 10);
            if (!minDate || date < minDate) minDate = date;
            if (!maxDate || date > maxDate) maxDate = date;
            const key = code ? 'code:' + code : 'name:' + attNorm(name);
            if (!peopleMap.has(key)) peopleMap.set(key, { biometric_name: name || code, biometric_code: code, department: dept, days: new Map() });
            const person = peopleMap.get(key);
            if (!person.days.has(date)) person.days.set(date, []);
            person.days.get(date).push(wall);
        }
        const people = [...peopleMap.values()].map(p => {
            const saved = (p.biometric_code && mapByCode.get(p.biometric_code)) || mapByName.get(attNorm(p.biometric_name));
            const byExact = byName.get(attNorm(p.biometric_name));
            const matched = saved && empById.has(Number(saved.employee_id)) ? Number(saved.employee_id)
                : (byExact ? Number(byExact.id) : null);
            const daily = [...p.days.entries()].sort().map(([date, times]) => attDaily(date, times));
            return {
                biometric_name: p.biometric_name, biometric_code: p.biometric_code, department: p.department,
                matched_employee_id: matched,
                match_source: matched ? (saved && Number(saved.employee_id) === matched ? 'saved_map' : 'name_match') : null,
                days_present: daily.length,
                incomplete_days: daily.filter(d => d.missing_punch).length,
                daily_records: daily
            };
        }).sort((a, b) => String(a.biometric_code).localeCompare(String(b.biometric_code), 'en', { numeric: true }));
        res.json({
            success: true, file_name: req.file.originalname || 'ملف البصمات',
            total_punches: totalPunches, unmatched_count: people.filter(p => !p.matched_employee_id).length,
            date_range: { from: minDate || '', to: maxDate || '' },
            employees: employees || [], people
        });
    } catch (e) { res.status(500).json({ success: false, message: 'تعذر تحليل الملف: ' + e.message }); }
});
app.post('/api/attendance/import-excel/commit', async (req, res) => {
    try {
        await ensureHrTables();
        const b = req.body || {};
        const people = Array.isArray(b.people) ? b.people : [];
        if (!people.length) return res.status(400).json({ success: false, message: 'لا موظفين مربوطين للاعتماد' });
        const grace = Math.max(0, parseInt(b.grace_minutes, 10) || 0);
        const offDays = new Set(Array.isArray(b.weekly_off_days) ? b.weekly_off_days.map(Number) : [5]);
        const recordAbsences = b.record_absences !== false;
        const dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date_from || '')) ? b.date_from : null;
        const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date_to || '')) ? b.date_to : null;
        const allDates = [];
        if (dateFrom && dateTo && dateFrom <= dateTo) {
            const cur = new Date(dateFrom + 'T00:00:00Z'), end = new Date(dateTo + 'T00:00:00Z');
            while (cur <= end && allDates.length < 366) { allDates.push(cur.toISOString().slice(0, 10)); cur.setUTCDate(cur.getUTCDate() + 1); }
        }
        const summary = [];
        let recordsCount = 0, absencesCount = 0;
        for (const person of people) {
            const emp = await dbGet(`SELECT e.id, e.name, s.name AS section_name, s.shift_start, s.shift_end FROM employees e LEFT JOIN sections s ON s.id = e.section_id WHERE e.id = ?`, [person.employee_id]);
            if (!emp) continue;
            if (b.save_mappings !== false) await attSaveMapping(emp.id, person.biometric_code, person.biometric_name, person.department);
            const shiftStart = b.use_custom_shift && b.custom_shift_start ? String(b.custom_shift_start).slice(0, 5) : (emp.shift_start || '08:30');
            const shiftEnd = b.use_custom_shift && b.custom_shift_end ? String(b.custom_shift_end).slice(0, 5) : (emp.shift_end || '17:30');
            const dailyMap = new Map();
            for (const d of person.daily_records || []) if (d && d.date && (d.check_in || d.check_out)) dailyMap.set(d.date, d);
            let leaves = [];
            try { leaves = await dbAll(`SELECT start_date, end_date FROM leave_requests WHERE employee_id = ? AND status = 'approved'`, [emp.id]); } catch (e) {}
            const onLeave = ds => (leaves || []).some(l => ds >= String(l.start_date).slice(0, 10) && ds <= String(l.end_date).slice(0, 10));
            let present = 0, absent = 0, leave = 0, incomplete = 0, delayTotal = 0, overtimeTotal = 0;
            const dates = [...new Set([...allDates, ...dailyMap.keys()])].sort();
            for (const dateStr of dates) {
                const d = dailyMap.get(dateStr);
                if (d) {
                    const r = await attUpsertDay(emp.id, d, shiftStart, shiftEnd, grace);
                    present++; recordsCount++;
                    if (r.incomplete) incomplete++;
                    delayTotal += r.late + r.early; overtimeTotal += r.overtime;
                } else if (recordAbsences && allDates.length) {
                    if (offDays.has(new Date(dateStr + 'T00:00:00Z').getUTCDay())) continue;
                    const status = onLeave(dateStr) ? 'leave' : 'absent';
                    if (status === 'leave') leave++; else absent++;
                    const existing = await dbGet('SELECT id FROM attendance WHERE employee_id = ? AND date = ?', [emp.id, dateStr]);
                    if (existing) await dbRun(`UPDATE attendance SET check_in=NULL,check_out=NULL,check_in_time=NULL,check_out_time=NULL,status=?,delay_minutes=0,late_minutes=0,early_departure_minutes=0,early_leaving_minutes=0,overtime_minutes=0,total_hours=0,shift_start=?,shift_end=? WHERE id=?`,
                        [status, shiftStart, shiftEnd, existing.id]);
                    else await dbRun(`INSERT INTO attendance (employee_id,date,check_in,check_out,check_in_time,check_out_time,status,delay_minutes,late_minutes,early_departure_minutes,early_leaving_minutes,overtime_minutes,total_hours,shift_start,shift_end) VALUES (?,?,NULL,NULL,NULL,NULL,?,0,0,0,0,0,0,?,?)`,
                        [emp.id, dateStr, status, shiftStart, shiftEnd]);
                    recordsCount++;
                    if (status === 'absent') {
                        try {
                            const exAbs = await dbGet('SELECT id FROM absences WHERE employee_id = ? AND date = ?', [emp.id, dateStr]);
                            if (!exAbs) { await dbRun('INSERT INTO absences (employee_id, date, reason) VALUES (?, ?, ?)', [emp.id, dateStr, 'غياب تلقائي من سجل البصمة']); absencesCount++; }
                        } catch (e) {}
                    }
                }
            }
            summary.push({
                employee_id: emp.id, employee_name: emp.name, section_name: emp.section_name || 'عام',
                present_days: present, absent_days: absent, leave_days: leave, incomplete_days: incomplete,
                total_delay_minutes: delayTotal, total_overtime_minutes: overtimeTotal
            });
        }
        res.json({ success: true, message: 'تم اعتماد استيراد الحضور لـ ' + summary.length + ' موظف (' + recordsCount + ' سجل يومي)', summary, records_count: recordsCount, absences_count: absencesCount });
    } catch (e) { res.status(500).json({ success: false, message: 'خطأ في اعتماد الاستيراد: ' + e.message }); }
});
async function hrAttendanceSummary(q) {
    const today = hrTodayRiyadh();
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(q.start_date || '')) ? q.start_date : today.slice(0, 8) + '01';
    const end = /^\d{4}-\d{2}-\d{2}$/.test(String(q.end_date || '')) ? q.end_date : today;
    let sql = `SELECT e.id AS employee_id, e.name AS employee_name, s.name AS section_name, s.shift_start, s.shift_end,
        a.date, a.check_in, a.check_out, a.status,
        COALESCE(a.delay_minutes,0) AS delay_minutes, COALESCE(a.early_departure_minutes,0) AS early_departure_minutes,
        COALESCE(a.overtime_minutes,0) AS overtime_minutes, COALESCE(a.total_hours,0) AS total_hours
        FROM employees e LEFT JOIN sections s ON s.id = e.section_id
        LEFT JOIN attendance a ON a.employee_id = e.id AND a.date >= ? AND a.date <= ?
        WHERE e.is_active = 1`;
    const params = [start, end];
    if (q.employee_id && q.employee_id !== 'all') { sql += ` AND e.id = ?`; params.push(q.employee_id); }
    sql += ` ORDER BY e.name ASC, a.date ASC`;
    const rows = await dbAll(sql, params).catch(() => []);
    const byEmp = new Map();
    for (const r of rows || []) {
        if (!byEmp.has(r.employee_id)) {
            byEmp.set(r.employee_id, {
                employee_id: r.employee_id, employee_name: r.employee_name, section_name: r.section_name || 'عام',
                shift_start: r.shift_start || '08:30', shift_end: r.shift_end || '17:30',
                present_days: 0, absent_days: 0, leave_days: 0, incomplete_days: 0,
                total_delay_minutes: 0, total_overtime_minutes: 0, total_hours: 0, days: []
            });
        }
        if (!r.date) continue;
        r.date = attDateOut(r.date); r.check_in = attWallOut(r.check_in); r.check_out = attWallOut(r.check_out);
        const e = byEmp.get(r.employee_id);
        if (r.check_in || r.check_out) e.present_days++;
        if (r.status === 'absent') e.absent_days++;
        if (r.status === 'leave') e.leave_days++;
        if ((r.check_in || r.check_out) && (!r.check_in || !r.check_out || r.status === 'incomplete' || r.status === 'missing_punch')) e.incomplete_days++;
        e.total_delay_minutes += Number(r.delay_minutes || 0) + Number(r.early_departure_minutes || 0);
        e.total_overtime_minutes += Number(r.overtime_minutes || 0);
        e.total_hours = Math.round((e.total_hours + Number(r.total_hours || 0)) * 100) / 100;
        e.days.push(r);
    }
    const employees = [...byEmp.values()];
    const totals = employees.reduce((t, e) => ({
        present_days: t.present_days + e.present_days, absent_days: t.absent_days + e.absent_days,
        incomplete_days: t.incomplete_days + e.incomplete_days,
        total_delay_minutes: t.total_delay_minutes + e.total_delay_minutes,
        total_overtime_minutes: t.total_overtime_minutes + e.total_overtime_minutes
    }), { present_days: 0, absent_days: 0, incomplete_days: 0, total_delay_minutes: 0, total_overtime_minutes: 0 });
    return {
        success: true, period: { start_date: start, end_date: end },
        single_employee_id: (q.employee_id && q.employee_id !== 'all') ? Number(q.employee_id) : null,
        shift_settings: { shift_mode: q.shift_mode || 'section', shift_start: q.shift_start || null, shift_end: q.shift_end || null, grace_minutes: Number(q.grace_minutes || 0) },
        employees, totals
    };
}
app.get('/api/hr/attendance/summary-report', async (req, res) => {
    try { await ensureHrTables(); res.json(await hrAttendanceSummary(req.query || {})); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/hr/attendance/recalculate', async (req, res) => {
    try {
        await ensureHrTables();
        const b = req.body || {};
        const grace = Math.max(0, parseInt(b.grace_minutes, 10) || 0);
        const toMin = t => { const [h, m] = String(t || '08:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
        let sql = `SELECT a.id, a.check_in, a.check_out, s.shift_start, s.shift_end FROM attendance a LEFT JOIN employees e ON e.id = a.employee_id LEFT JOIN sections s ON s.id = e.section_id WHERE a.date >= ? AND a.date <= ?`;
        const params = [b.start_date || '0000-01-01', b.end_date || '9999-12-31'];
        if (b.employee_id && b.employee_id !== 'all') { sql += ` AND a.employee_id = ?`; params.push(b.employee_id); }
        const rows = await dbAll(sql, params).catch(() => []);
        let updated = 0;
        for (const r of rows || []) {
            if (!r.check_in) continue;
            const shiftStart = b.shift_start || r.shift_start || '08:30';
            const shiftEnd = b.shift_end || r.shift_end || '17:30';
            const inMin = toMin(String(r.check_in).slice(11, 16));
            const outMin = r.check_out ? toMin(String(r.check_out).slice(11, 16)) : null;
            const late = Math.max(0, inMin - toMin(shiftStart) - grace);
            const early = outMin !== null ? Math.max(0, toMin(shiftEnd) - outMin - grace) : 0;
            const overtime = outMin !== null ? Math.max(0, outMin - toMin(shiftEnd)) : 0;
            await dbRun(`UPDATE attendance SET delay_minutes = ?, late_minutes = ?, early_departure_minutes = ?, overtime_minutes = ?, shift_start = ?, shift_end = ? WHERE id = ?`,
                [late, late, early, overtime, shiftStart, shiftEnd, r.id]);
            updated++;
        }
        res.json({ success: true, message: 'تمت إعادة احتساب ' + updated + ' سجل حضور', updated });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// متابعة مستندات الشركة الرسمية وتواريخ انتهائها
async function ensureCompanyDocs() {
    await dbRun(`CREATE TABLE IF NOT EXISTS company_documents (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, doc_number TEXT, issuer TEXT, issue_date DATE, expiry_date DATE, importance VARCHAR(64) DEFAULT 'متوسطة', file_path TEXT, notes TEXT, created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
}
app.get('/api/company-documents', async (req, res) => {
    try { await ensureCompanyDocs(); const rows = await dbAll(`SELECT * FROM company_documents ORDER BY expiry_date IS NULL, expiry_date ASC`); res.json(rows || []); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/company-documents', uploadDocument.single('file'), async (req, res) => {
    try {
        await ensureCompanyDocs();
        const b = req.body || {};
        if (!b.name) return res.status(400).json({ success: false, message: 'اسم المستند مطلوب' });
        const filePath = req.file ? '/uploads/documents/' + req.file.filename : (b.file_path || null);
        if (b.id) {
            await dbRun(`UPDATE company_documents SET name = ?, doc_number = ?, issuer = ?, issue_date = ?, expiry_date = ?, importance = ?, file_path = COALESCE(?, file_path), notes = ? WHERE id = ?`,
                [b.name, b.doc_number || null, b.issuer || null, b.issue_date || null, b.expiry_date || null, b.importance || 'متوسطة', filePath, b.notes || null, b.id]);
            return res.json({ success: true, id: Number(b.id) });
        }
        const r = await dbRun(`INSERT INTO company_documents (name, doc_number, issuer, issue_date, expiry_date, importance, file_path, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [b.name, b.doc_number || null, b.issuer || null, b.issue_date || null, b.expiry_date || null, b.importance || 'متوسطة', filePath, b.notes || null, req.user?.username || '']);
        res.json({ success: true, id: r.lastID || r.insertId });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/company-documents/:id', async (req, res) => {
    try { await ensureCompanyDocs(); await dbRun(`DELETE FROM company_documents WHERE id = ?`, [req.params.id]); res.json({ success: true }); }
    catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// صندوق اقتراحات الموظفين النصي: اقتراح مجهول للزملاء، تصويت تأييد،
// رد المدير قبول/رفض/تنفيذ مع سبب يصل صاحبه إشعارًا، والمنفذ يُنسب لصاحبه.
async function ensureSuggestions() {
    await dbRun(`CREATE TABLE IF NOT EXISTS employee_suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER, employee_name TEXT, text TEXT NOT NULL, status VARCHAR(32) DEFAULT 'pending', admin_reply TEXT, replied_by TEXT, replied_at DATETIME, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    await dbRun(`CREATE TABLE IF NOT EXISTS suggestion_votes (id INTEGER PRIMARY KEY AUTOINCREMENT, suggestion_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, UNIQUE(suggestion_id, employee_id))`);
}
async function suggestionsEnabled() {
    const row = await dbGet(`SELECT value FROM settings WHERE key = 'suggestions_enabled'`).catch(() => null);
    return !row || String(row.value) !== 'false'; // مفعّل افتراضيًا، يُغلق من الإعدادات
}
app.get('/api/suggestions', async (req, res) => {
    try {
        await ensureSuggestions();
        const enabled = await suggestionsEnabled();
        const isAdmin = normalizeRole(req.authUser && req.authUser.role) === 'admin';
        const myId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        const rows = await dbAll(`SELECT s.*, (SELECT COUNT(*) FROM suggestion_votes v WHERE v.suggestion_id = s.id) AS votes FROM employee_suggestions s ORDER BY votes DESC, s.id DESC`);
        const myVotes = myId ? await dbAll(`SELECT suggestion_id FROM suggestion_votes WHERE employee_id = ?`, [myId]) : [];
        const voted = new Set((myVotes || []).map(v => Number(v.suggestion_id)));
        const list = (rows || []).map(r => {
            const mine = myId != null && Number(r.employee_id) === myId;
            return {
                id: r.id, text: r.text, status: r.status || 'pending',
                admin_reply: r.admin_reply || '', replied_by: r.replied_by || '',
                replied_at: r.replied_at || null, created_at: r.created_at,
                votes: Number(r.votes || 0), my_vote: voted.has(Number(r.id)), is_mine: mine,
                // الاسم للمدير دائمًا، وللجميع عند التنفيذ نسبةً لصاحبه، ولصاحبه نفسه
                author_name: (isAdmin || mine || r.status === 'done') ? (r.employee_name || '') : ''
            };
        });
        res.json({ enabled, is_admin: isAdmin, suggestions: list });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/suggestions', async (req, res) => {
    try {
        await ensureSuggestions();
        if (!(await suggestionsEnabled())) return res.status(403).json({ success: false, message: 'صندوق الاقتراحات مغلق من الإعدادات' });
        const text = String((req.body && req.body.text) || '').trim();
        if (text.length < 3) return res.status(400).json({ success: false, message: 'اكتب اقتراحك نصًا أولًا' });
        if (text.length > 1000) return res.status(400).json({ success: false, message: 'الاقتراح طويل، اختصره في 1000 حرف' });
        const employeeId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        let name = (req.authUser && req.authUser.username) || '';
        if (employeeId) {
            const emp = await dbGet(`SELECT name FROM employees WHERE id = ?`, [employeeId]).catch(() => null);
            if (emp && emp.name) name = emp.name;
        }
        const r = await dbRun(`INSERT INTO employee_suggestions (employee_id, employee_name, text) VALUES (?, ?, ?)`, [employeeId, name, text]);
        await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('admin', 0, 'اقتراح موظف جديد', ?, 'info')`, [text.slice(0, 200)]).catch(() => {});
        res.json({ success: true, id: r.lastID || r.insertId });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/suggestions/:id/vote', async (req, res) => {
    try {
        await ensureSuggestions();
        if (!(await suggestionsEnabled())) return res.status(403).json({ success: false, message: 'صندوق الاقتراحات مغلق من الإعدادات' });
        const employeeId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        if (!employeeId) return res.status(400).json({ success: false, message: 'التصويت للموظفين فقط' });
        const sug = await dbGet(`SELECT id, employee_id FROM employee_suggestions WHERE id = ?`, [req.params.id]);
        if (!sug) return res.status(404).json({ success: false, message: 'الاقتراح غير موجود' });
        if (Number(sug.employee_id) === employeeId) return res.status(400).json({ success: false, message: 'لا تصوت لاقتراحك' });
        const existing = await dbGet(`SELECT id FROM suggestion_votes WHERE suggestion_id = ? AND employee_id = ?`, [req.params.id, employeeId]);
        if (existing) await dbRun(`DELETE FROM suggestion_votes WHERE id = ?`, [existing.id]);
        else await dbRun(`INSERT INTO suggestion_votes (suggestion_id, employee_id) VALUES (?, ?)`, [req.params.id, employeeId]);
        const c = await dbGet(`SELECT COUNT(*) AS c FROM suggestion_votes WHERE suggestion_id = ?`, [req.params.id]);
        res.json({ success: true, votes: Number(c.c || 0), my_vote: !existing });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.put('/api/suggestions/:id/reply', async (req, res) => {
    try {
        await ensureSuggestions();
        const status = String((req.body && req.body.status) || '');
        if (!['pending', 'accepted', 'rejected', 'done'].includes(status)) return res.status(400).json({ success: false, message: 'حالة غير صحيحة' });
        const reply = String((req.body && req.body.reply) || '').trim().slice(0, 1000);
        const sug = await dbGet(`SELECT * FROM employee_suggestions WHERE id = ?`, [req.params.id]);
        if (!sug) return res.status(404).json({ success: false, message: 'الاقتراح غير موجود' });
        await dbRun(`UPDATE employee_suggestions SET status = ?, admin_reply = ?, replied_by = ?, replied_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [status, reply, (req.authUser && req.authUser.username) || 'admin', req.params.id]);
        const labels = { pending: 'قيد الدراسة', accepted: 'مقبول', rejected: 'مرفوض', done: 'تم تنفيذه' };
        if (sug.employee_id) await notifyEmployee(sug.employee_id, 'رد على اقتراحك', 'اقتراحك أصبح: ' + labels[status] + (reply ? ' — ' + reply : ''));
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.delete('/api/suggestions/:id', async (req, res) => {
    try {
        await ensureSuggestions();
        await dbRun(`DELETE FROM suggestion_votes WHERE suggestion_id = ?`, [req.params.id]);
        await dbRun(`DELETE FROM employee_suggestions WHERE id = ?`, [req.params.id]);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// استعارة الأدوات بين الموظفين (ميزة ثانوية بصفحة خاصة): A يستعير من B
// بكتابة اسم الأداة نصًا، يصل B إشعار بالتاريخ والوقت، A يضغط «رجعتها»
// ثم B يضغط «استلمت» فيغلق السجل، وبينهما بانتظار تأكيد الاستلام.
async function ensureToolLoans() {
    await dbRun(`CREATE TABLE IF NOT EXISTS tool_loans (id INTEGER PRIMARY KEY AUTOINCREMENT, borrower_id INTEGER NOT NULL, borrower_name TEXT, owner_id INTEGER NOT NULL, owner_name TEXT, tool_name TEXT NOT NULL, status VARCHAR(32) DEFAULT 'borrowed', borrowed_at DATETIME DEFAULT CURRENT_TIMESTAMP, returned_at DATETIME, confirmed_at DATETIME, overdue_notified_at DATETIME)`);
}
async function toolLoansSettings() {
    const en = await dbGet(`SELECT value FROM settings WHERE key = 'tool_loans_enabled'`).catch(() => null);
    const od = await dbGet(`SELECT value FROM settings WHERE key = 'tool_loan_overdue_days'`).catch(() => null);
    const days = Math.max(1, Math.min(90, parseInt(od && od.value, 10) || 3));
    return { enabled: !en || String(en.value) !== 'false', overdue_days: days };
}
async function toolLoanEmployees() {
    // كل موظفي الميكانيكا والكهرباء والكشف، باستثناء الاستقبال
    // والإداريين والمندوب. اسم القسم قد يكون «مكانيكا» دون ياء.
    const rows = await dbAll(`SELECT e.id, e.name, e.specialty, s.name AS section_name, u.role AS user_role FROM employees e LEFT JOIN sections s ON e.section_id = s.id LEFT JOIN users u ON u.employee_id = e.id WHERE e.is_active = 1 OR e.is_active IS NULL ORDER BY e.name`).catch(() => []);
    const label = e => {
        const sec = String(e.section_name || '');
        const role = String(e.user_role || '').toLowerCase();
        if (['admin', 'reception', 'delegate', 'parts_delegate'].includes(role)) return null;
        if (/استقبال|خدمة العملاء|إدارة|ادارة|إداري|اداري|محاسب|مندوب|قطع|reception|admin|delegate/.test(sec)) return null;
        if (e.specialty === 'mechanic' || /مكانيكا|ميكانيكا|ميكانيك|mechanic/i.test(sec)) return 'ميكانيكا';
        if (e.specialty === 'electrical' || /كهرباء|كهربائي|electrical/i.test(sec)) return 'كهرباء';
        if (e.specialty === 'inspection' || /كشف|فحص|inspection/i.test(sec)) return 'كشف';
        if (role === 'technician') return 'ورشة';
        return null;
    };
    const seen = new Set();
    return (rows || []).map(e => ({ id: e.id, name: e.name, group: label(e) }))
        .filter(e => e.group && !seen.has(Number(e.id)) && seen.add(Number(e.id)));
}
app.get('/api/tool-loans', async (req, res) => {
    try {
        await ensureToolLoans();
        const cfg = await toolLoansSettings();
        const isAdmin = normalizeRole(req.authUser && req.authUser.role) === 'admin';
        const myId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        const rows = await dbAll(`SELECT * FROM tool_loans ORDER BY id DESC LIMIT 300`);
        const now = Date.now();
        const list = (rows || []).filter(r => isAdmin || Number(r.borrower_id) === myId || Number(r.owner_id) === myId).map(r => ({
            id: r.id, tool_name: r.tool_name, status: r.status || 'borrowed',
            borrower_id: r.borrower_id, borrower_name: r.borrower_name || '',
            owner_id: r.owner_id, owner_name: r.owner_name || '',
            borrowed_at: r.borrowed_at, returned_at: r.returned_at, confirmed_at: r.confirmed_at,
            overdue: r.status !== 'confirmed' && (now - new Date(String(r.borrowed_at).replace(' ', 'T')).getTime()) > cfg.overdue_days * 86400000
        }));
        const employees = (await toolLoanEmployees()).filter(e => Number(e.id) !== myId);
        res.json({ enabled: cfg.enabled, overdue_days: cfg.overdue_days, is_admin: isAdmin, my_id: myId, employees, loans: list });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/tool-loans', async (req, res) => {
    try {
        await ensureToolLoans();
        const cfg = await toolLoansSettings();
        if (!cfg.enabled) return res.status(403).json({ success: false, message: 'استعارة الأدوات مغلقة من الإعدادات' });
        const borrowerId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        if (!borrowerId) return res.status(400).json({ success: false, message: 'الاستعارة للموظفين فقط' });
        const ownerId = Number(req.body && req.body.owner_id);
        const toolName = String((req.body && req.body.tool_name) || '').trim().slice(0, 200);
        if (!ownerId || ownerId === borrowerId) return res.status(400).json({ success: false, message: 'اختر موظفًا آخر صاحب الأداة' });
        if (toolName.length < 2) return res.status(400).json({ success: false, message: 'اكتب اسم الأداة المستعارة' });
        const emps = await toolLoanEmployees();
        const owner = emps.find(e => Number(e.id) === ownerId);
        if (!owner) return res.status(400).json({ success: false, message: 'صاحب الأداة يجب أن يكون من الميكانيكا أو الكهرباء أو الكشف' });
        const me = await dbGet(`SELECT name FROM employees WHERE id = ?`, [borrowerId]).catch(() => null);
        const borrowerName = (me && me.name) || (req.authUser && req.authUser.username) || '';
        const r = await dbRun(`INSERT INTO tool_loans (borrower_id, borrower_name, owner_id, owner_name, tool_name) VALUES (?, ?, ?, ?, ?)`,
            [borrowerId, borrowerName, ownerId, owner.name, toolName]);
        const when = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' });
        await notifyEmployee(ownerId, 'استعارة أداة', borrowerName + ' استعار منك: ' + toolName + ' — ' + when);
        res.json({ success: true, id: r.lastID || r.insertId });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/tool-loans/:id/return', async (req, res) => {
    try {
        await ensureToolLoans();
        const myId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        const loan = await dbGet(`SELECT * FROM tool_loans WHERE id = ?`, [req.params.id]);
        if (!loan) return res.status(404).json({ success: false, message: 'سجل الاستعارة غير موجود' });
        if (Number(loan.borrower_id) !== myId) return res.status(403).json({ success: false, message: 'المستعير وحده يعلن الإرجاع' });
        if (loan.status !== 'borrowed') return res.status(400).json({ success: false, message: 'هذه الاستعارة ليست مفتوحة' });
        await dbRun(`UPDATE tool_loans SET status = 'returned', returned_at = CURRENT_TIMESTAMP WHERE id = ?`, [req.params.id]);
        const when = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' });
        await notifyEmployee(loan.owner_id, 'إرجاع أداة بانتظار تأكيدك', (loan.borrower_name || '') + ' أرجع لك: ' + loan.tool_name + ' — ' + when + '. أكد الاستلام من صفحة استعارة الأدوات.');
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/tool-loans/:id/confirm', async (req, res) => {
    try {
        await ensureToolLoans();
        const myId = req.authUser && req.authUser.employee_id != null ? Number(req.authUser.employee_id) : null;
        const loan = await dbGet(`SELECT * FROM tool_loans WHERE id = ?`, [req.params.id]);
        if (!loan) return res.status(404).json({ success: false, message: 'سجل الاستعارة غير موجود' });
        if (Number(loan.owner_id) !== myId) return res.status(403).json({ success: false, message: 'صاحب الأداة وحده يؤكد الاستلام' });
        if (loan.status !== 'returned') return res.status(400).json({ success: false, message: 'لا إرجاع بانتظار التأكيد في هذا السجل' });
        await dbRun(`UPDATE tool_loans SET status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP WHERE id = ?`, [req.params.id]);
        const when = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' });
        await notifyEmployee(loan.borrower_id, 'تم تأكيد استلام الأداة', (loan.owner_name || '') + ' أكد استلام: ' + loan.tool_name + ' — ' + when);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
// تنبيه تأخير الاستعارة: مرة واحدة لكل سجل تجاوز مدة الإعدادات
async function checkToolLoanOverdue() {
    try {
        await ensureToolLoans();
        const cfg = await toolLoansSettings();
        if (!cfg.enabled) return;
        const rows = await dbAll(`SELECT * FROM tool_loans WHERE status = 'borrowed' AND overdue_notified_at IS NULL`);
        const now = Date.now();
        for (const r of rows || []) {
            if ((now - new Date(String(r.borrowed_at).replace(' ', 'T')).getTime()) > cfg.overdue_days * 86400000) {
                await notifyEmployee(r.borrower_id, 'تنبيه تأخير أداة مستعارة', 'الأداة «' + r.tool_name + '» عندك من ' + (r.owner_name || '') + ' منذ أكثر من ' + cfg.overdue_days + ' يوم. أرجعها أو حدث صاحبها.');
                await notifyEmployee(r.owner_id, 'تنبيه تأخير أداة مستعارة', 'أداتك «' + r.tool_name + '» عند ' + (r.borrower_name || '') + ' منذ أكثر من ' + cfg.overdue_days + ' يوم ولم تُرجع بعد.');
                await dbRun(`UPDATE tool_loans SET overdue_notified_at = CURRENT_TIMESTAMP WHERE id = ?`, [r.id]);
            }
        }
    } catch (e) { /* تنبيه ثانوي لا يعطل النظام */ }
}
setTimeout(checkToolLoanOverdue, 60 * 1000);
setInterval(checkToolLoanOverdue, 12 * 60 * 60 * 1000);


// مؤشرات لوحة المدير البيعية
app.get('/api/dashboard-metrics', async (req, res) => {
    try {
        const inv = await dbAll(`SELECT final_amount, invoiced_at, created_at FROM inspections WHERE status = 'invoiced'`);
        const now = new Date(); const ym = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
        const cur = ym(now); const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1); const prev = ym(prevDate);
        const today = now.toISOString().slice(0, 10);
        let todayRev = 0, curRev = 0, prevRev = 0, curCount = 0;
        (inv || []).forEach(r => { const d = r.invoiced_at || r.created_at; const a = Number(r.final_amount || 0);
            if (String(d).slice(0, 10) === today) todayRev += a;
            if (ym(d) === cur) { curRev += a; curCount++; }
            if (ym(d) === prev) prevRev += a; });
        const services = await dbAll(`SELECT service_description AS service_name, COUNT(*) AS c, SUM(total) AS amount FROM inspection_items WHERE service_description IS NOT NULL AND service_description != '' GROUP BY service_description ORDER BY c DESC LIMIT 5`).catch(() => []);
        const techs = await dbAll(`SELECT e.name, SUM(t.net_income) AS income FROM inspection_item_technicians t JOIN employees e ON e.id = t.technician_id GROUP BY e.name ORDER BY income DESC LIMIT 5`).catch(() => []);
        res.json({ today_revenue: todayRev, month_revenue: curRev, prev_month_revenue: prevRev, month_invoices: curCount, avg_invoice: curCount ? curRev / curCount : 0, top_services: services || [], top_technicians: techs || [] });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
// فحص انتهاء الهويات والتأمينات ومستندات الشركة وتنبيه المدير
async function checkExpiries() {
    try {
        const today = new Date(new Date().toDateString());
        const items = [];
        const emps = await dbAll(`SELECT name, id_expiry, insurance_expiry FROM employees WHERE is_active = 1 OR is_active IS NULL`).catch(() => []);
        // تنبيه أسبوعي مجمع واحد بمن لم يسجلوا تاريخ انتهاء هويتهم
        const missing = (emps || []).filter(e => !e.id_expiry).map(e => e.name);
        if (missing.length) {
            const msg = 'موظفون لم يسجلوا تاريخ انتهاء الهوية (' + missing.length + '): ' + missing.join('، ');
            const dupW = await dbGet(`SELECT id FROM sys_notifications WHERE recipient_type = 'admin' AND message LIKE 'موظفون لم يسجلوا تاريخ انتهاء الهوية%' AND created_at >= date('now', '-7 days')`).catch(() => null);
            if (!dupW) await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('admin', 0, 'هويات غير مسجلة', ?, 'warning')`, [msg]).catch(() => {});
        }
        (emps || []).forEach(e => {
            if (e.id_expiry) items.push({ label: 'هوية ' + e.name, date: e.id_expiry });
            if (e.insurance_expiry) items.push({ label: 'تأمين ' + e.name + ' الطبي', date: e.insurance_expiry });
        });
        await ensureCompanyDocs().catch(() => {});
        const docs = await dbAll(`SELECT name, expiry_date, importance FROM company_documents`).catch(() => []);
        (docs || []).forEach(d => { if (d.expiry_date) items.push({ label: 'مستند ' + d.name + ' (أهمية ' + d.importance + ')', date: d.expiry_date }); });
        for (const it of items) {
            const left = Math.ceil((new Date(it.date) - today) / 86400000);
            if ([30, 7, 0].includes(left) || left < 0) {
                const msg = left < 0 ? it.label + ' منتهٍ منذ ' + (-left) + ' يوم' : it.label + ' ينتهي بعد ' + left + ' يوم';
                const dup = await dbGet(`SELECT id FROM sys_notifications WHERE recipient_type = 'admin' AND message = ? AND date(created_at) = date('now')`, [msg]).catch(() => null);
                if (!dup) await dbRun(`INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type) VALUES ('admin', 0, 'تنبيه انتهاء مستند', ?, 'warning')`, [msg]).catch(() => {});
            }
        }
    } catch (e) { /* الفحص لا يعطل الخادم */ }
}
setTimeout(checkExpiries, 15000);
setInterval(checkExpiries, 12 * 60 * 60 * 1000);
app.post('/api/check-expiries', async (req, res) => { await checkExpiries(); res.json({ success: true }); });

// حالات الموعد المسموحة فقط، وما عداها يرفض خادميًا
const APPOINTMENT_STATUSES = ['booked', 'confirmed', 'completed', 'cancelled', 'no_show'];
function normalizeAppointmentAt(value) {
    return String(value || '').trim().replace(' ', 'T').slice(0, 16);
}
function appointmentIdentity(row) {
    const digits = String(row.customer_phone || '').replace(/\D/g, '');
    return digits.length >= 9 ? 'phone:' + digits.slice(-9) : 'name:' + String(row.customer_name || '').trim();
}
// يعيد رسالة خطأ أو null. checkPast=false عند تعديل لا يغير الوقت (إكمال/إلغاء موعد فات)
async function validateAppointment(row, excludeId, checkPast) {
    if (!String(row.customer_name || '').trim()) return { status: 400, message: 'اسم العميل ووقت الموعد مطلوبان' };
    const at = normalizeAppointmentAt(row.appointment_at);
    const when = Date.parse(at);
    if (!at || Number.isNaN(when)) return { status: 400, message: 'وقت الموعد غير صالح' };
    if (checkPast && when < Date.now() - 60000) return { status: 400, message: 'وقت الموعد في الماضي' };
    if (!APPOINTMENT_STATUSES.includes(row.status)) return { status: 400, message: 'حالة الموعد غير صالحة' };
    if (row.status !== 'cancelled') {
        const others = await dbAll(`SELECT * FROM appointments WHERE status != 'cancelled'`).catch(() => []);
        const dup = (others || []).some(o => Number(o.id) !== Number(excludeId || 0)
            && normalizeAppointmentAt(o.appointment_at) === at
            && appointmentIdentity(o) === appointmentIdentity(row));
        if (dup) return { status: 409, message: 'يوجد موعد مسجل لهذا العميل في الوقت نفسه' };
    }
    return null;
}
app.get('/api/appointments', async (req, res) => {
    try {
        await ensureAppointmentsTable();
        const rows = await dbAll(`SELECT * FROM appointments ORDER BY appointment_at DESC LIMIT 500`).catch(() => []);
        res.json({ appointments: rows });
    } catch (error) { res.status(500).json({ message: error.message }); }
});
app.post('/api/appointments', async (req, res) => {
    try {
        await ensureAppointmentsTable();
        const b = req.body || {};
        const row = {
            customer_name: String(b.customer_name || '').trim(),
            customer_phone: b.customer_phone || null, car_type: b.car_type || null,
            plate_number: b.plate_number || null,
            appointment_at: normalizeAppointmentAt(b.appointment_at),
            service_description: b.service_description || null,
            status: b.status || 'booked',
        };
        if (!row.customer_name || !b.appointment_at) return res.status(400).json({ message: 'اسم العميل ووقت الموعد مطلوبان' });
        const invalid = await validateAppointment(row, null, true);
        if (invalid) return res.status(invalid.status).json({ message: invalid.message });
        const r = await dbRun(`INSERT INTO appointments
            (customer_name, customer_phone, car_type, plate_number, appointment_at, service_description, status, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [row.customer_name, row.customer_phone, row.car_type, row.plate_number,
             row.appointment_at, row.service_description, row.status, cashActor(req)]);
        res.json({ success: true, id: r.lastID || r.insertId });
    } catch (error) { res.status(500).json({ message: error.message }); }
});
// تعديل موعد وحالته وإلغاؤه (الإلغاء حالة cancelled لا حذف، فيبقى السجل)
app.put('/api/appointments/:id', async (req, res) => {
    try {
        await ensureAppointmentsTable();
        const existing = await dbGet(`SELECT * FROM appointments WHERE id = ?`, [req.params.id]).catch(() => null);
        if (!existing) return res.status(404).json({ message: 'الموعد غير موجود' });
        const b = req.body || {};
        const pick = (key, fallback) => (b[key] === undefined ? fallback : b[key]);
        const row = {
            customer_name: String(pick('customer_name', existing.customer_name) || '').trim(),
            customer_phone: pick('customer_phone', existing.customer_phone) || null,
            car_type: pick('car_type', existing.car_type) || null,
            plate_number: pick('plate_number', existing.plate_number) || null,
            appointment_at: normalizeAppointmentAt(pick('appointment_at', existing.appointment_at)),
            service_description: pick('service_description', existing.service_description) || null,
            status: pick('status', existing.status) || 'booked',
        };
        const timeChanged = row.appointment_at !== normalizeAppointmentAt(existing.appointment_at);
        const invalid = await validateAppointment(row, existing.id, timeChanged);
        if (invalid) return res.status(invalid.status).json({ message: invalid.message });
        await dbRun(`UPDATE appointments SET customer_name = ?, customer_phone = ?, car_type = ?,
            plate_number = ?, appointment_at = ?, service_description = ?, status = ? WHERE id = ?`,
            [row.customer_name, row.customer_phone, row.car_type, row.plate_number,
             row.appointment_at, row.service_description, row.status, existing.id]);
        res.json({ success: true, id: existing.id, status: row.status });
    } catch (error) { res.status(500).json({ message: error.message }); }
});
// سجل الفواتير حسب التاريخ مع المعاينة
// سجل العميل: زياراته وكروته المفتوحة وفواتيره المغلقة السابقة (استطلاع فقط للمغلقة)
app.get('/api/customers/history', async (req, res) => {
    try {
        const phone = String(req.query.phone || '').replace(/\D/g, '');
        const plate = String(req.query.plate || '').trim();
        const name = String(req.query.name || '').trim();
        const search = String(req.query.search || '').trim();
        let where = '', params = [];
        if (phone.length >= 9) {
            where = `customer_phone LIKE ?`;
            params = ['%' + phone.slice(-9) + '%'];
        } else if (plate) {
            where = `plate_number LIKE ?`;
            params = ['%' + plate + '%'];
        } else if (name) {
            where = `customer_name = ?`;
            params = [name];
        } else if (search) {
            const like = '%' + search + '%';
            const digits = search.replace(/\D/g, '');
            where = `(customer_name LIKE ? OR customer_phone LIKE ? OR plate_number LIKE ?
                      OR invoice_number LIKE ? OR CAST(id AS CHAR) LIKE ?)`;
            params = [like, digits.length >= 9 ? '%' + digits.slice(-9) + '%' : like, like, like, like];
        } else {
            return res.json({ customers: [] });
        }
        const rows = await dbAll(
            `SELECT id, invoice_number, customer_name, customer_phone, car_type, car_model,
                    car_color, plate_number, status, car_status, total_amount, vat_amount,
                    final_amount, paid_amount, remaining_amount, payment_method,
                    invoiced_at, locked_at, created_at
             FROM inspections WHERE ${where}
             ORDER BY COALESCE(invoiced_at, locked_at, created_at) DESC, id DESC LIMIT 500`, params);
        const last9 = v => String(v || '').replace(/\D/g, '').slice(-9);
        const isClosed = r => !!(r.locked_at || r.status === 'invoiced');
        const groups = new Map();
        for (const r of rows) {
            const key = last9(r.customer_phone) || ((r.customer_name || '') + '|' + (r.plate_number || ''));
            if (!groups.has(key)) {
                groups.set(key, {
                    customer_name: r.customer_name || '', customer_phone: r.customer_phone || '',
                    car_type: r.car_type || '', car_model: r.car_model || '', car_color: r.car_color || '',
                    plate_number: r.plate_number || '',
                    visits: 0, closed_count: 0, open_count: 0,
                    open_cards: [], closed_invoices: []
                });
            }
            const g = groups.get(key);
            if (isClosed(r)) { g.closed_count++; g.closed_invoices.push(r); }
            else if (r.status === 'job_order') { g.open_count++; g.open_cards.push(r); }
            else continue; // تسعيرة ليست زيارة تشغيل
            g.visits++;
        }
        const customers = [...groups.values()].filter(g => g.visits > 0)
            .sort((a, b) => b.visits - a.visits).slice(0, 20);
        res.json({ customers });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في سجل العميل: ' + error.message });
    }
});
app.get('/api/reports/invoices', async (req, res) => {
    try {
        const from = String(req.query.from || '1970-01-01').slice(0, 10);
        const to = String(req.query.to || '2999-12-31').slice(0, 10);
        const search = String(req.query.search || '').trim();
        let where = `(locked_at IS NOT NULL OR status = 'invoiced')
            AND date(COALESCE(invoiced_at, locked_at)) BETWEEN date(?) AND date(?)`;
        const params = [from, to];
        if (search) {
            where += ` AND (invoice_number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?
                OR plate_number LIKE ? OR CAST(id AS CHAR) LIKE ?)`;
            const like = '%' + search + '%';
            params.push(like, like, like, like, like);
        }
        const invoices = await dbAll(
            `SELECT id, invoice_number, customer_name, customer_phone, car_type, car_model,
                    plate_number, total_amount, vat_amount, final_amount, paid_amount,
                    remaining_amount, payment_method, invoiced_at, locked_at, closed_by,
                    zatca_status, customer_signed_at, customer_sign_method
             FROM inspections WHERE ${where}
             ORDER BY COALESCE(invoiced_at, locked_at) DESC, id DESC LIMIT 500`, params);
        const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
        const totals = invoices.reduce((acc, i) => ({
            ex_vat: r2(acc.ex_vat + Number(i.total_amount || 0)),
            vat: r2(acc.vat + Number(i.vat_amount || 0)),
            grand: r2(acc.grand + Number(i.final_amount || 0)),
            paid: r2(acc.paid + Number(i.paid_amount || 0)),
            remaining: r2(acc.remaining + Number(i.remaining_amount || 0)),
        }), { ex_vat: 0, vat: 0, grand: 0, paid: 0, remaining: 0 });
        res.json({ from, to, count: invoices.length, invoices, totals });
    } catch (error) {
        res.status(500).json({ message: 'خطأ في سجل الفواتير: ' + error.message });
    }
});
app.get('/api/reports/comprehensive', async (req, res) => {
    try {
        const { type, start_date, end_date, extra_filter } = req.query;
        const fromDate = start_date || new Date().toISOString().slice(0, 7) + '-01';
        const toDate = end_date || new Date().toISOString().slice(0, 10);

        // دخل موظف/فني معين لا يعرض الكل عند غياب الاختيار (خصوصية الدخل)
        if ((type === 'employee_income' || type === 'technician_income_detail')
            && !String(extra_filter || '').trim()) {
            return res.status(400).json({ success: false, message: 'اختر الموظف أولًا: هذا الاستطلاع لدخل موظف معين ولا يعرض كل الموظفين' });
        }

        let data = [];
        let summary = {};

        switch (type) {
            // 1. استطلاع دخول سيارات للمركز
            case 'vehicle_entries': {
                data = await dbAll(`
                    SELECT 
                        i.id, i.customer_name, i.customer_phone, i.car_type, i.car_model, 
                        i.plate_number, i.odometer, i.final_amount, i.paid_amount, i.status, 
                        i.car_status, i.created_at,
                        e.name as inspector_name,
                        t.name as technician_name
                    FROM inspections i
                    LEFT JOIN employees e ON i.inspector_id = e.id
                    LEFT JOIN employees t ON i.assigned_technician_id = t.id
                    WHERE i.status != 'quotation' AND COALESCE(i.invoice_kind, 'job') != 'pos'
                      AND DATE(i.created_at) BETWEEN ? AND ?
                    ORDER BY i.id DESC
                `, [fromDate, toDate]);

                let totalCars = data.length;
                let totalAmount = data.reduce((sum, d) => sum + (Number(d.final_amount) || 0), 0);
                let totalPaid = data.reduce((sum, d) => sum + (Number(d.paid_amount) || 0), 0);

                summary = {
                    title: 'تقرير استطلاع دخول السيارات للمركز (سجل الاستقبال)',
                    definition: 'أوامر عمل دخلت في الفترة، دون التسعيرات ودون البيع المباشر POS',
                    total_count: totalCars,
                    total_amount: +totalAmount.toFixed(2),
                    total_paid: +totalPaid.toFixed(2),
                    columns: [
                        { key: 'id', title: 'رقم أمر العمل' },
                        { key: 'created_at', title: 'تاريخ ووقت الدخول' },
                        { key: 'customer_name', title: 'اسم العميل' },
                        { key: 'customer_phone', title: 'رقم الجوال' },
                        { key: 'car_type', title: 'نوع وموديل السيارة' },
                        { key: 'plate_number', title: 'رقم اللوحة' },
                        { key: 'odometer', title: 'قراءة العداد' },
                        { key: 'inspector_name', title: 'مسؤول الاستقبال' },
                        { key: 'technician_name', title: 'الفني المسند' },
                        { key: 'final_amount', title: 'إجمالي الفاتورة' },
                        { key: 'car_status', title: 'حالة السيارة' }
                    ]
                };
                break;
            }

            // 2. استطلاع خروج وتسليم سيارات من المركز
            case 'vehicle_deliveries': {
                data = await dbAll(`
                    SELECT 
                        i.id, i.customer_name, i.customer_phone, i.car_type, i.plate_number, 
                        i.final_amount, i.paid_amount, i.remaining_amount, i.payment_method,
                        i.created_at, COALESCE(i.invoiced_at, i.locked_at) AS delivery_date,
                        e.name as inspector_name
                    FROM inspections i
                    LEFT JOIN employees e ON i.inspector_id = e.id
                    WHERE i.status != 'quotation' AND COALESCE(i.invoice_kind, 'job') != 'pos'
                      AND (i.car_status = 'completed' OR i.locked_at IS NOT NULL OR i.status = 'invoiced')
                      AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                    ORDER BY i.id DESC
                `, [fromDate, toDate]);

                let totalDelivered = data.length;
                let totalCollected = data.reduce((sum, d) => sum + (Number(d.paid_amount) || 0), 0);
                let totalDue = data.reduce((sum, d) => sum + (Number(d.remaining_amount) || 0), 0);

                summary = {
                    title: 'تقرير خروج وتسليم السيارات المكتملة',
                    definition: 'الفترة بتاريخ التسليم/إقفال الفاتورة الفعلي لا تاريخ دخول السيارة، دون التسعيرات والبيع المباشر',
                    total_count: totalDelivered,
                    total_collected: +totalCollected.toFixed(2),
                    total_due: +totalDue.toFixed(2),
                    columns: [
                        { key: 'id', title: 'رقم الفاتورة / أمر العمل' },
                        { key: 'customer_name', title: 'اسم العميل' },
                        { key: 'customer_phone', title: 'الجوال' },
                        { key: 'car_type', title: 'السيارة' },
                        { key: 'plate_number', title: 'اللوحة' },
                        { key: 'final_amount', title: 'المبلغ الإجمالي' },
                        { key: 'paid_amount', title: 'المدفوع' },
                        { key: 'remaining_amount', title: 'المتبقي' },
                        { key: 'payment_method', title: 'طريقة السداد' },
                        { key: 'created_at', title: 'تاريخ الدخول' },
                        { key: 'delivery_date', title: 'تاريخ التسليم / الإقفال' }
                    ]
                };
                break;
            }

            // 3. السيارات الموجودة بالورشة حالياً (قيد العمل - لم تطبع فاتورة)
            case 'in_progress_cars': {
                data = await dbAll(`
                    SELECT 
                        i.id, i.customer_name, i.customer_phone, i.car_type, i.plate_number, 
                        i.car_status, i.created_at, i.final_amount,
                        e.name as inspector_name,
                        t.name as technician_name,
                        wl.name as lift_name
                    FROM inspections i
                    LEFT JOIN employees e ON i.inspector_id = e.id
                    LEFT JOIN employees t ON i.assigned_technician_id = t.id
                    LEFT JOIN workshop_lifts wl ON wl.technician_id = i.assigned_technician_id
                    WHERE i.status = 'job_order' AND i.locked_at IS NULL
                      AND i.car_status IN ('pending', 'in_progress', 'waiting_parts', 'ready')
                      AND DATE(i.created_at) BETWEEN ? AND ?
                    ORDER BY i.id DESC
                `, [fromDate, toDate]);

                summary = {
                    title: 'تقرير السيارات المتواجدة داخل الورشة قيد الصيانة',
                    definition: 'أوامر عمل مفتوحة دخلت في الفترة وما زالت بالورشة، دون تسعيرات ودون مقفلة',
                    total_count: data.length,
                    total_amount: +(data.reduce((sum, d) => sum + (Number(d.final_amount) || 0), 0)).toFixed(2),
                    columns: [
                        { key: 'id', title: 'كرت العمل' },
                        { key: 'customer_name', title: 'العميل' },
                        { key: 'customer_phone', title: 'الجوال' },
                        { key: 'car_type', title: 'السيارة' },
                        { key: 'plate_number', title: 'اللوحة' },
                        { key: 'lift_name', title: 'الرافعة / الموقع' },
                        { key: 'technician_name', title: 'الفني المباشر' },
                        { key: 'car_status', title: 'مرحلة العمل' },
                        { key: 'created_at', title: 'تاريخ الدخول' }
                    ]
                };
                break;
            }

            // 4. استطلاع الدخل والمبيعات حسب القسم
            case 'revenue_by_section': {
                data = await dbAll(`
                    SELECT
                        COALESCE(NULLIF(TRIM(ii.category), ''), 'صيانة عامة') as category,
                        COUNT(ii.id) as jobs_count,
                        SUM(ii.quantity) as total_qty,
                        SUM(CASE WHEN ii.item_type = 'labor' THEN ii.total - COALESCE(ii.line_discount, 0) ELSE 0 END) as labor_revenue,
                        SUM(CASE WHEN ii.item_type = 'parts' THEN ii.total - COALESCE(ii.line_discount, 0) ELSE 0 END) as parts_revenue,
                        SUM(CASE WHEN ii.item_type = 'external' THEN ii.total - COALESCE(ii.line_discount, 0) ELSE 0 END) as external_revenue,
                        SUM(CASE WHEN ii.item_type NOT IN ('labor', 'parts', 'external') OR ii.item_type IS NULL THEN ii.total - COALESCE(ii.line_discount, 0) ELSE 0 END) as other_revenue,
                        SUM(ii.total - COALESCE(ii.line_discount, 0)) as total_revenue
                    FROM inspection_items ii
                    JOIN inspections i ON ii.inspection_id = i.id
                    WHERE (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                      AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                    GROUP BY category
                    ORDER BY total_revenue DESC
                `, [fromDate, toDate]);

                const overallRev = data.reduce((sum, d) => sum + (Number(d.total_revenue) || 0), 0);
                data = data.map(d => ({
                    ...d,
                    percent: overallRev > 0 ? ((Number(d.total_revenue) / overallRev) * 100).toFixed(1) + '%' : '0%'
                }));

                summary = {
                    title: 'تقرير توزيع الدخل والمبيعات حسب الأقسام الفنية',
                    definition: 'بنود الفواتير المقفلة في الفترة فقط، قبل الضريبة وبعد خصم البند، مفصلة أجورًا وقطعًا وخارجية',
                    total_count: data.length,
                    total_revenue: +overallRev.toFixed(2),
                    columns: [
                        { key: 'category', title: 'القسم / نوع الخدمة' },
                        { key: 'jobs_count', title: 'عدد العمليات المنفذة' },
                        { key: 'total_qty', title: 'إجمالي الكميات' },
                        { key: 'labor_revenue', title: 'أجور دون ضريبة' },
                        { key: 'parts_revenue', title: 'قطع دون ضريبة' },
                        { key: 'external_revenue', title: 'خارجية دون ضريبة' },
                        { key: 'other_revenue', title: 'أخرى دون ضريبة' },
                        { key: 'total_revenue', title: 'إجمالي الدخل دون ضريبة' },
                        { key: 'percent', title: 'النسبة المئوية من الإجمالي' }
                    ]
                };
                break;
            }

            // 5. التدفق النقدي من قيود الصندوق (كان يسمى P&L وهو ليس صافي ربح محاسبيًا)
            case 'income_expenses_pnl': {
                // التعريف المعلن: مقبوضات ومصروفات الصندوق بتاريخ القيد في الفترة.
                // يشمل مقبوضات الفواتير والبيع المباشر POS وتابي (قيد receipt) وتحصيل
                // الذمم والإشعارات المدينة، ويخصم المصروفات والرسوم والسحوبات والرواتب
                // وردود الإشعارات الدائن. السحوبات من قيود advance فقط فلا تتضاعف مع
                // جدول withdrawals، ومديونية الإشعار الدائن credit_note_expense قيد
                // غير نقدي يستبعد حتى لا يتضاعف مع رد الإشعار.
                const flowRows = await dbAll(`
                    SELECT entry_type,
                        COALESCE(SUM(COALESCE(signed_amount,
                            CASE WHEN entry_type IN ('expense','fee_expense','advance','salary','credit_note_refund','tabby_refund')
                                 THEN -amount ELSE amount END)), 0) AS total
                    FROM cash_box_entries
                    WHERE entry_type IN ('receipt','receivable_collection','debit_note_receipt',
                            'expense','fee_expense','advance','salary',
                            'credit_note_refund','tabby_refund','reversal')
                      AND date(COALESCE(entry_date, created_at)) BETWEEN date(?) AND date(?)
                    GROUP BY entry_type`, [fromDate, toDate]);
                const byType = {};
                for (const r of flowRows) byType[r.entry_type] = Number(r.total) || 0;
                const lines = [
                    ['receipt', 'مقبوضات فواتير وبيع مباشر POS وتابي وشبكة', 'داخل (+)'],
                    ['receivable_collection', 'تحصيل ذمم عملاء', 'داخل (+)'],
                    ['debit_note_receipt', 'مقبوضات إشعارات مدينة', 'داخل (+)'],
                    ['expense', 'مصروفات ومشتريات الصندوق', 'خارج (-)'],
                    ['fee_expense', 'رسوم تابي وشبكة وبنكية', 'خارج (-)'],
                    ['advance', 'سحوبات وسلف موظفين مدفوعة', 'خارج (-)'],
                    ['salary', 'رواتب مدفوعة', 'خارج (-)'],
                    ['credit_note_refund', 'ردود إشعارات دائن ومرتجعات', 'خارج (-)'],
                    ['tabby_refund', 'ردود تابي', 'خارج (-)'],
                    ['reversal', 'عكس قيود سابقة', 'تسوية']
                ];
                data = lines.map(([key, item, type]) => ({
                    item, type, amount: +(byType[key] || 0).toFixed(2)
                }));
                const grossIncome = data.filter(d => d.amount > 0).reduce((s, d) => s + d.amount, 0);
                const totalExpenses = -data.filter(d => d.amount < 0).reduce((s, d) => s + d.amount, 0);
                const netCashFlow = +(grossIncome - totalExpenses).toFixed(2);
                summary = {
                    title: 'تقرير التدفق النقدي (مقبوضات ومصروفات الصندوق)',
                    definition: 'تدفق نقدي لا صافي ربح محاسبي: قيود الصندوق بتاريخها في الفترة، شاملًا POS وتابي وتحصيل الذمم وردود المرتجعات، والسحوبات من قيود الصندوق فقط دون مضاعفة مع جدول السحوبات، ودون مديونية الإشعار الدائن غير النقدية',
                    gross_income: +grossIncome.toFixed(2),
                    total_expenses: +totalExpenses.toFixed(2),
                    net_cash_flow: netCashFlow,
                    net_profit: netCashFlow,
                    columns: [
                        { key: 'item', title: 'البند المالي' },
                        { key: 'type', title: 'طبيعة القيد' },
                        { key: 'amount', title: 'المبلغ بإشارته' }
                    ]
                };
                break;
            }

            // 6. استطلاع القيمة المضافة والإقرار الضريبي VAT (هيئة الزكاة ZATCA)
            case 'vat_tax_report': {
                // من المستندات المؤرشفة فقط كتقرير /reports/vat: لا تسعيرات،
                // لا خصم مزدوج، والإشعار الدائن بسالب والمدين بموجب.
                const docs = await archivedVatDocuments(fromDate, toDate);
                data = docs.map(d => {
                    const sign = vatDocumentSign(d);
                    return {
                        invoice_no: d.document_number,
                        document_type: d.document_type,
                        invoice_date: String(d.issued_at || d.created_at || '').slice(0, 10),
                        customer_name: d.customer_name || '',
                        customer_phone: d.customer_phone || '',
                        taxable_amount: +(sign * (Number(d.standard_amount) || 0)).toFixed(2),
                        zero_amount: +(sign * (Number(d.zero_amount) || 0)).toFixed(2),
                        exempt_amount: +(sign * (Number(d.exempt_amount) || 0)).toFixed(2),
                        vat_amount: +(sign * (Number(d.vat_amount) || 0)).toFixed(2),
                        gross_total: +(sign * (Number(d.total_amount) || 0)).toFixed(2),
                        payment_method: d.payment_method || ''
                    };
                });
                const sumKey = key => +data.reduce((sum, d) => sum + (Number(d[key]) || 0), 0).toFixed(2);
                summary = {
                    title: 'تقرير ضريبة القيمة المضافة من المستندات المؤرشفة (فواتير وإشعارات)',
                    total_count: data.length,
                    total_taxable: sumKey('taxable_amount'),
                    total_zero: sumKey('zero_amount'),
                    total_exempt: sumKey('exempt_amount'),
                    total_vat: sumKey('vat_amount'),
                    total_gross: sumKey('gross_total'),
                    vat_excluded_daily_card_import: true, vat_note: VAT_DAILY_IMPORT_NOTE,
                    columns: [
                        { key: 'invoice_no', title: 'رقم المستند' },
                        { key: 'document_type', title: 'نوع المستند' },
                        { key: 'invoice_date', title: 'تاريخ الإصدار' },
                        { key: 'customer_name', title: 'اسم العميل' },
                        { key: 'customer_phone', title: 'رقم الجوال' },
                        { key: 'taxable_amount', title: 'المبلغ الخاضع للضريبة' },
                        { key: 'zero_amount', title: 'صفرية' },
                        { key: 'exempt_amount', title: 'معفاة' },
                        { key: 'vat_amount', title: 'ضريبة 15%' },
                        { key: 'gross_total', title: 'المجموع شامل الضريبة' },
                        { key: 'payment_method', title: 'طريقة السداد' }
                    ]
                };
                break;
            }

            // 7. استطلاع دخل وإنتاجية الفنيين والموظفين
            case 'technician_performance': {
                // دخل الفني = حصصه من بنود الأجور المسندة إليه في فواتير مقفلة
                // بالفترة (قبل الضريبة وبعد الخصم كما سجلت عند الإقفال)، ناقص
                // عكس دخل الإشعارات الدائن. لا قيمة الفاتورة ولا قطع ولا ضريبة،
                // ولا يحسب الكرت للمستقبل والمسند معًا.
                data = await dbAll(`
                    SELECT
                        e.id as emp_id,
                        e.name as emp_name,
                        s.name as section_name,
                        COALESCE(e.target_amount, 0) as target_amount,
                        COALESCE(e.target_amount, 0) as target_goal,
                        (SELECT COUNT(DISTINCT x.inspection_id) FROM (
                            SELECT iit.inspection_id, iit.technician_id
                            FROM inspection_item_technicians iit
                            JOIN inspections i ON i.id = iit.inspection_id
                            WHERE (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                              AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                            UNION
                            SELECT ii.inspection_id, ii.technician_id
                            FROM inspection_items ii
                            JOIN inspections i ON i.id = ii.inspection_id
                            WHERE ii.item_type = 'labor' AND ii.technician_id IS NOT NULL
                              AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                              AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                              AND NOT EXISTS (SELECT 1 FROM inspection_item_technicians x2
                                              WHERE x2.inspection_item_id = ii.id)
                        ) x WHERE x.technician_id = e.id) as total_jobs,
                        COALESCE((SELECT SUM(iit.net_income)
                            FROM inspection_item_technicians iit
                            JOIN inspections i ON i.id = iit.inspection_id
                            WHERE iit.technician_id = e.id
                              AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                              AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?), 0)
                        + COALESCE((SELECT SUM(ii.technician_net_income)
                            FROM inspection_items ii
                            JOIN inspections i ON i.id = ii.inspection_id
                            WHERE ii.technician_id = e.id AND ii.item_type = 'labor'
                              AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                              AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                              AND NOT EXISTS (SELECT 1 FROM inspection_item_technicians x3
                                              WHERE x3.inspection_item_id = ii.id)), 0)
                        - COALESCE((SELECT SUM(cni.technician_income_reversal)
                            FROM credit_note_items cni
                            JOIN credit_notes cn ON cn.id = cni.credit_note_id
                            WHERE cni.technician_id = e.id AND cni.item_type = 'labor'
                              AND DATE(cn.created_at) BETWEEN ? AND ?), 0)
                        as total_revenue
                    FROM employees e
                    LEFT JOIN sections s ON e.section_id = s.id
                    WHERE e.is_active = 1
                    ORDER BY total_revenue DESC
                `, [fromDate, toDate, fromDate, toDate, fromDate, toDate, fromDate, toDate, fromDate, toDate]);
                data = data.map(d => ({
                    ...d,
                    total_revenue: +(Number(d.total_revenue) || 0).toFixed(2),
                    labor_income: +(Number(d.total_revenue) || 0).toFixed(2),
                    achievement_percent: Number(d.target_amount) > 0
                        ? Math.round(Number(d.total_revenue) / Number(d.target_amount) * 10000) / 100 : 0
                }));

                summary = {
                    title: 'تقرير إنتاجية ودخل الفنيين',
                    definition: 'دخل بنود الأجور المسندة للفني فقط في فواتير مقفلة بالفترة، قبل الضريبة وبعد الخصم، ناقص عكس الإشعارات الدائن؛ لا يشمل قيمة الفاتورة أو القطع أو الضريبة ولا يحسب الكرت للمستقبل',
                    total_count: data.length,
                    total_revenue: +(data.reduce((s, d) => s + (Number(d.total_revenue) || 0), 0)).toFixed(2),
                    columns: [
                        { key: 'emp_id', title: 'الرقم الوظيفي' },
                        { key: 'emp_name', title: 'اسم الموظف / الفني' },
                        { key: 'section_name', title: 'القسم' },
                        { key: 'total_jobs', title: 'عدد السيارات' },
                        { key: 'total_revenue', title: 'دخل أجور البنود المسندة دون ضريبة' },
                        { key: 'target_amount', title: 'التارجت' },
                        { key: 'achievement_percent', title: 'نسبة تحقيق التارجت %' }
                    ]
                };
                break;
            }

            // 8. كشف خاص بالشركات والمؤسسات والأساطيل (عملاء B2B فقط)
            case 'corporate_accounts': {
                data = await dbAll(`
                    SELECT
                        i.customer_name,
                        i.customer_phone,
                        MAX(i.customer_type) as customer_type,
                        COUNT(i.id) as total_orders,
                        COALESCE(SUM(CASE WHEN i.locked_at IS NOT NULL OR i.status = 'invoiced'
                                          THEN i.final_amount ELSE 0 END), 0) as total_billed,
                        COALESCE(SUM(CASE WHEN i.locked_at IS NOT NULL OR i.status = 'invoiced'
                                          THEN i.paid_amount ELSE 0 END), 0) as total_paid,
                        COALESCE(SUM(CASE WHEN i.locked_at IS NOT NULL OR i.status = 'invoiced'
                                          THEN i.remaining_amount ELSE 0 END), 0) as total_due
                    FROM inspections i
                    WHERE i.customer_name IS NOT NULL AND TRIM(i.customer_name) != ''
                      AND i.status != 'quotation'
                      AND (i.customer_type = 'b2b'
                           OR (i.customer_vat_number IS NOT NULL AND TRIM(i.customer_vat_number) != '')
                           OR EXISTS (SELECT 1 FROM clients c
                                      WHERE c.customer_type = 'b2b'
                                        AND (c.id = i.client_id
                                             OR (i.customer_phone IS NOT NULL AND i.customer_phone != ''
                                                 AND c.phone = i.customer_phone))))
                      AND DATE(i.created_at) BETWEEN ? AND ?
                    GROUP BY i.customer_name, i.customer_phone
                    ORDER BY total_billed DESC
                `, [fromDate, toDate]);

                summary = {
                    title: 'كشف حساب الشركات والأساطيل (عملاء B2B فقط)',
                    definition: 'شركات وأساطيل فقط (نوع عميل B2B أو رقم ضريبي مسجل)، دون تسعيرات؛ التعاملات والمدفوع والمتبقي من الفواتير المقفلة فقط',
                    total_count: data.length,
                    total_billed: +(data.reduce((s, d) => s + (Number(d.total_billed) || 0), 0)).toFixed(2),
                    total_paid: +(data.reduce((s, d) => s + (Number(d.total_paid) || 0), 0)).toFixed(2),
                    total_due: +(data.reduce((s, d) => s + (Number(d.total_due) || 0), 0)).toFixed(2),
                    columns: [
                        { key: 'customer_name', title: 'اسم الشركة / الأسطول' },
                        { key: 'customer_phone', title: 'رقم الهاتف' },
                        { key: 'total_orders', title: 'عدد المركبات / الأوامر' },
                        { key: 'total_billed', title: 'إجمالي التعاملات المقفلة' },
                        { key: 'total_paid', title: 'إجمالي المدفوع' },
                        { key: 'total_due', title: 'المبالغ المتبقية والذمم' }
                    ]
                };
                break;
            }


            case 'item_movement': {
                data = await dbAll(`SELECT sm.id, sm.created_at, p.sku AS sku, p.sku AS code, p.name AS part_name, sm.movement_type,
                    sm.quantity, sm.signed_quantity, sm.unit_cost, sm.unit_price, sm.status,
                    sm.inspection_id, sm.reference, sm.created_by, sm.approved_by
                    FROM stock_movements sm LEFT JOIN parts p ON p.id = sm.part_id
                    WHERE DATE(sm.created_at) BETWEEN ? AND ?
                      AND (? = '' OR p.name LIKE ? OR p.sku LIKE ?)
                    ORDER BY sm.id DESC LIMIT 1000`,
                    [fromDate, toDate, extra_filter || '', '%' + (extra_filter || '') + '%', '%' + (extra_filter || '') + '%']);
                summary = { title: 'حركة صنف (توريد - صرف - بيع)', total_count: data.length, columns: [
                    {key:'created_at',title:'التاريخ'},{key:'sku',title:'كود الصنف'},{key:'part_name',title:'الصنف'},
                    {key:'movement_type',title:'نوع الحركة'},{key:'quantity',title:'الكمية'},{key:'signed_quantity',title:'بإشارة'},
                    {key:'unit_cost',title:'تكلفة الوحدة'},{key:'unit_price',title:'سعر الوحدة'},{key:'status',title:'الحالة'},
                    {key:'inspection_id',title:'كرت العمل'},{key:'reference',title:'المرجع'},{key:'created_by',title:'سجلها'},{key:'approved_by',title:'اعتمدها'} ] };
                break;
            }
            case 'appointments': {
                data = await dbAll(`SELECT id, customer_name, customer_phone, car_type, plate_number,
                    appointment_at, service_description, status, created_by, created_at
                    FROM appointments WHERE DATE(appointment_at) BETWEEN ? AND ? ORDER BY appointment_at`,
                    [fromDate, toDate]);
                summary = { title: 'بيان المواعيد', total_count: data.length, columns: [
                    {key:'appointment_at',title:'الموعد'},{key:'customer_name',title:'العميل'},{key:'customer_phone',title:'الجوال'},
                    {key:'car_type',title:'السيارة'},{key:'plate_number',title:'اللوحة'},{key:'service_description',title:'الخدمة'},
                    {key:'status',title:'الحالة'},{key:'created_by',title:'سجله'} ] };
                break;
            }
            case 'stocktake_form':
            case 'warehouse_available': {
                data = await dbAll(`SELECT p.id, p.sku AS sku, p.sku AS code, p.name, p.unit, p.purchase_price, p.sale_price,
                    COALESCE(SUM(CASE WHEN sm.status='approved' THEN sm.signed_quantity ELSE 0 END),0) AS balance,
                    '' AS counted_quantity, '' AS difference
                    FROM parts p LEFT JOIN stock_movements sm ON sm.part_id = p.id
                    GROUP BY p.id ORDER BY p.name`);
                summary = { title: type === 'stocktake_form' ? 'استمارة جرد المستودع' : 'المتوفر بالمستودع',
                    total_count: data.length, columns: [
                    {key:'sku',title:'الكود'},{key:'name',title:'الصنف'},{key:'unit',title:'الوحدة'},
                    {key:'balance',title:'الرصيد الدفتري'},{key:'counted_quantity',title:'العد الفعلي'},
                    {key:'difference',title:'الفرق'},{key:'purchase_price',title:'سعر الشراء'},{key:'sale_price',title:'سعر البيع'} ] };
                break;
            }
            case 'technicians_data':
            case 'customers_employees_data': {
                if (type === 'technicians_data') {
                    data = await dbAll(`SELECT e.id, e.name, u.username, u.role, e.specialty, s.name AS section_name,
                        e.base_salary, e.target_amount, e.is_active FROM employees e
                        LEFT JOIN sections s ON s.id = e.section_id
                        LEFT JOIN (SELECT employee_id, MIN(username) AS username, MIN(role) AS role
                                   FROM users WHERE employee_id IS NOT NULL GROUP BY employee_id) u
                               ON u.employee_id = e.id
                        ORDER BY e.name`);
                    summary = { title: 'استطلاع بيانات الفنيين والعمال', total_count: data.length, columns: [
                        {key:'name',title:'الاسم'},{key:'username',title:'المستخدم'},{key:'role',title:'الدور'},
                        {key:'specialty',title:'التخصص'},{key:'section_name',title:'القسم'},{key:'base_salary',title:'الراتب الأساسي'},
                        {key:'target_amount',title:'التارجت'},{key:'is_active',title:'نشط'} ] };
                } else {
                    data = await dbAll(`SELECT customer_name, customer_phone, COUNT(id) AS orders,
                        COALESCE(SUM(CASE WHEN locked_at IS NOT NULL OR status = 'invoiced'
                                          THEN final_amount ELSE 0 END), 0) AS total_billed,
                        COALESCE(SUM(CASE WHEN locked_at IS NOT NULL OR status = 'invoiced'
                                          THEN paid_amount ELSE 0 END), 0) AS total_paid,
                        MAX(created_at) AS last_visit
                        FROM inspections
                        WHERE status != 'quotation'
                          AND customer_name IS NOT NULL AND TRIM(customer_name) != ''
                          AND DATE(created_at) BETWEEN ? AND ?
                        GROUP BY customer_name, customer_phone ORDER BY total_billed DESC`, [fromDate, toDate]);
                    summary = { title: 'استطلاع بيانات العملاء', total_count: data.length,
                        definition: 'عملاء فقط؛ الأوامر دون التسعيرات في الفترة، وإجمالي التعاملات والمدفوع من الفواتير المقفلة فقط', columns: [
                        {key:'customer_name',title:'العميل'},{key:'customer_phone',title:'الجوال'},{key:'orders',title:'عدد الأوامر دون تسعيرات'},
                        {key:'total_billed',title:'إجمالي التعاملات المقفلة'},{key:'total_paid',title:'إجمالي المدفوع'},
                        {key:'last_visit',title:'آخر زيارة'} ] };
                }
                break;
            }
            case 'quotations': {
                data = await dbAll(`SELECT id, customer_name, customer_phone, car_type, plate_number,
                    total_amount, vat_amount, final_amount, status, created_at FROM inspections
                    WHERE status = 'quotation' AND DATE(created_at) BETWEEN ? AND ? ORDER BY id DESC`,
                    [fromDate, toDate]);
                summary = { title: 'استطلاع التسعيرات', total_count: data.length,
                    total_amount: +(data.reduce((s,d)=>s+(Number(d.final_amount)||0),0)).toFixed(2), columns: [
                    {key:'id',title:'رقم التسعيرة'},{key:'created_at',title:'التاريخ'},{key:'customer_name',title:'العميل'},
                    {key:'customer_phone',title:'الجوال'},{key:'car_type',title:'السيارة'},{key:'plate_number',title:'اللوحة'},
                    {key:'total_amount',title:'قبل الضريبة'},{key:'vat_amount',title:'الضريبة'},{key:'final_amount',title:'الإجمالي'} ] };
                break;
            }
            case 'employee_income': {
                data = await dbAll(`SELECT e.id, e.name, e.specialty,
                    COALESCE(SUM(CASE WHEN i.id IS NOT NULL THEN iit.net_income ELSE 0 END),0)
                    + COALESCE((SELECT SUM(ii.technician_net_income) FROM inspection_items ii
                        JOIN inspections i2 ON i2.id = ii.inspection_id
                        WHERE ii.technician_id = e.id AND ii.item_type = 'labor'
                          AND (i2.locked_at IS NOT NULL OR i2.status = 'invoiced')
                          AND DATE(COALESCE(i2.invoiced_at, i2.locked_at)) BETWEEN ? AND ?
                          AND NOT EXISTS (SELECT 1 FROM inspection_item_technicians x WHERE x.inspection_item_id = ii.id)),0)
                    AS net_income, COUNT(DISTINCT i.id) AS invoices
                    FROM employees e LEFT JOIN inspection_item_technicians iit ON iit.technician_id = e.id
                    LEFT JOIN inspections i ON i.id = iit.inspection_id
                        AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                    WHERE (? = '' OR e.name LIKE ? OR CAST(e.id AS CHAR) = ?)
                    GROUP BY e.id ORDER BY net_income DESC`,
                    [fromDate, toDate, fromDate, toDate, extra_filter || '', '%' + (extra_filter || '') + '%', extra_filter || '']);
                const empName = data.length === 1 ? data[0].name : ((extra_filter || '').trim()
                    ? (await dbGet(`SELECT name FROM employees WHERE CAST(id AS CHAR) = ? OR name LIKE ? LIMIT 1`,
                        [extra_filter, '%' + extra_filter + '%']))?.name : '');
                summary = { title: 'استطلاع دخل موظف معين' + (empName ? ' — ' + empName : ''),
                    employee_name: empName || '', total_count: data.length,
                    total_amount: +(data.reduce((s,d)=>s+(Number(d.net_income)||0),0)).toFixed(2), columns: [
                    {key:'name',title:'الموظف'},{key:'specialty',title:'التخصص'},{key:'invoices',title:'عدد الفواتير'},
                    {key:'net_income',title:'الدخل دون ضريبة'} ] };
                break;
            }

            case 'technician_income_detail': {
                // تقرير دخل فني معين مفصل بالبنود مجمعًا برقم الكرت، يقبل اختيار الفني (id أو اسم) والفترة
                const techFilter = (extra_filter || '').trim();
                const sectionLabel = wt => ({mechanic:'ميكانيكا',electrical:'كهرباء',inspection:'كشف'})[wt] || wt || 'غير محدد';
                const splitRows = await dbAll(`SELECT iit.inspection_id AS card_no, iit.work_type, ii.service_description,
                    ii.quantity, ii.total AS item_total, iit.share_percent, iit.net_income AS income,
                    DATE(COALESCE(i.invoiced_at, i.locked_at)) AS day, e.name AS technician_name,
                    COALESCE(e.commission_rate,0) AS commission_rate, ii.id AS item_id
                    FROM inspection_item_technicians iit
                    JOIN inspections i ON i.id = iit.inspection_id
                    LEFT JOIN inspection_items ii ON ii.id = iit.inspection_item_id
                    LEFT JOIN employees e ON e.id = iit.technician_id
                    WHERE (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                      AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                      AND (? = '' OR CAST(iit.technician_id AS CHAR) = ? OR e.name LIKE ?)
                    ORDER BY day, iit.inspection_id, ii.id`,
                    [fromDate, toDate, techFilter, techFilter, '%' + techFilter + '%']);
                const splitIds = new Set(splitRows.map(r => r.item_id));
                const laborRows = await dbAll(`SELECT ii.inspection_id AS card_no, ii.work_type, ii.service_description,
                    ii.quantity, ii.total AS item_total, 100 AS share_percent, ii.technician_net_income AS income,
                    DATE(COALESCE(i.invoiced_at, i.locked_at)) AS day, e.name AS technician_name,
                    COALESCE(e.commission_rate,0) AS commission_rate, ii.id AS item_id
                    FROM inspection_items ii
                    JOIN inspections i ON i.id = ii.inspection_id
                    LEFT JOIN employees e ON e.id = ii.technician_id
                    WHERE ii.item_type = 'labor' AND ii.technician_id IS NOT NULL
                      AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                      AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                      AND (? = '' OR CAST(ii.technician_id AS CHAR) = ? OR e.name LIKE ?)
                    ORDER BY day, ii.inspection_id, ii.id`,
                    [fromDate, toDate, techFilter, techFilter, '%' + techFilter + '%']);
                const noteRows = await dbAll(`SELECT cn.inspection_id AS card_no, cni.work_type,
                    ii2.service_description, COALESCE(cni.quantity, ii2.quantity) AS quantity, -cni.amount_ex_vat AS item_total,
                    100 AS share_percent, -cni.technician_income_reversal AS income,
                    DATE(cn.created_at) AS day, e.name AS technician_name,
                    COALESCE(e.commission_rate,0) AS commission_rate, NULL AS item_id
                    FROM credit_note_items cni
                    JOIN credit_notes cn ON cn.id = cni.credit_note_id
                    LEFT JOIN inspection_items ii2 ON ii2.id = cni.inspection_item_id
                    LEFT JOIN employees e ON e.id = cni.technician_id
                    WHERE cni.technician_id IS NOT NULL AND cni.item_type = 'labor'
                      AND DATE(cn.created_at) BETWEEN ? AND ?
                      AND (? = '' OR CAST(cni.technician_id AS CHAR) = ? OR e.name LIKE ?)
                    ORDER BY day, cn.inspection_id`,
                    [fromDate, toDate, techFilter, techFilter, '%' + techFilter + '%']);
                data = [...splitRows, ...laborRows.filter(r => !splitIds.has(r.item_id)), ...noteRows]
                    .sort((a,b) => String(a.day).localeCompare(String(b.day)) || a.card_no - b.card_no)
                    .map(r => {
                        const income = Number(r.income) || 0;
                        const share = r.share_percent == null ? 100 : Number(r.share_percent);
                        const rate = Number(r.commission_rate) || 0;
                        // مبلغ البند الصافي دون ضريبة بعد الخصم، ودخل الفني حصته منه، والعمولة نسبة من دخله كما في الرواتب
                        const amount = share > 0 ? income / (share / 100) : (Number(r.item_total) || 0);
                        return { card_no: r.card_no, technician_name: r.technician_name || '',
                            section: sectionLabel(r.work_type), service_description: r.service_description || '',
                            quantity: Number(r.quantity) || 1,
                            amount: +amount.toFixed(2),
                            share_percent: +share.toFixed(2),
                            income: +income.toFixed(2),
                            commission_percent: +rate.toFixed(2),
                            commission: +(income * rate / 100).toFixed(2),
                            day: r.day || '' };
                    });
                const uniqueTechs = [...new Set(data.map(d => d.technician_name).filter(Boolean))];
                let techName = uniqueTechs.length === 1 ? uniqueTechs[0] : '';
                if (!techName && techFilter) {
                    techName = (await dbGet(`SELECT name FROM employees WHERE CAST(id AS CHAR) = ? OR name LIKE ? LIMIT 1`,
                        [techFilter, '%' + techFilter + '%']))?.name || '';
                }
                summary = { title: 'استطلاع دخل فني معين' + (techName ? ' — ' + techName : ''),
                    employee_name: techName,
                    total_count: data.length,
                    total_amount: +(data.reduce((s,d)=>s+(Number(d.income)||0),0)).toFixed(2), columns: [
                    {key:'card_no',title:'رقم النظام / الكرت'},{key:'technician_name',title:'الفني'},
                    {key:'section',title:'القسم'},
                    {key:'service_description',title:'وصف الخدمة'},{key:'quantity',title:'الكمية'},
                    {key:'amount',title:'مبلغ البند دون ضريبة'},{key:'share_percent',title:'حصة الفني %'},
                    {key:'income',title:'دخل الفني دون ضريبة'},
                    {key:'commission_percent',title:'نسبة العمولة %'},{key:'commission',title:'العمولة المستحقة'},
                    {key:'day',title:'تاريخ اليوم'} ] };
                break;
            }
            case 'targets':
            case 'targets_by_section': {
                data = await dbAll(`SELECT e.name, e.specialty, s.name AS section_name, e.target_amount,
                    COALESCE(SUM(CASE WHEN i.id IS NOT NULL THEN iit.net_income ELSE 0 END),0) AS achieved
                    FROM employees e LEFT JOIN sections s ON s.id = e.section_id
                    LEFT JOIN inspection_item_technicians iit ON iit.technician_id = e.id
                    LEFT JOIN inspections i ON i.id = iit.inspection_id
                        AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                    WHERE (? = '' OR s.name LIKE ? OR e.specialty LIKE ?)
                    GROUP BY e.id ORDER BY achieved DESC`,
                    [fromDate, toDate, extra_filter || '', '%' + (extra_filter || '') + '%', '%' + (extra_filter || '') + '%']);
                data = data.map(d => ({ ...d, achievement_percent: Number(d.target_amount) > 0
                    ? Math.round(Number(d.achieved) / Number(d.target_amount) * 10000) / 100 : 0,
                    remaining_target: Math.max(0, (Number(d.target_amount)||0) - (Number(d.achieved)||0)) }));
                summary = { title: type === 'targets' ? 'استطلاع التارجت خلال فترة' : 'استطلاع التارجت خلال فترة لقسم معين',
                    total_count: data.length, columns: [
                    {key:'name',title:'الموظف'},{key:'section_name',title:'القسم'},{key:'specialty',title:'التخصص'},
                    {key:'target_amount',title:'التارجت'},{key:'achieved',title:'المحقق دون ضريبة'},
                    {key:'achievement_percent',title:'نسبة التحقيق %'},{key:'remaining_target',title:'المتبقي'} ] };
                break;
            }
            case 'employee_actions': {
                data = await dbAll(`SELECT ea.id, ea.created_at, e.name AS employee_name, ea.action_type,
                    ea.amount, ea.quantity, ea.period, ea.installments, ea.status, ea.created_by, ea.approved_by, ea.note
                    FROM employee_actions ea LEFT JOIN employees e ON e.id = ea.employee_id
                    WHERE DATE(ea.created_at) BETWEEN ? AND ?
                      AND (? = '' OR e.name LIKE ?)
                    ORDER BY ea.id DESC`, [fromDate, toDate, extra_filter || '', '%' + (extra_filter || '') + '%']);
                summary = { title: 'استطلاع الإجراءات على موظف / موظفين', total_count: data.length, columns: [
                    {key:'created_at',title:'التاريخ'},{key:'employee_name',title:'الموظف'},{key:'action_type',title:'الإجراء'},
                    {key:'amount',title:'المبلغ'},{key:'quantity',title:'الكمية/الأيام'},{key:'period',title:'الفترة'},
                    {key:'installments',title:'الأقساط'},{key:'status',title:'الحالة'},{key:'created_by',title:'سجله'},
                    {key:'approved_by',title:'اعتمده'},{key:'note',title:'ملاحظة'} ] };
                break;
            }
            case 'repair_description_search': {
                data = await dbAll(`SELECT i.id, i.invoice_number, i.customer_name, i.car_type, i.plate_number,
                    it.service_description, it.item_type, it.work_type, it.total, i.created_at
                    FROM inspection_items it JOIN inspections i ON i.id = it.inspection_id
                    WHERE DATE(i.created_at) BETWEEN ? AND ?
                      AND (? = '' OR it.service_description LIKE ?)
                    ORDER BY i.id DESC LIMIT 1000`,
                    [fromDate, toDate, extra_filter || '', '%' + (extra_filter || '') + '%']);
                summary = { title: 'بحث بواسطة وصف الإصلاح', total_count: data.length, columns: [
                    {key:'id',title:'كرت العمل'},{key:'invoice_number',title:'الفاتورة'},{key:'customer_name',title:'العميل'},
                    {key:'car_type',title:'السيارة'},{key:'plate_number',title:'اللوحة'},{key:'service_description',title:'وصف الإصلاح'},
                    {key:'item_type',title:'التصنيف'},{key:'work_type',title:'القسم'},{key:'total',title:'المبلغ'},{key:'created_at',title:'التاريخ'} ] };
                break;
            }
            case 'employee_attendance': {
                data = await dbAll(`SELECT a.date, e.name AS employee_name, a.check_in, a.check_out, a.status,
                    a.delay_minutes, a.overtime_minutes, a.total_hours
                    FROM attendance a LEFT JOIN employees e ON e.id = a.employee_id
                    WHERE DATE(COALESCE(a.date, a.check_in)) BETWEEN ? AND ?
                      AND (? = '' OR e.name LIKE ?)
                    ORDER BY a.date DESC, e.name`,
                    [fromDate, toDate, extra_filter || '', '%' + (extra_filter || '') + '%']);
                summary = { title: 'استطلاع دخول موظف', total_count: data.length, columns: [
                    {key:'date',title:'التاريخ'},{key:'employee_name',title:'الموظف'},{key:'check_in',title:'الدخول'},
                    {key:'check_out',title:'الخروج'},{key:'status',title:'الحالة'},{key:'delay_minutes',title:'التأخير بالدقائق'},
                    {key:'overtime_minutes',title:'الإضافي بالدقائق'},{key:'total_hours',title:'ساعات العمل'} ] };
                break;
            }
            case 'vat_expenses':
            case 'vat_external_revenue':
            case 'vat_pos_sales': {
                // أعمدة كل تقرير على حدة، وVAT المصروفات لا يخترع ضريبة:
                // تصنيف صريح خاضع/غير خاضع/غير موثق، ورسوم تابي والرواتب
                // والسحوبات والغداء والبنزين لا تدخل ضريبة مدخلات.
                if (type === 'vat_expenses') {
                    const rows = await dbAll(`SELECT id, entry_date, description, category, payment_method,
                        ABS(COALESCE(signed_amount, amount)) AS amount_incl_vat, created_by, approved_by
                        FROM cash_box_entries WHERE entry_type = 'expense'
                          AND date(COALESCE(entry_date, created_at)) BETWEEN date(?) AND date(?)
                        ORDER BY id`, [fromDate, toDate]);
                    const NON_TAXABLE = /غداء|بنزين|رواتب|راتب|سحب|سلف|تارقت|تارجت|مكاف|إقام|حكوم|قروض|ضريبة|رسوم|تابي|ضيافة|مشروبات|علاج|تأمين|جمعيات/;
                    const TAXABLE = /مشتريات|قطع غيار|محاليل|مستلزمات|عدة|عدد|صيانة|إيجار|كهرباء|ماء|إنترنت|انترنت|تسويق|نظافة|معدات|شريحة/;
                    data = rows.map(r => {
                        const cat = String(r.category || '');
                        const incl = Number(r.amount_incl_vat) || 0;
                        let vatStatus, exVat, vat;
                        if (NON_TAXABLE.test(cat)) {
                            vatStatus = 'غير خاضع - لا ضريبة مدخلات'; exVat = incl; vat = 0;
                        } else if (TAXABLE.test(cat)) {
                            vatStatus = 'خاضع - شامل الضريبة بفاتورة شراء';
                            exVat = Math.round(incl / 1.15 * 100) / 100;
                            vat = Math.round((incl - exVat) * 100) / 100;
                        } else {
                            vatStatus = 'غير موثق - لم تحسب ضريبة'; exVat = incl; vat = 0;
                        }
                        return { ...r, vat_status: vatStatus,
                            amount_ex_vat: +exVat.toFixed(2), vat_amount: +vat.toFixed(2),
                            amount_incl_vat: +incl.toFixed(2) };
                    });
                    summary = { title: 'استطلاع القيمة المضافة للمصروفات', total_count: data.length,
                        definition: 'مصروفات الصندوق فقط دون رسوم تابي والرواتب والسحوبات؛ الضريبة تحسب فقط لمصروفات خاضعة بفاتورة شراء، والغداء والبنزين وما شابهما غير خاضع، وما لم يوثق لا تخترع له ضريبة',
                        total_amount: +(data.reduce((s,d)=>s+(Number(d.vat_amount)||0),0)).toFixed(2),
                        total_vat: +(data.reduce((s,d)=>s+(Number(d.vat_amount)||0),0)).toFixed(2), columns: [
                        {key:'entry_date',title:'التاريخ'},{key:'description',title:'البيان'},
                        {key:'category',title:'التصنيف'},{key:'payment_method',title:'طريقة الدفع'},
                        {key:'vat_status',title:'حالة الضريبة'},
                        {key:'amount_ex_vat',title:'قبل الضريبة'},{key:'vat_amount',title:'الضريبة'},
                        {key:'amount_incl_vat',title:'شامل الضريبة'},
                        {key:'created_by',title:'سجله'},{key:'approved_by',title:'اعتمده'} ] };
                } else if (type === 'vat_external_revenue') {
                    data = await dbAll(`SELECT i.id, i.invoice_number, i.customer_name, it.service_description,
                        it.total - COALESCE(it.line_discount, 0) AS amount_ex_vat,
                        ROUND((it.total - COALESCE(it.line_discount, 0)) * 0.15, 2) AS vat_amount,
                        ROUND((it.total - COALESCE(it.line_discount, 0)) * 1.15, 2) AS amount_incl_vat, i.invoiced_at
                        FROM inspection_items it JOIN inspections i ON i.id = it.inspection_id
                        WHERE it.item_type = 'external'
                          AND (i.locked_at IS NOT NULL OR i.status = 'invoiced')
                          AND DATE(COALESCE(i.invoiced_at, i.locked_at)) BETWEEN ? AND ?
                        ORDER BY i.id`, [fromDate, toDate]);
                    summary = { title: 'استطلاع القيمة المضافة للإيرادات الخارجية', total_count: data.length,
                        total_amount: +(data.reduce((s,d)=>s+(Number(d.vat_amount)||0),0)).toFixed(2),
                        total_vat: +(data.reduce((s,d)=>s+(Number(d.vat_amount)||0),0)).toFixed(2), columns: [
                        {key:'invoiced_at',title:'تاريخ الفاتورة'},{key:'invoice_number',title:'الفاتورة'},
                        {key:'customer_name',title:'العميل'},{key:'service_description',title:'الخدمة الخارجية'},
                        {key:'amount_ex_vat',title:'قبل الضريبة'},{key:'vat_amount',title:'الضريبة'},
                        {key:'amount_incl_vat',title:'شامل الضريبة'} ] };
                } else {
                    data = await dbAll(`SELECT id, invoice_number, customer_name, total_amount AS amount_ex_vat,
                        vat_amount, final_amount AS amount_incl_vat, paid_amount, invoiced_at
                        FROM inspections WHERE (locked_at IS NOT NULL OR status = 'invoiced')
                          AND invoice_kind = 'pos'
                          AND DATE(COALESCE(invoiced_at, locked_at)) BETWEEN ? AND ?
                        ORDER BY id`, [fromDate, toDate]);
                    summary = { title: 'استطلاع القيمة المضافة لمبيعات نقاط البيع', total_count: data.length,
                        definition: 'فواتير البيع المباشر POS المقفلة فقط؛ قطع بيعت من كرت عمل تظهر في تقرير VAT الرئيسي لا هنا',
                        total_amount: +(data.reduce((s,d)=>s+(Number(d.vat_amount)||0),0)).toFixed(2),
                        total_vat: +(data.reduce((s,d)=>s+(Number(d.vat_amount)||0),0)).toFixed(2), columns: [
                        {key:'invoiced_at',title:'تاريخ الفاتورة'},{key:'invoice_number',title:'الفاتورة'},
                        {key:'customer_name',title:'العميل'},
                        {key:'amount_ex_vat',title:'قبل الضريبة'},{key:'vat_amount',title:'الضريبة'},
                        {key:'amount_incl_vat',title:'شامل الضريبة'},{key:'paid_amount',title:'المدفوع'} ] };
                }
                break;
            }
            case 'customer_points': {
                // الرصيد الفعلي عبر كل الفواتير المقفلة كما يحسب عند التقفيل،
                // لا مدفوع الفترة المختارة: نقطة لكل 100 ريال مدفوعة ناقص المستبدل.
                data = await dbAll(`SELECT MAX(customer_name) AS customer_name,
                    MAX(customer_phone) AS customer_phone, COUNT(id) AS invoices,
                    SUM(paid_amount) AS total_paid,
                    FLOOR(SUM(paid_amount) / 100) AS points_earned,
                    COALESCE(SUM(points_redeemed),0) AS points_redeemed,
                    FLOOR(SUM(paid_amount) / 100) - COALESCE(SUM(points_redeemed),0) AS points_balance
                    FROM inspections WHERE (locked_at IS NOT NULL OR status = 'invoiced')
                      AND (? = '' OR customer_name LIKE ? OR customer_phone LIKE ?)
                    GROUP BY COALESCE(NULLIF(customer_phone, ''), customer_name)
                    ORDER BY points_balance DESC`,
                    [extra_filter || '', '%' + (extra_filter || '') + '%', '%' + (extra_filter || '') + '%']);
                summary = { title: 'استطلاع نقاط عميل - عملاء (نقطة لكل 100 ريال مدفوعة)', total_count: data.length,
                    definition: 'رصيد فعلي عبر كل الفواتير المقفلة دون تقيد بالفترة المختارة، كما يحسب عند تقفيل الفاتورة',
                    total_amount: data.reduce((s,d)=>s+(Number(d.points_balance)||0),0), columns: [
                    {key:'customer_name',title:'العميل'},{key:'customer_phone',title:'الجوال'},{key:'invoices',title:'الفواتير المقفلة'},
                    {key:'total_paid',title:'إجمالي المدفوع عبر كل الفواتير'},{key:'points_earned',title:'النقاط المكتسبة'},{key:'points_redeemed',title:'المستبدلة'},{key:'points_balance',title:'الرصيد الفعلي'} ] };
                break;
            }
            case 'returns': {
                data = await dbAll(`SELECT cn.note_number, cn.note_type, cn.original_invoice_number,
                    i.customer_name, cn.reason, cn.subtotal, cn.vat_amount, cn.total_amount,
                    cn.created_by, cn.created_at
                    FROM credit_notes cn LEFT JOIN inspections i ON i.id = cn.inspection_id
                    WHERE DATE(cn.created_at) BETWEEN ? AND ? ORDER BY cn.id DESC`,
                    [fromDate, toDate]);
                summary = { title: 'استطلاع المرتجعات خلال فترة', total_count: data.length,
                    total_amount: +(data.filter(d=>d.note_type==='credit').reduce((s,d)=>s+(Number(d.total_amount)||0),0)).toFixed(2), columns: [
                    {key:'note_number',title:'رقم الإشعار'},{key:'note_type',title:'النوع'},
                    {key:'original_invoice_number',title:'الفاتورة الأصلية'},{key:'customer_name',title:'العميل'},
                    {key:'reason',title:'السبب'},{key:'subtotal',title:'قبل الضريبة'},{key:'vat_amount',title:'الضريبة'},
                    {key:'total_amount',title:'الإجمالي'},{key:'created_by',title:'أصدره'},{key:'created_at',title:'التاريخ'} ] };
                break;
            }
            default:
                return res.status(400).json({ success: false, message: 'نوع التقرير غير محدد' });
        }

        res.json({
            success: true,
            report_type: type,
            from_date: fromDate,
            to_date: toDate,
            summary,
            data
        });

    } catch (error) {
        console.error('Comprehensive Report Error:', error);
        res.status(500).json({ success: false, message: 'خطأ في استخراج التقرير: ' + error.message });
    }
});

// ========================================================
// 📱 ANDROID MOBILE REST API & FULL DATABASE SYNC (v1)
// ========================================================
const os = require('os');
const crypto = require('crypto');

// قائمة الجداول المسموح بالوصول إليها عبر الـ API (حماية من الحقن)
// جداول محاسبية: قراءة ومزامنة سحب فقط. الكتابة عبر مساراتها المحاسبية
// (تقفيل فاتورة، إشعار، تحصيل، صندوق) حتى لا تتجاوز قفل الفاتورة.
const READ_ONLY_API_TABLES = [
    'inspections', 'inspection_items', 'cash_box_entries',
    'credit_notes', 'credit_note_items', 'tabby_payments', 'tabby_refunds'
];
const ALLOWED_API_TABLES = [
    'inspections',
    'inspection_items',
    'inspection_photos',
    'inspection_technicians',
    'inspection_bundles',
    'inspection_bundle_items',
    'inspection_terms',
    'clients',
    'employees',
    'sections',
    'banks',
    'services',
    'cash_box_entries',
    'credit_notes',
    'credit_note_items',
    'entries',
    'withdrawals',
    'absences',
    'leave_requests',
    'attendance',
    'workshop_lifts',
    'branch_shifts',
    'work_schedule',
    'promo_codes',
    'messages',
    'sys_notifications',
    'employee_documents',
    'employee_suggestions',
    'suggestion_votes',
    'tool_loans',
    'income_update_requests',
    'users',
    'settings'
];

// دالة جلب عناوين IP المحلية للربط مع أجهزة الأندرويد والمحاكي
function getMobileNetworkIps() {
    const interfaces = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                ips.push(iface.address);
            }
        }
    }
    return ips;
}

// دالة جلب أعمدة الجدول بدقة وأمان
async function getTableColumns(tableName) {
    if (!ALLOWED_API_TABLES.includes(tableName)) return [];
    try {
        if (isMySQL) {
            const rows = await dbAll(`DESCRIBE \`${tableName}\``);
            return rows.map(r => ({
                name: r.Field,
                type: r.Type,
                notnull: r.Null === 'NO' ? 1 : 0,
                pk: r.Key === 'PRI' ? 1 : 0,
                dflt_value: r.Default
            }));
        } else {
            const rows = await dbAll(`PRAGMA table_info(\`${tableName}\`)`);
            return rows.map(r => ({
                name: r.name,
                type: r.type,
                notnull: r.notnull,
                pk: r.pk,
                dflt_value: r.dflt_value
            }));
        }
    } catch (e) {
        console.error(`Error reading schema for ${tableName}:`, e.message);
        return [];
    }
}

// وسيط التحقق من مفتاح الـ API وتفعيل الربط
async function checkMobileApiAuth(req, res, next) {
    try {
        const enabledSetting = await dbGet(`SELECT value FROM settings WHERE key = 'mobile_api_enabled'`);
        if (enabledSetting && enabledSetting.value === 'false') {
            return res.status(403).json({
                success: false,
                error: 'Mobile API access is disabled in Workshop Settings.',
                error_ar: 'الوصول إلى واجهة برمجة التطبيقات (API) معطل حالياً من إعدادات النظام'
            });
        }

        // السماح بالوصول لمسارات الفحص ومعلومات الميتا ودليل الـ AI دون حجب لتسهيل التحميل والمزامنة
        if (req.path === '/ping' || req.path === '/info' || req.path.startsWith('/meta/')) {
            return next();
        }

        const apiKeySetting = await dbGet(`SELECT value FROM settings WHERE key = 'mobile_api_key'`);
        const requiredKey = apiKeySetting && apiKeySetting.value ? apiKeySetting.value.trim() : '';

        if (requiredKey && requiredKey.length > 0) {
            const clientKey = req.headers['x-api-key'] ||
                (req.headers['authorization'] ? req.headers['authorization'].replace(/^Bearer\s+/i, '').trim() : '') ||
                req.query.api_key;

            if (!clientKey || clientKey !== requiredKey) {
                return res.status(401).json({
                    success: false,
                    error: 'Unauthorized: Invalid or missing API key.',
                    error_ar: 'غير مصرح: مفتاح الـ API مفقود أو غير مطابق',
                    hint: 'Provide the API key via Header "x-api-key", "Authorization: Bearer <key>", or query parameter "?api_key=<key>"'
                });
            }
        }
        next();
    } catch (err) {
        console.error('Mobile Auth Middleware Error:', err);
        next();
    }
}

const apiRouter = express.Router();
apiRouter.use(checkMobileApiAuth);

// 1. فحص الاتصال ومعلومات السيرفر وشبكة الأندرويد
apiRouter.get(['/ping', '/info'], async (req, res) => {
    try {
        const appNameRow = await dbGet(`SELECT value FROM settings WHERE key = 'app_name'`);
        const workshopNameRow = await dbGet(`SELECT value FROM settings WHERE key = 'workshop_name'`);
        const localIps = getMobileNetworkIps();
        
        res.json({
            success: true,
            status: 'online',
            message: 'Workshop Manager Android REST API is operational',
            timestamp: new Date().toISOString(),
            app_name: appNameRow ? appNameRow.value : 'نظام إدارة الورشة',
            workshop_name: workshopNameRow ? workshopNameRow.value : 'Workshop',
            version: '2.0.0',
            database_engine: isMySQL ? 'MySQL' : 'SQLite',
            server_port: PORT,
            network_connection: {
                local_ips: localIps,
                primary_wifi_url: localIps.length > 0 ? `http://${localIps[0]}:${PORT}/api/v1` : `http://localhost:${PORT}/api/v1`,
                android_emulator_url: `http://10.0.2.2:${PORT}/api/v1`,
                localhost_url: `http://127.0.0.1:${PORT}/api/v1`
            },
            supported_operations: ['PULL (GET)', 'PUSH (POST)', 'EDIT (PUT/PATCH)', 'DELETE (DELETE)', 'FULL SYNC'],
            total_tables_available: ALLOWED_API_TABLES.length
        });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// 2. استعراض بنية الجداول والحقول (Database Schema Discovery) لتطبيق الأندرويد
apiRouter.get('/meta/schema', async (req, res) => {
    try {
        const schema = {};
        for (const table of ALLOWED_API_TABLES) {
            const cols = await getTableColumns(table);
            const countRow = await dbGet(`SELECT COUNT(*) as cnt FROM \`${table}\``).catch(() => ({ cnt: 0 }));
            schema[table] = {
                columns: cols,
                primary_key: table === 'settings' ? 'key' : (cols.find(c => c.pk === 1)?.name || 'id'),
                total_records: countRow ? countRow.cnt : 0
            };
        }
        res.json({
            success: true,
            tables_count: ALLOWED_API_TABLES.length,
            schema
        });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// 3. قائمة الجداول المتاحة مع إحصائيات السجلات
apiRouter.get('/meta/tables', async (req, res) => {
    try {
        const tablesInfo = [];
        for (const table of ALLOWED_API_TABLES) {
            const countRow = await dbGet(`SELECT COUNT(*) as cnt FROM \`${table}\``).catch(() => ({ cnt: 0 }));
            tablesInfo.push({
                table,
                primary_key: table === 'settings' ? 'key' : 'id',
                total_rows: countRow ? countRow.cnt : 0,
                endpoints: {
                    pull_all: `/api/v1/db/${table}`,
                    pull_one: `/api/v1/db/${table}/:id`,
                    push: `/api/v1/db/${table}`,
                    edit: `/api/v1/db/${table}/:id`,
                    delete: `/api/v1/db/${table}/:id`
                }
            });
        }
        res.json({ success: true, tables: tablesInfo });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// 4. دليل الـ AI للربط البرمجي الشامل (AI System Prompt & Developer Integration Guide)
const API_TABLE_META_DICT = {
    inspections: { title_ar: 'أوامر العمل وفحص المركبات', title_en: 'Vehicle Inspections & Work Orders', desc: 'الجدول الرئيسي لبطاقات الفحص ودخول المركبات، يحتوي على رقم اللوحة، رقم الشاصي (VIN)، الممشى، بيانات السيارة، حالة الأمر (pending, in_progress, completed, cancelled)، إجمالي المبالغ، والخصومات.' },
    inspection_items: { title_ar: 'بنود وتفاصيل الفحص', title_en: 'Inspection Checklist Items', desc: 'عناصر الفحص الفردية التابعة لأمر العمل (اسم البند، الحالة: سليم/يحتاج استبدال/تم الإصلاح، السعر، ملاحظات الفني). مرتبط بـ inspection_id.' },
    inspection_photos: { title_ar: 'صور توثيق الفحص', title_en: 'Inspection Photos & Documentation', desc: 'الصور المرفقة ببطاقة فحص المركبة قبل وأثناء وبعد الإصلاح مع تحديد الجزء والملاحظات. مرتبط بـ inspection_id.' },
    inspection_technicians: { title_ar: 'فنيي أمر العمل', title_en: 'Assigned Technicians', desc: 'ربط الفنيين والميكانيكيين بأمر العمل مع تحديد حصة أو نسبة الإنجاز وشغل اليد. مرتبط بـ inspection_id و employee_id.' },
    inspection_bundles: { title_ar: 'باقات الفحص الجاهزة', title_en: 'Inspection Packages / Bundles', desc: 'باقات الفحص المعرفة مسبقاً في المركز مثل (الفحص الشامل، فحص كمبيوتر، فحص القير والمحرك، فحص الشراء).' },
    inspection_bundle_items: { title_ar: 'بنود باقات الفحص', title_en: 'Bundle Items Details', desc: 'تفاصيل البنود الافتراضية التابعة لكل باقة فحص لإضافتها دفعة واحدة لأمر العمل.' },
    inspection_terms: { title_ar: 'الشروط والأحكام والضمانات', title_en: 'Terms, Conditions & Warranty', desc: 'الشروط القانونية والضمانات المطبوعة على كروت أوامر العمل وسندات التسليم للعملاء.' },
    clients: { title_ar: 'سجل العملاء والشركات', title_en: 'Customers & Fleet Directory', desc: 'دليل العملاء والشركات (الاسم، رقم الجوال، الهوية الوطنية أو الرقم الضريبي، العنوان، الملاحظات، الرصيد).' },
    employees: { title_ar: 'سجل الموظفين والفنيين', title_en: 'Employees & Technicians', desc: 'ملفات الموظفين، التخصصات، الراتب الأساسي، التارجت، نسبة الدخل، البنك، والحسابات المالية.' },
    sections: { title_ar: 'أقسام وتخصصات الورشة', title_en: 'Workshop Departments & Sections', desc: 'أقسام المركز (ميكانيكا عامة، كهرباء وتشخيص كمبيوتر، فحص سريان سوائل، سمكرة ودهان، صيانة دورية).' },
    banks: { title_ar: 'البنوك وطرق الدفع والصناديق', title_en: 'Banks, POS & Payment Methods', desc: 'الحسابات البنكية، الخزينة النقدية (الكاش)، نقاط البيع (مدى / فيزا)، والحسابات الدائنة.' },
    services: { title_ar: 'دليل الخدمات والأجور', title_en: 'Services Catalog & Standard Rates', desc: 'قائمة الخدمات الافتراضية بالمركز مع الأجور القياسية لسرعة إدراجها في أوامر الفحص.' },
    cash_box_entries: { title_ar: 'سندات الخزينة والصندوق اليومي', title_en: 'Daily Cash Box Transactions', desc: 'سجل سندات القبض والصرف بالخزينة، الفئات، أرقام السندات، الحساب البنكي، والمبالغ المقبوضة أو المصروفة.' },
    entries: { title_ar: 'سجل العمليات والمداخيل', title_en: 'Income Entries Log', desc: 'حركات الإيرادات التشغيلية المنفذة ونسب الإنجاز المسجلة للموظفين.' },
    withdrawals: { title_ar: 'سحبيات وسلف الموظفين', title_en: 'Employee Advances & Withdrawals', desc: 'سلف وسحبيات الموظفين المؤقتة وخصميات الراتب مع حالة الموافقة الإدارية.' },
    absences: { title_ar: 'سجل الغيابات والخصميات', title_en: 'Employee Absences Log', desc: 'سجل غياب وتأخر الموظفين وأيام الخصم والجزاءات.' },
    leave_requests: { title_ar: 'طلبات الإجازات', title_en: 'Leave Requests & Approvals', desc: 'طلبات الإجازات السنوية والمرضية والاضطرارية وتواريخ البداية والنهاية والاعتماد.' },
    attendance: { title_ar: 'سجل الحضور والانصراف', title_en: 'Daily Attendance Log', desc: 'سجل البصمة وتسجيل حضور وانصراف الموظفين اليومي وأوقات الدخول والخروج.' },
    workshop_lifts: { title_ar: 'رافعات ومسارات الورشة', title_en: 'Workshop Lifts & Service Bays', desc: 'رافعات الورشة والمسارات وحالتها الحالية (متاحة، مشغولة، قيد الصيانة) وتعيينها لأوامر العمل.' },
    branch_shifts: { title_ar: 'ورديات وفترات الدوام', title_en: 'Work Shifts & Schedules', desc: 'الفترات الصباحية والمسائية وساعات بدء وانتهاء الدوام.' },
    work_schedule: { title_ar: 'جدولة مواعيد الموظفين', title_en: 'Employee Work Schedule', desc: 'توزيع الموظفين والفنيين على أيام الأسبوع والورديات المختلفة.' },
    promo_codes: { title_ar: 'كوبونات وأكواد الخصم', title_en: 'Promotional Promo Codes', desc: 'أكواد الخصومات الترويجية، نسبة أو مبلغ الخصم، وتاريخ الانتهاء والحد الأدنى.' },
    messages: { title_ar: 'سجل الرسائل والإشعارات', title_en: 'SMS & WhatsApp Messages', desc: 'سجل الرسائل النصية الموجهة للعملاء بتحديثات أوامر الفحص وجاهزية السيارة.' },
    sys_notifications: { title_ar: 'إشعارات النظام الداخلية', title_en: 'System Alerts & Notifications', desc: 'تنبيهات الإدارة والمسؤولين بمواعيد تجديد الإقامات والوثائق والمهام المعلقة.' },
    employee_documents: { title_ar: 'أرشيف وثائق الموظفين', title_en: 'Employee Documents & Files', desc: 'وثائق الموظفين (الهويات، رخص القيادة، عقود العمل، الإقامات) وتواريخ انتهائها.' },
    users: { title_ar: 'مستخدمي النظام والصلاحيات', title_en: 'System Users & Roles', desc: 'حسابات الدخول للنظام وصلاحيات الأدمن والمحاسبين (يتم حجب وإخفاء كلمات المرور تلقائياً في الـ API للأمان).' },
    settings: { title_ar: 'إعدادات النظام العامة', title_en: 'System Configuration Store', desc: 'تكوين الورشة، الاسم، الشعار، الضريبة، الهاتف، مفاتيح الـ API بصيغة Key-Value.' }
};

async function buildDynamicAiGuideMarkdown() {
    const localIps = getMobileNetworkIps();
    const primaryIp = localIps.length > 0 ? localIps[0] : '192.168.1.100';
    
    const appNameRow = await dbGet(`SELECT value FROM settings WHERE key = 'app_name'`).catch(() => null);
    const workshopNameRow = await dbGet(`SELECT value FROM settings WHERE key = 'workshop_name'`).catch(() => null);
    const apiKeyRow = await dbGet(`SELECT value FROM settings WHERE key = 'mobile_api_key'`).catch(() => null);
    const apiEnabledRow = await dbGet(`SELECT value FROM settings WHERE key = 'mobile_api_enabled'`).catch(() => null);

    const appName = appNameRow?.value || 'نظام إدارة الورشة';
    const workshopName = workshopNameRow?.value || 'مركز صيانة وفحص المركبات';
    const activeApiKey = apiKeyRow?.value || '';
    const isApiEnabled = apiEnabledRow ? apiEnabledRow.value !== 'false' : true;

    const tableSchemas = [];
    for (const tableName of ALLOWED_API_TABLES) {
        const meta = API_TABLE_META_DICT[tableName] || {
            title_ar: tableName,
            title_en: tableName,
            desc: 'جدول قاعدة بيانات نظام الورشة'
        };

        const cols = await getTableColumns(tableName);
        const countRow = await dbGet(`SELECT COUNT(*) as cnt FROM \`${tableName}\``).catch(() => ({ cnt: 0 }));

        tableSchemas.push({
            table: tableName,
            primary_key: tableName === 'settings' ? 'key' : (cols.find(c => c.pk === 1)?.name || 'id'),
            ...meta,
            count: countRow ? countRow.cnt : 0,
            columns: cols
        });
    }

    let md = '';
    md += `# 🤖 ATENZA WORKSHOP REST API & DATABASE INTEGRATION SPECIFICATION\n`;
    md += `> **System Prompt for AI Assistants & Senior React Native Expo Developer Guide**\n`;
    md += `> **Application:** ${appName} (${workshopName})\n`;
    md += `> **Framework:** React Native Expo (SDK 51/52+, TypeScript, Axios, TanStack Query, Expo SQLite)\n`;
    md += `> **Engine:** RESTful JSON API v1.0 & Bidirectional Sync Engine v2.0\n`;
    md += `> **Platforms:** Cross-Platform (Android & iOS via React Native Expo)\n`;
    md += `> **Developer & Programmer:** م. عمر\n`;
    md += `> **Generated At:** ${new Date().toISOString()}\n\n`;

    md += `---\n\n`;

    md += `## 🧭 ROLE & OBJECTIVE FOR THE AI ASSISTANT (تعليمات النظام للذكاء الاصطناعي)\n\n`;
    md += `You are acting as an expert Senior Mobile Architect & React Native Expo (TypeScript) Specialist. You are provided with the complete, ground-truth schema, RESTful API specifications, and database dictionary for the **${appName}** workshop management system.\n\n`;
    md += `### Guiding Rules When Assisting the Developer:\n`;
    md += `1. **Target Stack**: Develop strictly using **React Native with Expo** (Managed Workflow with TypeScript, Axios for networking, TanStack Query / React Query for state management, and Expo SQLite or AsyncStorage for offline local storage).\n`;
    md += `2. **Strict Data Accuracy**: When generating TypeScript interfaces, API service calls, and form components, adhere strictly to the exact column names, data types, and primary keys provided in the **Database Tables Dictionary** below. Never invent arbitrary columns.\n`;
    md += `3. **Offline-First Resilience**: Mobile devices inside automotive workshops frequently lose Wi-Fi. Always prioritize an offline-first architecture where the React Native app caches data locally using \`expo-sqlite\` or \`AsyncStorage\`, and syncs changes using the batch sync endpoints (\`GET /api/v1/sync/pull\` and \`POST /api/v1/sync/push\`).\n`;
    md += `4. **API Key Transmission**: Always pass the \`x-api-key\` header in Axios default headers or interceptors.\n`;
    md += `5. **Clean UI & RTL**: Automotive technicians operate with Arabic-first RTL interfaces. Use clean React Native components with responsive styling, status badges, and pull-to-refresh.\n\n`;

    md += `---\n\n`;

    md += `## 🌐 1. NETWORK & CONNECTION MATRIX FOR REACT NATIVE EXPO\n\n`;
    md += `When running with Expo (\`npx expo start\`), choose the correct base URL depending on your development environment:\n\n`;

    md += `| Development Target | Base URL | How to Connect |\n`;
    md += `|---|---|---|\n`;
    md += `| **Physical Phone (Expo Go via Wi-Fi)** | \`http://${primaryIp}:8080/api/v1/\` | Phone & PC on same Wi-Fi. Scan Expo QR code with Expo Go app |\n`;
    md += `| **Android Studio Emulator** | \`http://10.0.2.2:8080/api/v1/\` | Android emulator loopback resolving to host machine's \`127.0.0.1\` |\n`;
    md += `| **iOS Simulator / Expo Web** | \`http://localhost:8080/api/v1/\` | Runs directly on macOS host loopback |\n`;
    md += `| **Production Server / VPS** | \`https://<your-domain>/api/v1/\` | Production cloud deployment over HTTPS |\n\n`;

    md += `> 💡 **Expo Configuration (\`app.json\` / \`app.config.js\`):**\n`;
    md += `> For Android builds over local HTTP, ensure cleartext traffic is enabled in your \`app.json\`:\n`;
    md += `\`\`\`json\n`;
    md += `{\n`;
    md += `  "expo": {\n`;
    md += `    "name": "${appName}",\n`;
    md += `    "slug": "atenza-workshop-app",\n`;
    md += `    "version": "1.0.0",\n`;
    md += `    "android": {\n`;
    md += `      "package": "com.atenza.workshop",\n`;
    md += `      "usesCleartextTraffic": true\n`;
    md += `    }\n`;
    md += `  }\n`;
    md += `}\n`;
    md += `\`\`\`\n\n`;

    md += `---\n\n`;

    md += `## 🔐 2. AUTHENTICATION & SECURITY (المصادقة والأمان)\n\n`;
    md += `- **Active Workshop Mobile API Key**: \`${activeApiKey}\`\n`;
    md += `- **API Status**: \`${isApiEnabled ? 'Enabled (نشط ومفعل)' : 'Disabled in Settings (معطل من الإعدادات)'}\`\n\n`;

    md += `### How to Configure Axios for React Native:\n`;
    md += `\`\`\`typescript\n`;
    md += `import axios from 'axios';\n\n`;
    md += `export const api = axios.create({\n`;
    md += `  baseURL: 'http://${primaryIp}:8080/api/v1',\n`;
    md += `  timeout: 15000,\n`;
    md += `  headers: {\n`;
    md += `    'Content-Type': 'application/json',\n`;
    md += `    'Accept': 'application/json',\n`;
    md += `    'x-api-key': '${activeApiKey}',\n`;
    md += `  },\n`;
    md += `});\n`;
    md += `\`\`\`\n\n`;

    md += `---\n\n`;

    md += `## 🚀 3. RESTFUL API ENDPOINTS SPECIFICATION (المسارات والعمليات)\n\n`;

    md += `### 3.1 System Discovery & Health Check\n\n`;
    md += `#### \`GET /api/v1/ping\`\n`;
    md += `- **Purpose**: Verifies server connection, returns server timestamp, active workshop details, and local network IPs.\n\n`;

    md += `#### \`GET /api/v1/meta/schema\`\n`;
    md += `- **Purpose**: Returns the real-time SQLite/MySQL schema for all tables, column types, nullability, and primary keys.\n\n`;

    md += `#### \`GET /api/v1/meta/tables\`\n`;
    md += `- **Purpose**: Returns a list of all 27 supported tables with their primary keys and current live record counts.\n\n`;

    md += `#### \`GET /api/v1/meta/ai-guide\`\n`;
    md += `- **Purpose**: Generates this exact Markdown specification (\`?format=markdown\`) or structured JSON (\`?format=json\`) dynamically.\n\n`;

    md += `### 3.2 Dynamic Database CRUD Endpoints\n\n`;
    md += `CRUD operations use the standardized routes below, except accounting tables (${READ_ONLY_API_TABLES.join(', ')}) which are read-only here and written only through their accounting endpoints (invoice closing, credit notes, receivable collection, cash box):\n\n`;

    md += `#### A. [PULL] Get Records List: \`GET /api/v1/db/:table\`\n`;
    md += `- **Query Parameters**:\n`;
    md += `  - \`limit\` (integer, default: 200, max: 2000): Number of rows to return.\n`;
    md += `  - \`offset\` (integer, default: 0): Pagination offset.\n`;
    md += `  - \`sort\` (string): Column to sort by (e.g. \`id\`, \`created_at\`, \`name\`).\n`;
    md += `  - \`order\` (string): \`ASC\` or \`DESC\` (default: \`DESC\`).\n`;
    md += `  - \`search\` (string): Full-text wildcard search across text columns.\n`;
    md += `  - Column filters: Any valid column name can be passed directly as a query parameter (e.g., \`?status=in_progress&client_id=12\`).\n`;
    md += `- **Example Request**:\n`;
    md += `  \`GET /api/v1/db/inspections?status=completed&limit=10&sort=id&order=DESC\`\n\n`;

    md += `#### B. [PULL ONE] Get Single Record: \`GET /api/v1/db/:table/:id\`\n`;
    md += `- **Purpose**: Fetches a single record by primary key (ID or key).\n`;
    md += `- **Example Request**: \`GET /api/v1/db/clients/5\`\n\n`;

    md += `#### C. [PUSH] Create New Record: \`POST /api/v1/db/:table\`\n`;
    md += `- **Purpose**: Inserts a new record (or array of records for batch insertion).\n\n`;

    md += `#### D. [EDIT] Update Record: \`PUT /api/v1/db/:table/:id\`\n`;
    md += `- **Purpose**: Updates specific fields of an existing record.\n\n`;

    md += `#### E. [DELETE] Delete Record: \`DELETE /api/v1/db/:table/:id\`\n`;
    md += `- **Purpose**: Permanently removes a record by ID.\n\n`;

    md += `### 3.3 Bidirectional Synchronization Endpoints (Offline-First Sync Engine)\n\n`;
    md += `#### A. [SYNC PULL] Pull Changes: \`GET /api/v1/sync/pull\`\n`;
    md += `- **Purpose**: Pulls complete or incremental updates across multiple tables simultaneously for offline caching in Expo SQLite or AsyncStorage.\n`;
    md += `- **Query Parameters**:\n`;
    md += `  - \`since\` (string, optional): ISO timestamp (e.g. \`2026-03-01T00:00:00Z\`). When supplied, only records created/updated after this date are returned.\n`;
    md += `  - \`tables\` (string, optional): Comma-separated list of tables to pull (e.g. \`inspections,clients,services,cash_box_entries\`).\n\n`;

    md += `#### B. [SYNC PUSH] Batch Push Changes: \`POST /api/v1/sync/push\`\n`;
    md += `- **Purpose**: Pushes an object containing modified or created records from React Native cache to the server in a single atomic transaction.\n\n`;

    md += `---\n\n`;

    md += `## 📊 4. DATABASE TABLES DICTIONARY (قاموس الجداول الـ 27 بالتفصيل)\n\n`;

    for (const t of tableSchemas) {
        md += `### 4.${tableSchemas.indexOf(t) + 1} جدول \`${t.table}\` (${t.title_ar} - ${t.title_en})\n`;
        md += `- **الوصف**: ${t.desc}\n`;
        md += `- **المفتاح الأساسي (Primary Key)**: \`${t.primary_key}\`\n`;
        md += `- **عدد السجلات الحالي**: ${t.count} سجل\n\n`;

        md += `| اسم الحقل (Column) | النوع (Type) | إلزامي (Not Null) | الافتراضي (Default) | المفتاح (PK) |\n`;
        md += `|---|---|---|---|---|\n`;
        for (const col of t.columns) {
            md += `| \`${col.name}\` | \`${col.type || 'TEXT'}\` | ${col.notnull ? 'نعم (YES)' : 'لا (NULL)'} | ${col.dflt_value !== null ? `\`${col.dflt_value}\`` : '—'} | ${col.pk ? '🔑 PK' : '—'} |\n`;
        }
        md += `\n`;
    }

    md += `---\n\n`;

    md += `## 📱 5. PRODUCTION REACT NATIVE EXPO CODE SAMPLES (نماذج الأكواد الجاهزة لـ REACT NATIVE EXPO)\n\n`;

    md += `### 5.1 Project Dependencies (\`package.json\`)\n`;
    md += `\`\`\`bash\n`;
    md += `# Initialize an Expo project (if starting new)\n`;
    md += `npx create-expo-app@latest atenza-mobile-app --template tabs\n`;
    md += `cd atenza-mobile-app\n\n`;
    md += `# Install required networking and offline storage libraries\n`;
    md += `npx expo install axios @tanstack/react-query @react-native-async-storage/async-storage expo-sqlite expo-network\n`;
    md += `\`\`\`\n\n`;

    md += `### 5.2 TypeScript Interfaces for Database Entities (\`src/types/database.ts\`)\n`;
    md += `\`\`\`typescript\n`;
    md += `// TypeScript Definitions matching Atenza Workshop Database\n\n`;
    md += `export interface Inspection {\n`;
    md += `  id: number;\n`;
    md += `  inspection_number?: string;\n`;
    md += `  plate_number: string;\n`;
    md += `  car_model?: string;\n`;
    md += `  chassis_number?: string;\n`;
    md += `  odometer?: number;\n`;
    md += `  client_id?: number;\n`;
    md += `  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';\n`;
    md += `  total_amount?: number;\n`;
    md += `  paid_amount?: number;\n`;
    md += `  notes?: string;\n`;
    md += `  created_at?: string;\n`;
    md += `  updated_at?: string;\n`;
    md += `}\n\n`;
    md += `export interface Client {\n`;
    md += `  id: number;\n`;
    md += `  name: string;\n`;
    md += `  phone: string;\n`;
    md += `  national_id?: string;\n`;
    md += `  email?: string;\n`;
    md += `  notes?: string;\n`;
    md += `  created_at?: string;\n`;
    md += `}\n\n`;
    md += `export interface CashBoxEntry {\n`;
    md += `  id: number;\n`;
    md += `  type: 'income' | 'expense';\n`;
    md += `  amount: number;\n`;
    md += `  category: string;\n`;
    md += `  description?: string;\n`;
    md += `  date: string;\n`;
    md += `  bank_id?: number;\n`;
    md += `  receipt_no?: string;\n`;
    md += `}\n\n`;
    md += `export interface ApiResponse<T> {\n`;
    md += `  success: boolean;\n`;
    md += `  table?: string;\n`;
    md += `  count?: number;\n`;
    md += `  total?: number;\n`;
    md += `  data: T;\n`;
    md += `  message?: string;\n`;
    md += `  error?: string;\n`;
    md += `}\n`;
    md += `\`\`\`\n\n`;

    md += `### 5.3 Complete API Client Service (\`src/api/workshopApi.ts\`)\n`;
    md += `\`\`\`typescript\n`;
    md += `import axios from 'axios';\n`;
    md += `import { ApiResponse, Inspection, Client, CashBoxEntry } from '../types/database';\n\n`;
    md += `// Configure baseURL (Physical phone Wi-Fi or emulator)\n`;
    md += `const BASE_URL = 'http://${primaryIp}:8080/api/v1';\n`;
    md += `const API_KEY = '${activeApiKey}';\n\n`;
    md += `export const api = axios.create({\n`;
    md += `  baseURL: BASE_URL,\n`;
    md += `  timeout: 15000,\n`;
    md += `  headers: {\n`;
    md += `    'Content-Type': 'application/json',\n`;
    md += `    'Accept': 'application/json',\n`;
    md += `    'x-api-key': API_KEY,\n`;
    md += `  },\n`;
    md += `});\n\n`;
    md += `export const WorkshopApi = {\n`;
    md += `  // 1. Health Ping\n`;
    md += `  ping: () => api.get('/ping'),\n\n`;
    md += `  // 2. Generic PULL List\n`;
    md += `  getRecords: <T>(table: string, params?: Record<string, any>) =>\n`;
    md += `    api.get<ApiResponse<T[]>>(\`/db/\${table}\`, { params }).then(r => r.data),\n\n`;
    md += `  // 3. Generic PULL ONE\n`;
    md += `  getRecordById: <T>(table: string, id: number | string) =>\n`;
    md += `    api.get<ApiResponse<T>>(\`/db/\${table}/\${id}\`).then(r => r.data),\n\n`;
    md += `  // 4. Generic PUSH Create\n`;
    md += `  createRecord: <T>(table: string, payload: Partial<T> | Partial<T>[]) =>\n`;
    md += `    api.post<ApiResponse<T>>(\`/db/\${table}\`, payload).then(r => r.data),\n\n`;
    md += `  // 5. Generic EDIT Update\n`;
    md += `  updateRecord: <T>(table: string, id: number | string, updates: Partial<T>) =>\n`;
    md += `    api.put<ApiResponse<T>>(\`/db/\${table}/\${id}\`, updates).then(r => r.data),\n\n`;
    md += `  // 6. Generic DELETE\n`;
    md += `  deleteRecord: (table: string, id: number | string) =>\n`;
    md += `    api.delete(\`/db/\${table}/\${id}\`).then(r => r.data),\n\n`;
    md += `  // 7. Full Offline SYNC PULL\n`;
    md += `  syncPull: (since?: string, tables?: string) =>\n`;
    md += `    api.get('/sync/pull', { params: { since, tables } }).then(r => r.data),\n\n`;
    md += `  // 8. Batch Offline SYNC PUSH\n`;
    md += `  syncPush: (tablesData: Record<string, any[]>) =>\n`;
    md += `    api.post('/sync/push', { tables: tablesData }).then(r => r.data),\n`;
    md += `};\n`;
    md += `\`\`\`\n\n`;

    md += `### 5.4 Functional Screen Example (\`src/screens/InspectionsScreen.tsx\`)\n`;
    md += `\`\`\`tsx\n`;
    md += `import React, { useState, useEffect } from 'react';\n`;
    md += `import {\n`;
    md += `  View, Text, FlatList, StyleSheet, TouchableOpacity,\n`;
    md += `  ActivityIndicator, RefreshControl, TextInput\n`;
    md += `} from 'react-native';\n`;
    md += `import { WorkshopApi } from '../api/workshopApi';\n`;
    md += `import { Inspection } from '../types/database';\n\n`;
    md += `export default function InspectionsScreen() {\n`;
    md += `  const [inspections, setInspections] = useState<Inspection[]>([]);\n`;
    md += `  const [loading, setLoading] = useState(true);\n`;
    md += `  const [refreshing, setRefreshing] = useState(false);\n`;
    md += `  const [search, setSearch] = useState('');\n\n`;
    md += `  const loadData = async (query = '') => {\n`;
    md += `    try {\n`;
    md += `      const res = await WorkshopApi.getRecords<Inspection>('inspections', {\n`;
    md += `        limit: 50,\n`;
    md += `        sort: 'id',\n`;
    md += `        order: 'DESC',\n`;
    md += `        search: query || undefined,\n`;
    md += `      });\n`;
    md += `      if (res.success && res.data) {\n`;
    md += `        setInspections(res.data);\n`;
    md += `      }\n`;
    md += `    } catch (e: any) {\n`;
    md += `      console.error('Error fetching inspections:', e.message);\n`;
    md += `    } finally {\n`;
    md += `      setLoading(false);\n`;
    md += `      setRefreshing(false);\n`;
    md += `    }\n`;
    md += `  };\n\n`;
    md += `  useEffect(() => {\n`;
    md += `    loadData();\n`;
    md += `  }, []);\n\n`;
    md += `  const onRefresh = () => {\n`;
    md += `    setRefreshing(true);\n`;
    md += `    loadData(search);\n`;
    md += `  };\n\n`;
    md += `  return (\n`;
    md += `    <View style={styles.container}>\n`;
    md += `      <TextInput\n`;
    md += `        style={styles.searchInput}\n`;
    md += `        placeholder=\"بحث برقم اللوحة أو السيارة...\"\n`;
    md += `        value={search}\n`;
    md += `        onChangeText={(text) => {\n`;
    md += `          setSearch(text);\n`;
    md += `          loadData(text);\n`;
    md += `        }}\n`;
    md += `      />\n\n`;
    md += `      {loading ? (\n`;
    md += `        <ActivityIndicator size=\"large\" color=\"#4f46e5\" style={{ marginTop: 40 }} />\n`;
    md += `      ) : (\n`;
    md += `        <FlatList\n`;
    md += `          data={inspections}\n`;
    md += `          keyExtractor={(item) => item.id.toString()}\n`;
    md += `          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}\n`;
    md += `          renderItem={({ item }) => (\n`;
    md += `            <View style={styles.card}>\n`;
    md += `              <View style={styles.cardHeader}>\n`;
    md += `                <Text style={styles.plate}>{item.plate_number}</Text>\n`;
    md += `                <Text style={[styles.badge, item.status === 'completed' ? styles.badgeSuccess : styles.badgePending]}>\n`;
    md += `                  {item.status === 'completed' ? 'مكتمل' : 'قيد الفحص'}\n`;
    md += `                </Text>\n`;
    md += `              </View>\n`;
    md += `              <Text style={styles.model}>{item.car_model || 'سيارة غير محددة'}</Text>\n`;
    md += `              <Text style={styles.price}>المبلغ: {item.total_amount || 0} ر.س</Text>\n`;
    md += `            </View>\n`;
    md += `          )}\n`;
    md += `        />\n`;
    md += `      )}\n`;
    md += `    </View>\n`;
    md += `  );\n`;
    md += `}\n\n`;
    md += `const styles = StyleSheet.create({\n`;
    md += `  container: { flex: 1, backgroundColor: '#f8fafc', padding: 16 },\n`;
    md += `  searchInput: { backgroundColor: '#fff', borderRadius: 8, padding: 12, borderWidth: 1, borderColor: '#cbd5e1', marginBottom: 12, textAlign: 'right' },\n`;
    md += `  card: { backgroundColor: '#fff', padding: 14, borderRadius: 10, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0' },\n`;
    md += `  cardHeader: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' },\n`;
    md += `  plate: { fontSize: 16, fontWeight: 'bold', color: '#1e293b' },\n`;
    md += `  model: { fontSize: 13, color: '#64748b', marginTop: 4, textAlign: 'right' },\n`;
    md += `  price: { fontSize: 13, color: '#4f46e5', fontWeight: 'bold', marginTop: 6, textAlign: 'right' },\n`;
    md += `  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, fontSize: 11, fontWeight: 'bold' },\n`;
    md += `  badgeSuccess: { backgroundColor: '#dcfce7', color: '#15803d' },\n`;
    md += `  badgePending: { backgroundColor: '#fef3c7', color: '#b45309' },\n`;
    md += `});\n`;
    md += `\`\`\`\n\n`;

    md += `---\n\n`;
    md += `**Atenza Workshop Management System** — Automotive Management Architecture for React Native Expo. (برمجة وتطوير: م. عمر)\n`;

    return md;
}

apiRouter.get('/meta/ai-guide', async (req, res) => {
    try {
        const format = (req.query.format || '').toLowerCase();
        const shouldDownload = req.query.download === '1' || req.query.download === 'true';

        if (format === 'json') {
            const schemaData = {};
            for (const table of ALLOWED_API_TABLES) {
                const cols = await getTableColumns(table);
                schemaData[table] = {
                    meta: API_TABLE_META_DICT[table] || {},
                    columns: cols
                };
            }
            return res.json({
                success: true,
                system: 'Atenza Workshop Manager API',
                version: '2.0.0',
                allowed_tables: ALLOWED_API_TABLES,
                schema: schemaData
            });
        }

        const markdownContent = await buildDynamicAiGuideMarkdown();

        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        if (shouldDownload) {
            res.setHeader('Content-Disposition', 'attachment; filename="ATENZA_WORKSHOP_AI_API_GUIDE.md"');
        }

        res.send(markdownContent);
    } catch (e) {
        console.error('AI Guide Generation Error:', e);
        res.status(500).json({ success: false, error: 'Failed to generate AI guide: ' + e.message });
    }
});

apiRouter.get('/meta/ai-prompt.md', async (req, res) => {
    try {
        const markdownContent = await buildDynamicAiGuideMarkdown();
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="ATENZA_WORKSHOP_AI_API_GUIDE.md"');
        res.send(markdownContent);
    } catch (e) {
        res.status(500).send('Error generating AI prompt: ' + e.message);
    }
});

// 4. السحب الكامل لكافة بيانات النظام بضغطة واحدة (Full Database Pull / Sync)
apiRouter.get('/sync/pull', async (req, res) => {
    try {
        const requestedTables = req.query.tables ? req.query.tables.split(',').map(t => t.trim()) : ALLOWED_API_TABLES;
        const validTables = requestedTables.filter(t => ALLOWED_API_TABLES.includes(t));
        const limitPerTable = Math.min(parseInt(req.query.limit_per_table || '2000', 10), 5000);
        const since = req.query.since ? req.query.since.trim() : null;

        const syncData = {
            version: '2.0.0',
            exported_at: new Date().toISOString(),
            tables: {}
        };

        for (const table of validTables) {
            let sql = `SELECT * FROM \`${table}\``;
            const params = [];

            if (since) {
                const cols = await getTableColumns(table);
                const timeCol = cols.find(c => ['updated_at', 'created_at', 'date'].includes(c.name));
                if (timeCol) {
                    sql += ` WHERE \`${timeCol.name}\` >= ?`;
                    params.push(since);
                }
            }

            const primaryCol = table === 'settings' ? 'key' : 'id';
            sql += ` ORDER BY \`${primaryCol}\` DESC LIMIT ${limitPerTable}`;

            let rows = await dbAll(sql, params).catch(() => []);
            // إخفاء كلمات المرور عند تصدير جدول المستخدمين
            if (table === 'users') {
                rows = rows.map(u => {
                    const clean = { ...u };
                    delete clean.password;
                    return clean;
                });
            }
            syncData.tables[table] = rows;
        }

        res.json({
            success: true,
            synced_tables: Object.keys(syncData.tables).length,
            ...syncData
        });
    } catch (e) {
        res.status(500).json({ success: false, error: 'Sync Pull Error: ' + e.message });
    }
});

// 5. الرفع والمزامنة الدفعية من تطبيق الأندرويد إلى السيرفر (Batch Sync Push)
apiRouter.post('/sync/push', async (req, res) => {
    try {
        const payloadTables = req.body.tables;
        if (!payloadTables || typeof payloadTables !== 'object') {
            return res.status(400).json({
                success: false,
                error: 'Invalid payload: "tables" object is required { tables: { tableName: [rows...] } }'
            });
        }

        const summary = {};
        for (const tableName of Object.keys(payloadTables)) {
            if (!ALLOWED_API_TABLES.includes(tableName)) {
                summary[tableName] = { status: 'skipped', error: 'Table not allowed' };
                continue;
            }
            if (READ_ONLY_API_TABLES.includes(tableName)) {
                summary[tableName] = { status: 'skipped', error: 'Accounting table is read-only via sync; use its accounting endpoints' };
                continue;
            }

            const rows = payloadTables[tableName];
            if (!Array.isArray(rows) || rows.length === 0) {
                summary[tableName] = { status: 'empty', inserted: 0 };
                continue;
            }

            const validColumns = (await getTableColumns(tableName)).map(c => c.name);
            let insertedCount = 0;

            for (const row of rows) {
                const rowKeys = Object.keys(row).filter(k => validColumns.includes(k));
                if (rowKeys.length === 0) continue;

                const quotedKeys = rowKeys.map(k => `\`${k}\``).join(', ');
                const placeholders = rowKeys.map(() => '?').join(', ');
                const values = rowKeys.map(k => row[k]);

                await dbRun(
                    `REPLACE INTO \`${tableName}\` (${quotedKeys}) VALUES (${placeholders})`,
                    values
                );
                insertedCount++;
            }

            summary[tableName] = { status: 'success', synced_count: insertedCount };
        }

        res.json({
            success: true,
            message: 'Batch sync push completed successfully',
            summary
        });
    } catch (e) {
        res.status(500).json({ success: false, error: 'Sync Push Error: ' + e.message });
    }
});

// 6. [PULL] جلب سجلات أي جدول (GET /api/v1/db/:table)
apiRouter.get('/db/:table', async (req, res) => {
    const table = req.params.table;
    if (!ALLOWED_API_TABLES.includes(table)) {
        return res.status(400).json({
            success: false,
            error: `Table '${table}' is not supported or access is forbidden.`,
            allowed_tables: ALLOWED_API_TABLES
        });
    }

    try {
        const cols = await getTableColumns(table);
        const colNames = cols.map(c => c.name);
        const primaryKey = table === 'settings' ? 'key' : (cols.find(c => c.pk === 1)?.name || 'id');

        const limit = Math.min(Math.max(parseInt(req.query.limit || '200', 10), 1), 2000);
        const offset = Math.max(parseInt(req.query.offset || '0', 10), 0);
        const sort = colNames.includes(req.query.sort) ? req.query.sort : primaryKey;
        const order = (req.query.order || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

        const whereClauses = [];
        const params = [];

        // فلترة مباشرة عبر مطابقة أسماء الأعمدة في الـ query params
        for (const [key, val] of Object.entries(req.query)) {
            if (['limit', 'offset', 'sort', 'order', 'search', 'api_key'].includes(key)) continue;
            if (colNames.includes(key)) {
                whereClauses.push(`\`${key}\` = ?`);
                params.push(val);
            }
        }

        // بحث نصي عام إذا تم تمرير ?search=
        if (req.query.search && req.query.search.trim()) {
            const searchTerm = `%${req.query.search.trim()}%`;
            const textCols = cols.filter(c => (c.type || '').toUpperCase().includes('TEXT') || (c.type || '').toUpperCase().includes('CHAR')).map(c => c.name);
            if (textCols.length > 0) {
                const searchClauses = textCols.slice(0, 5).map(c => `\`${c}\` LIKE ?`);
                whereClauses.push(`(${searchClauses.join(' OR ')})`);
                for (let i = 0; i < Math.min(textCols.length, 5); i++) params.push(searchTerm);
            }
        }

        const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
        const totalRow = await dbGet(`SELECT COUNT(*) as total FROM \`${table}\` ${whereSQL}`, params);
        const total = totalRow ? totalRow.total : 0;

        const dataSQL = `SELECT * FROM \`${table}\` ${whereSQL} ORDER BY \`${sort}\` ${order} LIMIT ${limit} OFFSET ${offset}`;
        let rows = await dbAll(dataSQL, params);

        if (table === 'users') {
            rows = rows.map(u => {
                const clean = { ...u };
                delete clean.password;
                return clean;
            });
        }

        res.json({
            success: true,
            table,
            count: rows.length,
            total,
            limit,
            offset,
            primary_key: primaryKey,
            data: rows
        });
    } catch (e) {
        console.error(`PULL Error [${table}]:`, e);
        res.status(500).json({ success: false, error: e.message });
    }
});

// 7. [PULL] جلب سجل فردي محدد (GET /api/v1/db/:table/:id)
apiRouter.get('/db/:table/:id', async (req, res) => {
    const table = req.params.table;
    const id = req.params.id;

    if (!ALLOWED_API_TABLES.includes(table)) {
        return res.status(400).json({ success: false, error: `Table '${table}' not allowed.` });
    }

    try {
        const primaryKey = table === 'settings' ? 'key' : 'id';
        const row = await dbGet(`SELECT * FROM \`${table}\` WHERE \`${primaryKey}\` = ?`, [id]);

        if (!row) {
            return res.status(404).json({
                success: false,
                error: `Record with ${primaryKey}='${id}' was not found in '${table}'.`
            });
        }

        if (table === 'users') delete row.password;

        res.json({
            success: true,
            table,
            primary_key: primaryKey,
            id,
            data: row
        });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// 8. [PUSH] إضافة سجل جديد أو قائمة سجلات (POST /api/v1/db/:table)
apiRouter.post('/db/:table', async (req, res) => {
    const table = req.params.table;
    if (!ALLOWED_API_TABLES.includes(table)) {
        return res.status(400).json({ success: false, error: `Table '${table}' not allowed.` });
    }
    if (READ_ONLY_API_TABLES.includes(table)) {
        return res.status(403).json({ success: false, code: 'ACCOUNTING_TABLE_READ_ONLY',
            error: `Table '${table}' is accounting data: read-only here, write via its accounting endpoints.` });
    }

    try {
        const cols = await getTableColumns(table);
        const colNames = cols.map(c => c.name);
        const hasCreatedAt = colNames.includes('created_at');
        const hasUpdatedAt = colNames.includes('updated_at');

        const isArray = Array.isArray(req.body);
        const items = isArray ? req.body : [req.body];

        if (items.length === 0) {
            return res.status(400).json({ success: false, error: 'Empty payload provided.' });
        }

        const insertedIds = [];
        for (const item of items) {
            if (typeof item !== 'object' || item === null) continue;

            const record = { ...item };
            if (hasCreatedAt && !record.created_at) record.created_at = new Date().toISOString();
            if (hasUpdatedAt && !record.updated_at) record.updated_at = new Date().toISOString();

            // تعيين قيم افتراضية ذكية للحقول الإلزامية التي لم يتم تمريرها
            for (const col of cols) {
                if (col.notnull && !col.pk && col.dflt_value === null && record[col.name] === undefined) {
                    const colType = (col.type || '').toUpperCase();
                    if (colType.includes('INT') || colType.includes('REAL') || colType.includes('FLOAT') || colType.includes('DOUBLE') || colType.includes('NUM')) {
                        record[col.name] = 0;
                    } else {
                        record[col.name] = '';
                    }
                }
            }

            const validKeys = Object.keys(record).filter(k => colNames.includes(k));
            if (validKeys.length === 0) continue;

            const quotedCols = validKeys.map(k => `\`${k}\``).join(', ');
            const placeholders = validKeys.map(() => '?').join(', ');
            const values = validKeys.map(k => record[k]);

            const result = await dbRun(
                `INSERT INTO \`${table}\` (${quotedCols}) VALUES (${placeholders})`,
                values
            );
            insertedIds.push(result.lastID || result.insertId || record[table === 'settings' ? 'key' : 'id']);
        }

        if (isArray) {
            res.status(201).json({
                success: true,
                message: `Successfully inserted ${insertedIds.length} records into '${table}'.`,
                inserted_count: insertedIds.length,
                ids: insertedIds
            });
        } else {
            const newId = insertedIds[0];
            const primaryKey = table === 'settings' ? 'key' : 'id';
            const createdRecord = newId ? await dbGet(`SELECT * FROM \`${table}\` WHERE \`${primaryKey}\` = ?`, [newId]) : null;
            if (createdRecord && table === 'users') delete createdRecord.password;

            res.status(201).json({
                success: true,
                message: `Record created successfully in '${table}'.`,
                id: newId,
                data: createdRecord || items[0]
            });
        }
    } catch (e) {
        console.error(`PUSH Error [${table}]:`, e);
        res.status(500).json({ success: false, error: 'PUSH Error: ' + e.message });
    }
});

// 9. [EDIT] تعديل وتحديث سجل قائم (PUT/PATCH /api/v1/db/:table/:id)
const handleEditRecord = async (req, res) => {
    const table = req.params.table;
    const id = req.params.id;

    if (!ALLOWED_API_TABLES.includes(table)) {
        return res.status(400).json({ success: false, error: `Table '${table}' not allowed.` });
    }
    if (READ_ONLY_API_TABLES.includes(table)) {
        return res.status(403).json({ success: false, code: 'ACCOUNTING_TABLE_READ_ONLY',
            error: `Table '${table}' is accounting data: read-only here, write via its accounting endpoints.` });
    }

    try {
        const cols = await getTableColumns(table);
        const colNames = cols.map(c => c.name);
        const primaryKey = table === 'settings' ? 'key' : 'id';

        const existing = await dbGet(`SELECT * FROM \`${table}\` WHERE \`${primaryKey}\` = ?`, [id]);
        if (!existing) {
            return res.status(404).json({
                success: false,
                error: `Record with ${primaryKey}='${id}' was not found in '${table}'.`
            });
        }

        const updateData = { ...req.body };
        delete updateData[primaryKey]; // لا يتم تغيير المفتاح الأساسي

        if (colNames.includes('updated_at') && !updateData.updated_at) {
            updateData.updated_at = new Date().toISOString();
        }

        const validKeys = Object.keys(updateData).filter(k => colNames.includes(k));
        if (validKeys.length === 0) {
            return res.status(400).json({ success: false, error: 'No valid columns provided for update.' });
        }

        const setClause = validKeys.map(k => `\`${k}\` = ?`).join(', ');
        const values = validKeys.map(k => updateData[k]);
        values.push(id);

        const result = await dbRun(
            `UPDATE \`${table}\` SET ${setClause} WHERE \`${primaryKey}\` = ?`,
            values
        );

        const updatedRecord = await dbGet(`SELECT * FROM \`${table}\` WHERE \`${primaryKey}\` = ?`, [id]);
        if (updatedRecord && table === 'users') delete updatedRecord.password;

        res.json({
            success: true,
            message: `Record with ${primaryKey}='${id}' updated successfully in '${table}'.`,
            id,
            affected_rows: result.changes !== undefined ? result.changes : result.affectedRows,
            data: updatedRecord
        });
    } catch (e) {
        console.error(`EDIT Error [${table}]:`, e);
        res.status(500).json({ success: false, error: 'EDIT Error: ' + e.message });
    }
};

apiRouter.put('/db/:table/:id', handleEditRecord);
apiRouter.patch('/db/:table/:id', handleEditRecord);

// 10. [DELETE] حذف سجل من جدول (DELETE /api/v1/db/:table/:id)
apiRouter.delete('/db/:table/:id', async (req, res) => {
    const table = req.params.table;
    const id = req.params.id;

    if (!ALLOWED_API_TABLES.includes(table)) {
        return res.status(400).json({ success: false, error: `Table '${table}' not allowed.` });
    }
    if (READ_ONLY_API_TABLES.includes(table)) {
        return res.status(403).json({ success: false, code: 'ACCOUNTING_TABLE_READ_ONLY',
            error: `Table '${table}' is accounting data: read-only here, write via its accounting endpoints.` });
    }

    try {
        const primaryKey = table === 'settings' ? 'key' : 'id';
        const existing = await dbGet(`SELECT * FROM \`${table}\` WHERE \`${primaryKey}\` = ?`, [id]);
        if (!existing) {
            return res.status(404).json({
                success: false,
                error: `Record with ${primaryKey}='${id}' was not found in '${table}'.`
            });
        }

        const result = await dbRun(`DELETE FROM \`${table}\` WHERE \`${primaryKey}\` = ?`, [id]);

        res.json({
            success: true,
            message: `Record with ${primaryKey}='${id}' was deleted successfully from '${table}'.`,
            id,
            affected_rows: result.changes !== undefined ? result.changes : result.affectedRows
        });
    } catch (e) {
        console.error(`DELETE Error [${table}]:`, e);
        res.status(500).json({ success: false, error: 'DELETE Error: ' + e.message });
    }
});

// ربط موجه الـ API تحت المسارين v1 و android
app.use('/api/v1', apiRouter);
app.use('/api/android', apiRouter);

// مسار إضافي لتوليد مفتاح API جديد عشوائي مشفر
app.post('/api/settings/mobile-api/generate-key', async (req, res) => {
    try {
        const newKey = 'atenza_apk_' + crypto.randomBytes(16).toString('hex');
        await dbRun(`INSERT OR REPLACE INTO settings (\`key\`, \`value\`) VALUES ('mobile_api_key', ?)`, [newKey]);
        await dbRun(`INSERT OR REPLACE INTO settings (\`key\`, \`value\`) VALUES ('mobile_api_enabled', 'true')`);
        res.json({
            success: true,
            api_key: newKey,
            message: 'تم توليد وتفعيل مفتاح API جديد لتطبيق الأندرويد بنجاح'
        });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});


