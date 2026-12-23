/**
 * ====================================================================
 * <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16l1.5-6A2 2 0 0 1 7.4 8.5h9.2a2 2 0 0 1 1.9 1.5L20 16M3 16h18v4h-2.5M3 20h2.5"/><circle cx="7" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/></svg> Atenza App - Central Application Configuration & Branding Manager
 * ====================================================================
 * 
 * To change the app name from ONE place:
 * 1. Change `DEFAULT_APP_NAME` in this file, OR
 * 2. Change it directly in the browser via Settings (settings.html).
 * 
 * All page titles, headers, brand elements, and printable receipts
 * synchronize automatically with this configuration.
 */

(function (global) {
    'use strict';

    // 🔐 إرفاق Token الجلسة تلقائيًا بكل نداءات API من أي صفحة تحمّل هذا الملف،
    // وتحويل المستخدم لصفحة الدخول عند انتهاء الجلسة (401).
    (function installAuthFetch() {
        if (typeof window === 'undefined' || !window.fetch || window.__authFetchInstalled) return;
        window.__authFetchInstalled = true;
        const originalFetch = window.fetch.bind(window);
        window.fetch = async function (input, init) {
            let url = '';
            try { url = typeof input === 'string' ? input : (input && input.url) || ''; } catch (e) { }
            let pathname = url;
            try { pathname = new URL(url, window.location.href).pathname; } catch (e) { }
            const isApi = pathname.startsWith('/api/');
            const isLogin = pathname === '/api/login';
            if (isApi && !isLogin) {
                const token = localStorage.getItem('token');
                if (token && token !== 'authenticated') {
                    const headers = new Headers((init && init.headers) || (typeof input !== 'string' && input.headers) || {});
                    if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + token);
                    if (typeof input !== 'string' && typeof Request !== 'undefined' && input instanceof Request) {
                        input = new Request(input, { headers });
                    } else {
                        init = Object.assign({}, init, { headers });
                    }
                }
            }
            const response = await originalFetch(input, init);
            if (response.status === 401 && isApi && !isLogin &&
                pathname !== '/api/settings' && !pathname.startsWith('/api/track/') &&
                !/login\.html$/.test(window.location.pathname)) {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                window.location.href = 'login.html';
            }
            return response;
        };
    })();

    const APP_CONFIG = {
        // 🌟 Default System Branding (Single source of truth)
        DEFAULT_APP_NAME: 'Atenza App',
        DEFAULT_APP_SHORT_NAME: 'Atenza',
        DEFAULT_WORKSHOP_NAME: 'Atenza App',
        DEFAULT_TAGLINE: 'نظام إدارة الورشة والموظفين',
        VERSION: '5.0',

        // Get currently cached or default app name
        getAppName: function () {
            return localStorage.getItem('app_name') || this.DEFAULT_APP_NAME;
        },

        // Get currently cached or default workshop name
        getWorkshopName: function () {
            return localStorage.getItem('workshop_name') || this.DEFAULT_WORKSHOP_NAME;
        },

        // Get currently cached or default public app URL
        getPublicAppUrl: function () {
            return localStorage.getItem('public_app_url') || '';
        },

        // Save new app name to local cache
        setAppName: function (name) {
            if (name && typeof name === 'string') {
                localStorage.setItem('app_name', name.trim());
            }
        },

        // Save new workshop name to local cache
        setWorkshopName: function (name) {
            if (name && typeof name === 'string') {
                localStorage.setItem('workshop_name', name.trim());
            }
        },

        // Save new public app URL to local cache
        setPublicAppUrl: function (url) {
            if (typeof url === 'string') {
                localStorage.setItem('public_app_url', url.trim());
            }
        },

        // Apply branding across the entire document
        applyToDOM: function (appName, workshopName) {
            const activeAppName = appName || this.getAppName();
            const activeWorkshop = workshopName || this.getWorkshopName();

            // 1. Update text nodes with brand selectors
            const brandSelectors = [
                '[data-app-name]',
                '.app-name-text',
                '.app-brand-name',
                '.app-title'
            ];
            document.querySelectorAll(brandSelectors.join(', ')).forEach(el => {
                if (el) el.textContent = activeAppName;
            });

            const workshopSelectors = [
                '[data-workshop-name]',
                '.workshop-name-text',
                '#shopName',
                '#inspectorShopName',
                '#reportWorkshopName'
            ];
            document.querySelectorAll(workshopSelectors.join(', ')).forEach(el => {
                if (el && !el.dataset.customSet) {
                    el.textContent = activeWorkshop;
                }
            });

            // 2. Update page document.title intelligently
            if (document.title) {
                const oldNames = [
                    'مدير الورشة',
                    'إدارة الورشة',
                    'ورشة عبد الله عصام عيد الزين',
                    'ورشة الصيانة',
                    'الورشة'
                ];
                let updatedTitle = document.title;
                let matched = false;

                for (const old of oldNames) {
                    if (updatedTitle.includes(old)) {
                        updatedTitle = updatedTitle.split(old).join(activeAppName);
                        matched = true;
                    }
                }

                if (matched) {
                    document.title = updatedTitle;
                }
            }

            // 3. Update PWA meta tags if present
            const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
            if (appleMeta) {
                appleMeta.setAttribute('content', activeAppName);
            }
        },

        // Initialize branding from cache immediately, then sync with server
        initBranding: async function () {
            // Step 1: Immediate local render (zero-flicker)
            this.applyToDOM();

            // Step 2: Live sync from server /api/settings
            try {
                const response = await fetch('/api/settings');
                if (response.ok) {
                    const settings = await response.json();
                    if (settings.app_name) {
                        this.setAppName(settings.app_name);
                    }
                    if (settings.workshop_name) {
                        this.setWorkshopName(settings.workshop_name);
                    }
                    if (settings.public_app_url !== undefined) {
                        this.setPublicAppUrl(settings.public_app_url);
                    }
                    this.applyToDOM(settings.app_name, settings.workshop_name);
                }
            } catch (err) {
                // Silently fallback to cached/default settings in offline/isolated environments
            }
        }
    };

    /**
     * <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z"/></svg> Atenza App - Unified Role & Permissions Manager
     * Enforces business rules across all pages
     */
    const APP_PERMISSIONS = {
        getUser: function () {
            try {
                return JSON.parse(localStorage.getItem('user')) || {};
            } catch (e) {
                return {};
            }
        },

        isSection: function (user, sectionKeyword) {
            if (!user) user = this.getUser();
            const sName = String(user.section_name || '').toLowerCase();
            return sName.includes(sectionKeyword.toLowerCase());
        },

        isAdmin: function (user) {
            if (!user) user = this.getUser();
            return user.role === 'admin' || user.username === 'admin';
        },

        isReception: function (user) {
            if (!user) user = this.getUser();
            return this.isSection(user, 'استقبال') || 
                   this.isSection(user, 'reception') || 
                   this.isSection(user, 'خدمة العملاء') ||
                   this.isSection(user, 'عملاء') ||
                   user.role === 'reception' ||
                   user.role === 'customer_service';
        },

        isManagement: function (user) {
            if (!user) user = this.getUser();
            return this.isAdmin(user) || 
                   this.isReception(user) ||
                   this.isSection(user, 'ادار') || 
                   this.isSection(user, 'إدار') ||
                   this.isSection(user, 'مشرف') ||
                   user.role === 'management' ||
                   user.role === 'manager' ||
                   user.role === 'supervisor';
        },

        isInspection: function (user) {
            if (!user) user = this.getUser();
            return this.isSection(user, 'كشف') || this.isSection(user, 'فحص') || this.isSection(user, 'تسعير');
        },

        isElectricity: function (user) {
            if (!user) user = this.getUser();
            return this.isSection(user, 'كهربا');
        },

        isMechanic: function (user) {
            if (!user) user = this.getUser();
            return this.isSection(user, 'مكانيك');
        },

        // فحص صلاحية أوامر العمل من بيانات القسم أو الدور
        hasJobOrdersPerm: function (user) {
            if (!user) user = this.getUser();
            if (this.isManagement(user) || this.isReception(user)) return true;
            if (user.can_job_orders === 1 || user.can_job_orders === true || user.can_job_orders === '1') return true;
            if (user.can_inspect === 1 || user.can_inspect === true || user.can_inspect === '1') return true;
            if (this.isInspection(user)) return true;
            if (user.permissions && (user.permissions.includes('job_orders') || user.permissions.includes('all'))) return true;
            return false;
        },

        // فحص صلاحية الكشوفات والتسعيرات
        hasInspectPerm: function (user) {
            if (!user) user = this.getUser();
            if (this.isManagement(user) || this.isReception(user) || this.isInspection(user)) return true;
            if (user.can_inspect === 1 || user.can_inspect === true || user.can_inspect === '1') return true;
            if (user.can_job_orders === 1 || user.can_job_orders === true || user.can_job_orders === '1') return true;
            if (user.permissions && (user.permissions.includes('inspect') || user.permissions.includes('all'))) return true;
            return false;
        },

        // 1. صلاحية تعديل وإنشاء أوامر العمل وتعيين الفنيين والتحويل
        canEditJobOrder: function (user) {
            if (!user) user = this.getUser();
            return this.hasJobOrdersPerm(user);
        },

        // 2. صلاحية تعديل وإنشاء التسعيرة والكشف
        canEditQuotation: function (user) {
            if (!user) user = this.getUser();
            return this.hasInspectPerm(user) || this.hasJobOrdersPerm(user);
        },

        // 3. صلاحية كتابة وتعديل التسعيرة وأمر العمل والتحويل بينهما
        canConvertDocType: function (user) {
            if (!user) user = this.getUser();
            return this.hasJobOrdersPerm(user) || this.hasInspectPerm(user);
        },

        // 4. صلاحية استعراض أوامر العمل
        canViewJobOrders: function (user) {
            if (!user) user = this.getUser();
            return this.hasJobOrdersPerm(user) || this.hasInspectPerm(user) || this.isMechanic(user) || this.isElectricity(user);
        },

        // هل المستخدم فني تنفيذي مقيد فقط بالكروت المعينة له؟
        isAssignedOnlyTechnician: function (user) {
            if (!user) user = this.getUser();
            if (this.hasJobOrdersPerm(user) || this.hasInspectPerm(user)) return false;
            return this.isMechanic(user) || this.isElectricity(user);
        },

        // 5. صلاحية استعراض الكشوفات السابقة
        canViewInspections: function (user) {
            if (!user) user = this.getUser();
            return this.hasInspectPerm(user) || this.hasJobOrdersPerm(user) || this.isElectricity(user);
        },

        // 6. الصلاحيات الإدارية الإضافية
        canDelete: function (user) {
            if (!user) user = this.getUser();
            return this.isAdmin(user);
        },

        canAssignTechnicians: function (user) {
            if (!user) user = this.getUser();
            return this.hasJobOrdersPerm(user);
        },

        canChangeCarStatus: function (user) {
            if (!user) user = this.getUser();
            return this.hasJobOrdersPerm(user);
        }
    };

    /**
     * 🧭 Smart Navigation & Seamless History Manager (Atenza App)
     * Provides smart back navigation without app exit, and dynamic role-based headers
     */
    const APP_NAV = {
        getHomeUrl: function () {
            const user = APP_PERMISSIONS.getUser();
            if (user.role === 'admin') {
                return 'admin.html';
            }
            if (user.role === 'reception') {
                return 'reception.html';
            }
            if (user.employee_id || user.id) {
                return `employee.html?id=${user.employee_id || user.id}`;
            }
            return 'employee.html';
        },

        goHome: function () {
            window.location.href = this.getHomeUrl();
        },

        goBack: function (fallbackUrl) {
            const home = this.getHomeUrl();
            const fallback = fallbackUrl || home;

            if (document.referrer) {
                try {
                    const refUrl = new URL(document.referrer);
                    const currentUrl = new URL(window.location.href);

                    // If same origin and not login page and not the exact same page
                    if (refUrl.origin === currentUrl.origin &&
                        !refUrl.pathname.includes('login.html') &&
                        (refUrl.pathname !== currentUrl.pathname || refUrl.search !== currentUrl.search)) {
                        window.history.back();
                        return;
                    }
                } catch (e) {
                    console.warn('Navigation Referrer Check:', e);
                }
            }

            if (window.history && window.history.length > 1) {
                window.history.back();
                return;
            }

            window.location.href = fallback;
        },

        logout: function () {
            if (confirm('هل أنت متأكد من تسجيل الخروج من البرنامج؟')) {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                window.location.href = 'login.html';
            }
        },

        renderNavbar: function (targetSelector, options = {}) {
            const container = document.querySelector(targetSelector);
            if (!container) return;

            const user = APP_PERMISSIONS.getUser();
            if (!user || (!user.role && !user.employee_id)) {
                return;
            }

            const canEditQ = APP_PERMISSIONS.canEditQuotation(user);
            const canViewInsp = APP_PERMISSIONS.canViewInspections(user);
            const canViewJobs = APP_PERMISSIONS.canViewJobOrders(user);
            const isTechOnly = APP_PERMISSIONS.isAssignedOnlyTechnician(user);

            const activePage = options.activePage || window.location.pathname.split('/').pop() || '';
            const appName = APP_CONFIG.getAppName();

            let linksHtml = '';

            // Home
            const isHomeActive = activePage === 'admin.html' || activePage.includes('employee.html');
            linksHtml += `
                <a href="${this.getHomeUrl()}" class="nav-bar-link ${isHomeActive ? 'active' : ''}">
                    <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6"/></svg></span> <span>الرئيسية</span>
                </a>
            `;

            // Quotation
            if (canEditQ) {
                const isInspActive = activePage === 'inspector.html' && !window.location.search.includes('mode=job_order');
                linksHtml += `
                    <a href="inspector.html" class="nav-bar-link ${isInspActive ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg></span> <span>تسعيرة جديدة</span>
                    </a>
                `;
            }

            // Inspections History
            if (canViewInsp) {
                linksHtml += `
                    <a href="inspections_list.html" class="nav-bar-link ${activePage === 'inspections_list.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0M9 11h6M9 15h6"/></svg></span> <span>سجل التسعيرات</span>
                    </a>
                `;
            }

            // Job Orders
            if (canViewJobs) {
                const jobTitle = isTechOnly ? 'أوامر العمل المسندة إليّ' : 'أوامر العمل والسيارات';
                linksHtml += `
                    <a href="job_orders_list.html" class="nav-bar-link ${activePage === 'job_orders_list.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16l1.5-6A2 2 0 0 1 7.4 8.5h9.2a2 2 0 0 1 1.9 1.5L20 16M3 16h18v4h-2.5M3 20h2.5"/><circle cx="7" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/></svg></span> <span>${jobTitle}</span>
                    </a>
                    <a href="sticker.html" class="nav-bar-link ${activePage === 'sticker.html' ? 'active' : ''}">
                        <span><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:middle;"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/></svg></span> <span>ستيكر الصيانة</span>
                    </a>
                `;
            }

            // Admin extra pages
            if (user.role === 'admin') {
                linksHtml += `
                    <a href="cash_box.html" class="nav-bar-link ${activePage === 'cash_box.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="10" width="18" height="11" rx="2"/><path d="M6 10V4h12v6M7 14.5h.01M11 14.5h.01M15 14.5h.01M7 17.5h10"/></svg></span> <span>الصندوق</span>
                    </a>
                    <a href="reports.html" class="nav-bar-link ${activePage === 'reports.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5M9 12h6M9 16h6"/></svg></span> <span>التقارير</span>
                    </a>
                    <a href="employees_manager.html" class="nav-bar-link ${activePage === 'employees_manager.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="3.6"/><path d="M4 21c.9-3.8 4-6 8-6s7.1 2.2 8 6M12 12l-1.2 2L12 19l1.2-5z"/></svg></span> <span>الموظفين</span>
                    </a>
                    <a href="services_manager.html" class="nav-bar-link ${activePage === 'services_manager.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 6.5a4 4 0 0 1 5.6-3.6L17 6l1 3 3-1a4 4 0 0 1-5.2 4.6L7 21a2.1 2.1 0 0 1-3-3l8.7-8.8a4 4 0 0 1 1.8-2.7z"/></svg></span> <span>الخدمات</span>
                    </a>
                    <a href="marketing.html" class="nav-bar-link ${activePage === 'marketing.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="7.5" cy="7.5" r="1.4"/></svg></span> <span>التسويق والخصومات</span>
                    </a>
                    <a href="income_report.html" class="nav-bar-link ${activePage === 'income_report.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 2.5A9 9 0 0 1 21.5 9H15z"/></svg></span> <span>دخل الموظفين</span>
                    </a>
                    <a href="settings.html" class="nav-bar-link ${activePage === 'settings.html' ? 'active' : ''}">
                        <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg></span> <span>الإعدادات</span>
                    </a>
                `;
            }

            const userName = user.employee_name || user.username || 'مستخدم';
            const userRoleName = user.role === 'admin' ? 'المدير العام' : (user.section_name || 'موظف');

            const navHtml = `
                <div class="atenza-global-navbar no-print">
                    <div class="atenza-nav-inner">
                        <div class="atenza-nav-brand" onclick="APP_NAV.goHome()">
                            <span class="atenza-brand-icon"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16l1.5-6A2 2 0 0 1 7.4 8.5h9.2a2 2 0 0 1 1.9 1.5L20 16M3 16h18v4h-2.5M3 20h2.5"/><circle cx="7" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/></svg></span>
                            <span class="atenza-brand-text">${appName}</span>
                        </div>

                        <div class="atenza-nav-links">
                            ${linksHtml}
                        </div>

                        <div class="atenza-nav-user-actions">
                            <div class="atenza-user-badge">
                                <span class="atenza-user-name">${userName}</span>
                                <span class="atenza-user-role">${userRoleName}</span>
                            </div>
                            <button type="button" class="atenza-nav-btn atenza-btn-back" onclick="APP_NAV.goBack()" title="الرجوع للصفحة السابقة دون الخروج من البرنامج">
                                <span>🔙</span> <span>رجوع</span>
                            </button>
                            <button type="button" class="atenza-nav-btn atenza-btn-logout" onclick="APP_NAV.logout()" title="تسجيل الخروج">
                                <span><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8M10 12h11M17.5 8L21 12l-3.5 4"/></svg></span>
                            </button>
                        </div>
                    </div>
                </div>
            `;

            container.innerHTML = navHtml;
        }
    };

    /**
     * <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/></svg> WhatsApp Automation Helper (Atenza App)
     */
    const APP_WHATSAPP = {
        formatPhone: function (phone) {
            if (!phone) return '';
            let p = String(phone).replace(/[^\d+]/g, '');
            if (p.startsWith('00')) p = p.substring(2);
            if (p.startsWith('+')) p = p.substring(1);
            if (p.startsWith('05')) p = '966' + p.substring(1);
            if (p.startsWith('5') && p.length === 9) p = '966' + p;
            return p;
        },

        getTrackingUrl: function (inspectionId) {
            const publicUrl = APP_CONFIG.getPublicAppUrl();
            if (publicUrl && publicUrl.trim()) {
                const base = publicUrl.trim().replace(/\/+$/, '');
                return `${base}/track.html?id=${inspectionId}`;
            }
            const loc = window.location;
            const origin = loc.origin || `${loc.protocol}//${loc.host}`;
            return `${origin}/track.html?id=${inspectionId}`;
        },

        sendWhatsApp: function (phone, message) {
            const cleanPhone = this.formatPhone(phone);
            if (!cleanPhone) {
                alert('يرجى التأكد من إدخال رقم جوال العميل أولاً');
                return;
            }
            const encodedText = encodeURIComponent(message);
            const url = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;
            window.open(url, '_blank');
        },

        sendQuotation: function (cust) {
            const appName = APP_CONFIG.getAppName();
            const trackUrl = this.getTrackingUrl(cust.id);
            const car = `${cust.car_type || ''} ${cust.car_model || ''}`.trim() || 'السيارة';
            const plate = cust.plate_number ? `(لوحة: ${formatPlateDisplay(cust.plate_number)})` : '';
            const total = cust.final_amount || cust.total_amount || 0;

            const msg = `مرحباً بك أستاذ ${cust.customer_name || 'العميل العزيز'} 🌹\n\nنرفق لك كشف التسعيرة الفني لـ ${car} ${plate} من *${appName}*.\n\n<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6M10 3c0 3-4 4.5-4 9a6 6 0 0 0 12 0c0-4.5-4-6-4-9M12 9v8M9.5 11c.6-.8 4.4-.8 5 .6.5 1.2-.8 1.9-2.5 1.9s-3 .7-2.5 1.9c.6 1.4 4.4 1.4 5 .6"/></svg> *إجمالي التسعيرة:* ${total} ريال\n\n<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0M9 11h6M9 15h6"/></svg> *لمعاينة بنود التسعيرة وتفاصيل الكشف أونلاين:*\n${trackUrl}\n\nنسعد بخدمتكم وتأكيد البدء بالعمل!`;
            this.sendWhatsApp(cust.customer_phone, msg);
        },

        sendWorkInProgress: function (cust) {
            const appName = APP_CONFIG.getAppName();
            const trackUrl = this.getTrackingUrl(cust.id);
            const car = `${cust.car_type || ''} ${cust.car_model || ''}`.trim() || 'السيارة';
            const plate = cust.plate_number ? `(لوحة: ${formatPlateDisplay(cust.plate_number)})` : '';

            const msg = `مرحباً أستاذ ${cust.customer_name || 'العميل العزيز'} <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>\n\nنفيدكم ببدء أعمال الصيانة على ${car} ${plate} لدى *${appName}*.\n\n<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16l1.5-6A2 2 0 0 1 7.4 8.5h9.2a2 2 0 0 1 1.9 1.5L20 16M3 16h18v4h-2.5M3 20h2.5"/><circle cx="7" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/></svg> *يمكنكم متابعة مرحلة صيانة سيارتكم والصور لحظة بلحظة عبر الرابط التالي:*\n${trackUrl}\n\nشكراً لثقتكم بنا!`;
            this.sendWhatsApp(cust.customer_phone, msg);
        },

        sendReadyForDelivery: function (cust) {
            const appName = APP_CONFIG.getAppName();
            const trackUrl = this.getTrackingUrl(cust.id);
            const car = `${cust.car_type || ''} ${cust.car_model || ''}`.trim() || 'السيارة';
            const plate = cust.plate_number ? `(لوحة: ${formatPlateDisplay(cust.plate_number)})` : '';
            const remaining = cust.remaining_amount !== undefined ? cust.remaining_amount : (cust.final_amount || 0);

            const msg = `يسعدنا إبلاغك أستاذ ${cust.customer_name || 'العميل العزيز'} بأن سيارتك ${car} ${plate} أصبحت *جاهزة للتسليم* <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg> في *${appName}*.\n\n<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/></svg> *المبلغ المتبقي:* ${remaining} ريال\n\n<svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5M9 12h6M9 16h6"/></svg> *تقرير الفحص والصور النهائية:*\n${trackUrl}\n\nنسعد بزيارتكم لاستلام السيارة! <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16l1.5-6A2 2 0 0 1 7.4 8.5h9.2a2 2 0 0 1 1.9 1.5L20 16M3 16h18v4h-2.5M3 20h2.5"/><circle cx="7" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/></svg>wind`;
            this.sendWhatsApp(cust.customer_phone, msg);
        },

        showModal: function (cust) {
            let modal = document.getElementById('atenzaWhatsAppModal');
            if (!modal) {
                modal = document.createElement('div');
                modal.id = 'atenzaWhatsAppModal';
                modal.className = 'atenza-wa-modal no-print';
                document.body.appendChild(modal);
            }

            modal.innerHTML = `
                <div class="atenza-wa-backdrop" onclick="document.getElementById('atenzaWhatsAppModal').style.display='none'"></div>
                <div class="atenza-wa-content">
                    <div class="atenza-wa-header">
                        <h3><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/></svg> أتمتة رسائل الواتساب للعميل</h3>
                        <button type="button" class="atenza-wa-close" onclick="document.getElementById('atenzaWhatsAppModal').style.display='none'">&times;</button>
                    </div>
                    <div class="atenza-wa-body">
                        <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px 14px; margin-bottom:15px; font-size:13px;">
                            <div><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c.9-3.8 4-6 8-6s7.1 2.2 8 6"/></svg> العميل: <strong>${cust.customer_name || 'بدون اسم'}</strong></div>
                            <div><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18.5h2"/></svg> الجوال: <strong dir="ltr">${cust.customer_phone || 'غير مسجل'}</strong></div>
                            <div><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16l1.5-6A2 2 0 0 1 7.4 8.5h9.2a2 2 0 0 1 1.9 1.5L20 16M3 16h18v4h-2.5M3 20h2.5"/><circle cx="7" cy="20" r="1.6"/><circle cx="17" cy="20" r="1.6"/></svg> السيارة: <strong>${cust.car_type || ''} ${cust.car_model || ''} (${formatPlateDisplay(cust.plate_number)})</strong></div>
                        </div>
                        <div class="atenza-wa-options">
                            <button type="button" class="atenza-wa-btn atenza-wa-quote" id="waBtnQuote">
                                <span class="wa-icon"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0M9 11h6M9 15h6"/></svg></span>
                                <div class="wa-text">
                                    <strong>إرسال التسعيرة / الكشف</strong>
                                    <small>إرسال رابط التسعيرة والمبلغ الإجمالي</small>
                                </div>
                            </button>
                            <button type="button" class="atenza-wa-btn atenza-wa-progress" id="waBtnProgress">
                                <span class="wa-icon"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg></span>
                                <div class="wa-text">
                                    <strong>إشعار بدء العمل ورابط المتابعة</strong>
                                    <small>إبلاغ العميل ببدء الصيانة ورابط البوابة</small>
                                </div>
                            </button>
                            <button type="button" class="atenza-wa-btn atenza-wa-ready" id="waBtnReady">
                                <span class="wa-icon"><svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg></span>
                                <div class="wa-text">
                                    <strong>إشعار جاهزية السيارة للتسليم</strong>
                                    <small>إشعار باكتمال العمل والمبلغ المتبقي</small>
                                </div>
                            </button>
                        </div>
                    </div>
                </div>
            `;

            document.getElementById('waBtnQuote').onclick = () => {
                this.sendQuotation(cust);
                modal.style.display = 'none';
            };
            document.getElementById('waBtnProgress').onclick = () => {
                this.sendWorkInProgress(cust);
                modal.style.display = 'none';
            };
            document.getElementById('waBtnReady').onclick = () => {
                this.sendReadyForDelivery(cust);
                modal.style.display = 'none';
            };

            modal.style.display = 'flex';
        }
    };

    /**
     * <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0"/></svg> Real-time Audio & Live Alert Manager (Atenza App)
     */
    const APP_NOTIFIER = {
        audioCtx: null,
        playChime: function () {
            try {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                if (!AudioContext) return;
                if (!this.audioCtx) this.audioCtx = new AudioContext();
                if (this.audioCtx.state === 'suspended') {
                    this.audioCtx.resume();
                }
                const now = this.audioCtx.currentTime;
                const osc1 = this.audioCtx.createOscillator();
                const gain1 = this.audioCtx.createGain();
                osc1.type = 'sine';
                osc1.frequency.setValueAtTime(587.33, now); // D5
                osc1.frequency.exponentialRampToValueAtTime(880, now + 0.15); // A5
                gain1.gain.setValueAtTime(0.3, now);
                gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
                osc1.connect(gain1);
                gain1.connect(this.audioCtx.destination);
                osc1.start(now);
                osc1.stop(now + 0.35);
            } catch (e) {
                console.warn('Audio chime error:', e);
            }
        },

        initLiveWatcher: function () {
            const user = APP_PERMISSIONS.getUser();
            if (!user || (!user.role && !user.employee_id)) return;

            let lastSeenId = Number(localStorage.getItem('last_seen_notif_id') || 0);

            const check = async () => {
                try {
                    let url = '/api/sys_notifications?';
                    if (user.role === 'admin') {
                        url += 'recipient_type=admin';
                    } else if (user.employee_id || user.id) {
                        url += `recipient_type=employee&recipient_id=${user.employee_id || user.id}`;
                    } else {
                        return;
                    }

                    const _t = localStorage.getItem('token') || localStorage.getItem('auth_token');
                    if (!_t) return;
                    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + _t } });
                    if (!res.ok) return;
                    const notifs = await res.json();
                    if (!Array.isArray(notifs)) return;

                    const unread = notifs.filter(n => !n.is_read && n.id > lastSeenId);
                    if (unread.length > 0) {
                        const newest = unread[0];
                        lastSeenId = Math.max(...unread.map(n => n.id));
                        localStorage.setItem('last_seen_notif_id', lastSeenId);

                        // Play chime
                        this.playChime();

                        // Show Toast Alert
                        if (typeof Toast !== 'undefined' && Toast.show) {
                            Toast.show({
                                title: newest.title || 'إشعار جديد <svg class="ic " viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15zM10 21a2.2 2.2 0 0 0 4 0"/></svg>',
                                message: newest.message || '',
                                type: newest.type || 'info',
                                duration: 8000
                            });
                        }
                    }
                } catch (e) { }
            };

            setInterval(check, 6000);
            setTimeout(check, 1000);
        }
    };

    // Expose globally
    global.APP_CONFIG = APP_CONFIG;
    global.APP_PERMISSIONS = APP_PERMISSIONS;
    global.APP_NAV = APP_NAV;
    global.APP_WHATSAPP = APP_WHATSAPP;
    global.APP_NOTIFIER = APP_NOTIFIER;

    // Automatic startup when DOM is ready
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function () {
                APP_CONFIG.initBranding();
                if (document.getElementById('atenzaNavbar')) {
                    /* شريط التنقل العائم ملغي بقرار عمر */
                }
                APP_NOTIFIER.initLiveWatcher();
            });
        } else {
            APP_CONFIG.initBranding();
            if (document.getElementById('atenzaNavbar')) {
                /* شريط التنقل العائم ملغي بقرار عمر */
            }
            APP_NOTIFIER.initLiveWatcher();
        }
    }

})(typeof window !== 'undefined' ? window : globalThis);

// شكل موحد لقوائم API: يقبل مصفوفة مباشرة أو كائنًا فيه القائمة
window.apiList = function (d) {
    if (Array.isArray(d)) return d;
    if (!d || typeof d !== 'object') return [];
    for (const k of ['data','items','rows','inspections','employees','parts','services','notifications','actions','documents','clients']) {
        if (Array.isArray(d[k])) return d[k];
    }
    return [];
};

// عرض اللوحة: حروف عربية منفصلة بمسافة (ر ي ح لا ريح) وأرقام إنجليزية، دون تغيير المحفوظ
window.formatPlateDisplay = function (plate, fallback) {
    const s = String(plate == null ? '' : plate).trim();
    if (!s || s === '-' || s === '---') return fallback || '';
    const letters = s.match(/[\u0621-\u064A\u066E-\u06D3a-zA-Z]/g) || [];
    const digits = (s.match(/[0-9\u0660-\u0669\u06F0-\u06F9]/g) || [])
        .map(d => String('0123456789'.indexOf(d) >= 0 ? d : (d.charCodeAt(0) - (d.charCodeAt(0) >= 0x06F0 ? 0x06F0 : 0x0660))));
    if (letters.length && digits.length) return letters.join(' ') + ' - ' + digits.join('');
    if (letters.length) return letters.join(' ');
    if (digits.length) return digits.join('');
    return s;
};

// تاريخ موحد لا ينقلب في RTL: YYYY/MM/DD دائمًا بأرقام إنجليزية
window.formatDateYMD = function (value) {
    if (value == null || value === '') return '';
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var ymd = function (y, m, d) { return y + '/' + pad(m) + '/' + pad(d); };
    if (typeof value === 'number') value = new Date(value);
    if (value && typeof value.getFullYear === 'function') {
        return isNaN(value) ? '' : ymd(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }
    var s = String(value).trim().replace(/[\u0660-\u0669\u06F0-\u06F9]/g, function (d) {
        var c = d.charCodeAt(0); return String(c - (c >= 0x06F0 ? 0x06F0 : 0x0660));
    });
    var m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
    if (m) return ymd(m[1], m[2], m[3]);
    m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
    if (m) return ymd(m[3], m[2], m[1]);
    var d = new Date(s.replace(' ', 'T'));
    return isNaN(d) ? s : ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
};
