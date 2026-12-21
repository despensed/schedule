import { DAYS_RU, SCHOOL_TIME_ZONE } from './constants.js';

export const $ = id => document.getElementById(id);

export function hasSubject(s) {
    return typeof s === 'string' && s.trim().length > 0;
}

export function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

export function pad2(n) {
    return String(n).padStart(2, '0');
}

export function isHexColor(v) {
    return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

export function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));
}

export function hexToRgb(hex) {
    const c = String(hex).replace('#', '');
    if (c.length !== 6 || !/^[0-9a-f]{6}$/i.test(c)) return { r: 99, g: 102, b: 241 };
    return {
        r: parseInt(c.substr(0, 2), 16),
        g: parseInt(c.substr(2, 2), 16),
        b: parseInt(c.substr(4, 2), 16)
    };
}

export function pickTextColor(hex) {
    const { r, g, b } = hexToRgb(hex);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 160 ? '#0f172a' : '#ffffff';
}

export function sanitizeHex(value, fallback) {
    return isHexColor(value) ? value : fallback;
}

export function pickValid(value, allowed, fallback) {
    return allowed.includes(value) ? value : fallback;
}

/** Склонение по числу: plural(2, ['урок', 'урока', 'уроков']) → «урока». */
export function plural(n, forms) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return forms[0];
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1];
    return forms[2];
}

export function getSchoolDay(n) {
    return DAYS_RU[n] ? n : 'monday';
}

/**
 * Включает анимацию въезда карточек один раз на загрузку страницы.
 *
 * Флаг ставится на <html data-animate="1"> и снимается через 1.6 с:
 * карточки перерисовываются каждые 15 секунд, и без снятия флага
 * анимация переигрывалась бы постоянно.
 */
export function markEntrance() {
    const root = document.documentElement;
    if (root.dataset.animate) return;
    root.dataset.animate = '1';
    setTimeout(() => { delete root.dataset.animate; }, 1600);
}

const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isFocusableVisible(el) {
    if (el.offsetParent === null) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    return true;
}

export function trapFocus(container) {
    function collect() {
        return Array.from(container.querySelectorAll(FOCUSABLE_SEL)).filter(isFocusableVisible);
    }

    function handler(e) {
        if (e.key !== 'Tab') return;
        const focusables = collect();
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }

    container.addEventListener('keydown', handler);
    return () => container.removeEventListener('keydown', handler);
}

let tzFormat = null;
try {
    tzFormat = new Intl.DateTimeFormat('en-GB', {
        timeZone: SCHOOL_TIME_ZONE, hourCycle: 'h23',
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric'
    });
} catch (e) { /* неизвестный пояс — берём время устройства */ }

/**
 * «Сейчас» в часовом поясе школы. Возвращает Date, у которого локальные
 * поля (getHours, getDay…) равны настенному времени школы, поэтому весь
 * остальной код работает с ним как с обычной датой.
 */
let memoSec = -1;
let memoDate = null;

export function schoolNow() {
    // Превью темы: фиксированное «сейчас», часы идут с этого момента.
    if (window.__previewWall) return new Date(window.__previewWall + (Date.now() - window.__previewStart));
    const real = new Date();
    if (!tzFormat) return real;
    // Внутри одной секунды результат один и тот же: не гоняем Intl по нескольку раз за тик.
    const sec = Math.floor(real.getTime() / 1000);
    if (sec === memoSec && memoDate) return new Date(memoDate.getTime());
    const p = {};
    for (const { type, value } of tzFormat.formatToParts(real)) p[type] = +value;
    memoDate = new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    memoSec = sec;
    return new Date(memoDate.getTime());
}
