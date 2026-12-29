/**
 * briefcase Workshop Manager - Admin Dashboard Logic
 * Modularized and optimized for performance & maintainability.
 */

// ==========================================
// <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 2.5A9 9 0 0 1 21.5 9H15z"/></svg> Global State
// ==========================================
let employees = [];
let sections = [];
let banks = [];
let charts = {};
let unreadCounts = {};
let selectedSectionFilter = 'all';
// Sections start folded (native-app style); only sections the manager opened stay open.
let openSections = new Set();
try { openSections = new Set(JSON.parse(localStorage.getItem('adminOpenSections') || '[]')); } catch (e) { openSections = new Set(); }
function saveOpenSections() {
    try { localStorage.setItem('adminOpenSections', JSON.stringify(Array.from(openSections))); } catch (e) { }
}
function sectionIconSvg(name) {
    const n = String(name || '');
    const paths = {
        mech: '<path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/>',
        elec: '<path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/>',
        inspect: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path d="m8.5 11 2 2 3.5-4"/>',
        reception: '<path d="M4 17h16"/><path d="M12 7a6 6 0 0 1 6 6v4H6v-4a6 6 0 0 1 6-6z"/><path d="M12 7V5"/><circle cx="12" cy="4" r="1"/>',
        parts: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
        admin: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/>',
        lathe: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.2 2.2M16.9 16.9l2.2 2.2M19.1 4.9l-2.2 2.2M7.1 16.9l-2.2 2.2"/>',
        fluid: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
        layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>'
    };
    let key = 'layers';
    if (/مكانيكا|ميكانيكا|ميكانيك/.test(n)) key = 'mech';
    else if (/كهرباء|كهربائي/.test(n)) key = 'elec';
    else if (/كشف|فحص/.test(n)) key = 'inspect';
    else if (/استقبال/.test(n)) key = 'reception';
    else if (/قطع|مستودع|مندوب/.test(n)) key = 'parts';
    else if (/إدار|مكتب|محاسب/.test(n)) key = 'admin';
    else if (/مخرطة/.test(n)) key = 'lathe';
    else if (/محاليل|زيوت/.test(n)) key = 'fluid';
    return { key, svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[key]}</svg>` };
}

// ==========================================
// 🚀 Application Core Init
// ==========================================
async function init() {
    checkAuth();
    initAdminTheme();
    initPrivacyBlur();
    initSidebarCollapseState();
    setupEventListeners();
    updateDateHeader();
    
    // Initial Data Fetch
    await Promise.all([
        loadData(),
        loadBanks()
    ]);
    
    // Initial Component Loads
    checkNotifications();
    loadAdminNotifications();
    loadPendingRequests();
    loadAdminInspectionStats();
    checkUnreadMessages();

    
    // Dynamic Polling (Every 30s)
    setInterval(() => {
        checkNotifications();
        loadAdminNotifications();
        loadPendingRequests();
        loadAdminInspectionStats();
        checkUnreadMessages();
        updateDateHeader();
    }, 30000); 
}

// ==========================================
// 🔐 Auth & Navigation
// ==========================================
function checkAuth() {
    const user = JSON.parse(localStorage.getItem('user'));
    if (!user || user.role !== 'admin') window.location.href = 'login.html';
}

function logout() {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    window.location.href = 'login.html';
}

function showView(viewId) {
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
    const clickedItem = Array.from(document.querySelectorAll('.nav-item')).find(item => item.getAttribute('onclick')?.includes(viewId));
    if (clickedItem) clickedItem.classList.add('active');
    
    if (viewId === 'overview') loadData();
}

// ==========================================
// 📡 Data Synchronization
// ==========================================
async function loadData() {
    const container = document.getElementById('sectionsContainer');
    try {
        const [empRes, secRes] = await Promise.all([
            fetch('/api/employees'),
            fetch('/api/sections')
        ]);
        employees = await empRes.json();
        sections = await secRes.json();

        // 1. Update dashboard KPIs immediately
        try { updateDashboardKPIs(); } catch (kpiErr) { console.error('KPI Update Error:', kpiErr); }

        // 2. Render filter navigation
        try { renderSectionFilterNav(); } catch (navErr) { console.error('Filter Nav Error:', navErr); }

        // 3. Render section cards
        try { renderSections(); } catch (secErr) { console.error('Sections Render Error:', secErr); }

        // 4. Update dropdown selects
        try { updateSectionSelects(); } catch (e) { }
        try { updateBankSelects(); } catch (e) { }
    } catch (err) {
        console.error('Data Load Error:', err);
        if (container) container.innerHTML = '<div class="error"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> فشل في تحميل البيانات</div>';
    }
}

function updateDashboardKPIs() {
    if (!Array.isArray(employees)) employees = [];
    const totalIncome = employees.reduce((sum, e) => sum + (parseFloat(e.total_income) || 0), 0);
    const totalWithdrawals = employees.reduce((sum, e) => sum + (parseFloat(e.total_withdrawal) || 0), 0);
    const totalTarget = employees.reduce((sum, e) => sum + (parseFloat(e.target) || 0), 0);
    const overallAchievement = totalTarget > 0 ? Math.round((totalIncome / totalTarget) * 100) : 0;

    // Immediate display
    setText('totalEmployees', employees.length.toLocaleString('en-US'));
    setText('totalIncome', Math.round(totalIncome).toLocaleString('en-US') + ' ﷼');
    setText('totalIncomeWithTax', Math.round(totalIncome * 1.15).toLocaleString('en-US') + ' ﷼');
    setText('totalWithdrawals', Math.round(totalWithdrawals).toLocaleString('en-US') + ' ﷼');
    setText('overallAchievement', overallAchievement + '%');

    // Smooth counter animation
    if (window.MotionUI && typeof window.MotionUI.animateNumber === 'function') {
        window.MotionUI.animateNumber(document.getElementById('totalEmployees'), employees.length);
        window.MotionUI.animateNumber(document.getElementById('totalIncome'), totalIncome, 1.0, v => Math.round(v).toLocaleString('en-US') + ' ﷼');
        window.MotionUI.animateNumber(document.getElementById('totalIncomeWithTax'), Math.round(totalIncome * 1.15), 1.0, v => Math.round(v).toLocaleString('en-US') + ' ﷼');
        window.MotionUI.animateNumber(document.getElementById('totalWithdrawals'), totalWithdrawals, 1.0, v => Math.round(v).toLocaleString('en-US') + ' ﷼');
        window.MotionUI.animateNumber(document.getElementById('overallAchievement'), overallAchievement, 0.8, v => Math.round(v) + '%');
    }
    
    try { updateCharts(); } catch (chartErr) { console.warn('Chart error:', chartErr); }
}


// ==========================================
// 🎨 UI Rendering & Section Filter Pills
// ==========================================
function renderSectionFilterNav() {
    const nav = document.getElementById('sectionFilterNav');
    if (!nav) return;

    let html = `
        <div class="section-filter-pill ${selectedSectionFilter === 'all' ? 'active' : ''}" onclick="setSectionFilter('all')">
            <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>
            <span>الكل</span>
            <span class="pill-badge">${employees.length}</span>
        </div>
    `;

    sections.forEach(sec => {
        const count = employees.filter(e => e.section_id === sec.id).length;
        const isActive = selectedSectionFilter == sec.id;
        html += `
            <div class="section-filter-pill ${isActive ? 'active' : ''}" onclick="setSectionFilter(${sec.id})">
                <span class="section-pill-icon">${sectionIconSvg(sec.name).svg}</span>
                <span>${sec.name}</span>
                <span class="pill-badge">${count}</span>
            </div>
        `;
    });

    nav.innerHTML = html;
}

function setSectionFilter(secId) {
    selectedSectionFilter = secId;
    renderSectionFilterNav();
    renderSections();
}

function renderSections() {
    const container = document.getElementById('sectionsContainer');
    if (!container) return;
    container.innerHTML = '';
    
    const visibleSections = selectedSectionFilter === 'all' 
        ? sections 
        : sections.filter(s => s.id == selectedSectionFilter);

    if (visibleSections.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:50px 20px; background:white; border-radius:16px; border:1px dashed var(--border-color); color:var(--text-gray);">
                <svg class="ic " style="font-size:36px; margin-bottom:12px; opacity:0.5;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
                <div style="font-size:16px; font-weight:700;">لا توجد أقسام مسجلة حتى الآن</div>
                <button class="btn btn-primary" onclick="openNewSectionModal()" style="margin-top:15px;">
                    <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg> إضافة قسم جديد
                </button>
            </div>
        `;
        return;
    }

    visibleSections.forEach(section => {
        const sectionEmployees = employees.filter(emp => emp.section_id === section.id);
        const sectionIncome = sectionEmployees.reduce((sum, emp) => sum + (parseFloat(emp.total_income) || 0), 0);
        
        const shiftText = (section.shift_start && section.shift_end)
            ? ` • الوردية ${section.shift_start} - ${section.shift_end}` : '';
        const isOpen = openSections.has(section.id);
        const icon = sectionIconSvg(section.name);

        const card = document.createElement('div');
        card.className = 'section-card';
        card.innerHTML = `
        <div class="section-header" role="button" tabindex="0" aria-expanded="${isOpen}" aria-controls="section-${section.id}" onclick="toggleSection('section-${section.id}', ${section.id})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleSection('section-${section.id}', ${section.id});}">
            <div class="section-info">
                <div class="section-icon section-icon--${icon.key}">${icon.svg}</div>
                <div class="section-title-group">
                    <h2>${section.name}</h2>
                    <div class="section-subtitle">${sectionEmployees.length} موظف${shiftText}</div>
                </div>
            </div>
            <div class="section-stats">
                <div class="mini-stat">
                    <span class="mini-stat-val">${sectionIncome.toLocaleString('en-US')} ﷼</span>
                    <span class="mini-stat-label">دخل اليوم</span>
                </div>
                <span class="section-chevron" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
            </div>
        </div>
        <div class="section-content${isOpen ? '' : ' collapsed'}" id="section-${section.id}">
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>الموظف</th>
                            <th>الراتب الأساسي</th>
                            <th>التارقت</th>
                            <th>البنك / الصرف</th>
                            <th>سحوبات اليوم</th>
                            <th class="th-net-remaining">صافي متبقي (Excel)</th>
                            <th>دخل اليوم</th>
                            <th>الإنجاز</th>
                            <th>إجراءات</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${sectionEmployees.length === 0 ? `
                            <tr><td colspan="9" style="text-align:center; padding:20px; color:var(--text-gray);">لا يوجد موظفين في هذا القسم حتى الآن</td></tr>
                        ` : sectionEmployees.map(emp => {
                            const income = parseFloat(emp.total_income) || 0;
                            const target = parseFloat(emp.target || emp.target_amount) || 0;
                            const percent = target > 0 ? Math.round((income / target) * 100) : 0;
                            return `
                            <tr>
                                <td data-label="الموظف">
                                    <div style="font-weight:800; font-size:14px; color:var(--text-dark);">${emp.name}</div>
                                    <div style="font-size:11px; color:var(--text-gray); font-weight:600;">${emp.username ? '@' + emp.username : 'بدون حساب'}</div>
                                </td>
                                <td data-label="الراتب الأساسي">${(parseFloat(emp.base_salary) || 0).toLocaleString('en-US')} ﷼</td>
                                <td data-label="التارقت">${(parseFloat(emp.target || emp.target_amount) || 0).toLocaleString('en-US')} ﷼</td>
                                <td data-label="البنك">${emp.bank_name || 'كاش'}</td>
                                <td data-label="سحوبات اليوم" style="color:var(--danger); font-weight:800;">${(parseFloat(emp.total_withdrawal || emp.total_withdrawals) || 0).toLocaleString('en-US')} ﷼</td>
                                <td data-label="صافي متبقي (Excel)" class="td-net-remaining">${(parseFloat(emp.net_remaining) || 0).toLocaleString('en-US')} ﷼</td>
                                <td data-label="دخل اليوم" style="font-weight:800; color:var(--primary);">${income.toLocaleString('en-US')} ﷼</td>
                                <td data-label="الإنجاز">
                                    <span style="font-weight:800; color:${getPercentColor(percent)};">${percent}%</span>
                                </td>
                                <td data-label="إجراءات">
                                    <div style="display:flex; justify-content:center; gap:6px; flex-wrap:wrap;">
                                        <button class="action-btn-pill" style="background:#f0fdf4; color:var(--success);" onclick="openIncomeModal(${emp.id})" title="إيداع دخل"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6M10 3c0 3-4 4.5-4 9a6 6 0 0 0 12 0c0-4.5-4-6-4-9M12 9v8M9.5 11c.6-.8 4.4-.8 5 .6.5 1.2-.8 1.9-2.5 1.9s-3 .7-2.5 1.9c.6 1.4 4.4 1.4 5 .6"/></svg></button>
                                        <button class="action-btn-pill" style="background:#fffbeb; color:var(--warning);" onclick="openWithdrawalModal(${emp.id})" title="تسجيل سحب"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg></button>
                                        <button class="action-btn-pill" style="background:#f0f9ff; color:var(--primary);" onclick="openEditModal(${emp.id})" title="تعديل"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
                                        <button class="action-btn-pill" style="background:#fef2f2; color:var(--danger);" onclick="deleteEmployee(${emp.id})" title="حذف"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
                                    </div>
                                </td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
        container.appendChild(card);
    });
}

function toggleAllSections() {
    const contents = document.querySelectorAll('.section-content');
    if (!contents.length) return;
    const isAnyOpen = Array.from(contents).some(c => !c.classList.contains('collapsed'));
    contents.forEach(c => {
        const sectionId = Number(String(c.id).replace('section-', ''));
        if (isAnyOpen) { c.classList.add('collapsed'); openSections.delete(sectionId); }
        else { c.classList.remove('collapsed'); openSections.add(sectionId); }
        const header = document.querySelector(`[aria-controls="${c.id}"]`);
        if (header) header.setAttribute('aria-expanded', String(!isAnyOpen));
    });
    saveOpenSections();
}

// ==========================================
// 🛡️ Section Permissions & Shifts Modal Logic
// ==========================================
function openSectionPermissionsModal(sectionId, event) {
    if (event) event.stopPropagation();
    const section = sections.find(s => s.id === sectionId);
    if (!section) return;

    document.getElementById('permSectionId').value = section.id;
    document.getElementById('permSectionName').value = section.name;
    document.getElementById('permCanViewIncome').checked = section.can_view_income !== 0;
    document.getElementById('permCanWithdraw').checked = section.can_withdraw !== 0;
    document.getElementById('permCanInspect').checked = section.can_inspect == 1;
    const jobOrdersEl = document.getElementById('permCanJobOrders');
    if (jobOrdersEl) jobOrdersEl.checked = (section.can_job_orders == 1 || (section.name && (section.name.includes('استقبال') || section.name.includes('إدار'))));
    document.getElementById('permCanManageParts').checked = section.can_manage_parts == 1;
    document.getElementById('permShiftStart').value = section.shift_start || '';
    document.getElementById('permShiftEnd').value = section.shift_end || '';

    openModal('sectionPermissionsModal');
}

async function saveSectionPermissions(e) {
    e.preventDefault();
    const secId = document.getElementById('permSectionId').value;
    const name = document.getElementById('permSectionName').value.trim();
    const can_view_income = document.getElementById('permCanViewIncome').checked ? 1 : 0;
    const can_withdraw = document.getElementById('permCanWithdraw').checked ? 1 : 0;
    const can_inspect = document.getElementById('permCanInspect').checked ? 1 : 0;
    const can_job_orders = document.getElementById('permCanJobOrders')?.checked ? 1 : 0;
    const can_manage_parts = document.getElementById('permCanManageParts').checked ? 1 : 0;
    const shift_start = document.getElementById('permShiftStart').value || null;
    const shift_end = document.getElementById('permShiftEnd').value || null;

    try {
        const res = await fetch(`/api/sections/${secId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name,
                can_view_income,
                can_withdraw,
                can_inspect,
                can_job_orders,
                can_manage_parts,
                shift_start,
                shift_end
            })
        });

        if (res.ok) {
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تم حفظ إعدادات وصلاحيات القسم بنجاح');
            closeModal('sectionPermissionsModal');
            loadData();
        } else {
            const err = await res.json();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> ' + (err.message || 'فشل في حفظ التعديلات'));
        }
    } catch (err) {
        console.error(err);
        smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> تعذر الاتصال بالسيرفر');
    }
}

function openNewSectionModal() {
    document.getElementById('newSectionName').value = '';
    openModal('newSectionModal');
}

async function createNewSection(e) {
    e.preventDefault();
    const name = document.getElementById('newSectionName').value.trim();
    if (!name) return;

    try {
        const res = await fetch('/api/sections', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        if (res.ok) {
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تم إضافة القسم بنجاح');
            closeModal('newSectionModal');
            loadData();
        } else {
            const err = await res.json();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> ' + (err.message || 'فشل في إضافة القسم'));
        }
    } catch (err) {
        console.error(err);
        smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> تعذر الاتصال بالسيرفر');
    }
}

async function deleteCurrentSection() {
    const secId = document.getElementById('permSectionId').value;
    const section = sections.find(s => s.id == secId);
    if (!section) return;

    const count = employees.filter(e => e.section_id == secId).length;
    if (count > 0) {
        if (!confirm(`تحذير: يوجد ${count} موظف مرتبطين بهذا القسم (${section.name}). هل أنت متأكد من حذف القسم؟`)) {
            return;
        }
    } else {
        if (!confirm(`هل أنت متأكد من حذف قسم (${section.name}) نهائياً؟`)) {
            return;
        }
    }

    try {
        const res = await fetch(`/api/sections/${secId}`, { method: 'DELETE' });
        if (res.ok) {
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تم حذف القسم');
            closeModal('sectionPermissionsModal');
            if (selectedSectionFilter == secId) selectedSectionFilter = 'all';
            loadData();
        } else {
            const err = await res.json();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> ' + (err.message || 'فشل حذف القسم'));
        }
    } catch (err) {
        console.error(err);
        smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> خطأ في الاتصال');
    }
}

// ==========================================
// <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l6 6 4-4 7 8M15 17h5v-5"/></svg> Charting & Data Viz
// ==========================================
function updateCharts() {
    const sectionData = sections.map(sec => ({
        name: sec.name,
        income: employees.filter(e => e.section_id === sec.id).reduce((sum, e) => sum + (parseFloat(e.total_income) || 0), 0)
    }));
    renderIncomeChart(sectionData);

    const achievementData = employees.map(emp => {
        const income = parseFloat(emp.total_income) || 0;
        const target = parseFloat(emp.target || emp.target_amount) || 0;
        return {
            name: emp.name,
            percent: target > 0 ? (income / target) * 100 : 0
        };
    }).sort((a,b) => b.percent - a.percent).slice(0, 5);
    renderAchievementChart(achievementData);
}

function renderIncomeChart(data) {
    const el = document.getElementById('incomeBySectionChart');
    if(!el) return;
    const ctx = el.getContext('2d');
    if (charts.income) charts.income.destroy();
    charts.income = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: data.map(d => d.name),
            datasets: [{
                data: data.map(d => d.income),
                backgroundColor: ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#3b82f6', '#ec4899', '#8b5cf6'],
                borderWidth: 2, borderColor: '#fff'
            }]
        },
        options: { responsive: true, maintainAspectRatio: false, cutout: '65%' }
    });
}

function renderAchievementChart(data) {
    const el = document.getElementById('targetAchievementChart');
    if(!el) return;
    const ctx = el.getContext('2d');
    if (charts.achievement) charts.achievement.destroy();
    charts.achievement = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: data.map(d => d.name),
            datasets: [{ label: 'الإنجاز %', data: data.map(d => d.percent), backgroundColor: '#6366f1', borderRadius: 8 }]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100 } } }
    });
}

// ==========================================
// 🏝️ Employee Management Modals
// ==========================================

function openIncomeModal(empId) {
    document.getElementById('incomeEmpId').value = empId;
    const emp = employees.find(e => e.id == empId);
    document.getElementById('incomeAmount').value = emp ? (parseFloat(emp.total_income) || 0) : '';
    document.getElementById('incomeNote').value = '';
    openModal('addIncomeModal'); 
}

function openWithdrawalModal(empId) {
    document.getElementById('withdrawalEmpId').value = empId;
    document.getElementById('withdrawalAmount').value = '';
    document.getElementById('withdrawalNote').value = '';
    openModal('addWithdrawalModal');
}

function openEditModal(empId) {
    const emp = employees.find(e => e.id === empId);
    if (!emp) return;
    document.getElementById('editEmpId').value = emp.id;
    document.getElementById('editEmpName').value = emp.name;
    document.getElementById('editEmpSection').value = emp.section_id;
    document.getElementById('editEmpTarget').value = emp.target || emp.target_amount || 0;
    document.getElementById('editEmpBaseSalary').value = emp.base_salary || 0;
    document.getElementById('editEmpUsername').value = emp.username || '';
    document.getElementById('editEmpPassword').value = emp.password || '1234';
    
    if(document.getElementById('editEmpBank')) {
        document.getElementById('editEmpBank').value = emp.bank_name || (banks[0]?.name || 'كاش');
    }
    
    openModal('editEmployeeModal');
}

async function handleAddEmployee(e) {
    e.preventDefault();
    const payload = {
        name: document.getElementById('addEmpName').value.trim(),
        section_id: document.getElementById('addEmpSection').value,
        base_salary: parseFloat(document.getElementById('addEmpBaseSalary').value) || 0,
        target: parseFloat(document.getElementById('addEmpTarget').value) || 0,
        bank_name: document.getElementById('addEmpBank').value,
        username: document.getElementById('addEmpUsername').value.trim() || undefined,
        password: document.getElementById('addEmpPassword').value || undefined
    };

    try {
        const res = await fetch('/api/employees', { 
            method: 'POST', 
            headers: { 'Content-Type': 'application/json' }, 
            body: JSON.stringify(payload) 
        });
        if (res.ok) { 
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تمت إضافة الموظف بنجاح'); 
            closeModal('addEmployeeModal'); 
            e.target.reset(); 
            loadData(); 
        } else {
            const errorData = await res.json();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> ' + (errorData.message || 'خطأ في الإضافة'));
        }
    } catch (e) { console.error(e); smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> خطأ في الاتصال'); }
}

async function handleEditEmployee(e) {
    e.preventDefault();
    const id = document.getElementById('editEmpId').value;
    const payload = {
        name: document.getElementById('editEmpName').value.trim(),
        section_id: document.getElementById('editEmpSection').value,
        base_salary: parseFloat(document.getElementById('editEmpBaseSalary').value) || 0,
        target: parseFloat(document.getElementById('editEmpTarget').value) || 0,
        bank_name: document.getElementById('editEmpBank').value,
        username: document.getElementById('editEmpUsername').value.trim() || undefined,
        password: document.getElementById('editEmpPassword').value || undefined
    };

    try {
        const res = await fetch(`/api/employees/${id}`, { 
            method: 'PUT', 
            headers: { 'Content-Type': 'application/json' }, 
            body: JSON.stringify(payload) 
        });
        if (res.ok) {
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تم تعديل بيانات الموظف'); 
            closeModal('editEmployeeModal'); 
            loadData();
        } else {
            const errorData = await res.json();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> ' + (errorData.message || 'خطأ في التعديل'));
        }
    } catch (e) { console.error(e); smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> خطأ في الاتصال'); }
}

async function handleAddIncome(e) {
    e.preventDefault();
    const empId = document.getElementById('incomeEmpId').value;
    const amount = parseFloat(document.getElementById('incomeAmount').value) || 0;
    const note = document.getElementById('incomeNote').value.trim();
    const emp = employees.find(e => e.id == empId);

    const data = { 
        income: amount, 
        details: note,
        section_id: emp ? emp.section_id : null
    };

    try {
        const res = await fetch(`/api/employees/${empId}/income`, { 
            method: 'POST', 
            headers: { 'Content-Type': 'application/json' }, 
            body: JSON.stringify(data) 
        });
        if (res.ok) { 
            closeModal('addIncomeModal');
            await loadData();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تم استبدال إجمالي الدخل وتحديث العرض');
        } else {
            const err = await res.json();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> ' + (err.message || 'فشل استبدال الدخل'));
        }
    } catch (e) { console.error(e); smartAlert('خطأ في الاتصال، لم يُسجل الدخل'); }
}

async function handleAddWithdrawal(e) {
    e.preventDefault();
    const empId = document.getElementById('withdrawalEmpId').value;
    const amount = parseFloat(document.getElementById('withdrawalAmount').value) || 0;
    const note = document.getElementById('withdrawalNote').value.trim();

    const data = { 
        employee_id: empId, 
        amount: amount, 
        reason: note, 
        status: 'approved' 
    };

    try {
        const res = await fetch('/api/withdrawals', { 
            method: 'POST', 
            headers: { 'Content-Type': 'application/json' }, 
            body: JSON.stringify(data) 
        });
        if (res.ok) { 
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تم تسجيل السحب بنجاح'); 
            closeModal('addWithdrawalModal'); 
            loadData(); 
        } else {
            const err = await res.json();
            smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> ' + (err.message || 'فشل تسجيل السحب'));
        }
    } catch (e) { console.error(e); }
}

function deleteEmployee(id) {
    if (!confirm('هل أنت متأكد من حذف هذا الموظف نهائياً؟')) return;
    fetch(`/api/employees/${id}`, { method: 'DELETE' }).then(res => res.ok ? loadData() : alert('فشل الحذف'));
}

// ==========================================
// 📅 Attendance & Shifts (Advanced HR with Salary & Time Calculations)
// ==========================================
let currentAttendanceData = [];

async function openAttendanceModal() {
    openModal('attendanceModal');
    
    const select = document.getElementById('attendanceEmployeeFilter');
    if(select) {
        const empList = (typeof employees !== 'undefined' && Array.isArray(employees)) ? employees : [];
        select.innerHTML = '<option value="">جميع الموظفين</option>' + empList.map(e => `<option value="${e.id}">${e.name}</option>`).join('');
    }
    
    // Set default date range to current month (from 1st of month to today)
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const today = now.toISOString().split('T')[0];
    const firstDay = `${year}-${month}-01`;

    const fromInput = document.getElementById('attendanceFromDate');
    const toInput = document.getElementById('attendanceToDate');
    if(fromInput && !fromInput.value) fromInput.value = firstDay;
    if(toInput && !toInput.value) toInput.value = today;
    
    loadAttendanceReport('range');
}

function setAttendanceTodayFilter() {
    const today = new Date().toISOString().split('T')[0];
    const fromInput = document.getElementById('attendanceFromDate');
    const toInput = document.getElementById('attendanceToDate');
    if (fromInput) fromInput.value = today;
    if (toInput) toInput.value = today;
    loadAttendanceReport('range');
}

function setAttendanceMonthFilter() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const lastDayOfMonth = new Date(year, now.getMonth() + 1, 0).getDate();
    
    const fromInput = document.getElementById('attendanceFromDate');
    const toInput = document.getElementById('attendanceToDate');
    if (fromInput) fromInput.value = `${year}-${month}-01`;
    if (toInput) toInput.value = `${year}-${month}-${String(lastDayOfMonth).padStart(2, '0')}`;
    loadAttendanceReport('range');
}

function formatPunchWall(v) {
    if (!v) return '---';
    const m = String(v).match(/\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2})/);
    if (m) return m[1];
    const t = String(v).match(/^(\d{2}:\d{2})/);
    return t ? t[1] : '---';
}
async function loadAttendanceReport(type = 'range') {
    const tbody = document.getElementById('attendanceTableBody');
    if(!tbody) return;
    
    const fromInput = document.getElementById('attendanceFromDate');
    const toInput = document.getElementById('attendanceToDate');
    const empFilter = document.getElementById('attendanceEmployeeFilter');

    const fromDate = fromInput ? fromInput.value : '';
    const toDate = toInput ? toInput.value : '';
    const empId = empFilter ? empFilter.value : '';
    
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:20px;">⏳ جاري جلب وتدقيق سجلات الحضور والانصراف...</td></tr>';
    
    let url = `/api/attendance/report?`;
    if (fromDate) url += `from_date=${fromDate}&`;
    if (toDate) url += `to_date=${toDate}&`;
    if (empId) url += `employee_id=${empId}`;

    try {
        const res = await fetch(url);
        const data = await res.json();
        currentAttendanceData = Array.isArray(data) ? data : [];
        
        const countEl = document.getElementById('attRecordCount');
        if (countEl) countEl.textContent = currentAttendanceData.length;

        if (currentAttendanceData.length === 0) {
            tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:25px; color:#64748b;">لا توجد سجلات حضور للفترة المحددة</td></tr>';
            updateAttendanceSummaryCards(0, 0, 0, 0, 0);
            return;
        }

        let totalDelayMinutes = 0;
        let totalOvertimeMinutes = 0;
        let totalDelayDeduction = 0;
        let totalOvertimeBonus = 0;

        tbody.innerHTML = currentAttendanceData.map(row => {
            const checkIn = formatPunchWall(row.check_in);
            const checkOut = formatPunchWall(row.check_out);
            
            const delayMin = parseFloat(row.delay_minutes || row.late_minutes || 0) + parseFloat(row.early_departure_minutes || 0);
            const overtimeMin = parseFloat(row.overtime_minutes || 0);
            
            totalDelayMinutes += delayMin;
            totalOvertimeMinutes += overtimeMin;

            // Hourly rate calculation: base_salary / 240 (30 days * 8 hours)
            const salary = parseFloat(row.base_salary) || 0;
            const hourlyRate = salary > 0 ? (salary / 240) : 0;
            
            const delayDeduction = (delayMin / 60) * hourlyRate;
            const overtimeBonus = (overtimeMin / 60) * hourlyRate;
            const netFinancial = overtimeBonus - delayDeduction;

            totalDelayDeduction += delayDeduction;
            totalOvertimeBonus += overtimeBonus;

            let netBadge = '<span style="color:#64748b; font-weight:700;">-</span>';
            if (salary > 0) {
                if (netFinancial > 0.5) {
                    netBadge = `<span style="color:#16a34a; font-weight:800;">+${netFinancial.toFixed(1)} ﷼</span>`;
                } else if (netFinancial < -0.5) {
                    netBadge = `<span style="color:#dc2626; font-weight:800;">-${Math.abs(netFinancial).toFixed(1)} ﷼</span>`;
                } else {
                    netBadge = `<span style="color:#0284c7; font-weight:700;">0.0 ﷼</span>`;
                }
            } else {
                netBadge = '<span style="color:#94a3b8; font-size:11px;">(راتب غير محدد)</span>';
            }

            return `
                <tr>
                    <td style="font-weight:700;">${row.date}</td>
                    <td style="font-weight:800; color:#1e293b;">${row.employee_name}</td>
                    <td><span style="font-size:11px; background:#f1f5f9; padding:2px 8px; border-radius:6px; font-weight:700; color:#475569;">${row.section_name || 'عام'}</span></td>
                    <td style="font-size:11px; color:#64748b;">${row.shift_start || '08:00'}-${row.shift_end || '18:00'}</td>
                    <td dir="ltr" style="font-weight:700; color:${row.check_in ? '#059669' : '#dc2626'}">${checkIn}</td>
                    <td dir="ltr" style="font-weight:700; color:#475569;">${checkOut}</td>
                    <td style="color:${delayMin > 0 ? '#dc2626' : '#64748b'}; font-weight:700;">${(delayMin/60).toFixed(1)} س</td>
                    <td style="color:${overtimeMin > 0 ? '#16a34a' : '#64748b'}; font-weight:700;">${(overtimeMin/60).toFixed(1)} س</td>
                    <td>${netBadge}</td>
                    <td><span class="badge-status badge-status-${(row.check_in || row.check_out) ? 'success' : 'danger'}">${(row.status === 'missing_punch' || row.status === 'incomplete') ? 'بصمة ناقصة' : ((row.check_in || row.check_out) ? 'حاضر' : (row.status === 'leave' ? 'إجازة' : 'غائب'))}</span></td>
                </tr>`;
        }).join('');

        updateAttendanceSummaryCards(totalDelayMinutes, totalOvertimeMinutes, totalDelayDeduction, totalOvertimeBonus);

    } catch (e) { 
        console.error(e);
        tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:20px; color:#dc2626;"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> خطأ في تحميل بيانات الحضور</td></tr>'; 
    }
}

function updateAttendanceSummaryCards(delayMin, overtimeMin, delayDeduction, overtimeBonus) {
    const delayHours = (delayMin / 60);
    const overtimeHours = (overtimeMin / 60);
    const netHours = overtimeHours - delayHours;
    const netFinancial = overtimeBonus - delayDeduction;

    const elDelayH = document.getElementById('attStatDelayHours');
    const elDelayD = document.getElementById('attStatDelayDeduction');
    const elOverH = document.getElementById('attStatOvertimeHours');
    const elOverB = document.getElementById('attStatOvertimeBonus');
    const elNetH = document.getElementById('attStatNetHours');
    const elNetHLbl = document.getElementById('attStatNetHoursLabel');
    const elNetImpact = document.getElementById('attStatNetImpact');

    if (elDelayH) elDelayH.textContent = `${delayHours.toFixed(1)} ساعة`;
    if (elDelayD) elDelayD.textContent = `خصم: ${delayDeduction.toFixed(1)} ﷼`;
    if (elOverH) elOverH.textContent = `${overtimeHours.toFixed(1)} ساعة`;
    if (elOverB) elOverB.textContent = `إضافة: ${overtimeBonus.toFixed(1)} ﷼`;
    
    if (elNetH) {
        elNetH.textContent = `${netHours > 0 ? '+' : ''}${netHours.toFixed(1)} ساعة`;
        elNetH.style.color = netHours > 0 ? '#16a34a' : netHours < 0 ? '#dc2626' : '#2563eb';
    }

    if (elNetHLbl) {
        if (netHours > 0.1) elNetHLbl.textContent = 'فارق إيجابي (أوفر تايم)';
        else if (netHours < -0.1) elNetHLbl.textContent = 'فارق سلبي (تأخيرات)';
        else elNetHLbl.textContent = 'متوازن تماماً';
    }

    if (elNetImpact) {
        elNetImpact.textContent = `${netFinancial > 0 ? '+' : ''}${netFinancial.toFixed(1)} ﷼`;
        elNetImpact.style.color = netFinancial > 0 ? '#16a34a' : netFinancial < 0 ? '#dc2626' : '#7c3aed';
    }
}

function exportAttendanceToExcel() {
    if (!currentAttendanceData || currentAttendanceData.length === 0) {
        if (typeof smartAlert === 'function') smartAlert('لا توجد بيانات حضور لتصديرها');
        else alert('لا توجد بيانات حضور لتصديرها');
        return;
    }

    if (typeof XLSX === 'undefined') {
        alert('مكتبة Excel غير محملة، يرجى تحديث الصفحة.');
        return;
    }

    const selectedEmp = document.getElementById('attendanceEmployeeFilter');
    const empNameFilter = selectedEmp && selectedEmp.value ? selectedEmp.options[selectedEmp.selectedIndex].text : 'كافة الموظفين';
    const fromDate = document.getElementById('attendanceFromDate')?.value || '';
    const toDate = document.getElementById('attendanceToDate')?.value || '';

    const exportRows = currentAttendanceData.map((row, idx) => {
        const checkIn = formatPunchWall(row.check_in);
        const checkOut = formatPunchWall(row.check_out);
        const delayMin = parseFloat(row.delay_minutes || row.late_minutes || 0) + parseFloat(row.early_departure_minutes || 0);
        const overtimeMin = parseFloat(row.overtime_minutes || 0);
        const salary = parseFloat(row.base_salary) || 0;
        const hourlyRate = salary > 0 ? (salary / 240) : 0;
        const delayDeduction = (delayMin / 60) * hourlyRate;
        const overtimeBonus = (overtimeMin / 60) * hourlyRate;
        const netImpact = overtimeBonus - delayDeduction;

        return {
            'م': idx + 1,
            'التاريخ': row.date,
            'اسم الموظف': row.employee_name,
            'القسم': row.section_name || 'عام',
            'الراتب الأساسي': salary,
            'الوردية': `${row.shift_start || '08:00'} - ${row.shift_end || '18:00'}`,
            'وقت الحضور': checkIn,
            'وقت الانصراف': checkOut,
            'ساعات التأخير': (delayMin / 60).toFixed(2),
            'ساعات الإضافي': (overtimeMin / 60).toFixed(2),
            'مبلغ الخصم (﷼)': delayDeduction.toFixed(2),
            'مبلغ الإضافي (﷼)': overtimeBonus.toFixed(2),
            'صافي الأثر المالي (﷼)': netImpact.toFixed(2),
            'الحالة': row.check_in ? 'حاضر' : 'غائب'
        };
    });

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "تقرير الحضور والغياب");
    
    const fileName = `سجل_الحضور_${empNameFilter.replace(/\s+/g, '_')}_${fromDate}_إلى_${toDate}.xlsx`;
    XLSX.writeFile(wb, fileName);
}

function printAttendanceReport() {
    if (!currentAttendanceData || currentAttendanceData.length === 0) {
        alert('لا توجد بيانات حضور للطباعة');
        return;
    }

    const selectedEmp = document.getElementById('attendanceEmployeeFilter');
    const empNameFilter = selectedEmp && selectedEmp.value ? selectedEmp.options[selectedEmp.selectedIndex].text : 'كافة موظفي المركز';
    const fromDate = document.getElementById('attendanceFromDate')?.value || '--';
    const toDate = document.getElementById('attendanceToDate')?.value || '--';

    let totalDelayMin = 0;
    let totalOvertimeMin = 0;
    let totalDeduction = 0;
    let totalBonus = 0;

    const rowsHtml = currentAttendanceData.map((row, idx) => {
        const checkIn = formatPunchWall(row.check_in);
        const checkOut = formatPunchWall(row.check_out);
        const delayMin = parseFloat(row.delay_minutes || row.late_minutes || 0) + parseFloat(row.early_departure_minutes || 0);
        const overtimeMin = parseFloat(row.overtime_minutes || 0);
        const salary = parseFloat(row.base_salary) || 0;
        const hourlyRate = salary > 0 ? (salary / 240) : 0;
        const delayDeduction = (delayMin / 60) * hourlyRate;
        const overtimeBonus = (overtimeMin / 60) * hourlyRate;
        const netImpact = overtimeBonus - delayDeduction;

        totalDelayMin += delayMin;
        totalOvertimeMin += overtimeMin;
        totalDeduction += delayDeduction;
        totalBonus += overtimeBonus;

        return `
            <tr>
                <td style="padding:6px; border:1px solid #ccc; text-align:center;">${idx + 1}</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center;">${row.date}</td>
                <td style="padding:6px; border:1px solid #ccc; font-weight:bold;">${row.employee_name}</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center;">${row.section_name || 'عام'}</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center;" dir="ltr">${checkIn}</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center;" dir="ltr">${checkOut}</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center; color:${delayMin > 0 ? '#b91c1c' : '#000'}">${(delayMin/60).toFixed(1)} س</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center; color:${overtimeMin > 0 ? '#15803d' : '#000'}">${(overtimeMin/60).toFixed(1)} س</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center; font-weight:bold;">${netImpact > 0 ? '+' : ''}${netImpact.toFixed(1)} ﷼</td>
                <td style="padding:6px; border:1px solid #ccc; text-align:center;">${(row.status === 'missing_punch' || row.status === 'incomplete') ? 'بصمة ناقصة' : ((row.check_in || row.check_out) ? 'حاضر' : (row.status === 'leave' ? 'إجازة' : 'غائب'))}</td>
            </tr>
        `;
    }).join('');

    const netTotal = totalBonus - totalDeduction;
    const printWin = window.open('', '_blank');
    printWin.document.write(`
        <!DOCTYPE html>
        <html lang="ar" dir="rtl">
        <head>
            <meta charset="UTF-8">
            <title>تقرير سجل الحضور والانصراف - ${empNameFilter}</title>
            <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet">
            <style>@page{size:A4 landscape;margin:10mm}
                body { font-family: 'Cairo', sans-serif; padding: 20px; direction: rtl; color: #111; }
                table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 12px; }
                th { background: #f1f5f9; padding: 8px; border: 1px solid #cbd5e1; font-weight: 800; }
                .summary-box { display: flex; gap: 12px; justify-content: space-between; margin: 15px 0; }
                .stat-card { border: 1px solid #cbd5e1; padding: 10px 14px; border-radius: 8px; flex: 1; text-align: center; }
                .stat-card b { display: block; font-size: 16px; margin-top: 4px; }
                @media print {
                    @page { size: landscape; margin: 10mm; }
                }
            </style>
        </head>
        <body>
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #000; padding-bottom:10px;">
                <div>
                    <h2 style="margin:0;">تقرير الحضور والانصراف وساعات العمل</h2>
                    <div style="font-size:13px; color:#555;">الموظف: <strong>${empNameFilter}</strong> | الفترة: من <strong>${fromDate}</strong> إلى <strong>${toDate}</strong></div>
                </div>
                <div style="text-align:left; font-size:12px;">
                    <div>تاريخ الاستخراج: ${formatDateYMD(new Date())}</div>
                    <div>عدد السجلات: ${currentAttendanceData.length}</div>
                    <div>بصمة ناقصة: ${currentAttendanceData.filter(r => r.status === 'missing_punch').length} يوم</div>
                </div>
            </div>

            <div class="summary-box">
                <div class="stat-card" style="background:#fef2f2;">
                    <div>إجمالي ساعات التأخير</div>
                    <b style="color:#dc2626;">${(totalDelayMin/60).toFixed(1)} ساعة</b>
                    <small>الخصم: ${totalDeduction.toFixed(1)} ﷼</small>
                </div>
                <div class="stat-card" style="background:#f0fdf4;">
                    <div>إجمالي الأوفر تايم</div>
                    <b style="color:#16a34a;">${(totalOvertimeMin/60).toFixed(1)} ساعة</b>
                    <small>المكافأة: ${totalBonus.toFixed(1)} ﷼</small>
                </div>
                <div class="stat-card" style="background:#eff6ff;">
                    <div>الفارق بالساعات</div>
                    <b style="color:#2563eb;">${((totalOvertimeMin - totalDelayMin)/60).toFixed(1)} ساعة</b>
                    <small>${(totalOvertimeMin - totalDelayMin) >= 0 ? 'إيجابي' : 'عجز في الساعات'}</small>
                </div>
                <div class="stat-card" style="background:#faf5ff;">
                    <div>صافي الأثر المالي</div>
                    <b style="color:#7c3aed;">${netTotal > 0 ? '+' : ''}${netTotal.toFixed(1)} ﷼</b>
                    <small>محسوب على أساس الراتب</small>
                </div>
            </div>

            <table>
                <thead>
                    <tr>
                        <th>#</th>
                        <th>التاريخ</th>
                        <th>اسم الموظف</th>
                        <th>القسم</th>
                        <th>حضور</th>
                        <th>انصراف</th>
                        <th>تأخير</th>
                        <th>إضافي</th>
                        <th>الأثر المالي</th>
                        <th>الحالة</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>

            <div style="margin-top: 30px; display:flex; justify-content:space-between; text-align:center; font-size:13px;">
                <div>توقيع المشرف المسؤول: .........................</div>
                <div>اعتماد إدارة الموارد البشرية والرواتب: .........................</div>
            </div>

            <div style="margin-top: 20px; font-size: 9.5px; color: #64748b; text-align: center; border-top: 1px dotted #cbd5e1; padding-top: 4px;">
                نظام إدارة الورش والموظفين • برمجة وتطوير: م. عمر
            </div>

            <script>
                window.onload = function() { window.print(); }
            </script>
        </body>
        </html>
    `);
    printWin.document.close();
}

async function openShiftModal() {
    const tbody = document.getElementById('shiftTableBody');
    if(!tbody) return;
    tbody.innerHTML = '<tr><td colspan="5">⏳ جاري التحميل...</td></tr>';
    openModal('shiftModal');

    const daysMap = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const order = [6, 0, 1, 2, 3, 4, 5]; // Sat to Fri

    try {
        const res = await fetch('/api/branch-shifts');
        const shifts = await res.json();
        const sorted = order.map(dn => shifts.find(s => s.day_of_week === dn));

        tbody.innerHTML = sorted.map(s => `
            <tr>
                <td><strong>${daysMap[s.day_of_week]}</strong></td>
                <td><input type="time" id="start-${s.day_of_week}" value="${s.shift_start}" ${s.is_closed ? 'disabled' : ''}></td>
                <td><input type="time" id="end-${s.day_of_week}" value="${s.shift_end}" ${s.is_closed ? 'disabled' : ''}></td>
                <td><input type="checkbox" id="close-${s.day_of_week}" ${s.is_closed ? 'checked' : ''} onchange="toggleDayInput(${s.day_of_week})"></td>
                <td><button class="btn btn-primary" style="padding:5px 10px;" onclick="updateBranchShift(${s.day_of_week})">حفظ</button></td>
            </tr>`).join('');
    } catch (e) { tbody.innerHTML = '<tr><td colspan="5">خطأ</td></tr>'; }
}

function toggleDayInput(day) {
    const c = document.getElementById(`close-${day}`).checked;
    document.getElementById(`start-${day}`).disabled = c;
    document.getElementById(`end-${day}`).disabled = c;
}

async function updateBranchShift(day) {
    const data = { shift_start: val(`start-${day}`), shift_end: val(`end-${day}`), is_closed: !!document.getElementById(`close-${day}`).checked };
    try {
        const res = await fetch(`/api/branch-shifts/${day}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        if(res.ok) smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> تم تحديث الموعد');
    } catch (e) { alert('خطأ'); }
}

// ==========================================
// <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0"/></svg> Management Alerts (Withdrawals/Leaves)
// ==========================================
async function loadPendingRequests() {
    const container = document.getElementById('pendingContainer');
    const section = document.getElementById('pendingRequestsSection');
    if(!container) return;

    try {
        const [wRes, lRes, dRes] = await Promise.all([
            fetch('/api/withdrawals/pending'),
            fetch('/api/leave-requests?status=pending'),
            fetch('/api/admin/documents?status=pending')
        ]);
        const withdrawals = await wRes.json();
        const leaves = await lRes.json();
        const pendingDocs = await dRes.json();

        const docsBadge = document.getElementById('docsBadge');
        if (docsBadge) {
            docsBadge.style.display = pendingDocs.length > 0 ? 'inline-block' : 'none';
            docsBadge.textContent = pendingDocs.length > 9 ? '9+' : pendingDocs.length;
        }

        if (withdrawals.length === 0 && leaves.length === 0 && pendingDocs.length === 0) {
            section.style.display = 'none';
            return;
        }

        section.style.display = 'block';
        container.innerHTML = '';

        withdrawals.forEach(w => {
            const card = document.createElement('div');
            card.className = 'stat-card';
            card.style.borderRight = '4px solid var(--warning)';
            card.innerHTML = `
                <div class="stat-header"><div class="stat-icon-box" style="--card-bg:#fffbeb; --card-accent:var(--warning);"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg></div><span class="badge-status badge-status-warning">سحب معلق</span></div>
                <div style="font-weight:700;">${w.employee_name}</div>
                <div class="stat-value" style="font-size:22px; color:var(--danger);">${w.amount} ﷼</div>
                <div class="stat-label">${w.reason || 'بدون سبب'}</div>
                <div style="margin-top:15px; display:flex; gap:10px;">
                    <button class="btn btn-success" style="flex:1;" onclick="handleWithdrawalAction(${w.id}, 'approved')">قبول</button>
                    <button class="btn btn-danger" style="flex:1;" onclick="handleWithdrawalAction(${w.id}, 'rejected')">رفض</button>
                </div>`;
            container.appendChild(card);
        });

        leaves.forEach(l => {
            const card = document.createElement('div');
            card.className = 'stat-card';
            card.style.borderRight = '4px solid var(--info)';
            const hasAtt = l.attachment_path ? `
                <button type="button" class="btn btn-secondary" style="padding:4px 8px; font-size:11px; margin-top:6px;" onclick="previewAdminDoc('${l.attachment_path}', 'مرفق إجازة: ${l.employee_name}')">
                    <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12.5l-8.2 8.2a5 5 0 0 1-7-7L13 5.5a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4"/></svg> عرض السكليف / التقرير
                </button>` : '';

            card.innerHTML = `
                <div class="stat-header"><div class="stat-icon-box" style="--card-bg:#eff6ff; --card-accent:var(--info);"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9zM12 12v6a3 3 0 0 0 6 0"/></svg></div><span class="badge-status badge-status-warning">إجازة معلقة</span></div>
                <div style="font-weight:700;">${l.employee_name}</div>
                <div class="stat-value" style="font-size:20px;">${l.days_count} يوم</div>
                <div class="stat-label">${l.leave_type} (${l.start_date} - ${l.end_date})</div>
                ${hasAtt}
                <div style="margin-top:15px; display:flex; gap:10px;">
                    <button class="btn btn-success" style="flex:1;" onclick="handleLeaveAction(${l.id}, 'approved')">قبول</button>
                    <button class="btn btn-danger" style="flex:1;" onclick="handleLeaveAction(${l.id}, 'rejected')">رفض</button>
                </div>`;
            container.appendChild(card);
        });

        pendingDocs.forEach(d => {
            const card = document.createElement('div');
            card.className = 'stat-card';
            card.style.borderRight = '4px solid var(--primary)';
            card.innerHTML = `
                <div class="stat-header"><div class="stat-icon-box" style="--card-bg:#eef2ff; --card-accent:var(--primary);"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div><span class="badge-status badge-status-warning">مستند معلق</span></div>
                <div style="font-weight:700;">${d.employee_name}</div>
                <div class="stat-value" style="font-size:16px; font-weight:800; color:var(--text-dark);">${d.title}</div>
                <div class="stat-label">${d.document_type} • ${d.notes || 'بدون تفاصيل'}</div>
                <div style="margin-top:8px;">
                    <button type="button" class="btn btn-secondary" style="padding:4px 10px; font-size:11.5px; width:100%; justify-content:center;" onclick="previewAdminDoc('${d.file_path}', '${d.title.replace(/'/g, "\\'")}', '${d.mime_type || ''}')">
                        <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg> معاينة المرفق
                    </button>
                </div>
                <div style="margin-top:12px; display:flex; gap:10px;">
                    <button class="btn btn-success" style="flex:1;" onclick="handleDocumentAction(${d.id}, 'approved')">اعتماد</button>
                    <button class="btn btn-danger" style="flex:1;" onclick="handleDocumentAction(${d.id}, 'rejected')">رفض</button>
                </div>`;
            container.appendChild(card);
        });
    } catch (e) { console.warn('Pending requests error:', e); }
}

async function handleWithdrawalAction(id, status) {
    const note = prompt(status === 'rejected' ? 'سبب الرفض (اختياري):' : 'ملاحظة للإدارة / الموظف (اختياري):');
    if (status === 'rejected' && note === null) return;
    try {
        const res = await fetch(`/api/withdrawals/${id}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, admin_note: note || '' }) });
        if (res.ok) { loadPendingRequests(); loadData(); }
    } catch (e) { alert('خطأ'); }
}

async function handleLeaveAction(id, status) {
    const note = prompt(status === 'rejected' ? 'سبب الرفض (اختياري):' : 'ملاحظة للإدارة / الموظف (اختياري):');
    if (status === 'rejected' && note === null) return;
    try {
        const res = await fetch(`/api/leave-requests/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, admin_notes: note || '' }) });
        if (res.ok) { loadPendingRequests(); loadData(); if(isVisible('leaveModal')) loadAllLeaveRequests(); }
    } catch (e) { alert('خطأ'); }
}

// ==========================================
// 🖨️ Printing & Reporting
// ==========================================
async function printWithdrawalList() {
    try {
        const res = await fetch('/api/reports/withdrawal-list');
        const data = await res.json();
        const emps = data.employees;
        const maxLimit = data.maxWithdrawalLimit;

        const grouped = {};
        emps.forEach(e => { if(!grouped[e.bank_name]) grouped[e.bank_name] = []; grouped[e.bank_name].push(e); });

        let html = `
            <style>
                @page{size:A4 portrait;margin:12mm 10mm 14mm;@bottom-center{content:"صفحة " counter(page) " من " counter(pages);font-family:Tahoma,Arial,sans-serif;font-size:10px;color:#555}} @media print { body * { visibility: hidden; } .print-area, .print-area * { visibility: visible; } .print-area { position: absolute; left: 0; top: 0; width: 100%; direction: rtl; font-family: 'Cairo', Tahoma, sans-serif; } }
                .print-area h1 { break-after: avoid; page-break-after: avoid; }
                .print-table { width: 100%; border-collapse: collapse; }
                .print-table thead { display: table-header-group; }
                .print-table tr { break-inside: avoid; page-break-inside: avoid; }
                .print-table th, .print-table td { border: 1px solid black; padding: 7px 6px; text-align: center; }
                .bank-header { background: #eee; font-weight: bold; break-after: avoid; page-break-after: avoid; }
                .footer { margin-top: 25px; border: 2px solid black; padding: 15px; display: flex; justify-content: space-between; font-weight: 700; break-inside: avoid; page-break-inside: avoid; }
            </style>
            <div class="print-area">
                <h1 style="text-align:center; margin-bottom:20px;">كشف رواتب المتبقية</h1>
                <table class="print-table">
                    <thead><tr><th style="width:50px;">#</th><th>الموظف</th><th style="width:120px;">المبلغ</th><th style="width:120px;">راتب متبقي من اكسل</th></tr></thead>
                    <tbody>`;
        
        let c = 1, tNet = 0;
        for (const bank in grouped) {
            html += `<tr class="bank-header"><td colspan="4">${bank}</td></tr>`;
            grouped[bank].forEach(e => {
                tNet += (e.net_remaining || 0);
                html += `<tr><td>${c++}</td><td style="text-align:right;">${e.name}</td><td></td><td><span dir="ltr" style="unicode-bidi:isolate;">${(e.net_remaining || 0).toLocaleString('en-US')}</span></td></tr>`;
            });
        }
        html += `<tr style="background:#f9f9f9; font-weight:bold;"><td colspan="2">الإجمالي</td><td></td><td><span dir="ltr" style="unicode-bidi:isolate;">${tNet.toLocaleString('en-US')}</span></td></tr></tbody></table>
                <div class="footer"><span>ملاحظات: ____________________</span><span>* الحد الأعلى للسحب: ${maxLimit} ﷼</span></div>
                <div style="margin-top: 12px; font-size: 9.5px; color: #64748b; text-align: center;">نظام إدارة الورش • برمجة وتطوير: م. عمر</div></div>`;

        const win = window.open('', '_blank');
        win.document.write(`<html><head><title>كشف رواتب المتبقية</title><link href="https://fonts.googleapis.com/css2?family=Cairo&display=swap" rel="stylesheet"></head><body>${html}</body></html>`);
        win.document.close();
        setTimeout(() => win.print(), 600);
    } catch(e) { smartAlert('<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg> فشل إعداد التقرير'); }
}

// ==========================================
// <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/></svg> Employee Chat Panel
// ==========================================
function toggleAdminChat() {
    const w = document.getElementById('adminChatWidget');
    if (!w) return;
    const isShowing = w.style.display === 'flex';
    w.style.display = isShowing ? 'none' : 'flex';
    if (!isShowing) {
        updateChatEmployeeSelect();
        const s = document.getElementById('chatEmployeeSelect');
        if (s && s.value) loadAdminChat(s.value);
    }
}

async function updateChatEmployeeSelect() {
    const s = document.getElementById('chatEmployeeSelect');
    if (!s) return;
    const current = s.value;
    s.innerHTML = '<option value="">-- اختر موظفاً لبدء المحادثة --</option>' + employees.map(e => {
        const ur = unreadCounts[e.id] || 0;
        return `<option value="${e.id}">${e.name} ${ur > 0 ? `(${ur} جديد)` : ''}</option>`;
    }).join('');
    s.value = current;
}

async function loadAdminChat(empId) {
    if(!empId) return;
    try {
        await fetch('/api/messages/mark-read', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ employee_id: empId, reader: 'admin' }) });
        checkUnreadMessages();
        const msgs = await fetch(`/api/messages/${empId}`).then(r => r.json());
        const body = document.getElementById('adminChatBody');
        if (!body) return;
        if (!msgs || msgs.length === 0) {
            body.innerHTML = `
                <div style="text-align:center; padding:40px 15px; color:#94a3b8; font-size:13px;">
                    <svg class="ic " style="font-size:32px; color:#cbd5e1; margin-bottom:8px; display:block;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/></svg>
                    لا توجد رسائل سابقة مع هذا الموظف. اكتب رسالتك بالأسفل للبدء.
                </div>
            `;
            return;
        }
        body.innerHTML = msgs.map(m => `
            <div style="display:flex; align-items:center; gap:6px; margin-bottom:8px; flex-direction:${m.sender === 'admin' ? 'row-reverse' : 'row'};">
                <div style="background: ${m.sender === 'admin' ? 'linear-gradient(135deg, #4f46e5, #6366f1)' : '#f1f5f9'}; color: ${m.sender === 'admin' ? 'white' : '#1e293b'}; padding: 9px 14px; border-radius: 14px; max-width: 80%; font-size: 13.5px; line-height: 1.4; box-shadow: 0 1px 3px rgba(0,0,0,0.06);">
                    <div>${m.message}</div>
                    <div style="font-size:10px; opacity:0.75; text-align:left; margin-top:4px; font-weight:600;">${new Date(m.created_at || Date.now()).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'})}</div>
                </div>
                <button style="background:none; border:none; color:#cbd5e1; cursor:pointer; font-size:12px; padding:4px; transition:color 0.2s;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='#cbd5e1'" onclick="deleteAdminChatMessage(${m.id}, ${empId})" title="حذف الرسالة">
                    <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>
                </button>
            </div>`).join('');
        body.scrollTop = body.scrollHeight;
    } catch(e) { console.error(e); }
}

async function deleteAdminChatMessage(msgId, empId) {
    if (!confirm('هل تريد حذف هذه الرسالة؟')) return;
    try {
        const res = await fetch(`/api/messages/${msgId}`, { method: 'DELETE' });
        if (res.ok) {
            loadAdminChat(empId);
        }
    } catch (e) {
        console.error(e);
    }
}

async function sendAdminMessage() {
    const id = val('chatEmployeeSelect'), msg = val('adminChatInput').trim();
    if(!id) {
        alert('يرجى اختيار موظف من القائمة أولاً');
        return;
    }
    if(!msg) return;
    try {
        await fetch('/api/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ employee_id: id, sender: 'admin', message: msg }) });
        document.getElementById('adminChatInput').value = '';
        loadAdminChat(id);
    } catch(e) { alert('فشل الإرسال'); }
}

async function checkUnreadMessages() {
    try {
        const counts = await fetch('/api/messages/unread/admin').then(r => r.json());
        unreadCounts = {}; counts.forEach(i => unreadCounts[i.employee_id] = i.count);
        const total = counts.reduce((s, i) => s + i.count, 0);
        const displayTxt = total > 9 ? '9+' : total;
        
        ['chatBadge', 'sidebarChatBadge', 'floatingChatBadge'].forEach(bid => {
            const b = document.getElementById(bid);
            if (b) {
                b.style.display = total > 0 ? (bid === 'sidebarChatBadge' ? 'inline-block' : 'flex') : 'none';
                b.textContent = displayTxt;
            }
        });
    } catch(e) {}
}

// ==========================================
// <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 6.5a4 4 0 0 1 5.6-3.6L17 6l1 3 3-1a4 4 0 0 1-5.2 4.6L7 21a2.1 2.1 0 0 1-3-3l8.7-8.8a4 4 0 0 1 1.8-2.7z"/></svg> Helpers & Utilities
// ==========================================
function setupEventListeners() {
    listen('addEmployeeForm', 'submit', handleAddEmployee);
    listen('editEmployeeForm', 'submit', handleEditEmployee);
    listen('addIncomeForm', 'submit', handleAddIncome);
    listen('addWithdrawalForm', 'submit', handleAddWithdrawal);
    listen('adminChatInput', 'keypress', (e) => { if (e.key === 'Enter') sendAdminMessage(); });

    // Close modals on clicking backdrop overlay
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.style.display = 'none';
            }
        });
    });

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal').forEach(m => m.style.display = 'none');
        }
    });
}

function toggleSection(id, sectionId) {
    const content = document.getElementById(id);
    if (!content) return;
    const nowOpen = content.classList.toggle('collapsed') === false;
    if (sectionId != null) {
        if (nowOpen) openSections.add(sectionId); else openSections.delete(sectionId);
        saveOpenSections();
    }
    const header = document.querySelector(`[aria-controls="${id}"]`);
    if (header) header.setAttribute('aria-expanded', String(nowOpen));
}
function updateDateHeader() {
    const now = new Date();
    setText('currentDateDisplay', now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));
}

function openModal(id) { 
    const el = document.getElementById(id);
    if (el) {
        if (window.MotionUI && typeof window.MotionUI.animateModalOpen === 'function') {
            window.MotionUI.animateModalOpen(el);
        } else {
            el.style.display = 'flex';
        }
    } else {
        console.warn(`[Modal] Element with ID "${id}" was not found.`);
    }
}

function closeModal(id) { 
    const el = document.getElementById(id);
    if (el) {
        if (window.MotionUI && typeof window.MotionUI.animateModalClose === 'function') {
            window.MotionUI.animateModalClose(el);
        } else {
            el.style.display = 'none';
        }
    }
}

function openLeaveModal() { 
    loadAllLeaveRequests();
    openModal('leaveModal'); 
}

async function loadAllLeaveRequests(filterStatus = '') {
    const tbody = document.getElementById('leaveTableBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px;">⏳ جاري تحميل طلبات الإجازة...</td></tr>';
    
    let url = '/api/leave-requests';
    if (filterStatus) url += `?status=${filterStatus}`;
    
    try {
        const res = await fetch(url);
        const leaves = await res.json();
        if (!leaves || leaves.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-gray);">لا توجد طلبات إجازة مسجلة</td></tr>';
            return;
        }

        tbody.innerHTML = leaves.map(l => {
            const statusBadge = l.status === 'approved'
                ? '<span class="badge-status badge-status-success">مقبول</span>'
                : (l.status === 'rejected' ? '<span class="badge-status badge-status-danger">مرفوض</span>' : '<span class="badge-status badge-status-warning">معلق</span>');
            
            const actions = l.status === 'pending' ? `
                <div style="display:flex; gap:6px; justify-content:center;">
                    <button class="btn btn-success" style="padding:4px 8px; font-size:12px;" onclick="handleLeaveAction(${l.id}, 'approved')"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg> قبول</button>
                    <button class="btn btn-danger" style="padding:4px 8px; font-size:12px;" onclick="handleLeaveAction(${l.id}, 'rejected')"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg> رفض</button>
                </div>
            ` : `<span style="font-size:12px; color:var(--text-gray);">${l.admin_notes || '—'}</span>`;

            const attBtn = l.attachment_path ? `
                <button class="btn btn-secondary" style="padding:3px 8px; font-size:11px; margin-top:3px;" onclick="previewAdminDoc('${l.attachment_path}', 'مرفق إجازة: ${l.employee_name}')">
                    <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12.5l-8.2 8.2a5 5 0 0 1-7-7L13 5.5a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4"/></svg> السكليف
                </button>
            ` : '';

            return `
                <tr>
                    <td style="font-weight:700;">${l.employee_name || 'موظف'} <span style="font-size:11px; color:var(--text-gray); font-weight:normal;">(${l.section_name || 'عام'})</span></td>
                    <td><span class="badge-status badge-status-info">${l.leave_type || 'إجازة اعتيادية'}</span></td>
                    <td dir="ltr" style="font-size:12px;">${l.start_date || '---'} إلى ${l.end_date || '---'}</td>
                    <td><strong>${l.days_count || 1}</strong> يوم</td>
                    <td style="font-size:12px; max-width:180px;">${l.reason || 'بدون تفاصيل'} ${attBtn}</td>
                    <td>${statusBadge}</td>
                    <td>${actions}</td>
                </tr>
            `;
        }).join('');
    } catch(e) {
        console.error('Error loading leave requests:', e);
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--danger); padding:15px;">تعذر تحميل البيانات</td></tr>';
    }
}

// ==========================================
// Employee Documents & Sick Leaves Management
// ==========================================
let currentDocStatusFilter = '';

function setDocStatusFilter(st) {
    currentDocStatusFilter = st;
    loadAdminDocuments();
}

function openDocumentsModal() {
    const s = document.getElementById('docAdminEmpFilter');
    if (s && employees) {
        const cur = s.value;
        s.innerHTML = '<option value="">جميع الموظفين</option>' + employees.map(e => `<option value="${e.id}">${e.name}</option>`).join('');
        s.value = cur;
    }
    loadAdminDocuments();
    openModal('documentsModal');
}

async function loadAdminDocuments() {
    const tbody = document.getElementById('adminDocsTableBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px;">⏳ جاري تحميل المستندات...</td></tr>';

    const empId = document.getElementById('docAdminEmpFilter')?.value || '';
    const docType = document.getElementById('docAdminTypeFilter')?.value || '';
    
    let url = `/api/admin/documents?`;
    if (currentDocStatusFilter) url += `status=${currentDocStatusFilter}&`;
    if (docType) url += `document_type=${docType}&`;
    if (empId) url += `employee_id=${empId}`;

    try {
        const res = await fetch(url);
        const docs = await res.json();
        
        if (!docs || docs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:25px; color:var(--text-gray);">لا توجد مستندات مسجلة</td></tr>';
            return;
        }

        const docTypesMap = {
            'sick_leave': { label: 'إجازة مرضية / سكليف', icon: 'fa-solid fa-stethoscope', color: '#ef4444' },
            'national_id': { label: 'هوية / إقامة', icon: 'fa-solid fa-id-card', color: '#3b82f6' },
            'driving_license': { label: 'رخصة قيادة', icon: 'fa-solid fa-car', color: '#10b981' },
            'expense_invoice': { label: 'فاتورة / مصروفات', icon: 'fa-solid fa-receipt', color: '#f59e0b' },
            'certificate': { label: 'شهادة تدريبية', icon: 'fa-solid fa-scroll', color: '#8b5cf6' },
            'other': { label: 'مستند رسمي', icon: 'fa-solid fa-file-lines', color: '#64748b' }
        };

        tbody.innerHTML = docs.map(d => {
            const meta = docTypesMap[d.document_type] || docTypesMap['other'];
            const statusBadge = d.status === 'approved'
                ? '<span class="badge-status badge-status-success">معتمد</span>'
                : (d.status === 'rejected' ? '<span class="badge-status badge-status-danger">مرفوض</span>' : '<span class="badge-status badge-status-warning">قيد المراجعة</span>');

            const isImage = (d.mime_type && d.mime_type.startsWith('image')) || d.file_path.match(/\.(jpg|jpeg|png|webp|gif)$/i);
            const safeTitle = (d.title || '').replace(/'/g, "\\'");
            const previewBtn = `
                <button class="btn btn-secondary" style="padding:4px 10px; font-size:12px;" onclick="previewAdminDoc('${d.file_path}', '${safeTitle}', '${d.mime_type || ''}')">
                    <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M3 18l6-6 4 4 3-3 5 5"/></svg> معاينة
                </button>
            `;

            const actions = d.status === 'pending' ? `
                <div style="display:flex; gap:6px; justify-content:center;">
                    <button class="btn btn-success" style="padding:4px 8px; font-size:12px;" onclick="handleDocumentAction(${d.id}, 'approved')"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg> اعتماد</button>
                    <button class="btn btn-danger" style="padding:4px 8px; font-size:12px;" onclick="handleDocumentAction(${d.id}, 'rejected')"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg> رفض</button>
                </div>
            ` : `
                <div style="font-size:12px; color:var(--text-gray); display:flex; align-items:center; justify-content:center; gap:6px;">
                    <span>${d.admin_notes || '—'}</span>
                    <button style="background:none; border:none; color:#cbd5e1; cursor:pointer; font-size:11px;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='#cbd5e1'" onclick="deleteAdminDocument(${d.id})" title="حذف">
                        <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>
                    </button>
                </div>
            `;

            return `
                <tr>
                    <td style="font-weight:700;">${d.employee_name || 'موظف'} <span style="font-size:11px; color:var(--text-gray); font-weight:normal;">(${d.section_name || 'عام'})</span></td>
                    <td><span class="badge-status" style="background:#f1f5f9; color:${meta.color}; font-weight:700;"><i class="${meta.icon}"></i> ${meta.label}</span></td>
                    <td>
                        <div style="font-weight:700; font-size:13px;">${d.title}</div>
                        ${d.notes ? `<div style="font-size:11.5px; color:var(--text-gray);">${d.notes}</div>` : ''}
                    </td>
                    <td>${previewBtn}</td>
                    <td dir="ltr" style="font-size:12px;">${formatDateYMD(d.created_at || Date.now())}</td>
                    <td>${statusBadge}</td>
                    <td>${actions}</td>
                </tr>
            `;
        }).join('');

    } catch (e) {
        console.error('Error loading admin docs:', e);
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--danger); padding:15px;">تعذر تحميل المستندات</td></tr>';
    }
}

async function handleDocumentAction(id, status) {
    const note = prompt(status === 'rejected' ? 'سبب رفض المستند (اختياري):' : 'ملاحظة للإدارة والموظف (مثال: تم اعتماد التقرير الطبي):');
    if (status === 'rejected' && note === null) return;
    try {
        const res = await fetch(`/api/admin/documents/${id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status, admin_notes: note || '' })
        });
        if (res.ok) {
            loadAdminDocuments();
            loadPendingRequests();
        }
    } catch (e) {
        alert('حدث خطأ في تحديث حالة المستند');
    }
}

async function deleteAdminDocument(id) {
    if (!confirm('هل تريد حذف هذا المستند نهائياً؟')) return;
    try {
        const res = await fetch(`/api/employee/documents/${id}`, { method: 'DELETE' });
        if (res.ok) loadAdminDocuments();
    } catch (e) {}
}

function previewAdminDoc(filePath, title, mimeType) {
    const titleEl = document.getElementById('adminDocPreviewTitle');
    const bodyEl = document.getElementById('adminDocPreviewBody');
    const dlBtn = document.getElementById('adminDocDownloadBtn');

    if (titleEl) titleEl.innerHTML = `<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5"/></svg> ${title || 'معاينة المستند'}`;
    if (dlBtn) dlBtn.href = filePath;

    const isImage = (mimeType && mimeType.startsWith('image')) || filePath.match(/\.(jpg|jpeg|png|webp|gif)$/i);

    if (isImage) {
        bodyEl.innerHTML = `<img src="${filePath}" style="max-width:100%; max-height:65vh; border-radius:10px; object-fit:contain; box-shadow:0 10px 30px rgba(0,0,0,0.5);">`;
    } else {
        bodyEl.innerHTML = `
            <div style="padding:40px 20px;">
                <svg class="ic " style="font-size:52px; color:#ef4444; margin-bottom:15px; display:block;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5M9 17c2-4 4-4 6 0"/></svg>
                <div style="font-size:16px; font-weight:700; color:#ffffff; margin-bottom:15px;">ملف تقرير طبي / مستند PDF</div>
                <a href="${filePath}" target="_blank" class="btn btn-primary" style="display:inline-block; padding:10px 20px; font-size:13px; text-decoration:none;">
                    <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4L10 14M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/></svg> فتح في نافذة كاملة
                </a>
            </div>
        `;
    }

    openModal('docAdminPreviewModal');
}
function backupDatabase() { openModal('backupModal'); }
async function downloadDbBackup() {
    const res = await fetch('/api/backup');
    if (!res.ok) { alert('تعذر تنزيل النسخة الاحتياطية'); return; }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'workshop-backup.json';
    a.click();
    URL.revokeObjectURL(a.href);
}

async function uploadAndRestoreDatabase(input) {
    const file = input.files[0];
    if (!file) return;

    if (!confirm(`<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3L2 20h20zM12 10v4M12 17.5v.5"/></svg> تحذير مهم:\nهل أنت متأكد من استعادة قاعدة البيانات من الملف (${file.name})؟\nسيتم استبدال البيانات الحالية على السيرفر بالبيانات الموجودة في هذا الملف واسترجاع كافة سجلات الموظفين والدخل.`)) {
        input.value = '';
        return;
    }

    const formData = new FormData();
    formData.append('backup_file', file);

    try {
        if (typeof showToast === 'function') showToast('جاري رفع واستعادة قاعدة البيانات...', 'info');
        const res = await fetch('/api/backup/restore', {
            method: 'POST',
            body: formData
        });
        const result = await res.json();
        if (res.ok) {
            alert(result.message);
            closeModal('backupModal');
            location.reload();
        } else {
            alert('خطأ: ' + (result.message || 'فشلت عملية الاستعادة'));
        }
    } catch (e) {
        console.error(e);
        alert('حدث خطأ أثناء الاتصال بالسيرفر');
    } finally {
        input.value = '';
    }
}
function checkNotifications() { fetch('/api/notifications').then(r => r.json()).then(d => { if(d.total > 0 && d.total !== document.getElementById('notifBadgeDot').innerText) { /* old logic replaced */ } }); }

let unreadAdminCount = 0;
let isFirstNotifLoad = true;

function playNotificationSound() {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime); // Note A5
        osc.frequency.setValueAtTime(1760, ctx.currentTime + 0.1); // Note A6
        gainNode.gain.setValueAtTime(0, ctx.currentTime);
        gainNode.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 0.02);
        gainNode.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.3);
    } catch(e) {}
}

function toggleAdminNotif() {
    const dropdown = document.getElementById('adminNotifDropdown');
    if (!dropdown) return;
    const isOpening = dropdown.style.display !== 'block';
    dropdown.style.display = isOpening ? 'block' : 'none';
    if (isOpening) {
        loadAdminNotifications();
    }
}

async function loadAdminNotifications() {
    try {
        const res = await fetch(`/api/sys_notifications?recipient_type=admin`);
        const notifs = await res.json();
        
        const list = document.getElementById('adminNotifList');
        const newUnreadCount = notifs.filter(n => n.is_read === 0).length;
        
        if (!isFirstNotifLoad && newUnreadCount > unreadAdminCount) {
            playNotificationSound();
        }
        unreadAdminCount = newUnreadCount;
        isFirstNotifLoad = false;
        
        const badge = document.getElementById('notifBadgeDot');
        if (unreadAdminCount > 0) {
            badge.style.display = 'flex';
            badge.innerText = unreadAdminCount > 9 ? '9+' : unreadAdminCount;
        } else {
            badge.style.display = 'none';
        }

        if (notifs.length === 0) {
            list.innerHTML = '<div style="padding: 15px; text-align: center; color: var(--text-gray); font-size: 12px;">لا توجد إشعارات</div>';
            return;
        }

        list.innerHTML = notifs.map(n => `
            <div style="padding: 15px; border-bottom: 1px solid #f1f5f9; cursor: pointer; transition: background 0.2s; background: ${n.is_read === 0 ? '#eff6ff' : 'transparent'};" onclick="markAdminRead(${n.id}, this)">
                <div style="font-weight: 700; font-size: 13px; color: ${n.type==='warning'?'#d97706':'#1e293b'}; margin-bottom: 4px;">${n.title} ${n.is_read===0?'<svg class="ic " style="color: #ef4444;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>':''}</div>
                <div style="font-size: 12px; color: #64748b;">${n.message}</div>
                <div style="font-size: 10px; color: #94a3b8; margin-top: 5px; text-align: left;">${new Date(n.created_at).toLocaleString('en-GB')}</div>
            </div>
        `).join('');
    } catch(e) {}
}

async function markAdminRead(id, element) {
    if(!element.innerHTML.includes('<svg class="ic " style="color: #ef4444;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>')) return;
    try {
        await fetch(`/api/sys_notifications/${id}/read`, { method: 'PUT' });
        element.style.background = 'transparent';
        element.innerHTML = element.innerHTML.replace('<svg class="ic " style="color: #ef4444;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>', '');
        
        unreadAdminCount--;
        const badge = document.getElementById('notifBadgeDot');
        if (unreadAdminCount > 0) {
            badge.innerText = unreadAdminCount > 9 ? '9+' : unreadAdminCount;
        } else {
            badge.style.display = 'none';
        }
    } catch(e) {}
}

async function markAllAdminRead() {
    try {
        await fetch(`/api/sys_notifications/read_all`, {
           method: 'PUT', headers: {'Content-Type': 'application/json'},
           body: JSON.stringify({ recipient_type: 'admin' })
        });
        loadAdminNotifications();
    } catch(e) {}
}

// Close dropdown on outside click
document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('adminNotifDropdown');
    const wrapper = document.querySelector('.notif-wrapper');
    if (dropdown && wrapper && dropdown.style.display === 'block' && !wrapper.contains(e.target)) {
        dropdown.style.display = 'none';
    }
});

async function loadAdminInspectionStats() {
    const stats = await fetch('/api/admin/inspection-stats').then(r => r.json());
    // (Inspection logic UI omitted for brevity, but stays in background)
}

// Global UI Helpers
const setText = (id, txt) => { const el = document.getElementById(id); if(el) el.textContent = txt; };
const val = (id) => document.getElementById(id)?.value;
const listen = (id, ev, fn) => { const el = document.getElementById(id); if(el) el.addEventListener(ev, fn); };
const isVisible = (id) => document.getElementById(id)?.style.display === 'flex';
const getPercentColor = (p) => p >= 100 ? '#10b981' : p >= 75 ? '#f59e0b' : '#ef4444';
const updateSectionSelects = () => { 
    ['empSection', 'editEmpSection', 'addEmpSection'].forEach(sid => { 
        const s = document.getElementById(sid); 
        if(s) {
            const cur = s.value;
            s.innerHTML = sections.map(sec => `<option value="${sec.id}">${sec.name}</option>`).join('');
            if (cur && sections.some(sec => sec.id == cur)) s.value = cur;
        }
    }); 
};
const updateBankSelects = () => {
    ['empBank', 'editEmpBank', 'addEmpBank'].forEach(bid => {
        const s = document.getElementById(bid);
        if (s && banks && banks.length > 0) {
            const currentVal = s.value;
            s.innerHTML = banks.map(b => `<option value="${b.name}">${b.name}</option>`).join('');
            if (currentVal && banks.some(b => b.name === currentVal)) {
                s.value = currentVal;
            }
        }
    });
};
async function loadBanks() {
    try {
        const res = await fetch('/api/banks');
        banks = await res.json();
        updateBankSelects();
    } catch (e) {
        console.warn('Banks load error:', e);
    }
}
const getFormData = (id) => Object.fromEntries(new FormData(document.getElementById(id)));

// --- Excel Import Salaries (Admin Home) ---
function openImportSalariesModal() {
    const resDiv = document.getElementById('importSalariesResult');
    if (resDiv) {
        resDiv.style.display = 'none';
        resDiv.innerHTML = '';
    }
    const fileInput = document.getElementById('importSalariesFileInput');
    if (fileInput) fileInput.value = '';
    const modal = document.getElementById('importSalariesModal');
    if (modal) modal.style.display = 'flex';
}


async function importSalariesFromExcel(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const resultDiv = document.getElementById('importSalariesResult');
    resultDiv.style.display = 'block';
    resultDiv.innerHTML = 'جاري قراءة مسير الرواتب بالتواريخ والغيابات الحمراء...';
    try {
        const wb = XLSX.read(await file.arrayBuffer(), { cellStyles: true, cellDates: true });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const firstRows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: true }).slice(0, 3);
        if (firstRows.some(r => Array.isArray(r) && r.some(c => /بصم/.test(String(c || ''))))) {
            resultDiv.innerHTML = 'هذا ملف بصمات حضور (InOutData) وليس مسير رواتب، فلم يُحفظ شيء. استورده من: سجل الحضور والانصراف والأثر المالي ثم زر «استيراد بصمات (InOutData)».';
            return;
        }
        const ws = wb.Sheets[wb.SheetNames.find(n => { const sh = wb.Sheets[n]; return sh && Object.values(sh).some(c => c && String(c.v || '').trim() === 'التاريخ'); }) || wb.SheetNames[0]];
        const range = XLSX.utils.decode_range(ws['!ref']);
        const cell = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
        const isRed = c => {
            const rgb = c && c.s && c.s.font && c.s.font.color && c.s.font.color.rgb;
            return rgb && /FF0000|C00000|E53935/i.test(String(rgb));
        };
        const employees = {};
        const summaryLabels = {
            'الراتب الاساسي': 'base_salary', 'خصم غيابات': 'absence_deduction',
            'ايداع مؤسسة': 'institution_deposit', 'التارقت': 'target_incentive'
        };
        let headerRow = range.s.r;
        for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 5); r++) {
            for (let c = range.s.c; c <= range.e.c; c++) {
                if (String(cell(r, c)?.v || '').trim() === 'التاريخ') { headerRow = r; break; }
            }
        }
        const dateCols = [];
        for (let c = range.s.c; c <= range.e.c; c++)
            if (String(cell(headerRow, c)?.v || '').trim() === 'التاريخ') dateCols.push(c);
        for (let c = range.s.c; c <= range.e.c; c++) {
            const name = cell(headerRow, c) && String(cell(headerRow, c).v || '').trim();
            if (!name || name === 'التاريخ' || /^\d+(\.\d+)?$/.test(name)) continue;
            const dateCol = [...dateCols].reverse().find(d => d < c) ?? range.s.c;
            employees[name] = { name, withdrawals: [], absences: [], _periods: {} };
            for (let r = headerRow + 1; r <= range.e.r; r++) {
                const dateCell = cell(r, dateCol) || cell(r, range.s.c);
                const label = dateCell && String(dateCell.v || '').trim();
                // عناوين الملخص في العمود الأول فقط، والنصف الثاني من
                // المصفوفة له عمود تاريخ خاص به بلا عناوين، فبدون هذا
                // الرجوع يفقد موظفوه الأساسي والإيداع والتارقت.
                const firstLabel = String(cell(r, range.s.c)?.v || '').trim();
                const valueCell = cell(r, c);
                const value = valueCell ? Number(valueCell.v) : NaN;
                if (summaryLabels[label] || summaryLabels[firstLabel]) {
                    if (!isNaN(value)) employees[name][summaryLabels[label] || summaryLabels[firstLabel]] = value;
                    continue;
                }
                const rawDate = dateCell && dateCell.v;
                if (!rawDate) continue;
                if (isRed(valueCell) && isNaN(value)) { const d0 = rawDate instanceof Date ? rawDate.getFullYear() + '-' + String(rawDate.getMonth() + 1).padStart(2, '0') + '-' + String(rawDate.getDate()).padStart(2, '0') : String(rawDate).slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d0)) employees[name].absences.push({ date: d0, amount: 0 }); continue; }
                if (isNaN(value)) continue;
                const date = rawDate instanceof Date ? rawDate.getFullYear() + '-' + String(rawDate.getMonth() + 1).padStart(2, '0') + '-' + String(rawDate.getDate()).padStart(2, '0') : String(rawDate).slice(0, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
                employees[name]._periods[date.slice(0, 7)] = (employees[name]._periods[date.slice(0, 7)] || 0) + 1;
                if (isRed(valueCell)) employees[name].absences.push({ date, amount: value });
                else if (value > 0) employees[name].withdrawals.push({ date, amount: value });
            }
        }
        const list = Object.values(employees).filter(e => e.withdrawals.length || e.absences.length || e.base_salary);
        for (const e of list) {
            e.period = Object.entries(e._periods || {}).sort((a, b) => b[1] - a[1])[0]?.[0]
                || (e.withdrawals[0]?.date || e.absences[0]?.date || '').slice(0, 7);
            e.withdrawals = e.withdrawals.filter(w => w.date.startsWith(e.period));
            e.absences = e.absences.filter(a => a.date.startsWith(e.period));
            delete e._periods;
        }
        window._salaryImportPreview = list;
        let diffByName = {};
        try {
            const pvRes = await fetch('/api/employees/import-salaries-detailed/preview', {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + localStorage.getItem('token') },
                body: JSON.stringify({ employees: list })
            });
            const pvData = await pvRes.json();
            (pvData.previews || []).forEach(pv => { diffByName[pv.name] = pv; });
        } catch (e) { diffByName = {}; }
        resultDiv.innerHTML = '<div style="font-weight:800;margin-bottom:10px;">معاينة الاستيراد: راجع ثم أكد الحفظ، واطبع ملخص أي موظف PDF</div>' +
            list.map((e, i) => {
                const totalW = e.withdrawals.reduce((a, w) => a + w.amount, 0);
                return `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:10px;">
                  <b>${e.name}</b> | شهر ${e.period || ''} | أساسي ${e.base_salary || 0} | سحبيات ${totalW.toLocaleString('en-US')} (${e.withdrawals.length}) |
                  <span style="color:#dc2626;font-weight:800;">غيابات ${e.absences.length}</span> |
                  خصم غياب ${e.absence_deduction || 0} | إيداع مؤسسة ${e.institution_deposit || 0} | حافز تارجت ${e.target_incentive || 0}
                  <button type="button" class="btn btn-secondary" onclick="printEmployeeSalarySummary(${i})">طباعة ملخص PDF</button>
                  <div style="font-size:13px;margin-top:6px;">${e.withdrawals.map(w => w.date + ': ' + w.amount).join(' | ')}</div>
                  ${(() => { const pv = diffByName[e.name]; if (!pv) return '<div style="color:#b45309;font-weight:700;margin-top:8px;">تعذرت معاينة الفروق مع المسجل حاليًا</div>';
                    const fmt = arr => arr && arr.length ? arr.map(w => w.date + ': ' + w.amount).join(' | ') : 'لا شيء';
                    return `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;margin-top:8px;font-size:13px;line-height:1.9">
                      <b>مزامنة إكسل ${pv.period} (المصدر المعتمد)</b><br>
                      <span style="color:#047857;font-weight:700;">سيُضاف:</span> ${fmt(pv.added)}<br>
                      <span style="color:#dc2626;font-weight:700;">سيُحذف من سحوبات استيراد الشهر:</span> ${fmt(pv.removed)}<br>
                      سحوبات يدوية معتمدة تبقى: ${pv.manual_total || 0} | <b>المجموع بعد المزامنة: ${pv.total_after}</b> | <b>المتبقي بعد المزامنة: ${pv.remaining_after}</b>
                    </div>`; })()}
                  <div style="font-size:13px;color:#dc2626;">${e.absences.map(a => 'غياب ' + a.date).join(' | ')}</div>
                </div>`;
            }).join('') +
            '<button type="button" class="btn btn-primary" onclick="confirmSalaryImport(this)">تأكيد حفظ الاستيراد</button>';
    } catch (e) {
        resultDiv.innerHTML = 'تعذرت قراءة الملف: ' + e.message;
    } finally { input.value = ''; }
}
async function confirmSalaryImport(btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ حفظ الاستيراد...'; }
    try {
        const res = await fetch('/api/employees/import-salaries-detailed', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + localStorage.getItem('token') },
            body: JSON.stringify({ employees: window._salaryImportPreview || [] })
        });
        const text = await res.text();
        let d = {};
        try { d = JSON.parse(text); } catch (e) { d = { success: false, message: text.slice(0, 200) }; }
        if (!res.ok || !d.success) throw new Error(d.message || ('فشل الحفظ (' + res.status + ')'));
        alert(d.message + ' | سحبيات ' + d.withdrawals + ' | غيابات ' + d.absences +
            ((d.unmatched || []).length ? ' | غير مطابق: ' + d.unmatched.join('، ') : ''));
        if (typeof loadData === 'function') loadData();
        closeModal('importSalariesModal');
    } catch (e) {
        // لا فشل صامت: تبقى النافذة مفتوحة والسبب ظاهرًا لإعادة المحاولة.
        alert('لم يُحفظ الاستيراد: ' + e.message);
        if (btn) { btn.disabled = false; btn.textContent = 'تأكيد حفظ الاستيراد'; }
    }
}
function printEmployeeSalarySummary(index) {
    const e = (window._salaryImportPreview || [])[index];
    if (!e) return;
    const totalW = e.withdrawals.reduce((a, w) => a + w.amount, 0);
    const net = (e.base_salary || 0) - totalW - (e.absence_deduction || 0) -
        (e.institution_deposit || 0) + (e.target_incentive || 0);
    const win = window.open('', '_blank');
    win.document.write(`<html dir="rtl"><head><meta charset="UTF-8"><title>ملخص ${e.name}</title>
      <style>@page{size:A4 portrait;margin:10mm}body{font-family:Tahoma,Arial;padding:30px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #ccc;padding:8px;text-align:right}.red{color:#dc2626;font-weight:800}</style></head>
      <body><h2>ملخص سحبيات وغيابات: ${e.name}</h2>
      <p>الراتب الأساسي: ${e.base_salary || 0} | إجمالي السحبيات: ${totalW} | خصم الغيابات: ${e.absence_deduction || 0} |
      إيداع المؤسسة: ${e.institution_deposit || 0} | حافز التارجت: ${e.target_incentive || 0} | <b>الصافي المتبقي: ${net}</b></p>
      <h3>السحبيات بالتاريخ</h3><table><tr><th>التاريخ</th><th>المبلغ</th></tr>
      ${e.withdrawals.map(w => `<tr><td>${w.date}</td><td>${w.amount}</td></tr>`).join('')}</table>
      <h3 class="red">الغيابات بالتاريخ</h3><table><tr><th>التاريخ</th><th>مبلغ الخصم بالخلية</th></tr>
      ${e.absences.map(a => `<tr><td class="red">${a.date}</td><td>${a.amount || ''}</td></tr>`).join('')}</table>
      </body></html>`);
    win.document.close(); win.focus(); win.print();
}
window.confirmSalaryImport = confirmSalaryImport;
window.printEmployeeSalarySummary = printEmployeeSalarySummary;

// Fallbacks for compatibility
function openImportEmployeesModal() {
    openImportSalariesModal();
}
async function importEmployeesFromExcel(input) {
    return importSalariesFromExcel(input);
}

function downloadImportTemplate() {
    const rows = [
        ['اسم', 'قسم', 'هدف', 'راتب', 'مستخدم', 'كلمة المرور', 'بنك'],
        ['محمد علي', 'مكانيكا', '5000', '3000', 'mohammed', 'pass123', 'الاهلي'],
        ['فهد أحمد', 'كهرباء', '4000', '2500', 'fahad', 'pass123', 'الراجحي'],
        ['خالد سعد', 'كشف', '6000', '3500', '', '', 'كاش'],
    ];
    const csvContent = '\uFEFF' + rows.map(r => r.join('\t')).join('\n');
    const blob = new Blob([csvContent], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'نموذج_استيراد_موظفين.xls';
    a.click();
    URL.revokeObjectURL(url);
}

function toggleMobileSidebar(forceState) {
    const sb = document.getElementById('adminSidebar') || document.querySelector('.sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (!sb) return;
    
    if (typeof forceState === 'boolean') {
        if (forceState) {
            sb.classList.add('open');
            if (overlay) overlay.classList.add('open');
        } else {
            sb.classList.remove('open');
            if (overlay) overlay.classList.remove('open');
        }
    } else {
        sb.classList.toggle('open');
        if (overlay) overlay.classList.toggle('open');
    }
}

function toggleSidebarCollapse() {
    const sb = document.getElementById('adminSidebar') || document.querySelector('.sidebar');
    const layout = document.querySelector('.app-layout');
    if (!sb) return;

    const isCollapsed = sb.classList.toggle('collapsed');
    if (layout) layout.classList.toggle('sidebar-collapsed', isCollapsed);
    localStorage.setItem('adminSidebarCollapsed', isCollapsed ? '1' : '0');

    const toggleBtnIcon = document.querySelector('#desktopSidebarToggle i');
    if (toggleBtnIcon) {
        toggleBtnIcon.className = isCollapsed ? 'fa-solid fa-angles-left' : 'fa-solid fa-angles-right';
    }
}

function initSidebarCollapseState() {
    const saved = localStorage.getItem('adminSidebarCollapsed');
    if (saved === '1' && window.innerWidth > 768) {
        const sb = document.getElementById('adminSidebar') || document.querySelector('.sidebar');
        const layout = document.querySelector('.app-layout');
        if (sb) sb.classList.add('collapsed');
        if (layout) layout.classList.add('sidebar-collapsed');
        const toggleBtnIcon = document.querySelector('#desktopSidebarToggle i');
        if (toggleBtnIcon) {
            toggleBtnIcon.className = 'fa-solid fa-angles-left';
        }
    }
}

// Global window mappings
window.openImportSalariesModal = openImportSalariesModal;
window.importSalariesFromExcel = importSalariesFromExcel;
window.openImportEmployeesModal = openImportEmployeesModal;
window.importEmployeesFromExcel = importEmployeesFromExcel;
window.downloadImportTemplate = downloadImportTemplate;
window.openModal = openModal;
window.closeModal = closeModal;
window.toggleMobileSidebar = toggleMobileSidebar;
window.toggleSidebarCollapse = toggleSidebarCollapse;
window.openAttendanceModal = openAttendanceModal;
window.loadAttendanceReport = loadAttendanceReport;
window.setAttendanceTodayFilter = setAttendanceTodayFilter;
window.setAttendanceMonthFilter = setAttendanceMonthFilter;
window.exportAttendanceToExcel = exportAttendanceToExcel;
window.printAttendanceReport = printAttendanceReport;
window.updateAttendanceSummaryCards = updateAttendanceSummaryCards;
window.openShiftModal = openShiftModal;
window.openLeaveModal = openLeaveModal;
window.openDocumentsModal = openDocumentsModal;
window.toggleAdminChat = toggleAdminChat;
window.sendAdminMessage = sendAdminMessage;
window.loadAdminChat = loadAdminChat;
window.showView = showView;

// ==========================================
// 🔒 Privacy Blur Mode (تغبيش المعلومات الحساسة)
// ==========================================
let privacyBlurActive = true;
let privacyCountdownInterval = null;
let privacySecondsRemaining = 300; // 5 minutes

function initPrivacyBlur() {
    const savedState = localStorage.getItem('adminPrivacyBlurPermanent');
    if (savedState === 'disabled') {
        privacyBlurActive = false;
        document.body.classList.remove('privacy-blur-active');
        updatePrivacyButtonUI(false, false);
    } else {
        privacyBlurActive = true;
        document.body.classList.add('privacy-blur-active');
        updatePrivacyButtonUI(true, false);
    }
}

function updatePrivacyButtonUI(isBlurred, isTimerActive) {
    const btn = document.getElementById('privacyBlurBtn');
    const icon = document.getElementById('privacyBlurIcon');
    const text = document.getElementById('privacyBlurText');
    const badge = document.getElementById('privacyTimerBadge');
    if (!btn || !icon || !text) return;

    if (isBlurred) {
        btn.classList.add('active');
        icon.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:middle;flex:none"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
        text.textContent = 'تغبيش الأرقام';
        if (badge) badge.style.display = 'none';
    } else {
        btn.classList.remove('active');
        icon.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:middle;flex:none"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
        text.textContent = isTimerActive ? 'مكشوف (مؤقت)' : 'الأرقام مكشوفة';
        if (badge && isTimerActive) badge.style.display = 'inline-block';
    }
}

function togglePrivacyBlur(forcePermanentToggle = false) {
    if (forcePermanentToggle) {
        // تعطيل أو تفعيل نهائي
        if (privacyBlurActive) {
            privacyBlurActive = false;
            document.body.classList.remove('privacy-blur-active');
            localStorage.setItem('adminPrivacyBlurPermanent', 'disabled');
            clearInterval(privacyCountdownInterval);
            updatePrivacyButtonUI(false, false);
            if (typeof smartAlert === 'function') smartAlert('تم إلغاء التغبيش بشكل دائم');
        } else {
            privacyBlurActive = true;
            document.body.classList.add('privacy-blur-active');
            localStorage.removeItem('adminPrivacyBlurPermanent');
            clearInterval(privacyCountdownInterval);
            updatePrivacyButtonUI(true, false);
            if (typeof smartAlert === 'function') smartAlert('تم تفعيل التغبيش الدائم لحماية الخصوصية');
        }
        return;
    }

    if (privacyBlurActive) {
        // تعطيل مؤقت لمدة 5 دقائق
        privacyBlurActive = false;
        document.body.classList.remove('privacy-blur-active');
        privacySecondsRemaining = 300;
        updatePrivacyButtonUI(false, true);

        clearInterval(privacyCountdownInterval);
        privacyCountdownInterval = setInterval(() => {
            privacySecondsRemaining--;
            const mins = String(Math.floor(privacySecondsRemaining / 60)).padStart(2, '0');
            const secs = String(privacySecondsRemaining % 60).padStart(2, '0');
            const badge = document.getElementById('privacyTimerBadge');
            if (badge) badge.textContent = `${mins}:${secs}`;

            if (privacySecondsRemaining <= 0) {
                // انقضاء الـ 5 دقائق -> إعادة التغبيش التلقائي فوراً
                clearInterval(privacyCountdownInterval);
                privacyBlurActive = true;
                document.body.classList.add('privacy-blur-active');
                updatePrivacyButtonUI(true, false);
                if (typeof smartAlert === 'function') {
                    smartAlert('تم إعادة تفعيل التغبيش التلقائي لحماية الخصوصية (مرور 5 دقائق)');
                }
            }
        }, 1000);

        if (typeof smartAlert === 'function') {
            smartAlert('تم إظهار الأرقام (سيعاد التغبيش تلقائياً بعد 5 دقائق)');
        }
    } else {
        // إعادة التفعيل الفوري
        clearInterval(privacyCountdownInterval);
        privacyBlurActive = true;
        document.body.classList.add('privacy-blur-active');
        localStorage.removeItem('adminPrivacyBlurPermanent');
        updatePrivacyButtonUI(true, false);
        if (typeof smartAlert === 'function') {
            smartAlert('تم تفعيل تغبيش المعلومات الحساسة');
        }
    }
}

// ==========================================
// 🌙 Dark Mode System for Admin Dashboard
// ==========================================
function initAdminTheme() {
    const isDark = localStorage.getItem('adminDarkMode') === 'true' || localStorage.getItem('darkMode') === 'true';
    if (isDark) {
        document.body.classList.add('dark-mode');
    } else {
        document.body.classList.remove('dark-mode');
    }
    updateThemeButtonUI(isDark);
}

function updateThemeButtonUI(isDark) {
    const icon = document.getElementById('themeToggleIcon');
    const text = document.getElementById('themeToggleText');
    if (icon) icon.innerHTML = isDark ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:middle;flex:none"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>' : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:inline-block;vertical-align:middle;flex:none"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    if (text) text.textContent = isDark ? 'الوضع الفاتح' : 'الوضع الليلي';
}

function toggleAdminDarkMode() {
    const isDark = document.body.classList.toggle('dark-mode');
    localStorage.setItem('adminDarkMode', isDark ? 'true' : 'false');
    localStorage.setItem('darkMode', isDark ? 'true' : 'false');
    updateThemeButtonUI(isDark);

    if (window.Motion && typeof window.Motion.animate === 'function') {
        const btn = document.getElementById('themeToggleBtn');
        if (btn) window.Motion.animate(btn, { scale: [0.85, 1.05, 1], rotate: [0, 15, 0] }, { duration: 0.35 });
    }
}

window.togglePrivacyBlur = togglePrivacyBlur;
window.toggleAdminDarkMode = toggleAdminDarkMode;

// Initialize!
init();


// استيراد بصمات جهاز الحضور InOutData.xls
async function importAttendanceFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', cellDates: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
        const punches = [];
        for (let i = 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || !r[0] || r[1] === undefined || r[1] === '') continue;
            const pad = n => String(n).padStart(2, '0');
            const wallClock = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
            let dt = r[1]; let datetime;
            if (typeof dt === 'number') { const d = new Date(Math.round((dt - 25569) * 86400 * 1000)); datetime = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()); }
            else if (dt instanceof Date) datetime = wallClock(dt);
            else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(String(dt))) datetime = String(dt).replace('T', ' ').slice(0, 19);
            else { const d = new Date(dt); if (isNaN(d)) continue; datetime = wallClock(d); }
            punches.push({ name: String(r[0]).trim(), code: String(r[2] ?? '').trim(), datetime });
        }
        if (!punches.length) { alert('لم أجد بصمات في الملف. تأكد أنه ملف InOutData من جهاز البصمة.'); return; }
        const grace = parseInt(document.getElementById('attendanceGrace')?.value, 10) || 0;
        const token = localStorage.getItem('token') || localStorage.getItem('auth_token');
        const res = await fetch('/api/attendance/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ punches, grace_minutes: grace })
        });
        const data = await res.json();
        if (!res.ok || !data.success) { alert(data.message || 'فشل الاستيراد'); return; }
        let msg = 'تم الاستيراد: ' + data.imported_days + ' يوم حضور، تأخير ' + data.late_days + ' يوم، خروج مبكر ' + data.early_days + ' يوم، بصمة ناقصة ' + data.missing_punch + ' يوم.';
        if (data.unmatched && data.unmatched.length) msg += '\nأسماء لم تطابق موظفًا: ' + data.unmatched.join('، ');
        alert(msg);
        const dates = punches.map(x => x.datetime.slice(0, 10)).sort();
        const fromEl = document.getElementById('attendanceFromDate');
        const toEl = document.getElementById('attendanceToDate');
        if (fromEl && dates.length) fromEl.value = dates[0];
        if (toEl && dates.length) toEl.value = dates[dates.length - 1];
        loadAttendanceReport('range');
    } catch (e) {
        alert('تعذر قراءة الملف: ' + e.message);
    } finally { input.value = ''; }
}
function downloadAttendanceTemplate() {
    const csv = 'الاسم,التاريخ والوقت,رقم البصمه\nمثال موظف,2026-12-01 08:05:00,1\nمثال موظف,2026-12-01 18:02:00,1\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'attendance-import-template.csv';
    a.click();
}
function copyAttendancePrompt() {
    const text = 'عبئ نموذج استيراد الحضور: الأعمدة (الاسم، التاريخ والوقت، رقم البصمه). كل بصمة في سطر مستقل، الاسم كما هو مسجل في النظام أو اسم المستخدم، والتاريخ والوقت بصيغة YYYY-MM-DD HH:mm:ss، ولا تحذف أي بصمة ولا تدمج الحضور والانصراف في سطر واحد.';
    navigator.clipboard.writeText(text).then(() => alert('نُسخ برومبت تعبئة نموذج الحضور'));
}
