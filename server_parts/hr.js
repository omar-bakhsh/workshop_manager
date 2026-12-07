const express = require('express');
const router = express.Router();
const multer = require('multer');
const xlsx = require('xlsx');
const fs = require('fs');
const { dbAll, dbGet, dbRun } = require('../db');

const uploadAttendance = multer({ dest: 'uploads/' });

// =========================================================================
// Helpers: Date/Time parsing for biometric Excel exports (ZKTeco / Atenza k14)
// =========================================================================

function pad2(n) {
    return String(n).padStart(2, '0');
}

function normalizeName(str) {
    if (!str) return '';
    return String(str)
        .trim()
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u065F\u0640]/g, '')
        .replace(/\s+/g, ' ');
}

/**
 * Parses Excel cell datetime (Date object, Excel serial number, or string like "2026-11-01 8:50:08 AM")
 * Returns { dateStr: 'YYYY-MM-DD', timeStr: 'HH:MM:SS', isoLocal: 'YYYY-MM-DD HH:MM:SS', minutes: number } or null
 */
function parsePunchDateTime(raw) {
    if (raw === null || raw === undefined || raw === '') return null;

    let year, month, day, hour, minute, second = 0;

    if (raw instanceof Date && !isNaN(raw.getTime())) {
        year = raw.getFullYear();
        month = raw.getMonth() + 1;
        day = raw.getDate();
        hour = raw.getHours();
        minute = raw.getMinutes();
        second = raw.getSeconds();
    } else if (typeof raw === 'number' && raw > 20000) {
        // Excel serial date
        const parsed = xlsx.SSF.parse_date_code(raw);
        if (!parsed) return null;
        year = parsed.y;
        month = parsed.m;
        day = parsed.d;
        hour = parsed.H || 0;
        minute = parsed.M || 0;
        second = Math.floor(parsed.S || 0);
    } else {
        const s = String(raw).trim();
        // Match YYYY-MM-DD H:MM(:SS)? (AM|PM)? or YYYY/MM/DD ...
        let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|ص|م)?$/i);
        if (m) {
            year = parseInt(m[1], 10);
            month = parseInt(m[2], 10);
            day = parseInt(m[3], 10);
            hour = parseInt(m[4], 10);
            minute = parseInt(m[5], 10);
            second = m[6] ? parseInt(m[6], 10) : 0;
            const mer = (m[7] || '').toUpperCase();
            if ((mer === 'PM' || mer === 'م') && hour < 12) hour += 12;
            if ((mer === 'AM' || mer === 'ص') && hour === 12) hour = 0;
        } else {
            // Match DD/MM/YYYY or DD-MM-YYYY H:MM(:SS)? (AM|PM)?
            m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|ص|م)?$/i);
            if (!m) return null;
            day = parseInt(m[1], 10);
            month = parseInt(m[2], 10);
            year = parseInt(m[3], 10);
            hour = parseInt(m[4], 10);
            minute = parseInt(m[5], 10);
            second = m[6] ? parseInt(m[6], 10) : 0;
            const mer = (m[7] || '').toUpperCase();
            if ((mer === 'PM' || mer === 'م') && hour < 12) hour += 12;
            if ((mer === 'AM' || mer === 'ص') && hour === 12) hour = 0;
        }
    }

    if (!year || !month || !day || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const dateStr = `${year}-${pad2(month)}-${pad2(day)}`;
    const timeStr = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
    return {
        dateStr,
        timeStr,
        isoLocal: `${dateStr} ${timeStr}`,
        minutes: hour * 60 + minute
    };
}

function parseShiftMinutes(timeStr, fallbackMin) {
    if (!timeStr) return fallbackMin;
    const m = String(timeStr).match(/(\d{1,2}):(\d{2})/);
    if (!m) return fallbackMin;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function listDatesBetween(fromStr, toStr) {
    const dates = [];
    const [fy, fm, fd] = fromStr.split('-').map(Number);
    const [ty, tm, td] = toStr.split('-').map(Number);
    const cur = new Date(Date.UTC(fy, fm - 1, fd));
    const end = new Date(Date.UTC(ty, tm - 1, td));
    let guard = 0;
    while (cur <= end && guard < 366) {
        dates.push(`${cur.getUTCFullYear()}-${pad2(cur.getUTCMonth() + 1)}-${pad2(cur.getUTCDate())}`);
        cur.setUTCDate(cur.getUTCDate() + 1);
        guard++;
    }
    return dates;
}

function getDayOfWeekUTC(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..5=Fri, 6=Sat
}

/**
 * Pure parser helper (also exported for automated testing!)
 */
function parseBiometricWorkbookRows(rows) {
    if (!Array.isArray(rows) || rows.length < 2) {
        throw new Error('ملف الإكسل فارغ أو لا يحتوي على صفوف بيانات صالحة');
    }

    // Locate header row within first 10 rows
    let headerIdx = 0;
    let cols = { dept: -1, name: -1, code: -1, datetime: -1, date: -1, time: -1, method: -1, card: -1 };

    for (let r = 0; r < Math.min(10, rows.length); r++) {
        const row = rows[r] || [];
        const temp = { dept: -1, name: -1, code: -1, datetime: -1, date: -1, time: -1, method: -1, card: -1 };
        row.forEach((cell, idx) => {
            const h = normalizeName(cell);
            if (!h) return;
            if (h.includes('اداره') || h.includes('القسم') || h.includes('department') || h.includes('branch')) temp.dept = idx;
            else if (h === 'الاسم' || h === 'اسم' || h.includes('اسم الموظف') || h === 'name' || h.includes('employee')) temp.name = idx;
            else if (h.includes('رقم البصم') || h.includes('بصم') || h.includes('ac-no') || h.includes('user id') || h.includes('badge') || h === 'id') temp.code = idx;
            else if (h.includes('التاريخ والوقت') || h.includes('datetime') || h.includes('date/time') || h.includes('timestamp') || h.includes('time')) temp.datetime = idx;
            else if (h === 'التاريخ' || h === 'date') temp.date = idx;
            else if (h.includes('طريقه التسجيل') || h.includes('method') || h.includes('verify')) temp.method = idx;
            else if (h.includes('الكارت') || h.includes('card')) temp.card = idx;
        });
        if ((temp.name !== -1 || temp.code !== -1) && (temp.datetime !== -1 || temp.date !== -1)) {
            headerIdx = r;
            cols = temp;
            break;
        }
    }

    // Fallback to standard ZKTeco Arabic layout (الإداره | الإسم | رقم البصمه | التاريخ والوقت)
    if (cols.datetime === -1 && cols.date === -1) {
        cols = { dept: 0, name: 1, code: 2, datetime: 3, date: -1, time: -1, method: 6, card: 7 };
        headerIdx = 0;
    }

    const byPerson = new Map();
    let minDate = null;
    let maxDate = null;
    let totalValidPunches = 0;

    for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row || row.length === 0) continue;

        const rawCode = cols.code !== -1 && row[cols.code] !== undefined && row[cols.code] !== null ? String(row[cols.code]).trim() : '';
        const rawName = cols.name !== -1 && row[cols.name] !== undefined && row[cols.name] !== null ? String(row[cols.name]).trim() : '';
        const rawDept = cols.dept !== -1 && row[cols.dept] !== undefined && row[cols.dept] !== null ? String(row[cols.dept]).trim() : '';
        const rawDt = cols.datetime !== -1 ? row[cols.datetime] : (cols.date !== -1 ? row[cols.date] : null);

        if (!rawCode && !rawName) continue;
        const parsed = parsePunchDateTime(rawDt);
        if (!parsed) continue;

        totalValidPunches++;
        if (!minDate || parsed.dateStr < minDate) minDate = parsed.dateStr;
        if (!maxDate || parsed.dateStr > maxDate) maxDate = parsed.dateStr;

        const key = rawCode ? `code:${rawCode}` : `name:${normalizeName(rawName)}`;
        if (!byPerson.has(key)) {
            byPerson.set(key, {
                key,
                biometric_code: rawCode || null,
                biometric_name: rawName || rawCode,
                department: rawDept || '',
                punchesByDate: new Map()
            });
        }
        const person = byPerson.get(key);
        if (!person.punchesByDate.has(parsed.dateStr)) {
            person.punchesByDate.set(parsed.dateStr, []);
        }
        person.punchesByDate.get(parsed.dateStr).push(parsed);
    }

    if (totalValidPunches === 0) {
        throw new Error('لم يتم العثور على أي بصمات حضور صالحة داخل الملف');
    }

    const people = [];
    for (const person of byPerson.values()) {
        const dailyRecords = [];
        let totalPunches = 0;
        let incompleteDays = 0;

        const sortedDates = Array.from(person.punchesByDate.keys()).sort();
        for (const dateStr of sortedDates) {
            const punches = person.punchesByDate.get(dateStr).sort((a, b) => a.minutes - b.minutes);
            totalPunches += punches.length;
            const first = punches[0];
            const last = punches[punches.length - 1];

            let checkIn = null;
            let checkOut = null;
            let missingPunch = null;

            if (punches.length >= 2 && (last.minutes - first.minutes) >= 30) {
                checkIn = first;
                checkOut = last;
            } else {
                // Single punch or accidental double-tap within 30 minutes
                incompleteDays++;
                if (first.minutes < 13 * 60) {
                    checkIn = first;
                    missingPunch = 'checkout';
                } else {
                    checkOut = last;
                    missingPunch = 'checkin';
                }
            }

            dailyRecords.push({
                date: dateStr,
                check_in: checkIn ? checkIn.isoLocal : null,
                check_in_time: checkIn ? checkIn.timeStr.slice(0, 5) : null,
                check_in_min: checkIn ? checkIn.minutes : null,
                check_out: checkOut ? checkOut.isoLocal : null,
                check_out_time: checkOut ? checkOut.timeStr.slice(0, 5) : null,
                check_out_min: checkOut ? checkOut.minutes : null,
                missing_punch: missingPunch,
                punch_count: punches.length
            });
        }

        people.push({
            key: person.key,
            biometric_code: person.biometric_code,
            biometric_name: person.biometric_name,
            department: person.department,
            days_present: dailyRecords.length,
            incomplete_days: incompleteDays,
            total_punches: totalPunches,
            daily_records: dailyRecords
        });
    }

    return {
        date_range: { from: minDate, to: maxDate },
        total_punches: totalValidPunches,
        people
    };
}

// =========================================================================
// 1. Attendance Biometric Excel Import (Preview + Interactive Name Mapping + Commit)
// =========================================================================

router.post('/attendance/import-excel/preview', uploadAttendance.single('file'), async (req, res) => {
    const filePath = req.file ? req.file.path : null;
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'يرجى اختيار ملف إكسل الحضور والانصراف (.xls أو .xlsx)' });
        }

        const wb = xlsx.readFile(filePath, { cellDates: true });
        const sheetName = wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];
        const rows = xlsx.utils.sheet_to_json(ws, { header: 1, raw: true });

        const parsed = parseBiometricWorkbookRows(rows);

        const employees = await dbAll(`
            SELECT e.id, e.name, e.section_id, COALESCE(e.base_salary, 0) AS base_salary,
                   s.name AS section_name,
                   COALESCE(s.shift_start, '08:30') AS shift_start,
                   COALESCE(s.shift_end, '17:30') AS shift_end
            FROM employees e
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE e.is_active = 1
            ORDER BY e.name ASC
        `);

        const savedMaps = await dbAll(`SELECT * FROM employee_biometric_map`);

        const empById = new Map(employees.map(e => [Number(e.id), e]));
        const mapByCode = new Map();
        const mapByName = new Map();
        savedMaps.forEach(m => {
            if (m.biometric_code) mapByCode.set(String(m.biometric_code).trim(), Number(m.employee_id));
            if (m.biometric_name) mapByName.set(normalizeName(m.biometric_name), Number(m.employee_id));
        });

        const matchedPeople = parsed.people.map(p => {
            let matchedEmpId = null;
            let matchSource = 'unmatched';

            if (p.biometric_code && mapByCode.has(String(p.biometric_code).trim())) {
                const candidate = mapByCode.get(String(p.biometric_code).trim());
                if (empById.has(candidate)) {
                    matchedEmpId = candidate;
                    matchSource = 'saved_map';
                }
            }

            if (!matchedEmpId && p.biometric_name && mapByName.has(normalizeName(p.biometric_name))) {
                const candidate = mapByName.get(normalizeName(p.biometric_name));
                if (empById.has(candidate)) {
                    matchedEmpId = candidate;
                    matchSource = 'saved_map';
                }
            }

            if (!matchedEmpId && p.biometric_name) {
                const targetNorm = normalizeName(p.biometric_name);
                const exact = employees.find(e => normalizeName(e.name) === targetNorm);
                if (exact) {
                    matchedEmpId = Number(exact.id);
                    matchSource = 'name_match';
                }
            }

            const matchedEmp = matchedEmpId ? empById.get(matchedEmpId) : null;
            return {
                ...p,
                matched_employee_id: matchedEmpId,
                matched_employee_name: matchedEmp ? matchedEmp.name : null,
                match_source: matchSource
            };
        });

        const unmatchedCount = matchedPeople.filter(p => !p.matched_employee_id).length;

        res.json({
            file_name: req.file.originalname,
            date_range: parsed.date_range,
            total_punches: parsed.total_punches,
            unmatched_count: unmatchedCount,
            people: matchedPeople,
            employees
        });
    } catch (error) {
        console.error('Attendance Excel Preview Error:', error);
        res.status(400).json({ message: error.message || 'فشل قراءة ملف إكسل الدوامات' });
    } finally {
        if (filePath && fs.existsSync(filePath)) {
            try { fs.unlinkSync(filePath); } catch (_) {}
        }
    }
});

router.post('/attendance/import-excel/commit', async (req, res) => {
    try {
        const {
            people = [],
            date_from,
            date_to,
            grace_minutes = 5,
            weekly_off_days = [5], // Friday default
            record_absences = true,
            save_mappings = true,
            use_custom_shift = false,
            custom_shift_start = null,
            custom_shift_end = null
        } = req.body;

        if (!Array.isArray(people) || people.length === 0) {
            return res.status(400).json({ message: 'لا توجد بيانات موظفين للحفظ' });
        }

        const offDaysSet = new Set(Array.isArray(weekly_off_days) ? weekly_off_days.map(Number) : [5]);
        const grace = Math.max(0, parseInt(grace_minutes, 10) || 0);

        const employees = await dbAll(`
            SELECT e.id, e.name, e.section_id, COALESCE(e.base_salary, 0) AS base_salary,
                   s.name AS section_name,
                   COALESCE(s.shift_start, '08:30') AS shift_start,
                   COALESCE(s.shift_end, '17:30') AS shift_end
            FROM employees e
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE e.is_active = 1
        `);
        const empById = new Map(employees.map(e => [Number(e.id), e]));

        const allDates = (date_from && date_to) ? listDatesBetween(date_from, date_to) : [];
        const summary = [];
        let totalUpserted = 0;
        let totalAbsencesRecorded = 0;

        for (const item of people) {
            const empId = Number(item.employee_id);
            if (!empId || !empById.has(empId)) continue;

            const emp = empById.get(empId);
            const shiftStartStr = (use_custom_shift && custom_shift_start) ? String(custom_shift_start).slice(0, 5) : (emp.shift_start || '08:30');
            const shiftEndStr = (use_custom_shift && custom_shift_end) ? String(custom_shift_end).slice(0, 5) : (emp.shift_end || '17:30');
            const shiftStartMin = parseShiftMinutes(shiftStartStr, 8 * 60 + 30);
            const shiftEndMin = parseShiftMinutes(shiftEndStr, 17 * 60 + 30);

            // 1. Save biometric mapping permanently for future auto-matching
            if (save_mappings && (item.biometric_code || item.biometric_name)) {
                const existingMap = item.biometric_code
                    ? await dbGet(`SELECT id FROM employee_biometric_map WHERE biometric_code = ?`, [String(item.biometric_code)])
                    : await dbGet(`SELECT id FROM employee_biometric_map WHERE biometric_name = ?`, [String(item.biometric_name)]);

                if (existingMap) {
                    await dbRun(
                        `UPDATE employee_biometric_map SET employee_id = ?, biometric_name = ?, department_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                        [empId, item.biometric_name || String(item.biometric_code), item.department || '', existingMap.id]
                    );
                } else {
                    await dbRun(
                        `INSERT INTO employee_biometric_map (biometric_code, biometric_name, employee_id, department_name) VALUES (?, ?, ?, ?)`,
                        [item.biometric_code ? String(item.biometric_code) : null, item.biometric_name || String(item.biometric_code), empId, item.department || '']
                    );
                }
            }

            // 2. Load approved leave requests for this employee to exclude from absences
            const approvedLeaves = await dbAll(
                `SELECT start_date, end_date FROM leave_requests WHERE employee_id = ? AND status = 'approved'`,
                [empId]
            );
            const isOnApprovedLeave = (dStr) => approvedLeaves.some(l => l.start_date && l.end_date && dStr >= String(l.start_date).slice(0, 10) && dStr <= String(l.end_date).slice(0, 10));

            const dailyMap = new Map();
            (item.daily_records || []).forEach(dr => {
                if (dr && dr.date) dailyMap.set(dr.date, dr);
            });

            const datesToProcess = allDates.length > 0
                ? Array.from(new Set([...allDates, ...dailyMap.keys()])).sort()
                : Array.from(dailyMap.keys()).sort();

            let empPresent = 0;
            let empAbsent = 0;
            let empIncomplete = 0;
            let empLeave = 0;
            let empDelayMin = 0;
            let empEarlyMin = 0;
            let empOvertimeMin = 0;

            for (const dateStr of datesToProcess) {
                const rec = dailyMap.get(dateStr);

                if (rec) {
                    empPresent++;
                    let delayMin = 0;
                    let earlyMin = 0;
                    let overtimeMin = 0;
                    let totalHours = 0;
                    let notes = '';
                    let status = 'present';

                    if (rec.check_in_min !== null && rec.check_in_min !== undefined) {
                        const rawLate = rec.check_in_min - shiftStartMin;
                        if (rawLate > grace) {
                            delayMin = rawLate;
                            status = 'late';
                        }
                    }

                    if (rec.check_out_min !== null && rec.check_out_min !== undefined) {
                        if (rec.check_out_min < shiftEndMin) {
                            earlyMin = shiftEndMin - rec.check_out_min;
                        } else if (rec.check_out_min > shiftEndMin) {
                            overtimeMin = rec.check_out_min - shiftEndMin;
                        }
                    }

                    if (rec.check_in_min !== null && rec.check_out_min !== null && rec.check_out_min > rec.check_in_min) {
                        totalHours = Math.round(((rec.check_out_min - rec.check_in_min) / 60) * 100) / 100;
                    }

                    if (rec.missing_punch === 'checkout') {
                        empIncomplete++;
                        status = 'incomplete';
                        notes = 'بصمة ناقصة (دخول بدون انصراف)';
                    } else if (rec.missing_punch === 'checkin') {
                        empIncomplete++;
                        status = 'incomplete';
                        notes = 'بصمة ناقصة (انصراف بدون دخول)';
                    }

                    empDelayMin += delayMin;
                    empEarlyMin += earlyMin;
                    empOvertimeMin += overtimeMin;

                    const existingAtt = await dbGet(
                        `SELECT id FROM attendance WHERE employee_id = ? AND date = ?`,
                        [empId, dateStr]
                    );

                    if (existingAtt) {
                        await dbRun(`
                            UPDATE attendance
                            SET check_in = ?, check_out = ?, check_in_time = ?, check_out_time = ?,
                                status = ?, delay_minutes = ?, late_minutes = ?,
                                early_departure_minutes = ?, early_leaving_minutes = ?,
                                overtime_minutes = ?, total_hours = ?,
                                shift_start = ?, shift_end = ?, source = 'excel_biometric',
                                notes = ?, biometric_code = ?
                            WHERE id = ?
                        `, [
                            rec.check_in, rec.check_out, rec.check_in_time, rec.check_out_time,
                            status, delayMin, delayMin,
                            earlyMin, earlyMin,
                            overtimeMin, totalHours,
                            shiftStartStr, shiftEndStr, notes, item.biometric_code || null,
                            existingAtt.id
                        ]);
                    } else {
                        await dbRun(`
                            INSERT INTO attendance (
                                employee_id, date, check_in, check_out, check_in_time, check_out_time,
                                status, delay_minutes, late_minutes,
                                early_departure_minutes, early_leaving_minutes,
                                overtime_minutes, total_hours,
                                shift_start, shift_end, source, notes, biometric_code
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'excel_biometric', ?, ?)
                        `, [
                            empId, dateStr, rec.check_in, rec.check_out, rec.check_in_time, rec.check_out_time,
                            status, delayMin, delayMin,
                            earlyMin, earlyMin,
                            overtimeMin, totalHours,
                            shiftStartStr, shiftEndStr, notes, item.biometric_code || null
                        ]);
                    }
                    totalUpserted++;
                } else if (record_absences) {
                    const dow = getDayOfWeekUTC(dateStr);
                    if (offDaysSet.has(dow)) continue;

                    const onLeave = isOnApprovedLeave(dateStr);
                    const status = onLeave ? 'leave' : 'absent';
                    const notes = onLeave ? 'إجازة معتمدة' : 'غياب (مستخرج من ملف البصمة)';

                    if (onLeave) empLeave++;
                    else empAbsent++;

                    const existingAtt = await dbGet(
                        `SELECT id FROM attendance WHERE employee_id = ? AND date = ?`,
                        [empId, dateStr]
                    );

                    if (existingAtt) {
                        await dbRun(`
                            UPDATE attendance
                            SET check_in = NULL, check_out = NULL, check_in_time = NULL, check_out_time = NULL,
                                status = ?, delay_minutes = 0, late_minutes = 0,
                                early_departure_minutes = 0, early_leaving_minutes = 0,
                                overtime_minutes = 0, total_hours = 0,
                                shift_start = ?, shift_end = ?, source = 'excel_biometric',
                                notes = ?, biometric_code = ?
                            WHERE id = ?
                        `, [status, shiftStartStr, shiftEndStr, notes, item.biometric_code || null, existingAtt.id]);
                    } else {
                        await dbRun(`
                            INSERT INTO attendance (
                                employee_id, date, check_in, check_out, check_in_time, check_out_time,
                                status, delay_minutes, late_minutes,
                                early_departure_minutes, early_leaving_minutes,
                                overtime_minutes, total_hours,
                                shift_start, shift_end, source, notes, biometric_code
                            ) VALUES (?, ?, NULL, NULL, NULL, NULL, ?, 0, 0, 0, 0, 0, 0, ?, ?, 'excel_biometric', ?, ?)
                        `, [empId, dateStr, status, shiftStartStr, shiftEndStr, notes, item.biometric_code || null]);
                    }
                    totalUpserted++;

                    if (!onLeave) {
                        const existingAbs = await dbGet(
                            `SELECT id FROM absences WHERE employee_id = ? AND date = ?`,
                            [empId, dateStr]
                        );
                        if (!existingAbs) {
                            await dbRun(
                                `INSERT INTO absences (employee_id, date, reason) VALUES (?, ?, ?)`,
                                [empId, dateStr, 'غياب تلقائي من سجل البصمة']
                            );
                            totalAbsencesRecorded++;
                        }
                    }
                }
            }

            summary.push({
                employee_id: empId,
                employee_name: emp.name,
                section_name: emp.section_name || 'عام',
                present_days: empPresent,
                absent_days: empAbsent,
                leave_days: empLeave,
                incomplete_days: empIncomplete,
                total_delay_minutes: empDelayMin + empEarlyMin,
                total_overtime_minutes: empOvertimeMin
            });
        }

        res.json({
            message: `تم استيراد واعتماد سجلات الدوام بنجاح لـ ${summary.length} موظف (${totalUpserted} سجل يومي، ${totalAbsencesRecorded} غياب مسجّل)`,
            employees_count: summary.length,
            records_count: totalUpserted,
            absences_count: totalAbsencesRecorded,
            summary
        });
    } catch (error) {
        console.error('Attendance Excel Commit Error:', error);
        res.status(500).json({ message: 'حدث خطأ أثناء حفظ سجلات الدوام: ' + error.message });
    }
});

// Biometric mappings management
router.get('/hr/biometric-map', async (req, res) => {
    try {
        const rows = await dbAll(`
            SELECT m.*, e.name AS employee_name, s.name AS section_name
            FROM employee_biometric_map m
            LEFT JOIN employees e ON m.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            ORDER BY m.biometric_code ASC, m.biometric_name ASC
        `);
        res.json(rows || []);
    } catch (e) {
        res.status(500).json({ message: 'خطأ في جلب جدول ربط البصمة' });
    }
});

router.delete('/hr/biometric-map/:id', async (req, res) => {
    try {
        await dbRun(`DELETE FROM employee_biometric_map WHERE id = ?`, [req.params.id]);
        res.json({ message: 'تم حذف الربط بنجاح' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في حذف الربط' });
    }
});

// =========================================================================
// 1B. Printable Attendance Summary Report (All or Single Employee) & Shift Recalculation
// =========================================================================

function extractTimeToMinutes(timeStr, dateTimeStr) {
    let raw = timeStr ? String(timeStr).trim() : '';
    if (!raw && dateTimeStr) {
        const s = String(dateTimeStr).trim();
        const m = s.match(/(\d{1,2}):(\d{2})/);
        if (m) raw = `${m[1]}:${m[2]}`;
    }
    if (!raw) return null;
    const m = raw.match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (isNaN(hh) || isNaN(mm)) return null;
    return hh * 60 + mm;
}

function formatPunchHHMM(timeStr, dateTimeStr) {
    const mins = extractTimeToMinutes(timeStr, dateTimeStr);
    if (mins === null) return '';
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

router.get('/hr/attendance/summary-report', async (req, res) => {
    try {
        const {
            start_date,
            end_date,
            employee_id,
            shift_mode = 'section',
            shift_start,
            shift_end,
            grace_minutes = '5',
            overtime_multiplier = '1.5'
        } = req.query;

        const parsedOtMult = parseFloat(overtime_multiplier);
        const otMultiplier = (!isNaN(parsedOtMult) && parsedOtMult >= 0.5 && parsedOtMult <= 5) ? parsedOtMult : 1.5;

        // Detect available date range in attendance table for smart defaults
        const rangeRow = await dbGet(`SELECT MIN(date) AS min_date, MAX(date) AS max_date FROM attendance`);
        const today = new Date();
        const fallbackFrom = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
        const fallbackTo = today.toISOString().slice(0, 10);

        let dateFrom = start_date && /^\d{4}-\d{2}-\d{2}$/.test(start_date) ? start_date : null;
        let dateTo = end_date && /^\d{4}-\d{2}-\d{2}$/.test(end_date) ? end_date : null;

        if (!dateFrom || !dateTo) {
            if (rangeRow && rangeRow.max_date) {
                const maxYm = String(rangeRow.max_date).slice(0, 7);
                const [y, m] = maxYm.split('-').map(Number);
                const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
                dateFrom = dateFrom || `${maxYm}-01`;
                dateTo = dateTo || `${maxYm}-${String(lastDay).padStart(2, '0')}`;
            } else {
                dateFrom = dateFrom || fallbackFrom;
                dateTo = dateTo || fallbackTo;
            }
        }

        const isCustomShift = shift_mode === 'custom' && shift_start && shift_end;
        const customStartStr = isCustomShift ? String(shift_start).slice(0, 5) : null;
        const customEndStr = isCustomShift ? String(shift_end).slice(0, 5) : null;
        const customStartMin = isCustomShift ? parseShiftMinutes(customStartStr, 8 * 60 + 30) : null;
        const customEndMin = isCustomShift ? parseShiftMinutes(customEndStr, 17 * 60 + 30) : null;
        const grace = Math.max(0, parseInt(grace_minutes, 10) || 0);

        const singleEmpId = employee_id && employee_id !== 'all' ? Number(employee_id) : null;

        let empSql = `
            SELECT e.id, e.name, e.section_id, COALESCE(e.base_salary, 0) AS base_salary,
                   s.name AS section_name,
                   COALESCE(s.shift_start, '08:30') AS shift_start,
                   COALESCE(s.shift_end, '17:30') AS shift_end
            FROM employees e
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE e.is_active = 1
        `;
        const empParams = [];
        if (singleEmpId) {
            empSql += ' AND e.id = ?';
            empParams.push(singleEmpId);
        }
        empSql += ' ORDER BY e.name ASC';
        const employees = await dbAll(empSql, empParams);

        let attSql = `SELECT * FROM attendance WHERE date >= ? AND date <= ?`;
        const attParams = [dateFrom, dateTo];
        if (singleEmpId) {
            attSql += ' AND employee_id = ?';
            attParams.push(singleEmpId);
        }
        attSql += ' ORDER BY date ASC';
        const attRows = await dbAll(attSql, attParams);

        let absSql = `SELECT * FROM absences WHERE date >= ? AND date <= ?`;
        const absParams = [dateFrom, dateTo];
        if (singleEmpId) {
            absSql += ' AND employee_id = ?';
            absParams.push(singleEmpId);
        }
        absSql += ' ORDER BY date ASC';
        const absRows = await dbAll(absSql, absParams);

        const attByEmp = new Map();
        (attRows || []).forEach(r => {
            const eid = Number(r.employee_id);
            if (!attByEmp.has(eid)) attByEmp.set(eid, []);
            attByEmp.get(eid).push(r);
        });
        const absByEmp = new Map();
        (absRows || []).forEach(r => {
            const eid = Number(r.employee_id);
            if (!absByEmp.has(eid)) absByEmp.set(eid, []);
            absByEmp.get(eid).push(r);
        });

        const employeeSummaries = [];
        const totals = {
            employees_count: 0,
            present_days: 0,
            absent_days: 0,
            leave_days: 0,
            incomplete_days: 0,
            total_hours: 0,
            delay_minutes: 0,
            early_minutes: 0,
            total_delay_minutes: 0,
            overtime_minutes: 0,
            delay_deduction: 0,
            overtime_bonus: 0,
            net_financial_impact: 0
        };

        for (const emp of employees) {
            const eid = Number(emp.id);
            const empAtt = attByEmp.get(eid) || [];
            const empAbs = absByEmp.get(eid) || [];
            // In "all employees" mode, include employees who have at least one record in range
            if (!singleEmpId && empAtt.length === 0 && empAbs.length === 0) continue;

            const effShiftStart = isCustomShift ? customStartStr : (emp.shift_start || '08:30');
            const effShiftEnd = isCustomShift ? customEndStr : (emp.shift_end || '17:30');
            const effStartMin = isCustomShift ? customStartMin : parseShiftMinutes(effShiftStart, 8 * 60 + 30);
            const effEndMin = isCustomShift ? customEndMin : parseShiftMinutes(effShiftEnd, 17 * 60 + 30);

            let presentDays = 0;
            let absentDays = 0;
            let leaveDays = 0;
            let incompleteDays = 0;
            let totalHours = 0;
            let delayMinSum = 0;
            let earlyMinSum = 0;
            let overtimeMinSum = 0;

            const seenDates = new Set();
            const dailyRows = [];

            for (const a of empAtt) {
                const dateStr = String(a.date || '').slice(0, 10);
                seenDates.add(dateStr);

                if (a.status === 'absent') {
                    absentDays++;
                    dailyRows.push({
                        date: dateStr,
                        check_in: '',
                        check_out: '',
                        total_hours: 0,
                        delay_minutes: 0,
                        early_minutes: 0,
                        total_delay_minutes: 0,
                        overtime_minutes: 0,
                        status: 'absent',
                        notes: a.notes || 'غياب'
                    });
                    continue;
                }
                if (a.status === 'leave') {
                    leaveDays++;
                    dailyRows.push({
                        date: dateStr,
                        check_in: '',
                        check_out: '',
                        total_hours: 0,
                        delay_minutes: 0,
                        early_minutes: 0,
                        total_delay_minutes: 0,
                        overtime_minutes: 0,
                        status: 'leave',
                        notes: a.notes || 'إجازة معتمدة'
                    });
                    continue;
                }

                presentDays++;
                const ciMin = extractTimeToMinutes(a.check_in_time, a.check_in);
                const coMin = extractTimeToMinutes(a.check_out_time, a.check_out);
                const ciDisp = formatPunchHHMM(a.check_in_time, a.check_in);
                const coDisp = formatPunchHHMM(a.check_out_time, a.check_out);

                let dDelay = 0;
                let dEarly = 0;
                let dOt = 0;
                let dHours = Number(a.total_hours || 0);
                let dStatus = a.status || 'present';

                if (isCustomShift) {
                    if (ciMin !== null) {
                        const rawLate = ciMin - effStartMin;
                        if (rawLate > grace) dDelay = rawLate;
                    }
                    if (coMin !== null) {
                        if (coMin < effEndMin) dEarly = effEndMin - coMin;
                        else if (coMin > effEndMin) dOt = coMin - effEndMin;
                    }
                    if (ciMin !== null && coMin !== null && coMin > ciMin) {
                        dHours = Math.round(((coMin - ciMin) / 60) * 100) / 100;
                    }
                    if (a.status === 'incomplete' || (ciMin !== null && coMin === null) || (ciMin === null && coMin !== null)) {
                        dStatus = 'incomplete';
                    } else if (dDelay > 0) {
                        dStatus = 'late';
                    } else {
                        dStatus = 'present';
                    }
                } else {
                    dDelay = Number(a.delay_minutes || a.late_minutes || 0);
                    dEarly = Number(a.early_departure_minutes || a.early_leaving_minutes || 0);
                    dOt = Number(a.overtime_minutes || 0);
                }

                if (dStatus === 'incomplete') incompleteDays++;
                totalHours += dHours;
                delayMinSum += dDelay;
                earlyMinSum += dEarly;
                overtimeMinSum += dOt;

                dailyRows.push({
                    date: dateStr,
                    check_in: ciDisp,
                    check_out: coDisp,
                    total_hours: Math.round(dHours * 100) / 100,
                    delay_minutes: dDelay,
                    early_minutes: dEarly,
                    total_delay_minutes: dDelay + dEarly,
                    overtime_minutes: dOt,
                    status: dStatus,
                    notes: a.notes || ''
                });
            }

            // Include manual absences not already represented in attendance table
            for (const ab of empAbs) {
                const dateStr = String(ab.date || '').slice(0, 10);
                if (dateStr && !seenDates.has(dateStr)) {
                    absentDays++;
                    dailyRows.push({
                        date: dateStr,
                        check_in: '',
                        check_out: '',
                        total_hours: 0,
                        delay_minutes: 0,
                        early_minutes: 0,
                        total_delay_minutes: 0,
                        overtime_minutes: 0,
                        status: 'absent',
                        notes: ab.reason || 'غياب مسجّل'
                    });
                }
            }

            dailyRows.sort((x, y) => x.date.localeCompare(y.date));

            const totalDelayMin = delayMinSum + earlyMinSum;
            const baseSalary = Number(emp.base_salary || 0);
            const hourlyRate = baseSalary > 0 ? baseSalary / 240 : 0;
            const delayDeduction = Math.round(((totalDelayMin / 60) * hourlyRate) * 100) / 100;
            const overtimeBonus = Math.round(((overtimeMinSum / 60) * hourlyRate * otMultiplier) * 100) / 100;
            const netImpact = Math.round((overtimeBonus - delayDeduction) * 100) / 100;

            employeeSummaries.push({
                employee_id: eid,
                employee_name: emp.name,
                section_name: emp.section_name || 'عام',
                base_salary: baseSalary,
                shift_start: effShiftStart,
                shift_end: effShiftEnd,
                present_days: presentDays,
                absent_days: absentDays,
                leave_days: leaveDays,
                incomplete_days: incompleteDays,
                total_hours: Math.round(totalHours * 100) / 100,
                delay_minutes: delayMinSum,
                early_minutes: earlyMinSum,
                total_delay_minutes: totalDelayMin,
                total_delay_hours: Math.round((totalDelayMin / 60) * 100) / 100,
                overtime_minutes: overtimeMinSum,
                total_overtime_hours: Math.round((overtimeMinSum / 60) * 100) / 100,
                delay_deduction: delayDeduction,
                overtime_bonus: overtimeBonus,
                net_financial_impact: netImpact,
                daily_rows: dailyRows
            });

            totals.employees_count++;
            totals.present_days += presentDays;
            totals.absent_days += absentDays;
            totals.leave_days += leaveDays;
            totals.incomplete_days += incompleteDays;
            totals.total_hours += totalHours;
            totals.delay_minutes += delayMinSum;
            totals.early_minutes += earlyMinSum;
            totals.total_delay_minutes += totalDelayMin;
            totals.overtime_minutes += overtimeMinSum;
            totals.delay_deduction += delayDeduction;
            totals.overtime_bonus += overtimeBonus;
            totals.net_financial_impact += netImpact;
        }

        totals.total_hours = Math.round(totals.total_hours * 100) / 100;
        totals.delay_deduction = Math.round(totals.delay_deduction * 100) / 100;
        totals.overtime_bonus = Math.round(totals.overtime_bonus * 100) / 100;
        totals.net_financial_impact = Math.round(totals.net_financial_impact * 100) / 100;
        totals.total_delay_hours = Math.round((totals.total_delay_minutes / 60) * 100) / 100;
        totals.total_overtime_hours = Math.round((totals.overtime_minutes / 60) * 100) / 100;

        res.json({
            period: { start_date: dateFrom, end_date: dateTo },
            available_range: {
                min_date: rangeRow?.min_date ? String(rangeRow.min_date).slice(0, 10) : null,
                max_date: rangeRow?.max_date ? String(rangeRow.max_date).slice(0, 10) : null
            },
            shift_settings: {
                shift_mode: isCustomShift ? 'custom' : 'section',
                shift_start: customStartStr || '08:30',
                shift_end: customEndStr || '17:30',
                grace_minutes: grace,
                overtime_multiplier: otMultiplier
            },
            single_employee_id: singleEmpId,
            totals,
            employees: employeeSummaries
        });
    } catch (e) {
        console.error('Attendance Summary Report Error:', e);
        res.status(500).json({ message: 'خطأ في تجهيز ملخص تقرير الحضور والانصراف' });
    }
});

router.post('/hr/attendance/recalculate', async (req, res) => {
    try {
        const {
            start_date,
            end_date,
            employee_id,
            shift_start,
            shift_end,
            grace_minutes = 5
        } = req.body;

        if (!start_date || !end_date || !shift_start || !shift_end) {
            return res.status(400).json({ message: 'يرجى تحديد الفترة ووقت بداية ونهاية الدوام' });
        }

        const startStr = String(shift_start).slice(0, 5);
        const endStr = String(shift_end).slice(0, 5);
        const startMin = parseShiftMinutes(startStr, 8 * 60 + 30);
        const endMin = parseShiftMinutes(endStr, 17 * 60 + 30);
        const grace = Math.max(0, parseInt(grace_minutes, 10) || 0);

        let sql = `SELECT * FROM attendance WHERE date >= ? AND date <= ? AND status NOT IN ('absent', 'leave')`;
        const params = [start_date, end_date];
        if (employee_id && employee_id !== 'all') {
            sql += ' AND employee_id = ?';
            params.push(Number(employee_id));
        }
        const rows = await dbAll(sql, params);

        let updatedCount = 0;
        for (const a of rows || []) {
            const ciMin = extractTimeToMinutes(a.check_in_time, a.check_in);
            const coMin = extractTimeToMinutes(a.check_out_time, a.check_out);

            let delayMin = 0;
            let earlyMin = 0;
            let overtimeMin = 0;
            let totalHours = Number(a.total_hours || 0);

            if (ciMin !== null) {
                const rawLate = ciMin - startMin;
                if (rawLate > grace) delayMin = rawLate;
            }
            if (coMin !== null) {
                if (coMin < endMin) earlyMin = endMin - coMin;
                else if (coMin > endMin) overtimeMin = coMin - endMin;
            }
            if (ciMin !== null && coMin !== null && coMin > ciMin) {
                totalHours = Math.round(((coMin - ciMin) / 60) * 100) / 100;
            }

            let status = 'present';
            if (a.status === 'incomplete' || (ciMin !== null && coMin === null) || (ciMin === null && coMin !== null)) {
                status = 'incomplete';
            } else if (delayMin > 0) {
                status = 'late';
            }

            await dbRun(`
                UPDATE attendance
                SET delay_minutes = ?, late_minutes = ?,
                    early_departure_minutes = ?, early_leaving_minutes = ?,
                    overtime_minutes = ?, total_hours = ?,
                    shift_start = ?, shift_end = ?, status = ?
                WHERE id = ?
            `, [delayMin, delayMin, earlyMin, earlyMin, overtimeMin, totalHours, startStr, endStr, status, a.id]);
            updatedCount++;
        }

        res.json({
            message: `تم إعادة احتساب وحفظ ${updatedCount} سجل دوام على الوقت (${startStr} - ${endStr}) بنجاح`,
            updated_count: updatedCount
        });
    } catch (e) {
        console.error('Recalculate Attendance Error:', e);
        res.status(500).json({ message: 'خطأ في إعادة احتساب سجلات الدوام' });
    }
});

// =========================================================================
// 2. HR Summary & 360° Employee Profile
// =========================================================================

router.get('/hr/summary', async (req, res) => {
    try {
        const discRow = await dbGet(`SELECT COUNT(*) AS cnt FROM hr_disciplinary_records WHERE record_type != 'praise'`);
        const praiseRow = await dbGet(`SELECT COUNT(*) AS cnt FROM hr_disciplinary_records WHERE record_type = 'praise'`);
        const annRow = await dbGet(`SELECT COUNT(*) AS cnt FROM hr_announcements WHERE is_active = 1`);
        const custRow = await dbGet(`SELECT COUNT(*) AS cnt FROM hr_custody_items WHERE status = 'assigned'`);
        const bioRow = await dbGet(`SELECT COUNT(*) AS cnt FROM employee_biometric_map`);

        const docsWithExpiry = await dbAll(`
            SELECT ed.id, ed.employee_id, ed.document_type, ed.title, ed.expiry_date, e.name AS employee_name
            FROM employee_documents ed
            JOIN employees e ON ed.employee_id = e.id
            WHERE ed.expiry_date IS NOT NULL AND ed.expiry_date != '' AND e.is_active = 1
        `);

        const now = new Date();
        let expiredDocs = 0;
        let expiringSoonDocs = 0;
        docsWithExpiry.forEach(d => {
            const exp = new Date(d.expiry_date);
            if (isNaN(exp.getTime())) return;
            const diffDays = Math.ceil((exp - now) / (1000 * 60 * 60 * 24));
            if (diffDays < 0) expiredDocs++;
            else if (diffDays <= 60) expiringSoonDocs++;
        });

        res.json({
            disciplinary_count: Number(discRow?.cnt || 0),
            praise_count: Number(praiseRow?.cnt || 0),
            announcements_count: Number(annRow?.cnt || 0),
            active_custody_count: Number(custRow?.cnt || 0),
            biometric_mappings_count: Number(bioRow?.cnt || 0),
            expired_docs_count: expiredDocs,
            expiring_soon_docs_count: expiringSoonDocs,
            alerts_total: expiredDocs + expiringSoonDocs
        });
    } catch (e) {
        console.error('HR Summary Error:', e);
        res.status(500).json({ message: 'خطأ في جلب ملخص الموارد البشرية' });
    }
});

router.get('/hr/employee/:id/profile', async (req, res) => {
    const empId = Number(req.params.id);
    const requestedMonth = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month.trim())
        ? req.query.month.trim()
        : null;
    try {
        const employee = await dbGet(`
            SELECT e.*, s.name AS section_name,
                   COALESCE(s.shift_start, '08:30') AS shift_start,
                   COALESCE(s.shift_end, '17:30') AS shift_end
            FROM employees e
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE e.id = ?
        `, [empId]);

        if (!employee) return res.status(404).json({ message: 'الموظف غير موجود' });

        // Collect all months that have attendance or absence records for this employee (SQLite & MySQL compatible)
        const attDateRows = await dbAll(`SELECT date FROM attendance WHERE employee_id = ? ORDER BY date DESC`, [empId]);
        const absDateRows = await dbAll(`SELECT date FROM absences WHERE employee_id = ? ORDER BY date DESC`, [empId]);
        const monthSet = new Set();
        (attDateRows || []).forEach(r => { if (r.date && String(r.date).length >= 7) monthSet.add(String(r.date).slice(0, 7)); });
        (absDateRows || []).forEach(r => { if (r.date && String(r.date).length >= 7) monthSet.add(String(r.date).slice(0, 7)); });
        const availableMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

        const currentMonth = new Date().toISOString().slice(0, 7);
        const activeMonth = requestedMonth || (availableMonths.length > 0 ? availableMonths[0] : currentMonth);
        const monthLike = `${activeMonth}-%`;

        const attendance = await dbAll(`
            SELECT * FROM attendance
            WHERE employee_id = ? AND date LIKE ?
            ORDER BY date DESC
        `, [empId, monthLike]);

        const absences = await dbAll(`
            SELECT * FROM absences
            WHERE employee_id = ? AND date LIKE ?
            ORDER BY date DESC
        `, [empId, monthLike]);

        const disciplinary = await dbAll(`
            SELECT * FROM hr_disciplinary_records
            WHERE employee_id = ?
            ORDER BY incident_date DESC, created_at DESC
        `, [empId]);

        const custody = await dbAll(`
            SELECT * FROM hr_custody_items
            WHERE employee_id = ?
            ORDER BY created_at DESC
        `, [empId]);

        const documents = await dbAll(`
            SELECT * FROM employee_documents
            WHERE employee_id = ?
            ORDER BY created_at DESC
        `, [empId]);

        const leaves = await dbAll(`
            SELECT * FROM leave_requests
            WHERE employee_id = ?
            ORDER BY created_at DESC
            LIMIT 30
        `, [empId]);

        const biometric = await dbAll(`
            SELECT * FROM employee_biometric_map WHERE employee_id = ?
        `, [empId]);

        // Compute aggregate attendance KPIs for activeMonth
        let totalDelayMin = 0;
        let totalOvertimeMin = 0;
        let absentDays = 0;
        let leaveDays = 0;
        let presentDays = 0;
        let incompleteDays = 0;

        const attDatesSet = new Set();
        (attendance || []).forEach(a => {
            const dKey = String(a.date || '').slice(0, 10);
            if (dKey) attDatesSet.add(dKey);
            if (a.status === 'absent') {
                absentDays++;
            } else if (a.status === 'leave') {
                leaveDays++;
            } else {
                presentDays++;
                if (a.status === 'incomplete') incompleteDays++;
                totalDelayMin += Number(a.delay_minutes || a.late_minutes || 0) + Number(a.early_departure_minutes || 0);
                totalOvertimeMin += Number(a.overtime_minutes || 0);
            }
        });

        // Include manual absences not already represented in attendance table
        (absences || []).forEach(ab => {
            const dKey = String(ab.date || '').slice(0, 10);
            if (dKey && !attDatesSet.has(dKey)) {
                absentDays++;
            }
        });

        const parsedProfOtMult = parseFloat(req.query.overtime_multiplier);
        const profOtMult = (!isNaN(parsedProfOtMult) && parsedProfOtMult >= 0.5 && parsedProfOtMult <= 5) ? parsedProfOtMult : 1.5;
        const baseSalary = Number(employee.base_salary || 0);
        const hourlyRate = baseSalary > 0 ? baseSalary / 240 : 0;
        const delayDeduction = Math.round(((totalDelayMin / 60) * hourlyRate) * 100) / 100;
        const overtimeBonus = Math.round(((totalOvertimeMin / 60) * hourlyRate * profOtMult) * 100) / 100;

        res.json({
            employee,
            biometric,
            active_month: activeMonth,
            available_months: availableMonths,
            has_attendance_records: (attendance || []).length > 0 || (absences || []).length > 0,
            attendance_summary: {
                month: activeMonth,
                overtime_multiplier: profOtMult,
                present_days: presentDays,
                absent_days: absentDays,
                leave_days: leaveDays,
                incomplete_days: incompleteDays,
                total_delay_minutes: totalDelayMin,
                total_overtime_minutes: totalOvertimeMin,
                total_delay_hours: Math.round((totalDelayMin / 60) * 100) / 100,
                total_overtime_hours: Math.round((totalOvertimeMin / 60) * 100) / 100,
                delay_deduction: delayDeduction,
                overtime_bonus: overtimeBonus,
                net_financial_impact: Math.round((overtimeBonus - delayDeduction) * 100) / 100
            },
            attendance,
            absences,
            disciplinary,
            custody,
            documents,
            leaves
        });
    } catch (e) {
        console.error('HR Profile Error:', e);
        res.status(500).json({ message: 'خطأ في جلب ملف الموظف' });
    }
});

// =========================================================================
// 3. Disciplinary Records (Warnings, Notices, Violations, Praise)
// =========================================================================

router.get('/hr/disciplinary', async (req, res) => {
    const { employee_id, record_type } = req.query;
    try {
        let sql = `
            SELECT d.*, e.name AS employee_name, s.name AS section_name
            FROM hr_disciplinary_records d
            JOIN employees e ON d.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE 1=1
        `;
        const params = [];
        if (employee_id) {
            sql += ' AND d.employee_id = ?';
            params.push(employee_id);
        }
        if (record_type && record_type !== 'all') {
            sql += ' AND d.record_type = ?';
            params.push(record_type);
        }
        sql += ' ORDER BY d.incident_date DESC, d.created_at DESC';
        const rows = await dbAll(sql, params);
        res.json(rows || []);
    } catch (e) {
        console.error('Fetch Disciplinary Error:', e);
        res.status(500).json({ message: 'خطأ في جلب سجل الانضباط' });
    }
});

router.post('/hr/disciplinary', async (req, res) => {
    try {
        const { employee_id, record_type, severity, title, reason, action_taken, incident_date, created_by } = req.body;
        if (!employee_id || !title) {
            return res.status(400).json({ message: 'يرجى تحديد الموظف وعنوان السجل' });
        }

        const dateVal = incident_date || new Date().toISOString().slice(0, 10);
        const typeVal = record_type || 'warning';

        const result = await dbRun(`
            INSERT INTO hr_disciplinary_records (employee_id, record_type, severity, title, reason, action_taken, incident_date, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [employee_id, typeVal, severity || 'medium', title, reason || '', action_taken || '', dateVal, created_by || 'المدير العام']);

        // Notify the employee in real time
        const typeLabels = {
            warning: 'إنذار إداري',
            notice: 'لفت نظر',
            violation: 'مخالفة إدارية',
            deduction: 'جزاء إداري',
            praise: 'إشادة وتقدير'
        };
        const notifTitle = typeLabels[typeVal] || 'إشعار إداري';
        const notifType = typeVal === 'praise' ? 'success' : 'warning';
        await dbRun(`
            INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
            VALUES ('employee', ?, ?, ?, ?)
        `, [employee_id, notifTitle, `${title}${reason ? ' - ' + reason : ''}`, notifType]);

        res.json({ message: 'تم حفظ السجل الإداري وإشعار الموظف بنجاح', id: result.lastID });
    } catch (e) {
        console.error('Create Disciplinary Error:', e);
        res.status(500).json({ message: 'خطأ في حفظ السجل الإداري' });
    }
});

router.put('/hr/disciplinary/:id/acknowledge', async (req, res) => {
    try {
        await dbRun(`
            UPDATE hr_disciplinary_records
            SET acknowledged = 1, acknowledged_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [req.params.id]);
        res.json({ message: 'تم تأكيد الاطلاع بنجاح' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في تأكيد الاطلاع' });
    }
});

router.delete('/hr/disciplinary/:id', async (req, res) => {
    try {
        await dbRun(`DELETE FROM hr_disciplinary_records WHERE id = ?`, [req.params.id]);
        res.json({ message: 'تم حذف السجل بنجاح' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في حذف السجل' });
    }
});

// =========================================================================
// 4. Administrative Announcements & Read Acknowledgements
// =========================================================================

router.get('/hr/announcements', async (req, res) => {
    const { employee_id } = req.query;
    try {
        if (employee_id) {
            const emp = await dbGet(`SELECT id, section_id FROM employees WHERE id = ?`, [employee_id]);
            if (!emp) return res.json([]);
            const rows = await dbAll(`
                SELECT a.*, s.name AS target_section_name,
                       CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END AS is_read,
                       r.read_at
                FROM hr_announcements a
                LEFT JOIN sections s ON a.target_section_id = s.id
                LEFT JOIN hr_announcement_reads r ON r.announcement_id = a.id AND r.employee_id = ?
                WHERE a.is_active = 1
                  AND (a.target_section_id IS NULL OR a.target_section_id = 0 OR a.target_section_id = ?)
                ORDER BY a.created_at DESC
            `, [emp.id, emp.section_id || 0]);
            return res.json(rows || []);
        }

        const announcements = await dbAll(`
            SELECT a.*, s.name AS target_section_name
            FROM hr_announcements a
            LEFT JOIN sections s ON a.target_section_id = s.id
            WHERE a.is_active = 1
            ORDER BY a.created_at DESC
        `);

        const activeEmployees = await dbAll(`SELECT id, name, section_id FROM employees WHERE is_active = 1`);
        const allReads = await dbAll(`
            SELECT r.announcement_id, r.employee_id, r.read_at, e.name AS employee_name
            FROM hr_announcement_reads r
            JOIN employees e ON r.employee_id = e.id
        `);

        const result = (announcements || []).map(a => {
            const targetEmps = (a.target_section_id && Number(a.target_section_id) > 0)
                ? activeEmployees.filter(e => Number(e.section_id) === Number(a.target_section_id))
                : activeEmployees;
            const reads = allReads.filter(r => Number(r.announcement_id) === Number(a.id));
            const readIds = new Set(reads.map(r => Number(r.employee_id)));
            const unreadNames = targetEmps.filter(e => !readIds.has(Number(e.id))).map(e => e.name);
            return {
                ...a,
                target_count: targetEmps.length,
                read_count: reads.length,
                readers: reads,
                unread_names: unreadNames
            };
        });

        res.json(result);
    } catch (e) {
        console.error('Fetch Announcements Error:', e);
        res.status(500).json({ message: 'خطأ في جلب التعميمات الإدارية' });
    }
});

router.post('/hr/announcements', async (req, res) => {
    try {
        const { title, body, target_section_id, priority, created_by } = req.body;
        if (!title || !body) {
            return res.status(400).json({ message: 'عنوان ونص التعميم مطلوبان' });
        }
        const secId = target_section_id && Number(target_section_id) > 0 ? Number(target_section_id) : null;
        const result = await dbRun(`
            INSERT INTO hr_announcements (title, body, target_section_id, priority, created_by)
            VALUES (?, ?, ?, ?, ?)
        `, [title, body, secId, priority || 'normal', created_by || 'الإدارة']);

        // Push notification to targeted employees
        const targetEmps = secId
            ? await dbAll(`SELECT id FROM employees WHERE is_active = 1 AND section_id = ?`, [secId])
            : await dbAll(`SELECT id FROM employees WHERE is_active = 1`);

        for (const emp of targetEmps) {
            await dbRun(`
                INSERT INTO sys_notifications (recipient_type, recipient_id, title, message, type)
                VALUES ('employee', ?, ?, ?, ?)
            `, [emp.id, 'تعميم إداري جديد', title, priority === 'urgent' ? 'warning' : 'info']);
        }

        res.json({ message: `تم نشر التعميم وإشعار ${targetEmps.length} موظف`, id: result.lastID });
    } catch (e) {
        console.error('Create Announcement Error:', e);
        res.status(500).json({ message: 'خطأ في نشر التعميم' });
    }
});

router.post('/hr/announcements/:id/read', async (req, res) => {
    try {
        const annId = Number(req.params.id);
        const empId = Number(req.body.employee_id);
        if (!annId || !empId) return res.status(400).json({ message: 'معرف التعميم والموظف مطلوبان' });

        const existing = await dbGet(
            `SELECT id FROM hr_announcement_reads WHERE announcement_id = ? AND employee_id = ?`,
            [annId, empId]
        );
        if (!existing) {
            await dbRun(
                `INSERT INTO hr_announcement_reads (announcement_id, employee_id) VALUES (?, ?)`,
                [annId, empId]
            );
        }
        res.json({ message: 'تم تأكيد قراءة التعميم' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في تسجيل القراءة' });
    }
});

router.delete('/hr/announcements/:id', async (req, res) => {
    try {
        await dbRun(`DELETE FROM hr_announcements WHERE id = ?`, [req.params.id]);
        res.json({ message: 'تم حذف التعميم بنجاح' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في حذف التعميم' });
    }
});

// =========================================================================
// 5. Tools & Assets Custody Management
// =========================================================================

router.get('/hr/custody', async (req, res) => {
    const { employee_id, status } = req.query;
    try {
        let sql = `
            SELECT c.*, e.name AS employee_name, s.name AS section_name
            FROM hr_custody_items c
            JOIN employees e ON c.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE 1=1
        `;
        const params = [];
        if (employee_id) {
            sql += ' AND c.employee_id = ?';
            params.push(employee_id);
        }
        if (status && status !== 'all') {
            sql += ' AND c.status = ?';
            params.push(status);
        }
        sql += ' ORDER BY c.created_at DESC';
        const rows = await dbAll(sql, params);
        res.json(rows || []);
    } catch (e) {
        res.status(500).json({ message: 'خطأ في جلب سجل العُهد' });
    }
});

router.post('/hr/custody', async (req, res) => {
    try {
        const { employee_id, item_name, item_category, serial_number, condition_note, handed_date, notes } = req.body;
        if (!employee_id || !item_name) {
            return res.status(400).json({ message: 'يرجى تحديد الموظف واسم العهدة' });
        }
        const dateVal = handed_date || new Date().toISOString().slice(0, 10);
        const result = await dbRun(`
            INSERT INTO hr_custody_items (employee_id, item_name, item_category, serial_number, condition_note, handed_date, status, notes)
            VALUES (?, ?, ?, ?, ?, ?, 'assigned', ?)
        `, [employee_id, item_name, item_category || 'tools', serial_number || '', condition_note || 'سليمة', dateVal, notes || '']);

        res.json({ message: 'تم تسجيل العهدة بنجاح', id: result.lastID });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في تسجيل العهدة' });
    }
});

router.put('/hr/custody/:id', async (req, res) => {
    try {
        const { status, returned_date, condition_note, notes } = req.body;
        const retDate = status === 'returned' ? (returned_date || new Date().toISOString().slice(0, 10)) : (returned_date || null);
        await dbRun(`
            UPDATE hr_custody_items
            SET status = COALESCE(?, status),
                returned_date = ?,
                condition_note = COALESCE(?, condition_note),
                notes = COALESCE(?, notes)
            WHERE id = ?
        `, [status || null, retDate, condition_note || null, notes || null, req.params.id]);
        res.json({ message: 'تم تحديث حالة العهدة بنجاح' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في تحديث العهدة' });
    }
});

router.delete('/hr/custody/:id', async (req, res) => {
    try {
        await dbRun(`DELETE FROM hr_custody_items WHERE id = ?`, [req.params.id]);
        res.json({ message: 'تم حذف العهدة بنجاح' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في حذف العهدة' });
    }
});

// =========================================================================
// 6. Documents Expiry Tracking & Alerts
// =========================================================================

router.get('/hr/documents/expiring', async (req, res) => {
    try {
        const docs = await dbAll(`
            SELECT ed.*, e.name AS employee_name, s.name AS section_name
            FROM employee_documents ed
            JOIN employees e ON ed.employee_id = e.id
            LEFT JOIN sections s ON e.section_id = s.id
            WHERE e.is_active = 1
            ORDER BY
                CASE WHEN ed.expiry_date IS NULL OR ed.expiry_date = '' THEN 1 ELSE 0 END ASC,
                ed.expiry_date ASC,
                ed.created_at DESC
        `);

        const now = new Date();
        const enriched = (docs || []).map(d => {
            let days_remaining = null;
            let expiry_status = 'none';
            if (d.expiry_date) {
                const exp = new Date(d.expiry_date);
                if (!isNaN(exp.getTime())) {
                    days_remaining = Math.ceil((exp - now) / (1000 * 60 * 60 * 24));
                    if (days_remaining < 0) expiry_status = 'expired';
                    else if (days_remaining <= 15) expiry_status = 'critical';
                    else if (days_remaining <= 60) expiry_status = 'soon';
                    else expiry_status = 'valid';
                }
            }
            return { ...d, days_remaining, expiry_status };
        });

        res.json(enriched);
    } catch (e) {
        console.error('Fetch Expiring Docs Error:', e);
        res.status(500).json({ message: 'خطأ في جلب وثائق الموظفين' });
    }
});

router.put('/hr/documents/:id/expiry', async (req, res) => {
    try {
        const { expiry_date } = req.body;
        await dbRun(
            `UPDATE employee_documents SET expiry_date = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [expiry_date || null, req.params.id]
        );
        res.json({ message: 'تم تحديث تاريخ انتهاء الوثيقة بنجاح' });
    } catch (e) {
        res.status(500).json({ message: 'خطأ في تحديث تاريخ الانتهاء' });
    }
});

module.exports = { router, parseBiometricWorkbookRows, parsePunchDateTime };
