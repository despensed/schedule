import { state } from './state.js';
import { DEFAULT_SETTINGS, createDefaultSettings, VALID, STORAGE_KEYS, PRESETS } from './constants.js';
import { $, sanitizeHex, pickValid, pickTextColor, clamp, trapFocus } from './utils.js';
import { renderStatus } from './status.js';
import { renderSchedule } from './schedule-view.js';
import { store } from './storage.js';
import { loadBackground, syncBackground, removeBackground, initBackground } from './background.js';
import { loadCustomData, ensureEditor, initCustomEditor, applyScheduleSourceChange } from './custom-schedule.js';

const GLOW_MIN = 0;
const GLOW_MAX = 20;

function setActiveSegment(containerId, attr, value) {
    const container = $(containerId);
    if (!container) return;
    container.querySelectorAll('.seg-btn').forEach(btn => {
        const isActive = btn.dataset[attr] === value;
        btn.classList.toggle('active', isActive);
        if (btn.tagName === 'BUTTON') btn.setAttribute('aria-pressed', String(isActive));
    });
}

function migrateGlow(value) {
    if (value === 'off') return 0;
    if (value === 'soft') return 8;
    if (value === 'strong') return 16;
    if (typeof value === 'number' && isFinite(value)) return clamp(value, GLOW_MIN, GLOW_MAX);
    return 0;
}

export function loadSettings() {
    let saved = {};
    try {
        saved = JSON.parse(store.get(STORAGE_KEYS.SETTINGS) || '{}') || {};
    } catch (e) {}

    // Новый дизайн или удалённая тема (раньше их было больше): старые значения сбрасываем.
    const defaults = createDefaultSettings();
    if (saved.designVersion !== defaults.designVersion) saved = {};
    if (saved.preset && !VALID.preset.includes(saved.preset)) saved = {};

    // Берём только известные ключи: хвосты от удалённых настроек (таймер, сердечки) не копим.
    const s = { ...defaults };
    Object.keys(defaults).forEach(k => { if (k in saved) s[k] = saved[k]; });

    const explicit = store.get(STORAGE_KEYS.THEME_EXPLICIT) === '1';
    const savedTheme = store.get(STORAGE_KEYS.THEME);
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (explicit && VALID.theme.includes(savedTheme)) s.theme = savedTheme;
    else s.theme = prefersDark ? 'dark' : 'light';

    s.theme = pickValid(s.theme, VALID.theme, 'light');
    s.preset = pickValid(s.preset, VALID.preset, 'blank');
    s.schedulePreset = pickValid(s.schedulePreset, VALID.schedulePreset, 'default');
    s.navPosition = pickValid(s.navPosition, VALID.navPosition, 'bottom');

    s.accentColor = sanitizeHex(s.accentColor, DEFAULT_SETTINGS.accentColor);
    s.lessonColor = sanitizeHex(s.lessonColor, DEFAULT_SETTINGS.lessonColor);
    s.breakColor = sanitizeHex(s.breakColor, DEFAULT_SETTINGS.breakColor);
    s.glowIntensity = migrateGlow(s.glowIntensity);
    s.bgDim = clamp(Math.round(+s.bgDim) || 0, 0, 90);
    s.bgBlur = clamp(Math.round(+s.bgBlur) || 0, 0, 20);
    s.glassBlur = clamp(Math.round(+s.glassBlur) || 0, 0, 40);
    s.glassFrost = clamp(Math.round(+s.glassFrost) || 0, 0, 100);
    s.glassSheen = clamp(Math.round(+s.glassSheen) || 0, 0, 100);

    state.settings = s;
    loadCustomData();
    loadBackground();
}

export function saveSettings() {
    try {
        store.set(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
        store.set(STORAGE_KEYS.THEME, state.settings.theme);
    } catch (e) {}
}

/** Цвет строки состояния браузера — фон текущей темы. Читаем стиль уже после отрисовки, чтобы не тормозить клик. */
let metaRaf = 0;
function syncThemeColor() {
    cancelAnimationFrame(metaRaf);
    metaRaf = requestAnimationFrame(() => {
        const meta = document.querySelector('meta[name="theme-color"]');
        const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
        if (meta && /^(#|rgb)/.test(bg)) meta.setAttribute('content', bg);
    });
}

/** Подсветка карточек тем: выбранная тема и выбранная половина (светлая/тёмная). */
function markCards(s = state.settings) {
    document.querySelectorAll('#theme-switch .theme-card').forEach(card => {
        const id = card.dataset.tp;
        const vs = PRESETS[id].variants;
        const isActive = id === s.preset;
        card.classList.toggle('active', isActive);
        card.querySelectorAll('.tc-half').forEach((half, i) => {
            const on = isActive && vs[i].set.theme === s.theme;
            half.setAttribute('aria-pressed', String(on));
            half.classList.toggle('on', on);
        });
        card.querySelectorAll('.tc-dot').forEach((dot, i) => {
            const on = isActive && vs[i].set.theme === s.theme;
            dot.classList.toggle('on', on);
            dot.setAttribute('aria-pressed', String(on));
        });
    });
}

/** Настройки стекла: показываются только у темы «Стекло». */
const GLASS_RANGES = [['gl-blur', 'glassBlur', v => `${v} px`], ['gl-frost', 'glassFrost', v => `${v}%`], ['gl-sheen', 'glassSheen', v => `${v}%`]];
function syncGlass(s = state.settings) {
    const st = document.documentElement.style;
    st.setProperty('--glass-blur', `${s.glassBlur}px`);
    st.setProperty('--glass-frost', String(s.glassFrost / 100));
    st.setProperty('--glass-sheen', String(s.glassSheen / 100));
    const sec = $('glass-section');
    if (sec) sec.hidden = s.preset !== 'glass';
    GLASS_RANGES.forEach(([id, key, fmt]) => {
        const el = $(id);
        if (el) { el.value = s[key]; $(id + '-out').textContent = fmt(s[key]); }
    });
}

function syncSchedulePresetUI(s = state.settings) {
    setActiveSegment('schedule-preset', 'sp', s.schedulePreset);
    const custom = s.schedulePreset === 'custom';
    const editor = $('custom-editor');
    if (editor) editor.hidden = !custom;
    if (custom) ensureEditor();
}

export function applySettings() {
    const s = state.settings;
    const root = document.documentElement;
    const st = root.style;

    root.setAttribute('data-theme', s.theme);
    root.setAttribute('data-preset', s.preset);
    root.setAttribute('data-nav', s.navPosition);
    setActiveSegment('nav-position', 'np', s.navPosition);

    // Нативные полосы прокрутки и диалог выбора цвета берут схему из color-scheme.
    st.colorScheme = s.theme === 'dark' ? 'dark' : 'light';

    root.setAttribute('data-glow', s.glowIntensity > 0 ? 'on' : 'off');
    st.setProperty('--glow-blur', s.glowIntensity + 'px');

    st.setProperty('--accent-override', s.accentColor);
    st.setProperty('--accent-text-override', pickTextColor(s.accentColor));
    st.setProperty('--lesson-color-override', s.lessonColor);
    st.setProperty('--break-color-override', s.breakColor);

    syncBackground(s);
    syncGlass(s);
    markCards(s);
    syncSchedulePresetUI(s);
    syncThemeColor();
}

function initSectionToggle(sectionEl) {
    const header = sectionEl.querySelector('.settings-section__header');
    if (!header) return;
    header.addEventListener('click', () => {
        const open = sectionEl.dataset.open === 'true';
        const next = !open;
        sectionEl.dataset.open = String(next);
        header.setAttribute('aria-expanded', String(next));
    });
}

let confirmReturnFocus = null;
let releaseConfirmTrap = null;

function openConfirm() {
    const overlay = $('confirm-overlay');
    if (!overlay) return;
    confirmReturnFocus = document.activeElement;
    overlay.classList.add('open');
    releaseConfirmTrap = trapFocus(overlay);
    const cancel = $('confirm-cancel');
    if (cancel) cancel.focus();
}

function closeConfirm() {
    const overlay = $('confirm-overlay');
    if (overlay) overlay.classList.remove('open');
    if (releaseConfirmTrap) releaseConfirmTrap();
    releaseConfirmTrap = null;
    if (confirmReturnFocus && typeof confirmReturnFocus.focus === 'function') confirmReturnFocus.focus();
    confirmReturnFocus = null;
}

/**
 * Смена темы без лишней работы:
 *  – на один кадр отключаем все CSS-переходы (иначе десятки элементов одновременно плавно меняют цвет — это и был лаг);
 *  – превью в карточках не перезагружаются: у каждой половины свой готовый кадр;
 *  – сохранение и перерисовка таймера откладываются на следующий кадр, чтобы нажатие отрисовалось сразу.
 */
function pickVariant(id, vi) {
    const v = PRESETS[id]?.variants[vi];
    if (!v) return;
    const st = state.settings;
    if (st.preset === id && st.theme === v.set.theme) return;

    const root = document.documentElement;
    root.classList.add('no-tr');
    Object.assign(st, { preset: id }, v.set);
    try { store.set(STORAGE_KEYS.THEME_EXPLICIT, '1'); } catch (e) {}
    applySettings();
    requestAnimationFrame(() => {
        saveSettings();
        renderStatus();
        requestAnimationFrame(() => root.classList.remove('no-tr'));
    });
}

export function initSettingsUI() {
    const panel = $('settings-panel');
    const overlay = $('settings-overlay');
    const menuBtn = $('menu-toggle');
    const closeBtn = $('settings-close');
    if (!panel || !overlay || !menuBtn) return;

    // Страница настроек раскрывается из кнопки меню: запоминаем её границы.
    const setOrigin = () => {
        const r = menuBtn.getBoundingClientRect();
        panel.style.setProperty('--o-t', `${r.top}px`);
        panel.style.setProperty('--o-r', `${window.innerWidth - r.right}px`);
        panel.style.setProperty('--o-b', `${window.innerHeight - r.bottom}px`);
        panel.style.setProperty('--o-l', `${r.left}px`);
    };
    setOrigin();
    window.addEventListener('resize', () => { if (!panel.classList.contains('open')) setOrigin(); });

    panel.inert = true;
    let closedTimer = 0;
    let releaseTrap = null;
    let savedFocus = null;
    let overlayHideTimer = 0;

    const openPanel = () => {
        if (panel.classList.contains('open')) return;
        savedFocus = document.activeElement;
        clearTimeout(overlayHideTimer);
        overlayHideTimer = 0;
        overlay.hidden = false;
        panel.inert = false;
        clearTimeout(closedTimer);
        panel.classList.remove('is-closed');
        setOrigin();
        document.documentElement.dataset.settings = 'open';
        panel.classList.add('open');
        overlay.classList.add('open');
        menuBtn.setAttribute('aria-expanded', 'true');
        releaseTrap = trapFocus(panel);
        if (closeBtn) closeBtn.focus();
        warmPreviews();
        const track = $('theme-switch');
        const cur = track && track.querySelector('.theme-card.active');
        if (cur) track.scrollLeft = cur.offsetLeft - (track.clientWidth - cur.offsetWidth) / 2;
    };

    const closePanel = () => {
        if (!panel.classList.contains('open')) return;
        setOrigin();
        delete document.documentElement.dataset.settings;
        panel.classList.remove('open');
        // После сворачивания окончательно прячем всё содержимое.
        closedTimer = setTimeout(() => panel.classList.add('is-closed'), 600);
        overlay.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
        if (releaseTrap) releaseTrap();
        releaseTrap = null;
        panel.inert = true;
        clearTimeout(overlayHideTimer);
        overlayHideTimer = setTimeout(() => {
            overlayHideTimer = 0;
            overlay.hidden = true;
        }, 300);
        const target = savedFocus && savedFocus !== document.body && typeof savedFocus.focus === 'function'
            ? savedFocus
            : menuBtn;
        target.focus();
        savedFocus = null;
    };

    menuBtn.addEventListener('click', openPanel);
    // Превью начинают грузиться уже в момент нажатия, пока раскрывается страница.
    menuBtn.addEventListener('pointerdown', warmPreviews, { passive: true });
    if (closeBtn) closeBtn.addEventListener('click', closePanel);
    overlay.addEventListener('click', closePanel);

    document.querySelectorAll('.settings-section').forEach(initSectionToggle);

    // Пресет расписания: основное или своё.
    const sp = $('schedule-preset');
    if (sp) {
        sp.addEventListener('click', e => {
            const btn = e.target.closest('.seg-btn');
            if (!btn) return;
            const next = pickValid(btn.dataset.sp, VALID.schedulePreset, 'default');
            if (state.settings.schedulePreset === next) return;
            state.settings.schedulePreset = next;
            saveSettings();
            syncSchedulePresetUI();
            applyScheduleSourceChange();
            const ed = $('custom-editor');
            if (next === 'custom' && ed) {
                ed.classList.remove('reveal');
                void ed.offsetWidth;
                ed.classList.add('reveal');
            }
        });
    }
    const np = $('nav-position');
    if (np) {
        np.addEventListener('click', e => {
            const btn = e.target.closest('.seg-btn');
            if (!btn) return;
            const next = pickValid(btn.dataset.np, VALID.navPosition, 'bottom');
            if (state.settings.navPosition === next) return;
            state.settings.navPosition = next;
            saveSettings();
            applySettings();
        });
    }
    initCustomEditor();
    syncSchedulePresetUI();
    let glassTimer = 0;
    GLASS_RANGES.forEach(([id, key]) => {
        $(id)?.addEventListener('input', e => {
            state.settings[key] = clamp(+e.target.value, 0, key === 'glassBlur' ? 40 : 100);
            syncGlass();
            clearTimeout(glassTimer);
            glassTimer = setTimeout(saveSettings, 300);
        });
    });
    initBackground({
        get: () => state.settings,
        save: saveSettings,
        changed: () => { syncBackground(state.settings); }
    });

    const reset = $('reset-settings');
    if (reset) reset.addEventListener('click', openConfirm);

    const cancel = $('confirm-cancel');
    if (cancel) cancel.addEventListener('click', closeConfirm);

    const overlayConfirm = $('confirm-overlay');
    if (overlayConfirm) {
        overlayConfirm.addEventListener('click', e => {
            if (e.target === overlayConfirm) closeConfirm();
        });
        overlayConfirm.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            e.preventDefault();

            e.stopPropagation();
            closeConfirm();
        });
    }

    const ok = $('confirm-ok');
    if (ok) {
        ok.addEventListener('click', () => {
            state.settings = createDefaultSettings();
            removeBackground();
            try {
                store.remove(STORAGE_KEYS.THEME_EXPLICIT);
                store.remove(STORAGE_KEYS.THEME);
            } catch (e) {}
            const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            state.settings.theme = prefersDark ? 'dark' : 'light';
            document.documentElement.classList.add('no-tr');
            applySettings();
            saveSettings();
            applyScheduleSourceChange();
            renderStatus();
            renderSchedule(state.selectedDay);
            closeConfirm();
            requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('no-tr')));
        });
    }
}

/**
 * Карточки тем. Каждая тема — одна карточка, разрезанная косой линией пополам:
 * слева светлый вариант, справа тёмный. На каждой половине настоящая страница сайта
 * (iframe в режиме превью, ?preview=...). Все четыре кадра создаются один раз при первом
 * открытии настроек и живут дальше: они статичные (без таймеров), поэтому ничего не стоят,
 * а при выборе темы ничего не перезагружается и никакая анимация разреза не проигрывается.
 */
const THEME_ORDER = ['blank', 'graphite', 'glass'];
const FRAME_W = 390;
const FRAME_H = 520;   // 3:4 от ширины — как у карточки
const TILT = 9;        // наклон разреза, % ширины

function previewUrl(id, vi) {
    const set = PRESETS[id].variants[vi].set;
    return `${location.pathname}?preview=${id}&theme=${set.theme}&a=${set.accentColor.replace('#', '')}&b=${set.breakColor.replace('#', '')}#wednesday`;
}

/** Многоугольник i-й доли карточки из n долей (косые границы «/»). */
function slicePoly(i, n) {
    const L = i === 0 ? [0, 0] : [(i / n) * 100 + TILT, (i / n) * 100 - TILT];
    const R = i === n - 1 ? [100, 100] : [((i + 1) / n) * 100 + TILT, ((i + 1) / n) * 100 - TILT];
    return `polygon(${L[0]}% 0, ${R[0]}% 0, ${R[1]}% 100%, ${L[1]}% 100%)`;
}

let previewsWarm = false;
function warmPreviews() {
    if (previewsWarm || window.__preview) return;
    previewsWarm = true;
    document.querySelectorAll('#theme-switch .theme-card').forEach(card => {
        const id = card.dataset.tp;
        const vs = PRESETS[id].variants;
        const box = card.querySelector('.tc-frame');
        const first = box.querySelector('.tc-half');
        vs.forEach((v, i) => {
            const fr = document.createElement('iframe');
            fr.src = previewUrl(id, i);
            fr.tabIndex = -1;
            fr.setAttribute('aria-hidden', 'true');
            fr.title = '';
            fr.loading = 'eager';
            fr.style.clipPath = slicePoly(i, vs.length);
            fr.addEventListener('load', () => { fr.classList.add('is-ready'); box.classList.remove('sk'); }, { once: true });
            box.insertBefore(fr, first);
        });
    });
}

function buildThemeCards() {
    const track = $('theme-switch');
    if (!track || track.dataset.built || window.__preview) return;
    track.dataset.built = '1';

    track.innerHTML = THEME_ORDER.filter(id => PRESETS[id]).map(id => {
        const P = PRESETS[id];
        const n = P.variants.length;
        const halves = P.variants.map((v, i) =>
            `<button type="button" class="tc-half" data-variant="${i}" aria-pressed="false" aria-label="${P.label}: ${v.label}" style="clip-path:${slicePoly(i, n)}"></button>`).join('');
        const lines = P.variants.slice(1).map((v, k) => {
            const f = ((k + 1) / n) * 100;
            return `<line x1="${f + TILT}" y1="0" x2="${f - TILT}" y2="100" />`;
        }).join('');
        const labels = P.variants.map((v, i) => `<button type="button" class="tc-dot" data-variant="${i}" aria-pressed="false" aria-label="${P.label}: ${v.label}" title="${v.label}" style="--c1:${v.bg};--c2:${v.set.accentColor}"></button>`).join('');
        return `<div class="theme-card" data-tp="${id}" role="group" aria-label="${P.label}">
            <span class="tc-frame sk">${halves}<svg class="tc-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg></span>
            <span class="tc-name">${P.label}</span>
            <span class="tc-dots">${labels}</span>
        </div>`;
    }).join('');

    // Масштаб превью зависит только от ширины карточки.
    const fit = () => {
        const frame = track.querySelector('.tc-frame');
        if (frame && frame.clientWidth) track.style.setProperty('--tc-s', String(frame.clientWidth / FRAME_W));
    };
    new ResizeObserver(fit).observe(track);
    fit();

    // Долгое нажатие на половину — эта тема на весь экран.
    let full = null;
    const openFull = (id, vi) => {
        if (!full) {
            full = document.createElement('div');
            full.id = 'theme-full';
            full.hidden = true;
            full.innerHTML = '<iframe tabindex="-1" aria-hidden="true" title=""></iframe><span>Нажми, чтобы закрыть</span>';
            document.body.appendChild(full);
            full.addEventListener('click', () => { full.hidden = true; full.querySelector('iframe').removeAttribute('src'); });
        }
        const fr = full.querySelector('iframe');
        const scale = Math.min((window.innerWidth - 24) / FRAME_W, (window.innerHeight - 90) / 780);
        fr.style.width = `${FRAME_W}px`; fr.style.height = '780px'; fr.style.transform = `scale(${scale})`;
        fr.style.marginLeft = `${-(FRAME_W * (1 - scale)) / 2}px`; fr.style.marginTop = `${-(780 * (1 - scale)) / 2}px`;
        fr.src = previewUrl(id, vi);
        full.hidden = false;
    };

    let lp = 0, lpStart = null, lpFired = false;
    const cancelLp = () => { clearTimeout(lp); lpStart = null; };
    track.addEventListener('pointerdown', e => {
        const half = e.target.closest('.tc-half');
        if (!half) return;
        lpStart = { x: e.clientX, y: e.clientY };
        lpFired = false;
        const card = half.closest('.theme-card');
        lp = setTimeout(() => { lpFired = true; openFull(card.dataset.tp, +half.dataset.variant); }, 550);
    });
    track.addEventListener('pointermove', e => {
        if (lpStart && Math.abs(e.clientX - lpStart.x) + Math.abs(e.clientY - lpStart.y) > 8) cancelLp();
    });
    track.addEventListener('pointerup', () => clearTimeout(lp));
    track.addEventListener('pointercancel', cancelLp);
    track.addEventListener('contextmenu', e => { if (e.target.closest('.tc-half')) e.preventDefault(); });

    track.addEventListener('click', e => {
        const dot = e.target.closest('.tc-dot');
        if (dot) { pickVariant(dot.closest('.theme-card').dataset.tp, +dot.dataset.variant); return; }
        const half = e.target.closest('.tc-half');
        if (!half) return;
        if (lpFired) { lpFired = false; return; }
        pickVariant(half.closest('.theme-card').dataset.tp, +half.dataset.variant);
    });
}
buildThemeCards();
