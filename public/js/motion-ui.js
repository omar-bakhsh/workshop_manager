/**
 * Quiet Motion UI Integration for Atenza App
 * Single easing curve cubic-bezier(0.22, 1, 0.36, 1) — no bouncy springs or looping motion
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.MotionUI = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {

    const EASE_OUT = [0.22, 1, 0.36, 1];

    const PRESETS = {
        fast: { duration: 0.16, ease: EASE_OUT },
        medium: { duration: 0.22, ease: EASE_OUT },
        enter: { duration: 0.32, ease: EASE_OUT }
    };

    function isMotionAvailable() {
        return typeof window.Motion !== 'undefined' && typeof window.Motion.animate === 'function';
    }

    function prefersReducedMotion() {
        return typeof window !== 'undefined' &&
            window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    const MotionUI = {
        /**
         * Single quiet entrance on load (short fade and rise, capped stagger at 6 items)
         */
        initPageAnimations: function () {
            if (prefersReducedMotion()) return;
            if (!isMotionAvailable()) {
                window.addEventListener('DOMContentLoaded', () => MotionUI.initPageAnimations(), { once: true });
                return;
            }

            try {
                const { animate, stagger } = window.Motion;

                const main = document.querySelector('.main-content, .page-container, .container, .dashboard-container');
                if (main && !main.classList.contains('motion-ready')) {
                    main.classList.add('motion-ready');
                    animate(main, { opacity: [0, 1], y: [8, 0] }, PRESETS.enter);
                }

                // Cap stagger to first 6 visible stat/kpi cards for crisp entrance
                const cards = Array.from(document.querySelectorAll('.stat-card, .kpi-card')).slice(0, 6);
                if (cards.length > 0) {
                    animate(
                        cards,
                        { opacity: [0, 1], y: [8, 0] },
                        { delay: stagger(0.045), ...PRESETS.enter }
                    );
                }
            } catch (err) {
                console.warn('[MotionUI] Page animation notice:', err.message);
            }
        },

        /**
         * Press micro-feedback handled cleanly in CSS (:active scale 0.98) — no JS spring bounce
         */
        bindButtonEffects: function () {},

        /**
         * Quiet Modal Open (fade + 8px rise, no bouncy scale overshoot)
         */
        animateModalOpen: function (modalElement) {
            if (!modalElement) return;
            modalElement.style.display = 'flex';

            if (prefersReducedMotion() || !isMotionAvailable()) return;
            const { animate } = window.Motion;
            const content = modalElement.querySelector('.modal-content') || modalElement.firstElementChild;

            if (content) {
                animate(modalElement, { opacity: [0, 1] }, PRESETS.fast);
                animate(content, { opacity: [0, 1], y: [8, 0] }, PRESETS.medium);
            }
        },

        /**
         * Quiet Modal Close
         */
        animateModalClose: function (modalElement, onClosed) {
            if (!modalElement) return;

            if (prefersReducedMotion() || !isMotionAvailable()) {
                modalElement.style.display = 'none';
                if (typeof onClosed === 'function') onClosed();
                return;
            }

            const { animate } = window.Motion;
            const content = modalElement.querySelector('.modal-content') || modalElement.firstElementChild;

            if (content) {
                const anim = animate(content, { opacity: [1, 0], y: [0, 6] }, PRESETS.fast);
                animate(modalElement, { opacity: [1, 0] }, PRESETS.fast);

                anim.finished.then(() => {
                    modalElement.style.display = 'none';
                    if (typeof onClosed === 'function') onClosed();
                });
            } else {
                modalElement.style.display = 'none';
                if (typeof onClosed === 'function') onClosed();
            }
        },

        /**
         * Smooth Number Counter Animation (tabular figures, Western digits)
         */
        animateNumber: function (element, targetValue, duration = 0.45, formatter = null) {
            if (!element) return;
            const rawText = (element.innerText || '').replace(/[^0-9.-]/g, '');
            const startVal = parseFloat(rawText) || 0;
            const endVal = parseFloat(targetValue) || 0;

            const format = (v) => {
                if (typeof formatter === 'function') return formatter(v);
                return Math.round(v).toLocaleString('en-US');
            };

            element.innerText = format(endVal);

            if (prefersReducedMotion() || startVal === endVal || isNaN(endVal)) return;

            const startTime = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
            const durMs = Math.max(180, Math.min(500, duration * 1000));
            const easeOut = (t) => 1 - Math.pow(1 - t, 3);

            function step(now) {
                const elapsed = now - startTime;
                const progress = Math.min(elapsed / durMs, 1);
                const current = startVal + (endVal - startVal) * easeOut(progress);
                element.innerText = format(current);
                if (progress < 1) {
                    requestAnimationFrame(step);
                } else {
                    element.innerText = format(endVal);
                }
            }

            requestAnimationFrame(step);
        }
    };

    return MotionUI;
}));
