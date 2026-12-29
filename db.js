const path = require('path');
const fs = require('fs');

// Environment variables provided by AiroApp or .env
const DB_HOST = process.env.DB_HOST;
const DB_PORT = parseInt(process.env.DB_PORT || '3306', 10);
const DB_NAME = process.env.DB_NAME;
const DB_USER = process.env.DB_USER;
const DB_PASSWORD = process.env.DB_PASSWORD || '';

const isMySQL = Boolean(DB_HOST && DB_NAME && DB_USER);

let pool = null;
let sqliteDb = null;

// ==========================
// 🔌 إعداد اتصال قاعدة البيانات
// ==========================
if (isMySQL) {
    console.log(`🌐 [Database] جاري تهيئة تجمع اتصالات MySQL المدارة (Host: ${DB_HOST}, Port: ${DB_PORT}, DB: ${DB_NAME}, User: ${DB_USER})...`);
    const mysql = require('mysql2/promise');
    pool = mysql.createPool({
        host: DB_HOST,
        port: DB_PORT,
        database: DB_NAME,
        user: DB_USER,
        password: DB_PASSWORD,
        waitForConnections: true,
        connectionLimit: 15,
        queueLimit: 0,
        enableKeepAlive: true,
        keepAliveInitialDelay: 10000,
        charset: 'utf8mb4',
        allowPublicKeyRetrieval: true
    });
} else {
    console.log('⚠️ [Database] لم يتم توفير متغيرات اتصال MySQL (DB_HOST, DB_NAME, DB_USER). يتم استخدام SQLite المحلي.');
    const sqlite3 = require('sqlite3').verbose();
    const dbPath = path.join(__dirname, 'db.sqlite');
    const defaultSeedPath = path.join(__dirname, 'default_seed.sqlite');

    if (!fs.existsSync(dbPath) && fs.existsSync(defaultSeedPath)) {
        try {
            fs.copyFileSync(defaultSeedPath, dbPath);
            console.log('🔄 تم استنساخ default_seed.sqlite إلى db.sqlite محلياً.');
        } catch (e) {
            console.warn('⚠️ تعذر نسخ default_seed.sqlite:', e.message);
        }
    }

    sqliteDb = new sqlite3.Database(dbPath, (err) => {
        if (err) {
            console.error('❌ خطأ في فتح SQLite:', err.message);
        } else {
            console.log('✅ تم فتح قاعدة بيانات SQLite المحلية بنجاح.');
        }
    });
}

// ==========================
// 🔄 مواءمة استعلامات SQL بين المحركات
// ==========================
function normalizeQuery(sql) {
    let normalized = sql;

    if (isMySQL) {
        // تحويل أوامر SQLite إلى صيغ MySQL المتوافقة
        normalized = normalized.replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, 'INSERT IGNORE INTO');
        normalized = normalized.replace(/INSERT\s+OR\s+REPLACE\s+INTO/gi, 'REPLACE INTO');

        // تأمين الكلمة المحجوزة key في جدول settings
        normalized = normalized.replace(/\bsettings\s*\(\s*key\s*,\s*value\s*\)/gi, 'settings (`key`, `value`)');
        normalized = normalized.replace(/\bWHERE\s+key\s*=/gi, 'WHERE `key` =');
        normalized = normalized.replace(/\bSET\s+key\s*=/gi, 'SET `key` =');
        normalized = normalized.replace(/\bSELECT\s+key\s*,\s*value\s+FROM\s+settings\b/gi, 'SELECT `key`, `value` FROM settings');
        normalized = normalized.replace(/\bWHERE\s+`?key`?\s+IN\b/gi, 'WHERE `key` IN');

        // استبدال دوال التواريخ الخاصة بـ SQLite
        normalized = normalized.replace(/strftime\s*\(\s*'%Y-%m'\s*,\s*([a-zA-Z0-9_.]+)\s*\)/gi, "DATE_FORMAT($1, '%Y-%m')");
        // date('now', '-30 days') صيغة SQLite لا يفهمها MySQL (تقرير الحضور الافتراضي)
        normalized = normalized.replace(/date\s*\(\s*'now'\s*,\s*'([+-])(\d+)\s+days?'\s*\)/gi,
            (m, sign, n) => sign === '-' ? `DATE_SUB(CURDATE(), INTERVAL ${n} DAY)` : `DATE_ADD(CURDATE(), INTERVAL ${n} DAY)`);
        normalized = normalized.replace(/date\s*\(\s*'now'\s*\)/gi, 'CURDATE()');
        // تعميم اقتباس key المحجوزة بعد AND/OR ومع LIKE/IS/المقارنات
        normalized = normalized.replace(/\b(WHERE|AND|OR)\s+key\s*(=|<>|!=|LIKE|IS)(?=[\s?'])/gi, '$1 `key` $2');

        // تحويل أوامر بدء المعاملات إلى صيغة MySQL
        normalized = normalized.replace(/\bBEGIN\s+TRANSACTION\b/gi, 'START TRANSACTION');
        normalized = normalized.replace(/INTEGER PRIMARY KEY AUTOINCREMENT/gi, 'INT AUTO_INCREMENT PRIMARY KEY');
        normalized = normalized.replace(/\bAUTOINCREMENT\b/gi, 'AUTO_INCREMENT');
        // GROUP_CONCAT(x, ', ') صيغة SQLite؛ MySQL يحتاج SEPARATOR وإلا لصق الفاصل بكل اسم
        normalized = normalized.replace(/GROUP_CONCAT\(\s*([a-zA-Z0-9_.]+)\s*,\s*('[^']*')\s*\)/gi, 'GROUP_CONCAT($1 SEPARATOR $2)');
        // CAST(x AS TEXT/INTEGER/REAL/BLOB) صيغ SQLite؛ MySQL يقبل CHAR/SIGNED/DOUBLE/BINARY فقط (بحث الاستقبال)
        normalized = normalized.replace(/\bCAST\s*\(\s*([^()]+?)\s+AS\s+TEXT\s*\)/gi, 'CAST($1 AS CHAR)');
        normalized = normalized.replace(/\bCAST\s*\(\s*([^()]+?)\s+AS\s+INTEGER\s*\)/gi, 'CAST($1 AS SIGNED)');
        normalized = normalized.replace(/\bCAST\s*\(\s*([^()]+?)\s+AS\s+REAL\s*\)/gi, 'CAST($1 AS DOUBLE)');
        normalized = normalized.replace(/\bCAST\s*\(\s*([^()]+?)\s+AS\s+BLOB\s*\)/gi, 'CAST($1 AS BINARY)');
    } else {
        // تحويل أوامر MySQL إلى صيغ SQLite المتوافقة في البيئة المحلية
        normalized = normalized.replace(/INSERT\s+IGNORE\s+INTO/gi, 'INSERT OR IGNORE INTO');
    }

    return normalized;
}

// ==========================
// ⚡ الدوال الأساسية لتنفيذ الاستعلامات
// ==========================

function normalizeParams(params) {
    if (!isMySQL || !Array.isArray(params)) return params;
    return params.map(v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v)) ? v.slice(0, 19).replace('T', ' ') : v);
}

// ==========================
// معاملات حقيقية على اتصال واحد
// MySQL: اتصال مخصص من التجمع طوال المعاملة، فلا تتوزع القيود على اتصالات
// ولا تُتجاهل BEGIN/COMMIT/ROLLBACK. SQLite: اتصال واحد أصلًا، فتُسلسل
// المعاملات واستعلامات غير أصحابها حتى لا تدخل كتابة غريبة داخل معاملة مفتوحة.
// السياق عبر AsyncLocalStorage: dbRun('BEGIN TRANSACTION') القديم يعمل كما هو،
// وwithTransaction(fn) للمسارات الجديدة. المعاملة المتداخلة تنضم للخارجية.
// ==========================
const { AsyncLocalStorage } = require('async_hooks');
const txContext = new AsyncLocalStorage();
let activeSqliteTx = null;
let sqliteTxWaiters = [];

function currentTx() {
    const store = txContext.getStore();
    return store && !store.finished && store.depth > 0 ? store : null;
}
function releaseSqliteTx(store) {
    if (activeSqliteTx !== store) return;
    activeSqliteTx = null;
    const waiters = sqliteTxWaiters;
    sqliteTxWaiters = [];
    waiters.forEach(resolve => resolve());
}
async function acquireSqliteTx(store) {
    while (activeSqliteTx && activeSqliteTx !== store) {
        await new Promise(resolve => sqliteTxWaiters.push(resolve));
    }
    activeSqliteTx = store;
}
function sqliteExec(sql) {
    return new Promise((resolve, reject) => {
        sqliteDb.run(sql, [], function (err) { err ? reject(err) : resolve(this); });
    });
}
async function finishTx(store, commit) {
    if (store.finished) return;
    store.finished = true;
    store.depth = 0;
    if (store.watchdog) { clearTimeout(store.watchdog); store.watchdog = null; }
    if (isMySQL) {
        const conn = store.conn;
        store.conn = null;
        if (!conn) return;
        try {
            if (commit && !store.rollbackOnly) await conn.commit();
            else await conn.rollback();
        } finally {
            conn.release();
        }
    } else {
        try {
            await sqliteExec(commit && !store.rollbackOnly ? 'COMMIT' : 'ROLLBACK');
        } finally {
            releaseSqliteTx(store);
        }
    }
}
async function beginTx(store) {
    if (store.depth > 0) { store.depth++; return; }
    if (isMySQL) {
        store.conn = await pool.getConnection();
        try {
            await store.conn.beginTransaction();
        } catch (e) {
            store.conn.release();
            store.conn = null;
            throw e;
        }
    } else {
        await acquireSqliteTx(store);
        try {
            await sqliteExec('BEGIN IMMEDIATE');
        } catch (e) {
            releaseSqliteTx(store);
            throw e;
        }
    }
    store.depth = 1;
    store.finished = false;
    store.rollbackOnly = false;
    // حارس تسرب: معاملة لم تُقفل خلال 5 دقائق تُلغى وتُحرر الاتصال بدل حجز النظام
    store.watchdog = setTimeout(() => {
        console.error('Transaction watchdog: rolling back a transaction left open over 5 minutes');
        finishTx(store, false).catch(() => {});
    }, 5 * 60 * 1000);
    if (store.watchdog.unref) store.watchdog.unref();
}
async function withTransaction(fn) {
    const existing = currentTx();
    if (existing) {
        try {
            return await fn();
        } catch (e) {
            existing.rollbackOnly = true;
            throw e;
        }
    }
    const store = { conn: null, depth: 0, finished: false, rollbackOnly: false, watchdog: null };
    return txContext.run(store, async () => {
        await beginTx(store);
        try {
            const result = await fn();
            await finishTx(store, true);
            return result;
        } catch (e) {
            try { await finishTx(store, false); } catch (ignored) {}
            throw e;
        }
    });
}
async function txControl(command) {
    const empty = { lastID: 0, insertId: 0, changes: 0, affectedRows: 0 };
    if (command === 'BEGIN') {
        let store = txContext.getStore();
        if (!store || store.finished) {
            store = { conn: null, depth: 0, finished: false, rollbackOnly: false, watchdog: null };
            txContext.enterWith(store);
        }
        await beginTx(store);
        return empty;
    }
    const store = currentTx();
    if (!store) return empty;
    if (command === 'COMMIT') {
        store.depth--;
        if (store.depth <= 0) await finishTx(store, true);
        return empty;
    }
    // ROLLBACK يلغي المعاملة كلها مهما كان عمق التداخل
    await finishTx(store, false);
    return empty;
}
async function waitForSqliteTx(store) {
    while (!isMySQL && activeSqliteTx && activeSqliteTx !== store) {
        await new Promise(resolve => sqliteTxWaiters.push(resolve));
    }
}

async function dbRun(sql, params = []) {
    params = normalizeParams(params);
    const trimmed = (sql || '').trim();
    const txMatch = trimmed.match(/^(BEGIN(\s+TRANSACTION)?|START\s+TRANSACTION|COMMIT|ROLLBACK)\s*;?$/i);
    if (txMatch) {
        const word = txMatch[1].toUpperCase();
        return txControl(word.startsWith('BEGIN') || word.startsWith('START') ? 'BEGIN' : word);
    }

    const query = normalizeQuery(sql);
    const store = currentTx();

    if (isMySQL) {
        const [result] = await (store ? store.conn : pool).execute(query, params);
        return {
            lastID: result.insertId,
            insertId: result.insertId,
            changes: result.affectedRows,
            affectedRows: result.affectedRows
        };
    } else {
        await waitForSqliteTx(store);
        return new Promise((resolve, reject) => {
            sqliteDb.run(query, params, function (err) {
                if (err) reject(err);
                else resolve(this);
            });
        });
    }
}

async function dbGet(sql, params = []) {
    params = normalizeParams(params);
    const query = normalizeQuery(sql);
    const store = currentTx();

    if (isMySQL) {
        const [rows] = await (store ? store.conn : pool).execute(query, params);
        return rows.length > 0 ? rows[0] : null;
    } else {
        await waitForSqliteTx(store);
        return new Promise((resolve, reject) => {
            sqliteDb.get(query, params, (err, row) => {
                if (err) reject(err);
                else resolve(row || null);
            });
        });
    }
}

async function dbAll(sql, params = []) {
    params = normalizeParams(params);
    const query = normalizeQuery(sql);
    const store = currentTx();

    if (isMySQL) {
        const [rows] = await (store ? store.conn : pool).execute(query, params);
        return rows;
    } else {
        await waitForSqliteTx(store);
        return new Promise((resolve, reject) => {
            sqliteDb.all(query, params, (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }
}

// ==========================
// 🛠️ دالة مساعدة لإضافة الأعمدة بأمان
// ==========================
async function safeAddColumn(tableName, columnName, columnDefinition) {
    try {
        if (isMySQL) {
            await pool.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDefinition}`);
        } else {
            await new Promise((resolve) => {
                sqliteDb.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`, () => resolve());
            });
        }
    } catch (err) {
        // تجاهل الخطأ في حال كان العمود موجوداً مسبقاً
        if (err.code === 'ER_DUP_FIELDNAME' || err.message?.includes('duplicate column')) {
            // Already exists
        } else {
            // صامت أو تنبيه خفيف
        }
    }
}

// ==========================
// ⚡ دالة مساعدة لإنشاء الفهارس بأمان لتسريع الاستعلامات والبحث
// ==========================
async function safeCreateIndex(tableName, indexName, columns) {
    try {
        if (isMySQL) {
            await pool.query(`CREATE INDEX \`${indexName}\` ON \`${tableName}\` (${columns})`);
        } else {
            await new Promise((resolve) => {
                sqliteDb.run(`CREATE INDEX IF NOT EXISTS ${indexName} ON ${tableName} (${columns})`, () => resolve());
            });
        }
    } catch (err) {
        // تجاهل الخطأ إذا كان الفهرس موجوداً مسبقاً
        if (err.code === 'ER_DUP_KEYNAME' || err.message?.includes('duplicate key') || err.message?.includes('already exists')) {
            // Already exists
        }
    }
}

async function safeCreateUniqueIndex(tableName, indexName, columns) {
    try {
        if (isMySQL) {
            await pool.query(`CREATE UNIQUE INDEX \`${indexName}\` ON \`${tableName}\` (${columns})`);
        } else {
            await new Promise((resolve) => {
                sqliteDb.run(`CREATE UNIQUE INDEX IF NOT EXISTS ${indexName} ON ${tableName} (${columns})`, () => resolve());
            });
        }
    } catch (err) {
        // موجود أصلًا، أو بيانات قديمة مكررة تمنع إنشاءه: لا نوقف الإقلاع
    }
}

// ==========================
// 🏗️ تهيئة بنية الجداول (Schema Initialization)
// ==========================
async function initDatabase() {
    console.log(`🔧 جاري تهيئة وتدقيق جداول قاعدة البيانات (${isMySQL ? 'Hosted MySQL' : 'Local SQLite'})...`);

    if (isMySQL) {
        await pool.query('SET FOREIGN_KEY_CHECKS = 0');
        try {
            await pool.query("SET SESSION sql_mode = 'NO_ENGINE_SUBSTITUTION'");
        } catch (e) {}
    }

    const mysqlTables = [
        `CREATE TABLE IF NOT EXISTS sections (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(191) UNIQUE NOT NULL,
            shift_start VARCHAR(20) DEFAULT '08:00',
            shift_end VARCHAR(20) DEFAULT '18:00',
            can_view_income TINYINT DEFAULT 1,
            can_withdraw TINYINT DEFAULT 1,
            can_inspect TINYINT DEFAULT 0,
            can_job_orders TINYINT DEFAULT 0,
            can_manage_parts TINYINT DEFAULT 0,
            permissions TEXT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS banks (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) UNIQUE NOT NULL,
            is_default TINYINT DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS employees (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(191) NOT NULL,
            section_id INT,
            target INT NOT NULL DEFAULT 0,
            base_salary INT DEFAULT 0,
            target_amount DOUBLE DEFAULT 0,
            deposit_amount DOUBLE DEFAULT 0,
            total_withdrawals DOUBLE DEFAULT 0,
            remaining_salary DOUBLE DEFAULT 0,
            net_remaining DOUBLE DEFAULT 0,
            bank_name VARCHAR(100) DEFAULT 'كاش',
            last_sync_at TIMESTAMP NULL,
            is_active TINYINT DEFAULT 1,
            hide_income TINYINT DEFAULT 0,
            FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NULL,
            username VARCHAR(191) UNIQUE NOT NULL,
            password VARCHAR(255) NOT NULL,
            role VARCHAR(50) NOT NULL,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS settings (
            \`key\` VARCHAR(191) PRIMARY KEY,
            \`value\` TEXT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS entries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            section_id INT NOT NULL,
            income INT NOT NULL,
            details TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
            FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS withdrawals (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            amount INT NOT NULL,
            reason TEXT,
            status VARCHAR(50) DEFAULT 'pending',
            admin_note TEXT,
            date DATE NULL,
            payment_method VARCHAR(50) DEFAULT 'cash',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS absences (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            date DATE NOT NULL,
            reason TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS leave_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            leave_type VARCHAR(50) DEFAULT 'annual',
            start_date VARCHAR(50) NOT NULL,
            end_date VARCHAR(50) NOT NULL,
            days_count INT NOT NULL,
            reason TEXT,
            status VARCHAR(50) DEFAULT 'pending',
            admin_notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS branch_shifts (
            day_of_week INT PRIMARY KEY,
            shift_start VARCHAR(20) DEFAULT '08:00',
            shift_end VARCHAR(20) DEFAULT '18:00',
            is_closed TINYINT DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS attendance (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            date DATE NULL,
            check_in TIMESTAMP NULL,
            check_out TIMESTAMP NULL,
            status VARCHAR(50) DEFAULT 'present',
            delay_minutes INT DEFAULT 0,
            late_minutes INT DEFAULT 0,
            early_departure_minutes INT DEFAULT 0,
            early_leaving_minutes INT DEFAULT 0,
            overtime_minutes INT DEFAULT 0,
            total_hours DOUBLE DEFAULT 0,
            shift_start VARCHAR(20) NULL,
            shift_end VARCHAR(20) NULL,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS messages (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            sender VARCHAR(50) NOT NULL,
            message TEXT NOT NULL,
            is_read TINYINT DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS inspections (
            id INT AUTO_INCREMENT PRIMARY KEY,
            inspector_id INT NOT NULL,
            customer_name VARCHAR(191) NULL,
            customer_phone VARCHAR(50) NULL,
            car_type VARCHAR(100) NULL,
            car_color VARCHAR(100) NULL,
            car_model VARCHAR(100) NULL,
            plate_number VARCHAR(50) NULL,
            odometer VARCHAR(50) NULL,
            vin VARCHAR(100) NULL,
            total_amount DOUBLE DEFAULT 0,
            vat_amount DOUBLE DEFAULT 0,
            final_amount DOUBLE DEFAULT 0,
            paid_amount DOUBLE DEFAULT 0,
            remaining_amount DOUBLE DEFAULT 0,
            status VARCHAR(50) DEFAULT 'new',
            car_status VARCHAR(50) DEFAULT 'in_progress',
            assigned_technician_id INT NULL,
            job_order_notes TEXT,
            car_defects_diagram LONGTEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (inspector_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS sys_notifications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            recipient_type VARCHAR(50) NOT NULL,
            recipient_id INT NULL,
            title VARCHAR(191) NULL,
            message TEXT NULL,
            type VARCHAR(50) DEFAULT 'info',
            is_read TINYINT DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS inspection_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            inspection_id INT NOT NULL,
            category VARCHAR(191) NULL,
            service_description TEXT NULL,
            quantity INT DEFAULT 1,
            price DOUBLE DEFAULT 0,
            total DOUBLE DEFAULT 0,
            is_completed TINYINT DEFAULT 0,
            completed_at DATETIME NULL,
            completed_by VARCHAR(191) NULL,
            FOREIGN KEY (inspection_id) REFERENCES inspections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS inspection_terms (
            id INT AUTO_INCREMENT PRIMARY KEY,
            term VARCHAR(191) UNIQUE NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS services (
            id INT AUTO_INCREMENT PRIMARY KEY,
            category VARCHAR(191) NOT NULL,
            service_name VARCHAR(191) NOT NULL,
            price DOUBLE DEFAULT 0,
            UNIQUE KEY uk_cat_service (category, service_name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS inspection_bundles (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(191) UNIQUE NOT NULL,
            icon VARCHAR(50) NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS inspection_bundle_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            bundle_id INT NOT NULL,
            service_description VARCHAR(255) NOT NULL,
            category VARCHAR(191) NULL,
            FOREIGN KEY (bundle_id) REFERENCES inspection_bundles(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS inspection_technicians (
            id INT AUTO_INCREMENT PRIMARY KEY,
            inspection_id INT NOT NULL,
            technician_id INT NOT NULL,
            FOREIGN KEY (inspection_id) REFERENCES inspections(id) ON DELETE CASCADE,
            FOREIGN KEY (technician_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS inspection_photos (
            id INT AUTO_INCREMENT PRIMARY KEY,
            inspection_id INT NOT NULL,
            photo_type VARCHAR(50) DEFAULT 'before',
            file_path TEXT NOT NULL,
            caption TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (inspection_id) REFERENCES inspections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS clients (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(191) NOT NULL,
            phone VARCHAR(50) NOT NULL,
            intl_phone VARCHAR(50) NULL,
            notes TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_clients_phone (phone),
            INDEX idx_clients_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS workshop_lifts (
            id VARCHAR(50) PRIMARY KEY,
            name VARCHAR(191) NOT NULL,
            status VARCHAR(50) DEFAULT 'idle',
            technician_id INT NULL,
            issue_description TEXT NULL,
            last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (technician_id) REFERENCES employees(id) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS work_schedule (
            id INT PRIMARY KEY,
            day_of_week VARCHAR(50) UNIQUE,
            start_time VARCHAR(20),
            end_time VARCHAR(20),
            is_closed TINYINT DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS promo_codes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            code VARCHAR(50) UNIQUE NOT NULL,
            discount_type VARCHAR(20) NOT NULL DEFAULT 'percentage',
            discount_value DOUBLE NOT NULL DEFAULT 0,
            min_order_amount DOUBLE DEFAULT 0,
            max_discount_amount DOUBLE DEFAULT NULL,
            usage_limit INT DEFAULT NULL,
            times_used INT DEFAULT 0,
            is_active TINYINT DEFAULT 1,
            start_date DATE NULL,
            end_date DATE NULL,
            description VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS employee_documents (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            document_type VARCHAR(50) NOT NULL DEFAULT 'other',
            title VARCHAR(255) NOT NULL,
            notes TEXT NULL,
            file_path VARCHAR(255) NOT NULL,
            file_name VARCHAR(255) NOT NULL,
            file_size INT DEFAULT 0,
            mime_type VARCHAR(100) NULL,
            status VARCHAR(20) DEFAULT 'pending',
            admin_notes TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

        `CREATE TABLE IF NOT EXISTS cash_box_entries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            entry_type VARCHAR(20) NOT NULL,
            payment_method VARCHAR(20) DEFAULT 'cash',
            amount DOUBLE NOT NULL,
            category VARCHAR(100) NULL,
            description TEXT NOT NULL,
            job_order_id INT NULL,
            created_by VARCHAR(100) DEFAULT 'admin',
            balance_before DOUBLE DEFAULT 0,
            entry_date DATE NULL,
            entry_time VARCHAR(20) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS audit_log (
            id INT AUTO_INCREMENT PRIMARY KEY,
            action VARCHAR(50) NOT NULL,
            entry_id INT NULL,
            account VARCHAR(30) NULL,
            amount DOUBLE NULL,
            reason TEXT NULL,
            details TEXT NULL,
            created_by VARCHAR(100) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS cash_day_closes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            close_date DATE NOT NULL UNIQUE,
            book_cash DOUBLE NOT NULL,
            counted_cash DOUBLE NOT NULL,
            difference DOUBLE NOT NULL,
            note TEXT NULL,
            created_by VARCHAR(100) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS invoice_payments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            inspection_id INT NOT NULL,
            method VARCHAR(30) NOT NULL,
            amount DOUBLE NOT NULL,
            cash_entry_id INT NULL,
            created_by VARCHAR(100) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS credit_notes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            note_number VARCHAR(50) UNIQUE NOT NULL,
            note_type VARCHAR(10) NOT NULL DEFAULT 'credit',
            inspection_id INT NOT NULL,
            original_invoice_number VARCHAR(100) NULL,
            reason TEXT NOT NULL,
            subtotal DOUBLE NOT NULL DEFAULT 0,
            vat_amount DOUBLE NOT NULL DEFAULT 0,
            total_amount DOUBLE NOT NULL DEFAULT 0,
            zatca_uuid VARCHAR(100) NULL,
            zatca_status VARCHAR(50) DEFAULT 'not_sent',
            created_by VARCHAR(100) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS credit_note_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            credit_note_id INT NOT NULL,
            inspection_item_id INT NOT NULL,
            item_type VARCHAR(20) NULL,
            work_type VARCHAR(30) NULL,
            technician_id INT NULL,
            amount_ex_vat DOUBLE NOT NULL DEFAULT 0,
            vat_amount DOUBLE NOT NULL DEFAULT 0,
            total_amount DOUBLE NOT NULL DEFAULT 0,
            technician_income_reversal DOUBLE NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS zatca_documents (
            id INT AUTO_INCREMENT PRIMARY KEY,
            sequence_number INT UNIQUE NOT NULL,
            document_type VARCHAR(30) NOT NULL,
            document_number VARCHAR(50) UNIQUE NOT NULL,
            inspection_id INT NULL,
            credit_note_id INT NULL,
            uuid VARCHAR(100) UNIQUE NOT NULL,
            previous_hash TEXT NOT NULL,
            document_hash TEXT NOT NULL,
            zatca_status VARCHAR(50) NOT NULL DEFAULT 'not_sent',
            subtotal DOUBLE NOT NULL DEFAULT 0,
            standard_amount DOUBLE NOT NULL DEFAULT 0,
            zero_amount DOUBLE NOT NULL DEFAULT 0,
            exempt_amount DOUBLE NOT NULL DEFAULT 0,
            vat_amount DOUBLE NOT NULL DEFAULT 0,
            total_amount DOUBLE NOT NULL DEFAULT 0,
            xml_content LONGTEXT NOT NULL,
            qr_payload TEXT NOT NULL,
            issued_at DATETIME NULL,
            created_by VARCHAR(100) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS employee_actions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            employee_id INT NOT NULL,
            action_type VARCHAR(20) NOT NULL,
            amount DOUBLE NOT NULL DEFAULT 0,
            quantity DOUBLE NULL,
            period VARCHAR(7) NOT NULL,
            installments INT NOT NULL DEFAULT 1,
            first_period VARCHAR(7) NULL,
            note TEXT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'draft',
            created_by VARCHAR(100) NULL,
            approved_by VARCHAR(100) NULL,
            approved_at DATETIME NULL,
            cash_entry_id INT NULL,
            paid_account VARCHAR(30) NULL,
            posted_run_id INT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS payroll_runs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            period VARCHAR(7) NOT NULL UNIQUE,
            status VARCHAR(20) NOT NULL DEFAULT 'draft',
            created_by VARCHAR(100) NULL,
            locked_by VARCHAR(100) NULL,
            locked_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS payroll_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            run_id INT NOT NULL,
            employee_id INT NOT NULL,
            base_salary DOUBLE NOT NULL DEFAULT 0,
            overtime DOUBLE NOT NULL DEFAULT 0,
            incentive DOUBLE NOT NULL DEFAULT 0,
            technician_net_income DOUBLE NOT NULL DEFAULT 0,
            commission_rate DOUBLE NOT NULL DEFAULT 0,
            commission DOUBLE NOT NULL DEFAULT 0,
            absence_deduction DOUBLE NOT NULL DEFAULT 0,
            deductions DOUBLE NOT NULL DEFAULT 0,
            advance_installments DOUBLE NOT NULL DEFAULT 0,
            net_salary DOUBLE NOT NULL DEFAULT 0,
            paid_at DATETIME NULL,
            paid_account VARCHAR(30) NULL,
            cash_entry_id INT NULL,
            UNIQUE KEY uniq_run_employee (run_id, employee_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
,
        `CREATE TABLE IF NOT EXISTS parts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            sku VARCHAR(100) UNIQUE NOT NULL,
            name VARCHAR(191) NOT NULL,
            oem_number VARCHAR(100) NULL,
            category VARCHAR(100) NULL,
            unit VARCHAR(50) DEFAULT 'حبة',
            purchase_price DOUBLE NOT NULL DEFAULT 0,
            sale_price DOUBLE NOT NULL DEFAULT 0,
            min_stock DOUBLE NOT NULL DEFAULT 0,
            supplier_name VARCHAR(191) NULL,
            is_active TINYINT DEFAULT 1,
            created_by VARCHAR(100) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
        `CREATE TABLE IF NOT EXISTS stock_movements (
            id INT AUTO_INCREMENT PRIMARY KEY,
            part_id INT NOT NULL,
            movement_type VARCHAR(30) NOT NULL,
            quantity DOUBLE NOT NULL,
            signed_quantity DOUBLE NOT NULL DEFAULT 0,
            unit_cost DOUBLE NOT NULL DEFAULT 0,
            unit_price DOUBLE NOT NULL DEFAULT 0,
            status VARCHAR(20) NOT NULL DEFAULT 'approved',
            inspection_id INT NULL,
            inspection_item_id INT NULL,
            credit_note_id INT NULL,
            counted_quantity DOUBLE NULL,
            book_quantity DOUBLE NULL,
            reference VARCHAR(191) NULL,
            reason TEXT NULL,
            created_by VARCHAR(100) NULL,
            approved_by VARCHAR(100) NULL,
            approved_at DATETIME NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
    ];

    const sqliteTables = [
        `CREATE TABLE IF NOT EXISTS sections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            shift_start TEXT DEFAULT '08:00',
            shift_end TEXT DEFAULT '18:00',
            can_view_income INTEGER DEFAULT 1,
            can_withdraw INTEGER DEFAULT 1,
            can_inspect INTEGER DEFAULT 0,
            can_job_orders INTEGER DEFAULT 0,
            can_manage_parts INTEGER DEFAULT 0,
            permissions TEXT
        )`,
        `CREATE TABLE IF NOT EXISTS banks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            is_default INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS employees (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            section_id INTEGER,
            target REAL DEFAULT 0,
            base_salary REAL DEFAULT 0,
            target_amount REAL DEFAULT 0,
            deposit_amount REAL DEFAULT 0,
            total_withdrawals REAL DEFAULT 0,
            remaining_salary REAL DEFAULT 0,
            net_remaining REAL DEFAULT 0,
            hide_income INTEGER DEFAULT 0,
            bank_name TEXT DEFAULT 'كاش',
            is_active INTEGER DEFAULT 1,
            last_sync_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE SET NULL
        )`,
        `CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'employee',
            employee_id INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT
        )`,
        `CREATE TABLE IF NOT EXISTS entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            section_id INTEGER NOT NULL,
            date DATE NOT NULL DEFAULT CURRENT_DATE,
            income REAL NOT NULL DEFAULT 0,
            details TEXT,
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
            FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS withdrawals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            amount REAL NOT NULL,
            reason TEXT NOT NULL,
            date DATE NOT NULL,
            notes TEXT,
            status TEXT DEFAULT 'pending',
            admin_note TEXT,
            payment_method VARCHAR(50) DEFAULT 'cash',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS absences (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            date DATE NOT NULL,
            reason TEXT,
            is_excused INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS leave_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            leave_type TEXT NOT NULL,
            start_date DATE NOT NULL,
            end_date DATE NOT NULL,
            days_count INTEGER NOT NULL,
            reason TEXT,
            status TEXT DEFAULT 'pending',
            admin_notes TEXT,
            reviewed_by INTEGER,
            reviewed_at DATETIME,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS branch_shifts (
            day_of_week INTEGER PRIMARY KEY,
            shift_start TEXT DEFAULT '08:00',
            shift_end TEXT DEFAULT '18:00',
            is_closed INTEGER DEFAULT 0
        )`,
        `CREATE TABLE IF NOT EXISTS attendance (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            date DATE NOT NULL,
            check_in_time TEXT,
            check_out_time TEXT,
            status TEXT DEFAULT 'present',
            delay_minutes INTEGER DEFAULT 0,
            early_departure_minutes INTEGER DEFAULT 0,
            overtime_minutes INTEGER DEFAULT 0,
            shift_start TEXT,
            shift_end TEXT,
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            sender TEXT NOT NULL,
            message TEXT NOT NULL,
            is_read INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS inspections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            inspector_id INTEGER NOT NULL,
            customer_name TEXT,
            customer_phone TEXT,
            car_type TEXT,
            car_color TEXT,
            car_model TEXT,
            plate_number TEXT,
            odometer TEXT,
            vin TEXT,
            total_amount REAL DEFAULT 0,
            vat_amount REAL DEFAULT 0,
            final_amount REAL DEFAULT 0,
            paid_amount REAL DEFAULT 0,
            remaining_amount REAL DEFAULT 0,
            discount_code TEXT,
            discount_amount REAL DEFAULT 0,
            discount_type TEXT,
            discount_value REAL DEFAULT 0,
            status TEXT DEFAULT 'new',
            car_status TEXT DEFAULT 'in_progress',
            assigned_technician_id INTEGER,
            job_order_notes TEXT,
            car_defects_diagram TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (inspector_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS sys_notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recipient_type TEXT NOT NULL,
            recipient_id INTEGER,
            title TEXT,
            message TEXT,
            type TEXT DEFAULT 'info',
            is_read INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS inspection_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            inspection_id INTEGER NOT NULL,
            category TEXT,
            service_description TEXT,
            quantity INTEGER DEFAULT 1,
            price REAL DEFAULT 0,
            total REAL DEFAULT 0,
            is_completed INTEGER DEFAULT 0,
            completed_at DATETIME,
            completed_by TEXT,
            FOREIGN KEY (inspection_id) REFERENCES inspections(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS inspection_terms (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            term TEXT NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS services (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL,
            service_name TEXT NOT NULL,
            price REAL NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS inspection_bundles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            icon TEXT,
            category TEXT,
            description TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS inspection_bundle_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bundle_id INTEGER NOT NULL,
            service_description TEXT NOT NULL,
            category TEXT,
            FOREIGN KEY (bundle_id) REFERENCES inspection_bundles(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS inspection_technicians (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            inspection_id INTEGER NOT NULL,
            technician_id INTEGER NOT NULL,
            FOREIGN KEY (inspection_id) REFERENCES inspections(id) ON DELETE CASCADE,
            FOREIGN KEY (technician_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS inspection_photos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            inspection_id INTEGER NOT NULL,
            photo_type TEXT DEFAULT 'before',
            file_path TEXT NOT NULL,
            caption TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (inspection_id) REFERENCES inspections(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS clients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL,
            intl_phone TEXT,
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS workshop_lifts (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            status TEXT DEFAULT 'idle',
            technician_id INTEGER,
            issue_description TEXT,
            last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS work_schedule (
            id INTEGER PRIMARY KEY,
            day_of_week TEXT NOT NULL,
            start_time TEXT,
            end_time TEXT,
            is_closed INTEGER DEFAULT 0
        )`,
        `CREATE TABLE IF NOT EXISTS promo_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT UNIQUE NOT NULL,
            discount_type TEXT NOT NULL DEFAULT 'percentage',
            discount_value REAL NOT NULL DEFAULT 0,
            min_order_amount REAL DEFAULT 0,
            max_discount_amount REAL DEFAULT NULL,
            usage_limit INTEGER DEFAULT NULL,
            times_used INTEGER DEFAULT 0,
            is_active INTEGER DEFAULT 1,
            start_date TEXT,
            end_date TEXT,
            description TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS employee_documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            document_type TEXT NOT NULL DEFAULT 'other',
            title TEXT NOT NULL,
            notes TEXT,
            file_path TEXT NOT NULL,
            file_name TEXT NOT NULL,
            file_size INTEGER DEFAULT 0,
            mime_type TEXT,
            status TEXT DEFAULT 'pending',
            admin_notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS cash_box_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_type TEXT NOT NULL,
            payment_method TEXT DEFAULT 'cash',
            amount REAL NOT NULL,
            category TEXT,
            description TEXT NOT NULL,
            job_order_id INTEGER,
            created_by TEXT DEFAULT 'admin',
            balance_before REAL DEFAULT 0,
            entry_date DATE,
            entry_time TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE INDEX IF NOT EXISTS idx_clients_phone ON clients(phone)`,
        `CREATE INDEX IF NOT EXISTS idx_clients_name ON clients(name)`,
        `CREATE INDEX IF NOT EXISTS idx_promo_code ON promo_codes(code)`,
        `CREATE INDEX IF NOT EXISTS idx_doc_emp ON employee_documents(employee_id)`,
        `CREATE INDEX IF NOT EXISTS idx_cash_box_date ON cash_box_entries(entry_date)`,
        `CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            action TEXT NOT NULL,
            entry_id INTEGER,
            account TEXT,
            amount REAL,
            reason TEXT,
            details TEXT,
            created_by TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS cash_day_closes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            close_date DATE NOT NULL UNIQUE,
            book_cash REAL NOT NULL,
            counted_cash REAL NOT NULL,
            difference REAL NOT NULL,
            note TEXT,
            created_by TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS invoice_payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            inspection_id INTEGER NOT NULL,
            method TEXT NOT NULL,
            amount REAL NOT NULL,
            cash_entry_id INTEGER,
            created_by TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS credit_notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            note_number TEXT UNIQUE NOT NULL,
            note_type TEXT NOT NULL DEFAULT 'credit',
            inspection_id INTEGER NOT NULL,
            original_invoice_number TEXT,
            reason TEXT NOT NULL,
            subtotal REAL NOT NULL DEFAULT 0,
            vat_amount REAL NOT NULL DEFAULT 0,
            total_amount REAL NOT NULL DEFAULT 0,
            zatca_uuid TEXT,
            zatca_status TEXT DEFAULT 'not_sent',
            created_by TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS credit_note_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            credit_note_id INTEGER NOT NULL,
            inspection_item_id INTEGER NOT NULL,
            item_type TEXT,
            work_type TEXT,
            technician_id INTEGER,
            amount_ex_vat REAL NOT NULL DEFAULT 0,
            vat_amount REAL NOT NULL DEFAULT 0,
            total_amount REAL NOT NULL DEFAULT 0,
            technician_income_reversal REAL NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS zatca_documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sequence_number INTEGER UNIQUE NOT NULL,
            document_type TEXT NOT NULL,
            document_number TEXT UNIQUE NOT NULL,
            inspection_id INTEGER,
            credit_note_id INTEGER,
            uuid TEXT UNIQUE NOT NULL,
            previous_hash TEXT NOT NULL,
            document_hash TEXT NOT NULL,
            zatca_status TEXT NOT NULL DEFAULT 'not_sent',
            subtotal REAL NOT NULL DEFAULT 0,
            standard_amount REAL NOT NULL DEFAULT 0,
            zero_amount REAL NOT NULL DEFAULT 0,
            exempt_amount REAL NOT NULL DEFAULT 0,
            vat_amount REAL NOT NULL DEFAULT 0,
            total_amount REAL NOT NULL DEFAULT 0,
            xml_content TEXT NOT NULL,
            qr_payload TEXT NOT NULL,
            issued_at DATETIME,
            created_by TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS employee_actions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            action_type TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            quantity REAL,
            period TEXT NOT NULL,
            installments INTEGER NOT NULL DEFAULT 1,
            first_period TEXT,
            note TEXT,
            status TEXT NOT NULL DEFAULT 'draft',
            created_by TEXT,
            approved_by TEXT,
            approved_at DATETIME,
            cash_entry_id INTEGER,
            paid_account TEXT,
            posted_run_id INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS payroll_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            period TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL DEFAULT 'draft',
            created_by TEXT,
            locked_by TEXT,
            locked_at DATETIME,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS payroll_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            run_id INTEGER NOT NULL,
            employee_id INTEGER NOT NULL,
            base_salary REAL NOT NULL DEFAULT 0,
            overtime REAL NOT NULL DEFAULT 0,
            incentive REAL NOT NULL DEFAULT 0,
            technician_net_income REAL NOT NULL DEFAULT 0,
            commission_rate REAL NOT NULL DEFAULT 0,
            commission REAL NOT NULL DEFAULT 0,
            absence_deduction REAL NOT NULL DEFAULT 0,
            deductions REAL NOT NULL DEFAULT 0,
            advance_installments REAL NOT NULL DEFAULT 0,
            net_salary REAL NOT NULL DEFAULT 0,
            paid_at DATETIME,
            paid_account TEXT,
            cash_entry_id INTEGER,
            UNIQUE(run_id, employee_id)
        )`,
        `CREATE TABLE IF NOT EXISTS parts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sku TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            oem_number TEXT,
            category TEXT,
            unit TEXT DEFAULT 'حبة',
            purchase_price REAL NOT NULL DEFAULT 0,
            sale_price REAL NOT NULL DEFAULT 0,
            min_stock REAL NOT NULL DEFAULT 0,
            supplier_name TEXT,
            is_active INTEGER DEFAULT 1,
            created_by TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS stock_movements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            part_id INTEGER NOT NULL,
            movement_type TEXT NOT NULL,
            quantity REAL NOT NULL,
            signed_quantity REAL NOT NULL DEFAULT 0,
            unit_cost REAL NOT NULL DEFAULT 0,
            unit_price REAL NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'approved',
            inspection_id INTEGER,
            inspection_item_id INTEGER,
            credit_note_id INTEGER,
            counted_quantity REAL,
            book_quantity REAL,
            reference TEXT,
            reason TEXT,
            created_by TEXT,
            approved_by TEXT,
            approved_at DATETIME,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`

    ];

    const tablesToRun = isMySQL ? mysqlTables : sqliteTables;

    for (const sql of tablesToRun) {
        try {
            if (isMySQL) {
                await pool.query(sql);
            } else {
                await new Promise((res, rej) => {
                    sqliteDb.run(sql, (err) => err ? rej(err) : res());
                });
            }
        } catch (tableErr) {
            console.error('❌ خطأ في إنشاء الجدول:', tableErr.message);
        }
    }

    if (isMySQL) {
        await pool.query('SET FOREIGN_KEY_CHECKS = 1');
    }

    // إصلاح جدول branch_shifts في قواعد SQLite القديمة: تعريفه السابق
    // (name/start_time/end_time) لا يطابق أي استعلام أو بذر في الكود،
    // فكان البذر يفشل قبل إنشاء الرافعات الافتراضية.
    if (!isMySQL) {
        const shiftCols = await dbAll(`PRAGMA table_info(branch_shifts)`);
        const colNames = shiftCols.map(c => c.name);
        if (colNames.includes('name') && !colNames.includes('day_of_week')) {
            await dbRun(`DROP TABLE branch_shifts`);
            await dbRun(`CREATE TABLE branch_shifts (
                day_of_week INTEGER PRIMARY KEY,
                shift_start TEXT DEFAULT '08:00',
                shift_end TEXT DEFAULT '18:00',
                is_closed INTEGER DEFAULT 0
            )`);
            console.log('🔧 تم إصلاح جدول branch_shifts إلى تعريف day_of_week الموحد.');
        }
    }

    // إصلاح جدول messages في قواعد SQLite القديمة: تعريفه السابق
    // (sender_id/recipient_id) لا يطابق أي استعلام في الكود
    // (employee_id/sender كما في MySQL)، فكانت خدمة الرسائل ترجع 500.
    if (!isMySQL) {
        const msgCols = (await dbAll(`PRAGMA table_info(messages)`)).map(c => c.name);
        if (msgCols.includes('sender_id') && !msgCols.includes('employee_id')) {
            await dbRun(`ALTER TABLE messages RENAME TO messages_legacy`);
            await dbRun(`CREATE TABLE messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                employee_id INTEGER NOT NULL,
                sender TEXT NOT NULL,
                message TEXT NOT NULL,
                is_read INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`);
            await dbRun(`INSERT INTO messages (id, employee_id, sender, message, is_read, created_at)
                SELECT id, COALESCE(recipient_id, sender_id), 'employee', message, is_read, created_at
                FROM messages_legacy`);
            await dbRun(`DROP TABLE messages_legacy`);
            console.log('تم إصلاح جدول messages إلى تعريف employee_id/sender الموحد.');
        }
    }

    // migrations للأعمدة الإضافية
    await safeAddColumn('sections', 'shift_start', "VARCHAR(20) DEFAULT '08:00'");
    await safeAddColumn('sections', 'shift_end', "VARCHAR(20) DEFAULT '18:00'");
    await safeAddColumn('sections', 'can_view_income', "TINYINT DEFAULT 1");
    await safeAddColumn('sections', 'can_withdraw', "TINYINT DEFAULT 1");
    await safeAddColumn('sections', 'can_inspect', "TINYINT DEFAULT 0");
    await safeAddColumn('sections', 'can_job_orders', "TINYINT DEFAULT 0");
    await safeAddColumn('sections', 'can_manage_parts', "TINYINT DEFAULT 0");
    await safeAddColumn('sections', 'permissions', "TEXT NULL");
    await safeAddColumn('sections', 'target_enabled', "TINYINT DEFAULT 1");
    await safeAddColumn('sections', 'target_type', "VARCHAR(50) DEFAULT 'percentage'");
    await safeAddColumn('sections', 'target_percent', "DOUBLE DEFAULT 100");
    await safeAddColumn('sections', 'default_target', "DOUBLE DEFAULT 0");
    await safeAddColumn('employees', 'bank_name', "VARCHAR(100) DEFAULT 'كاش'");
    await safeAddColumn('withdrawals', 'admin_note', "TEXT NULL");
    await safeAddColumn('withdrawals', 'payment_method', "VARCHAR(50) DEFAULT 'cash'");
    await safeAddColumn('attendance', 'check_in', "DATETIME NULL");
    await safeAddColumn('attendance', 'check_out', "DATETIME NULL");
    await safeAddColumn('attendance', 'check_in_time', "VARCHAR(50) NULL");
    await safeAddColumn('attendance', 'check_out_time', "VARCHAR(50) NULL");
    await safeAddColumn('attendance', 'delay_minutes', "INT DEFAULT 0");
    await safeAddColumn('attendance', 'late_minutes', "INT DEFAULT 0");
    await safeAddColumn('attendance', 'early_departure_minutes', "INT DEFAULT 0");
    await safeAddColumn('attendance', 'early_leaving_minutes', "INT DEFAULT 0");
    await safeAddColumn('attendance', 'overtime_minutes', "INT DEFAULT 0");
    await safeAddColumn('attendance', 'total_hours', "DOUBLE DEFAULT 0");
    await safeAddColumn('attendance', 'shift_start', "VARCHAR(20) NULL");
    await safeAddColumn('attendance', 'shift_end', "VARCHAR(20) NULL");
    await safeAddColumn('inspections', 'status', "VARCHAR(50) DEFAULT 'new'");
    await safeAddColumn('inspections', 'car_status', "VARCHAR(50) DEFAULT 'in_progress'");
    await safeAddColumn('inspections', 'assigned_technician_id', "INT NULL");
    await safeAddColumn('inspections', 'job_order_notes', "TEXT NULL");
    await safeAddColumn('inspections', 'car_defects_diagram', "LONGTEXT NULL");
    await safeAddColumn('inspections', 'odometer', "VARCHAR(50) NULL");
    await safeAddColumn('inspections', 'vin', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'discount_code', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'discount_amount', "DOUBLE DEFAULT 0");
    await safeAddColumn('inspections', 'discount_type', "VARCHAR(50) NULL");
    await safeAddColumn('inspections', 'discount_value', "DOUBLE DEFAULT 0");
    await safeAddColumn('inspections', 'invoice_number', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'invoiced_at', "DATETIME NULL");
    await safeAddColumn('inspections', 'payment_method', "VARCHAR(50) DEFAULT 'cash'");
    await safeAddColumn('inspections', 'zatca_uuid', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'zatca_hash', "TEXT NULL");
    await safeAddColumn('inspections', 'zatca_status', "VARCHAR(50) DEFAULT 'draft'");
    await safeAddColumn('inspections', 'customer_signature', "LONGTEXT NULL");
    await safeAddColumn('inspections', 'customer_signed_at', "DATETIME NULL");
    await safeAddColumn('inspections', 'customer_sign_method', "VARCHAR(30) NULL");
    // بند 15: أختام مختارة عند التقفيل، وإلغاء توقيع موثق
    await safeAddColumn('inspections', 'invoice_stamps', "VARCHAR(50) NULL");
    await safeAddColumn('inspections', 'customer_signature_voided_at', "DATETIME NULL");
    await safeAddColumn('inspections', 'customer_signature_voided_by', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'customer_signature_void_reason', "TEXT NULL");
    await safeAddColumn('inspections', 'test_driver_name', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'fault_inspector_name', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'bulk_kashif_mechanic_id', "INT NULL");
    await safeAddColumn('inspections', 'bulk_kashif_electrical_id', "INT NULL");
    await safeAddColumn('inspections', 'bulk_mechanic_worker_id', "INT NULL");
    await safeAddColumn('inspections', 'bulk_electrician_id', "INT NULL");
    await safeAddColumn('inspection_items', 'is_completed', "TINYINT DEFAULT 0");
    await safeAddColumn('inspection_items', 'completed_at', "DATETIME NULL");
    await safeAddColumn('inspection_items', 'completed_by', "VARCHAR(191) NULL");
    await safeAddColumn('leave_requests', 'attachment_path', "VARCHAR(255) NULL");
    await safeAddColumn('leave_requests', 'attachment_name', "VARCHAR(255) NULL");
    await safeAddColumn('users', 'must_change_password', "TINYINT DEFAULT 0");
    await safeAddColumn('inspection_bundles', 'icon', "VARCHAR(50) NULL");
    // صفحة إرسال ZATCA: حقول حالة الإرسال مهيأة دون ربط فعلي الآن
    await safeAddColumn('zatca_documents', 'http_status', "INT NULL");
    await safeAddColumn('zatca_documents', 'xml_accepted', "TINYINT NULL");
    await safeAddColumn('zatca_documents', 'device_number', "VARCHAR(50) NULL");
    await safeAddColumn('zatca_documents', 'invoice_type_code', "VARCHAR(10) NULL");
    await safeAddColumn('zatca_documents', 'error_message', "TEXT NULL");
    await safeAddColumn('zatca_documents', 'sent_at', "DATETIME NULL");
    await safeAddColumn('zatca_documents', 'send_attempts', "INT DEFAULT 0");
    await dbRun(`CREATE TABLE IF NOT EXISTS inspection_item_technicians (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inspection_item_id INTEGER NOT NULL,
        inspection_id INTEGER NOT NULL,
        technician_id INTEGER NOT NULL,
        work_type VARCHAR(30) NULL,
        share_percent DOUBLE NOT NULL DEFAULT 100,
        net_income DOUBLE NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(inspection_item_id, technician_id)
    )`).catch(() => {});

    // المرحلة 2: صندوق بحسابات (كاش/شبكة قيد تسوية/بنك/ذمم) دون حذف صامت
    await safeAddColumn('cash_box_entries', 'account', "VARCHAR(30) NULL");
    await safeAddColumn('cash_box_entries', 'signed_amount', "DOUBLE NULL");
    await safeAddColumn('cash_box_entries', 'reference_type', "VARCHAR(50) NULL");
    await safeAddColumn('cash_box_entries', 'reference_id', "VARCHAR(100) NULL");
    await safeAddColumn('cash_box_entries', 'customer_name', "VARCHAR(191) NULL");
    await safeAddColumn('cash_box_entries', 'note', "TEXT NULL");
    await safeAddColumn('cash_box_entries', 'group_id', "VARCHAR(64) NULL");
    await safeAddColumn('cash_box_entries', 'approved_by', "VARCHAR(100) NULL");
    await safeAddColumn('cash_box_entries', 'reverses_id', "INT NULL");
    await safeAddColumn('cash_box_entries', 'reversed_by_id', "INT NULL");
    await safeAddColumn('cash_box_entries', 'reason', "TEXT NULL");
    await safeAddColumn('cash_box_entries', 'settlement_status', "VARCHAR(20) NULL");
    await safeAddColumn('cash_box_entries', 'expected_settlement_date', "DATE NULL");
    await safeAddColumn('cash_box_entries', 'settled_at', "DATE NULL");
    await safeAddColumn('cash_box_entries', 'total_amount', "DOUBLE NULL");

    // المرحلة 3: تصنيف البنود والفني المصنف وقفل الفاتورة
    await safeAddColumn('employees', 'specialty', "VARCHAR(30) NULL");
    // دخل الموظف اليدوي: توحيد أعمدة entries بين SQLite وMySQL
    // (SQLite كان بلا details وMySQL بلا date، فكان الإدخال يفشل في أحدهما)
    await safeAddColumn('entries', 'details', "TEXT NULL");
    await safeAddColumn('entries', 'date', "DATE NULL");
    // المرحلة 5: نسبة عمولة الفني، افتراضيها صفر ولا تُخترع نسبة
    await safeAddColumn('employees', 'commission_rate', "DOUBLE DEFAULT 0");
    await safeAddColumn('employees', 'absence_deduction_amount', "DOUBLE DEFAULT 0");
    await safeAddColumn('employees', 'salary_period', "VARCHAR(7) NULL");
    await safeAddColumn('employees', 'phone', "VARCHAR(30) NULL");
    await safeAddColumn('employees', 'national_id', "VARCHAR(30) NULL");
    await safeAddColumn('employees', 'id_photo', "VARCHAR(500) NULL");
    await safeAddColumn('employees', 'id_expiry', "DATE NULL");
    await safeAddColumn('employees', 'establishment_name', "VARCHAR(200) NULL");
    await safeAddColumn('employees', 'insurance_company', "VARCHAR(150) NULL");
    await safeAddColumn('employees', 'insurance_class', "VARCHAR(100) NULL");
    await safeAddColumn('employees', 'insurance_expiry', "DATE NULL");
    await safeAddColumn('employees', 'target_car_color', "VARCHAR(20) NULL");
    await safeAddColumn('inspection_items', 'item_type', "VARCHAR(20) DEFAULT 'labor'");
    await safeAddColumn('inspection_items', 'work_type', "VARCHAR(30) NULL");
    await safeAddColumn('inspection_items', 'technician_id', "INT NULL");
    await safeAddColumn('inspection_items', 'technician_net_income', "DOUBLE DEFAULT 0");
    await safeAddColumn('inspection_items', 'line_discount', "DOUBLE DEFAULT 0");
    await safeAddColumn('inspection_items', 'inventory_item_id', "INT NULL");
    await safeAddColumn('inspections', 'locked_at', "DATETIME NULL");
    await safeAddColumn('inspections', 'closed_by', "VARCHAR(100) NULL");
    await safeAddColumn('inspections', 'received_amount', "DOUBLE NULL");
    await safeAddColumn('inspections', 'change_amount', "DOUBLE DEFAULT 0");
    await safeAddColumn('inspections', 'credit_amount', "DOUBLE DEFAULT 0");
    // المرحلة 6: ربط بند القطع بصنف المخزون وفاتورة POS المبسطة
    await safeAddColumn('inspection_items', 'part_id', "INT NULL");
    await safeAddColumn('inspections', 'invoice_kind', "VARCHAR(20) DEFAULT 'job'");
    await safeAddColumn('credit_note_items', 'quantity', "DOUBLE NULL");
    await safeAddColumn('credit_note_items', 'part_id', "INT NULL");
    await safeAddColumn('credit_note_items', 'restocked', "TINYINT DEFAULT 0");
    // المرحلة 7: تهيئة ZATCA دون ربط فعلي
    await safeAddColumn('clients', 'vat_number', "VARCHAR(15) NULL");
    await safeAddColumn('clients', 'national_address', "TEXT NULL");
    await safeAddColumn('clients', 'customer_type', "VARCHAR(10) DEFAULT 'b2c'");
    await safeAddColumn('inspections', 'client_id', "INT NULL");
    await safeAddColumn('inspections', 'customer_type', "VARCHAR(10) NULL");
    await safeAddColumn('inspections', 'customer_vat_number', "VARCHAR(15) NULL");
    await safeAddColumn('inspections', 'customer_national_address', "TEXT NULL");
    await dbRun(`CREATE TABLE IF NOT EXISTS appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, customer_name VARCHAR(191) NOT NULL,
        customer_phone VARCHAR(30) NULL, car_type VARCHAR(100) NULL, plate_number VARCHAR(50) NULL,
        appointment_at DATETIME NOT NULL, service_description TEXT NULL,
        status VARCHAR(30) DEFAULT 'booked', created_by VARCHAR(100) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`).catch(() => {});
    await safeAddColumn('inspections', 'deposit_amount', "DOUBLE NULL");
    await safeAddColumn('inspections', 'points_redeemed', "INT NULL");
    await safeAddColumn('inspections', 'customer_cr_number', "VARCHAR(30) NULL");
    await safeAddColumn('inspections', 'close_idempotency_key', "VARCHAR(100) NULL");
    await safeAddColumn('inspection_items', 'vat_category', "VARCHAR(20) DEFAULT 'standard'");
    await safeAddColumn('inspection_items', 'vat_exemption_reason', "TEXT NULL");
    await safeAddColumn('credit_notes', 'sequence_number', "INT NULL");
    await safeAddColumn('credit_notes', 'idempotency_key', "VARCHAR(160) NULL");
    await safeAddColumn('credit_notes', 'document_hash', "TEXT NULL");
    await safeAddColumn('credit_notes', 'previous_hash', "TEXT NULL");


    // تحقق من الهجرة التلقائية الأولى إذا كانت قاعدة MySQL فارغة تماماً
    if (isMySQL) {
        await autoMigrateFromSqliteIfEmpty();
    }

    // بذر البيانات الأساسية في حال كانت الجداول فارغة
    // Auto-grant full permissions to Reception, Management, and Inspection sections
    try {
        await dbRun(`UPDATE sections SET can_job_orders = 1, can_inspect = 1 WHERE name LIKE '%استقبال%' OR name LIKE '%إدار%' OR name LIKE '%كشف%' OR name LIKE '%reception%'`);
    } catch(e){}

    await seedInitialData();

    console.log(`✅ اكتملت تهيئة قاعدة البيانات بنجاح (${isMySQL ? 'MySQL' : 'SQLite'}).`);
}

// ==========================
// 📦 الهجرة التلقائية من ملف SQLite إذا كانت قاعدة MySQL فارغة
// ==========================
async function autoMigrateFromSqliteIfEmpty() {
    try {
        if (!isMySQL || !pool) return;

        const candidateSeedPaths = [
            path.join(__dirname, 'default_seed.sqlite'),
            path.join(__dirname, 'db.sqlite')
        ];

        let seedPath = candidateSeedPaths.find(p => fs.existsSync(p));
        if (!seedPath) {
            console.log('ℹ️ [Migration] لم يتم العثور على ملف seed أولي للهجرة.');
            return;
        }

        const sqlite3 = require('sqlite3').verbose();
        const srcDb = new sqlite3.Database(seedPath, sqlite3.OPEN_READONLY);

        const sqliteGetAll = (query) => new Promise((resolve, reject) => {
            srcDb.all(query, (err, rows) => err ? reject(err) : resolve(rows || []));
        });

        // قائمة الجداول المراد نقلها بالترتيب المناسب للعلاقات
        const tablesToTransfer = [
            'sections',
            'banks',
            'employees',
            'users',
            'settings',
            'branch_shifts',
            'services',
            'inspection_terms',
            'inspection_bundles',
            'inspection_bundle_items',
            'clients',
            'inspections',
            'inspection_items',
            'inspection_technicians',
            'entries',
            'withdrawals',
            'absences',
            'attendance',
            'messages'
        ];

        await pool.query('SET FOREIGN_KEY_CHECKS = 0');

        let migratedAny = false;
        for (const tableName of tablesToTransfer) {
            try {
                // فحص عدد السجلات الحالية في هذا الجدول داخل MySQL
                let shouldMigrate = false;
                try {
                    const currentCount = await dbGet(`SELECT COUNT(*) as count FROM \`${tableName}\``);
                    if (!currentCount || currentCount.count === 0) {
                        shouldMigrate = true;
                    } else if (tableName === 'users' && currentCount.count <= 1) {
                        // في حال كان جدول المستخدمين يحتوي فقط على المدير الافتراضي، نضيف حسابات الموظفين
                        shouldMigrate = true;
                    }
                } catch (ce) {
                    shouldMigrate = true;
                }

                if (!shouldMigrate) continue;

                const tableExists = await sqliteGetAll(`SELECT name FROM sqlite_master WHERE type='table' AND name='${tableName}'`);
                if (!tableExists || tableExists.length === 0) continue;

                const rows = await sqliteGetAll(`SELECT * FROM ${tableName}`);
                if (!rows || rows.length === 0) continue;

                console.log(`📥 [Migration] نقل جدول ${tableName}: ${rows.length} سجل من ${path.basename(seedPath)} إلى MySQL...`);
                for (const row of rows) {
                    const keys = Object.keys(row);
                    const quotedKeys = keys.map(k => `\`${k}\``).join(', ');
                    const placeholders = keys.map(() => '?').join(', ');
                    const values = keys.map(k => row[k]);

                    await pool.execute(
                        `INSERT IGNORE INTO \`${tableName}\` (${quotedKeys}) VALUES (${placeholders})`,
                        values
                    );
                }
                migratedAny = true;
            } catch (tblErr) {
                console.warn(`⚠️ تعذر نقل جدول ${tableName}:`, tblErr.message);
            }
        }

        await pool.query('SET FOREIGN_KEY_CHECKS = 1');
        srcDb.close();
        if (migratedAny) {
            console.log('🎉 [Migration] اكتملت هجرة البيانات الأولية بنجاح إلى MySQL!');
        }
    } catch (migErr) {
        console.warn('⚠️ [Migration] حدث خطأ أثناء فحص/تنفيذ الهجرة التلقائية:', migErr.message);
    }
}

// ==========================
// 🌱 بذر البيانات الأولية الافتراضية
// ==========================
async function seedInitialData() {
    try {
        // الإعدادات
        await dbRun(`INSERT IGNORE INTO settings (\`key\`, \`value\`) VALUES ('app_name', 'نظام إدارة الورشة')`);
        await dbRun(`INSERT IGNORE INTO settings (\`key\`, \`value\`) VALUES ('workshop_name', 'نظام إدارة الورشة')`);
        await dbRun(`INSERT IGNORE INTO settings (\`key\`, \`value\`) VALUES ('max_withdrawal_limit', '500')`);

        // المستخدم المدير الافتراضي
        await dbRun(`INSERT IGNORE INTO users (username, password, role, must_change_password) VALUES (?, ?, ?, 1)`,
            ['admin', 'admin123', 'admin']
        );

        // الأقسام الافتراضية
        const defaultSections = ['مكانيكا', 'كهرباء', 'كشف', 'ادارة'];
        for (const sName of defaultSections) {
            await dbRun(`INSERT IGNORE INTO sections (name) VALUES (?)`, [sName]);
        }

        // البنوك الافتراضية
        const defaultBanks = ['الاهلي', 'الراجحي', 'بنوك محلية', 'كاش'];
        for (const bName of defaultBanks) {
            await dbRun(`INSERT IGNORE INTO banks (name) VALUES (?)`, [bName]);
        }

        // مواعيد الفرع الافتراضية
        const meShifts = [
            { day: 0, start: '08:00', end: '18:00', closed: 0 },
            { day: 1, start: '08:00', end: '18:00', closed: 0 },
            { day: 2, start: '08:00', end: '18:00', closed: 0 },
            { day: 3, start: '08:00', end: '18:00', closed: 0 },
            { day: 4, start: '08:00', end: '18:00', closed: 0 },
            { day: 5, start: '08:00', end: '18:00', closed: 1 },
            { day: 6, start: '08:30', end: '17:30', closed: 0 }
        ];

        for (const s of meShifts) {
            await dbRun(`INSERT IGNORE INTO branch_shifts (day_of_week, shift_start, shift_end, is_closed) VALUES (?, ?, ?, ?)`,
                [s.day, s.start, s.end, s.closed]
            );
        }

        // بذر الخدمات الافتراضية إذا كان الجدول فارغاً
        const sCount = await dbGet("SELECT COUNT(*) as count FROM services");
        if (sCount && sCount.count === 0) {
            const defaultServices = {
                "نظام التعليق الامامي": [
                    { "service": "غيار أقمشة أمامية + مسح هوبات (مخرطة)", "price": 100 },
                    { "service": "غيار مساعدات أمامية + كراسي مساعدات", "price": 200 },
                    { "service": "غيار مقصات أمامية", "price": 200 }
                ],
                "نظام التعليق الخلفي": [
                    { "service": "غيار أقمشة خلفية + مسح هوبات (مخرطة)", "price": 100 },
                    { "service": "غيار مقصات خلفية", "price": 200 }
                ],
                "نظام التصفية": [
                    { "service": "غيار بواجي + فلتر الهواء + فلتر مكيف", "price": 100 },
                    { "service": "فك ثلاجة المحرك + تنظيف بخاخات بجهاز اختبار", "price": 400 },
                    { "service": "غيار فلتر البنزين + صفاية", "price": 150 },
                    { "service": "تصفية كاملة", "price": 550 },
                    { "service": "تصفية بدون بواجي", "price": 450 },
                    { "service": "تنظيف حساس m.a.f + حساس m.a.p بالمحاليل", "price": 100 },
                    { "service": "تنظيف حساس الشكمان العلوي", "price": 100 }
                ],
                "نظام تبريد المحرك": [
                    { "service": "غيار طرمبة ماء", "price": 300 },
                    { "service": "فك رديتر المحرك + تركيب (غيار طبة علوية خارجي)", "price": 200 },
                    { "service": "غيار بلف الحرارة + ماء رديتر عدد (2)", "price": 150 },
                    { "service": "ماء رديتر", "price": 50 }
                ],
                "نظام صوف": [
                    { "service": "فك جربكس + غيار صوفة المحرك الخلفية", "price": 1000 }
                ],
                "الزيوت": [
                    { "service": "غيار زيت المحرك + فلتر + صرة + وردة", "price": 50 },
                    { "service": "غيار زيت الفرامل + تنسيم النظام كامل", "price": 150 },
                    { "service": "زيت دبل أمامي", "price": 100 },
                    { "service": "زيت الدفرنس", "price": 50 }
                ],
                "كهرباء وتكييف": [
                    { "service": "تحديث المحرك PCM", "price": 300 },
                    { "service": "تحديث الجربكس TCM (بدون ضمان)", "price": 200 },
                    { "service": "تحديث FSC تحسين نظام المسارات", "price": 150 },
                    { "service": "فك جرم مراوح + غيار دينمو", "price": 300 },
                    { "service": "كشف عام + كشف كمبيوتر", "price": 100 },
                    { "service": "تعبئة فريون + زيت بالجهاز", "price": 200 },
                    { "service": "فك طبلون أمامي + غيار ثلاجة المكيف", "price": 900 },
                    { "service": "غيار بلف التنسيم + جلود ليات الكمبروسر", "price": 250 }
                ],
                "أخرى / قطع غيار": [
                    { "service": "محاليل التنظيف", "price": 90 },
                    { "service": "سليكون تويوتا أصلي", "price": 100 },
                    { "service": "خرط هوبات (للقطعة)", "price": 30 },
                    { "service": "غيار سيور المحرك + شداد", "price": 150 }
                ]
            };

            for (const cat of Object.keys(defaultServices)) {
                for (const item of defaultServices[cat]) {
                    await dbRun("INSERT IGNORE INTO services (category, service_name, price) VALUES (?, ?, ?)",
                        [cat, item.service, item.price]);
                }
            }
            console.log('🌱 تم بذر الخدمات الافتراضية');
        }

        // بذر باقات الكشف
        const bCount = await dbGet("SELECT COUNT(*) as count FROM inspection_bundles");
        if (bCount && bCount.count === 0) {
            const defaultBundles = [
                {
                    name: "نظام الصوف",
                    icon: "wrench",
                    items: [
                        { service: "فك جربكس غيار صوفة المحرك الخلفية", category: "نظام صوف" },
                        { service: "غيار صوفة الجربكس امامية", category: "نظام صوف" },
                        { service: "غيار صوف العكوس يمين + يسار", category: "نظام صوف" },
                        { service: "فك كرتير المحرك + غيار سليكون", category: "نظام صوف" },
                        { service: "غيار زيت المحرك + فلتر + صرة +وردة", category: "الزيوت" }
                    ]
                },
                {
                    name: "نظام الكمبروسر",
                    icon: "snowflake",
                    items: [
                        { service: "غيار كمبروسر", category: "كهرباء وتكييف" },
                        { service: "غيار رديتر المكيف", category: "كهرباء وتكييف" },
                        { service: "تنظيف دائرة بفريون 11", category: "كهرباء وتكييف" },
                        { service: "غيار بلف المكيف الامامي", category: "كهرباء وتكييف" },
                        { service: "تعبئة فريون + زيت الكمبروسر بالجهاز", category: "كهرباء وتكييف" },
                        { service: "غيار بلف التنسيم + جلود ليات الكمبروسر", category: "كهرباء وتكييف" },
                        { service: "قطع بلف التنسيم + جلود ليات الكمبروسر", category: "كهرباء وتكييف" }
                    ]
                },
                {
                    name: "نظام التصفية",
                    icon: "check",
                    items: [
                        { service: "غيار بواجي , فلتر هواء ,فلتر مكيف", category: "نظام التصفية" },
                        { service: "غيار فلتر بنزين + صفاية صغيرة", category: "نظام التصفية" },
                        { service: "تنظيف بخاخات خارجي", category: "نظام التصفية" },
                        { service: "تنظيف حساس ماب + ماف", category: "نظام التصفية" },
                        { service: "غيار بلف البخار , قاعدة بلف البخار كاملة", category: "نظام التصفية" },
                        { service: "تنظيف ثلاجة المحرك", category: "نظام التصفية" }
                    ]
                }
            ];

            for (const b of defaultBundles) {
                const bRes = await dbRun("INSERT IGNORE INTO inspection_bundles (name, icon) VALUES (?, ?)", [b.name, b.icon]);
                const bundleId = bRes.lastID || bRes.insertId;
                if (bundleId) {
                    for (const item of b.items) {
                        await dbRun("INSERT IGNORE INTO inspection_bundle_items (bundle_id, service_description, category) VALUES (?, ?, ?)",
                            [bundleId, item.service, item.category]);
                    }
                }
            }
            console.log('🌱 تم بذر باقات الكشف الافتراضية');
        }

        // بذر جدول العمل الأسبوعي
        const schedCount = await dbGet("SELECT COUNT(*) as count FROM work_schedule");
        if (schedCount && schedCount.count === 0) {
            const defaultDays = [
                { id: 1, day: 'Sunday', start: '08:30', end: '17:30', closed: 0 },
                { id: 2, day: 'Monday', start: '08:30', end: '17:30', closed: 0 },
                { id: 3, day: 'Tuesday', start: '08:30', end: '17:30', closed: 0 },
                { id: 4, day: 'Wednesday', start: '08:30', end: '17:30', closed: 0 },
                { id: 5, day: 'Thursday', start: '08:30', end: '17:30', closed: 0 },
                { id: 6, day: 'Friday', start: '', end: '', closed: 1 },
                { id: 7, day: 'Saturday', start: '08:30', end: '17:30', closed: 0 }
            ];
            for (const d of defaultDays) {
                await dbRun("INSERT IGNORE INTO work_schedule (id, day_of_week, start_time, end_time, is_closed) VALUES (?, ?, ?, ?, ?)",
                    [d.id, d.day, d.start, d.end, d.closed]);
            }
        }

        // بذر الرافعات الافتراضية
        const liftsCount = await dbGet("SELECT COUNT(*) as count FROM workshop_lifts");
        if (liftsCount && liftsCount.count === 0) {
            const defaultLifts = ['A', 'B', 'C', 'D', 'E'];
            for (const lid of defaultLifts) {
                await dbRun("INSERT IGNORE INTO workshop_lifts (id, name, status) VALUES (?, ?, 'idle')",
                    [lid, `رافعة ${lid}`]);
            }
        }

        // ⚡ إنشاء فهارس الأداء لضمان سرعة الاستعلامات والبحث
        try {
            await safeCreateIndex('inspections', 'idx_inspections_created_at', '`created_at`');
            await safeCreateUniqueIndex('inspections', 'uq_inspections_close_idempotency', '`close_idempotency_key`');
            await safeCreateUniqueIndex('credit_notes', 'uq_credit_notes_idempotency', '`idempotency_key`');
            await safeCreateIndex('inspections', 'idx_inspections_inspector', '`inspector_id`');
            await safeCreateIndex('inspections', 'idx_inspections_car_status', '`car_status`');
            await safeCreateIndex('inspections', 'idx_inspections_plate', '`plate_number`');
            await safeCreateIndex('attendance', 'idx_attendance_emp_date', '`employee_id`, `date`');
            await safeCreateIndex('entries', 'idx_entries_emp_created', '`employee_id`, `created_at`');
            await safeCreateIndex('withdrawals', 'idx_withdrawals_emp_created', '`employee_id`, `created_at`');
            await safeCreateIndex('inspection_items', 'idx_items_inspection', '`inspection_id`');
            await safeCreateIndex('messages', 'idx_messages_emp_read', '`employee_id`, `is_read`');
        } catch (idxErr) {
            console.warn('⚠️ تنبيه أثناء إنشاء الفهارس:', idxErr.message);
        }

        // 🧹 تنظيف ودمج أي تكرار غير مقصود في سجلات الموظفين
        try {
            await cleanDuplicateEmployees();
        } catch (dupErr) {
            console.warn('⚠️ تنبيه أثناء تنظيف تكرار الموظفين:', dupErr.message);
        }
    } catch (seedErr) {
        // لا نبتلع الخطأ: يجب ألا تعلن التهيئة نجاحها وبذرها فاشل.
        // الخادم يواصل الإقلاع (initDatabase().catch في server.js يسجل الخطأ)
        // لكن رسالة النجاح لا تُطبع، فيظهر العطل بدل أن يصمت.
        console.error('❌ خطأ في بذر البيانات الافتراضية:', seedErr.message);
        throw seedErr;
    }
}

// ==========================
// 📤 وظائف النسخ الاحتياطي والاستعادة العامة
// ==========================
// مفاتيح سرية في جدول الإعدادات لا تخرج في أي نسخة احتياطية أبدًا
// (مفاتيح تابي والذكاء والجوال وOpenWA وإشعارات الجوال)، وتبقى
// محفوظة عند الاستعادة فلا تمسحها نسخة بلا مفاتيح ولا تكتب فوقها
// أو تعيد إحياءها نسخة قديمة سربتها.
function isSecretSettingKey(key) {
    const k = String(key || '');
    return k === 'tabby_secret_key' || k === 'tabby_public_key'
        || k === 'mobile_api_key' || k === 'openwa_api_key'
        || k === 'ai_api_key' || k.startsWith('ai_key_')
        || k === 'vapid_private_key' || k === 'vapid_public_key';
}
function withoutSecretSettings(tableName, rows) {
    if (tableName !== 'settings' || !Array.isArray(rows)) return rows;
    return rows.filter(r => !isSecretSettingKey(r && r.key));
}
async function captureSecretSettings() {
    try {
        const rows = await dbAll('SELECT `key`, `value` FROM settings');
        return (rows || []).filter(r => isSecretSettingKey(r.key));
    } catch (e) { return []; }
}
async function restoreSecretSettings(rows) {
    for (const r of rows || []) {
        try {
            await dbRun('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [r.key, r.value]);
        } catch (e) { /* إعدادات غير موجودة بعد */ }
    }
}
async function exportDatabaseJson() {
    const tables = [
        'sections',
        'banks',
        'employees',
        'users',
        'settings',
        'branch_shifts',
        'services',
        'inspection_terms',
        'inspection_bundles',
        'inspection_bundle_items',
        'clients',
        'inspections',
        'inspection_items',
        'inspection_technicians',
        'entries',
        'withdrawals',
        'absences',
        'attendance',
        'messages',
        'sys_notifications',
        'inspection_photos',
        'workshop_lifts',
        'work_schedule',
        'promo_codes',
        'cash_box_entries',
        'audit_log',
        'cash_day_closes',
        'invoice_payments',
        'credit_notes',
        'credit_note_items',
        'zatca_documents',
        'employee_actions',
        'payroll_runs',
        'payroll_items',
        'parts',
        'stock_movements',
        'leave_requests',
        'employee_documents'
    ];

    const backupData = {
        version: "5.0.0",
        exported_at: new Date().toISOString(),
        tables: {}
    };

    for (const table of tables) {
        try {
            const rows = await dbAll(`SELECT * FROM \`${table}\``);
            backupData.tables[table] = table === 'settings'
                ? (rows || []).filter(r => !isSecretSettingKey(r.key))
                : rows;
        } catch (e) {
            backupData.tables[table] = [];
        }
    }

    return backupData;
}

function sanitizeForDb(val) {
    if (val === undefined || val === null) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed === 'null' || trimmed === 'undefined') return null;

        // Convert ISO 8601 strings (e.g. 2026-09-20T07:41:43.000Z or 2026-09-20 07:41:43.000Z) to MySQL standard DATETIME format YYYY-MM-DD HH:MM:SS
        const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/);
        if (isoMatch) {
            return `${isoMatch[1]} ${isoMatch[2]}`;
        }
        return val;
    }
    if (val instanceof Date) {
        if (isNaN(val.getTime())) return null;
        return val.toISOString().slice(0, 19).replace('T', ' ');
    }
    return val;
}

async function getTableColumnNames(tableName, targetConn = null) {
    try {
        let cols;
        if (isMySQL) {
            const runner = targetConn || pool;
            const [rows] = await runner.query(`SHOW COLUMNS FROM \`${tableName}\``);
            cols = rows;
        } else {
            cols = await dbAll(`PRAGMA table_info(\`${tableName}\`)`);
        }
        const colSet = new Set();
        (cols || []).forEach(c => {
            const name = c.Field || c.name;
            if (name) colSet.add(name.toLowerCase());
        });
        return colSet;
    } catch (e) {
        return null;
    }
}

async function restoreDatabaseFromJson(jsonData) {
    if (!jsonData || !jsonData.tables) {
        throw new Error('بيانات النسخ الاحتياطي غير صالحة: ملف غير متوافق');
    }
    const secretSettings = await captureSecretSettings();

    let totalRestored = 0;
    const tableStats = {};

    if (isMySQL) {
        const conn = await pool.getConnection();
        try {
            await conn.query('SET FOREIGN_KEY_CHECKS = 0');
            try { await conn.query("SET SESSION sql_mode = ''"); } catch (e) {}

            for (const tableName of Object.keys(jsonData.tables)) {
                const rows = withoutSecretSettings(tableName, jsonData.tables[tableName]);
                if (!Array.isArray(rows) || rows.length === 0) continue;

                const existingCols = await getTableColumnNames(tableName, conn);
                if (!existingCols || existingCols.size === 0) continue;

                // تفريغ الجدول قبل الاستيراد لمنع تكرار الموظفين أو تداخل السجلات السابقة
                try {
                    await conn.query(`DELETE FROM \`${tableName}\``);
                } catch (delErr) {
                    console.warn(`⚠️ تعذر تفريغ جدول ${tableName} قبل الاستيراد:`, delErr.message);
                }

                let tableCount = 0;
                for (const row of rows) {
                    let keys = Object.keys(row).filter(k => existingCols.has(k.toLowerCase()));
                    if (keys.length === 0) continue;

                    const quotedKeys = keys.map(k => `\`${k}\``).join(', ');
                    const placeholders = keys.map(() => '?').join(', ');
                    const values = keys.map(k => sanitizeForDb(row[k]));

                    try {
                        await conn.query(
                            `REPLACE INTO \`${tableName}\` (${quotedKeys}) VALUES (${placeholders})`,
                            values
                        );
                        tableCount++;
                        totalRestored++;
                    } catch (rowErr) {
                        console.warn(`⚠️ خطأ في سطر من جدول ${tableName}:`, rowErr.message);
                    }
                }
                tableStats[tableName] = tableCount;
            }
        } finally {
            try { await conn.query('SET FOREIGN_KEY_CHECKS = 1'); } catch (e) {}
            conn.release();
        }
    } else {
        await dbRun('PRAGMA foreign_keys = OFF');
        try {
            await dbRun('BEGIN TRANSACTION');
            for (const tableName of Object.keys(jsonData.tables)) {
                const rows = withoutSecretSettings(tableName, jsonData.tables[tableName]);
                if (!Array.isArray(rows) || rows.length === 0) continue;

                const existingCols = await getTableColumnNames(tableName);

                // تفريغ الجدول قبل الاستيراد لمنع تكرار الموظفين أو تداخل السجلات السابقة
                try {
                    await dbRun(`DELETE FROM \`${tableName}\``);
                } catch (delErr) {
                    console.warn(`⚠️ تعذر تفريغ جدول ${tableName} قبل الاستيراد:`, delErr.message);
                }

                let tableCount = 0;
                for (const row of rows) {
                    let keys = Object.keys(row);
                    if (existingCols && existingCols.size > 0) {
                        keys = keys.filter(k => existingCols.has(k.toLowerCase()));
                    }
                    if (keys.length === 0) continue;

                    const quotedKeys = keys.map(k => `\`${k}\``).join(', ');
                    const placeholders = keys.map(() => '?').join(', ');
                    const values = keys.map(k => sanitizeForDb(row[k]));

                    try {
                        await dbRun(
                            `REPLACE INTO \`${tableName}\` (${quotedKeys}) VALUES (${placeholders})`,
                            values
                        );
                        tableCount++;
                        totalRestored++;
                    } catch (rowErr) {
                        console.warn(`⚠️ خطأ في سطر من جدول ${tableName}:`, rowErr.message);
                    }
                }
                tableStats[tableName] = tableCount;
            }
            await dbRun('COMMIT');
            try { await dbRun('PRAGMA wal_checkpoint(FULL)'); } catch (e) {}
        } catch (trxErr) {
            try { await dbRun('ROLLBACK'); } catch (rbErr) {}
            throw trxErr;
        } finally {
            await dbRun('PRAGMA foreign_keys = ON');
        }
    }

    try { await cleanDuplicateEmployees(); } catch (e) {}

    await restoreSecretSettings(secretSettings);
    return { totalRestored, tableStats };
}

async function restoreFromSqliteDatabase(sqliteFilePath) {
    const secretSettings = await captureSecretSettings();
    const sqlite3 = require('sqlite3').verbose();
    const srcDb = new sqlite3.Database(sqliteFilePath, sqlite3.OPEN_READONLY);
    const sqliteGetAll = (query) => new Promise((resolve, reject) => {
        srcDb.all(query, (err, rows) => err ? reject(err) : resolve(rows || []));
    });

    let totalRestored = 0;
    const tableStats = {};

    try {
        const allTablesRaw = await sqliteGetAll("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
        const sourceTables = allTablesRaw.map(t => t.name);

        if (isMySQL) {
            const conn = await pool.getConnection();
            try {
                await conn.query('SET FOREIGN_KEY_CHECKS = 0');
                try { await conn.query("SET SESSION sql_mode = ''"); } catch (e) {}

                for (const tableName of sourceTables) {
                    try {
                        const existingCols = await getTableColumnNames(tableName, conn);
                        if (!existingCols || existingCols.size === 0) continue;

                        const rows = withoutSecretSettings(tableName, await sqliteGetAll(`SELECT * FROM \`${tableName}\``));
                        if (!rows || rows.length === 0) continue;

                        // تفريغ الجدول قبل النقل لمنع التكرار
                        try { await conn.query(`DELETE FROM \`${tableName}\``); } catch (e) {}

                        let tableCount = 0;
                        for (const row of rows) {
                            let keys = Object.keys(row).filter(k => existingCols.has(k.toLowerCase()));
                            if (keys.length === 0) continue;

                            const quotedKeys = keys.map(k => `\`${k}\``).join(', ');
                            const placeholders = keys.map(() => '?').join(', ');
                            const values = keys.map(k => sanitizeForDb(row[k]));

                            try {
                                await conn.query(
                                    `REPLACE INTO \`${tableName}\` (${quotedKeys}) VALUES (${placeholders})`,
                                    values
                                );
                                tableCount++;
                                totalRestored++;
                            } catch (rowErr) {
                                console.warn(`⚠️ خطأ في إدراج سطر بجدول ${tableName}:`, rowErr.message);
                            }
                        }
                        tableStats[tableName] = tableCount;
                    } catch (tblErr) {
                        console.warn(`⚠️ تعذر استيراد جدول ${tableName}:`, tblErr.message);
                    }
                }
            } finally {
                try { await conn.query('SET FOREIGN_KEY_CHECKS = 1'); } catch (e) {}
                conn.release();
            }
        } else {
            await dbRun('PRAGMA foreign_keys = OFF');
            try {
                await dbRun('BEGIN TRANSACTION');
                for (const tableName of sourceTables) {
                    try {
                        const existingCols = await getTableColumnNames(tableName);
                        const rows = withoutSecretSettings(tableName, await sqliteGetAll(`SELECT * FROM \`${tableName}\``));
                        if (!rows || rows.length === 0) continue;

                        // تفريغ الجدول قبل النقل لمنع التكرار
                        try { await dbRun(`DELETE FROM \`${tableName}\``); } catch (e) {}

                        let tableCount = 0;
                        for (const row of rows) {
                            let keys = Object.keys(row);
                            if (existingCols && existingCols.size > 0) {
                                keys = keys.filter(k => existingCols.has(k.toLowerCase()));
                            }
                            if (keys.length === 0) continue;

                            const quotedKeys = keys.map(k => `\`${k}\``).join(', ');
                            const placeholders = keys.map(() => '?').join(', ');
                            const values = keys.map(k => sanitizeForDb(row[k]));

                            try {
                                await dbRun(
                                    `REPLACE INTO \`${tableName}\` (${quotedKeys}) VALUES (${placeholders})`,
                                    values
                                );
                                tableCount++;
                                totalRestored++;
                            } catch (rowErr) {
                                console.warn(`⚠️ خطأ في سطر من جدول ${tableName}:`, rowErr.message);
                            }
                        }
                        tableStats[tableName] = tableCount;
                    } catch (tblErr) {
                        console.warn(`⚠️ تعذر استيراد جدول ${tableName}:`, tblErr.message);
                    }
                }
                await dbRun('COMMIT');
                try { await dbRun('PRAGMA wal_checkpoint(FULL)'); } catch (e) {}
            } catch (trxErr) {
                try { await dbRun('ROLLBACK'); } catch (rbErr) {}
                throw trxErr;
            } finally {
                await dbRun('PRAGMA foreign_keys = ON');
            }
        }
    } finally {
        srcDb.close();
    }

    try { await cleanDuplicateEmployees(); } catch (e) {}

    await restoreSecretSettings(secretSettings);
    return { totalRestored, tableStats };
}

// ==========================
// 🔍 توحيد ومطابقة أسماء الموظفين بين العربية والإنجليزية
// ==========================
function getNormalizedEmployeeKey(str) {
    if (!str) return '';
    let s = String(str)
        .trim()
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\-_]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const aliasMap = {
        'ahmed': 'ahmed', 'ahmad': 'ahmed', 'احمد': 'ahmed',
        'nadir': 'nadir', 'nader': 'nadir', 'نادر': 'nadir',
        'omar': 'omar', 'omer': 'omar', 'عمر': 'omar',
        'khalid': 'khalid', 'khaled': 'khalid', 'خالد': 'khalid',
        'rashid': 'rashid', 'rashed': 'rashid', 'راشد': 'rashid',
        'samer i': 'samer_i', 'samer': 'samer_i', 'سامر': 'samer_i', 'سامر اسماعيل': 'samer_i', 'سامر اسمعيل': 'samer_i', 'سامر ا': 'samer_i',
        'samer wahid': 'samer_wahid', 'samerwahid': 'samer_wahid', 'سامر وحيد': 'samer_wahid', 'سامروحيد': 'samer_wahid', 'abamera': 'samer_wahid', 'ابواميرة': 'samer_wahid', 'ابو اميرة': 'samer_wahid',
        'sarfras': 'sarfras', 'sarfaraz': 'sarfras', 'sarfraz': 'sarfras', 'سرفراس': 'sarfras', 'سرفراز': 'sarfras', 'سرفرس': 'sarfras',
        'rayan': 'rayan', 'ryan': 'rayan', 'ريان': 'rayan', 'الريان': 'rayan',
        'mohammed i': 'mohammed_i', 'mohammed': 'mohammed_i', 'mohamed i': 'mohammed_i', 'محمد': 'mohammed_i', 'محمد اسماعيل': 'mohammed_i', 'محمد اسمعيل': 'mohammed_i', 'محمد ا': 'mohammed_i',
        'wesam': 'wesam', 'wissam': 'wesam', 'وسام': 'wesam',
        'talal': 'talal', 'طلال': 'talal',
        'faris': 'faris', 'fares': 'faris', 'فارس': 'faris', 'ابوفارس': 'faris', 'ابو فارس': 'faris',
        'amir': 'amir', 'amer': 'amir', 'عامر': 'amir', 'امير': 'amir',
        'abdulelah': 'abdulelah', 'abdelilah': 'abdulelah', 'abdulilah': 'abdulelah', 'عبدالاله': 'abdulelah', 'عبد الاله': 'abdulelah',
        'ameen': 'ameen', 'amin': 'ameen', 'امين': 'ameen',
        'turky': 'turky', 'turki': 'turky', 'تركي': 'turky', 'eid alzain': 'turky', 'عيدالزين': 'turky', 'عيد الزين': 'turky',
        'moneer': 'moneer', 'munir': 'moneer', 'منير': 'moneer', 'ali': 'moneer', 'علي': 'moneer',
        'yaqoob': 'yaqoob', 'yaqoub': 'yaqoob', 'yakub': 'yaqoob', 'يعقوب': 'yaqoob',
        'fahad': 'fahad', 'fahd': 'fahad', 'فهد': 'fahad',
        'ali jameel': 'ali_jameel', 'علي جميل': 'ali_jameel'
    };

    if (aliasMap[s]) return aliasMap[s];
    for (const [key, normalized] of Object.entries(aliasMap)) {
        if (s === key || s.startsWith(key + ' ') || s.endsWith(' ' + key)) {
            return normalized;
        }
    }
    return s;
}

// ==========================
// 🧹 معالجة وتوحيد سجلات الموظفين المكررة تلقائياً
// ==========================
async function cleanDuplicateEmployees() {
    try {
        const employees = await dbAll('SELECT id, name FROM employees ORDER BY id');
        if (!employees || employees.length === 0) return;

        const users = await dbAll('SELECT employee_id FROM users WHERE employee_id IS NOT NULL');
        const userEmpIds = new Set(users.map(u => u.employee_id));

        const nameMap = new Map();
        for (const emp of employees) {
            const cleanKey = getNormalizedEmployeeKey(emp.name);
            if (!cleanKey) continue;
            if (!nameMap.has(cleanKey)) nameMap.set(cleanKey, []);
            nameMap.get(cleanKey).push(emp);
        }

        for (const [cleanKey, empList] of nameMap.entries()) {
            if (empList.length > 1) {
                // الحفاظ على المعرف الأساسي المرتبط بالمستخدم، مع تفضيل الاسم بالإنجليزية
                const primaryEmp = empList.find(e => userEmpIds.has(e.id)) || empList[0];
                const primaryId = primaryEmp.id;
                const duplicateIds = empList.map(e => e.id).filter(id => id !== primaryId);

                for (const dupId of duplicateIds) {
                    try { await dbRun('UPDATE entries SET employee_id = ? WHERE employee_id = ?', [primaryId, dupId]); } catch (e) {}
                    try { await dbRun('UPDATE withdrawals SET employee_id = ? WHERE employee_id = ?', [primaryId, dupId]); } catch (e) {}
                    try { await dbRun('UPDATE attendance SET employee_id = ? WHERE employee_id = ?', [primaryId, dupId]); } catch (e) {}
                    try { await dbRun('UPDATE absences SET employee_id = ? WHERE employee_id = ?', [primaryId, dupId]); } catch (e) {}
                    try { await dbRun('UPDATE leave_requests SET employee_id = ? WHERE employee_id = ?', [primaryId, dupId]); } catch (e) {}
                    try { await dbRun('UPDATE inspection_technicians SET technician_id = ? WHERE technician_id = ?', [primaryId, dupId]); } catch (e) {}
                    try { await dbRun('UPDATE inspections SET assigned_technician_id = ? WHERE assigned_technician_id = ?', [primaryId, dupId]); } catch (e) {}
                    try {
                        const existingPrimaryUser = await dbGet('SELECT id FROM users WHERE employee_id = ?', [primaryId]);
                        if (existingPrimaryUser) {
                            await dbRun('DELETE FROM users WHERE employee_id = ?', [dupId]);
                        } else {
                            await dbRun('UPDATE users SET employee_id = ? WHERE employee_id = ?', [primaryId, dupId]);
                        }
                    } catch (e) {}
                    try { await dbRun('UPDATE messages SET employee_id = ? WHERE employee_id = ?', [primaryId, dupId]); } catch (e) {}
                    try { await dbRun('DELETE FROM employees WHERE id = ?', [dupId]); } catch (e) {}
                }
            }
        }

        // تنظيف أي حسابات مستخدمين زائدة مرتبطة بنفس الموظف
        const duplicateUsers = await dbAll('SELECT id, employee_id, username FROM users WHERE employee_id IS NOT NULL ORDER BY id ASC');
        const seenEmpUsers = new Set();
        for (const u of duplicateUsers) {
            if (seenEmpUsers.has(u.employee_id)) {
                try { await dbRun('DELETE FROM users WHERE id = ?', [u.id]); } catch (e) {}
            } else {
                seenEmpUsers.add(u.employee_id);
            }
        }
    } catch (e) {
        console.warn('⚠️ تنبيه أثناء فحص تكرار الموظفين:', e.message);
    }
}

module.exports = {
    pool,
    sqliteDb,
    isMySQL,
    dbRun,
    dbGet,
    dbAll,
    withTransaction,
    initDatabase,
    autoMigrateFromSqliteIfEmpty,
    exportDatabaseJson,
    restoreDatabaseFromJson,
    restoreFromSqliteDatabase,
    cleanDuplicateEmployees,
    getNormalizedEmployeeKey,
    sanitizeForDb
};

