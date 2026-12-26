import { state } from './state.js';
import { DEFAULT_SETTINGS, createDefaultSettings, VALID, STORAGE_KEYS, PRESETS } from './constants.js';
import { $, sanitizeHex, pickValid, pickTextColor, clamp, trapFocus } from './utils.js';
import { renderStatus } from './status.js';
import { renderSchedule } from './schedule-view.js';
import { store } from './storage.js';
import { loadBackground, syncBackground, removeBackground, initBackground, hasBackground, getBackground } from './background.js';
import { paletteFromImage, readable } from './palette.js';
import { MOCK_COLORS, mockHtml } from './mock.js';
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
    s.colorsFrom = pickValid(s.colorsFrom, VALID.colorsFrom, 'theme');

    s.accentColor = sanitizeHex(s.accentColor, DEFAULT_SETTINGS.accentColor);
    s.lessonColor = sanitizeHex(s.lessonColor, DEFAULT_SETTINGS.lessonColor);
    s.breakColor = sanitizeHex(s.breakColor, DEFAULT_SETTINGS.breakColor);
    s.autoContrast = s.autoContrast !== false;
    s.textColor = sanitizeHex(s.textColor, '');
    s.glowIntensity = migrateGlow(s.glowIntensity);
    s.bgDim = clamp(Math.round(+s.bgDim) || 0, 0, 90);
    s.bgBlur = clamp(Math.round(+s.bgBlur) || 0, 0, 20);
    s.glassBlur = clamp(Math.round(+s.glassBlur) || 0, 0, 40);
    s.glassFrost = clamp(Math.round(+s.glassFrost) || 0, 0, 100);
    s.glassSheen = clamp(Math.round(+s.glassSheen) || 0, 0, 100);

    state.settings = s;
    loadCustomData();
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

/** Переносит свои цвета и фон в макеты тем. */
function syncPreviews() {
    const s = state.settings;
    document.querySelectorAll('.tc-frame .mock').forEach(el => {
        const id = el.closest('.theme-card').dataset.tp;
        const v = PRESETS[id].variants[+el.dataset.variant];
        const colors = s.colorsFrom === 'theme' ? v.set : s;
        const c = effectiveColors({ ...s, accentColor: colors.accentColor, lessonColor: colors.lessonColor, breakColor: colors.breakColor }, v.bg);
        const [text, surface, border] = MOCK_COLORS[id][v.set.theme];
        const vars = {
            '--m-bg': v.bg, '--m-text': c.text || text, '--m-surface': surface, '--m-border': border,
            '--m-accent': c.accent, '--m-atext': pickTextColor(c.accent), '--m-lesson': c.lesson
        };
        Object.entries(vars).forEach(([k, val]) => el.style.setProperty(k, val));
        el.classList.toggle('has-image', hasBackground());
    });
}

/** Настройки стекла: показываются только у темы «Стекло». */
const GLASS_RANGES = [['gl-blur', 'glassBlur', v => `${v} px`], ['gl-frost', 'glassFrost', v => `${v}%`], ['gl-sheen', 'glassSheen', v => `${v}%`]];
function syncGlass(s = state.settings) {
    const st = document.documentElement.style;
    st.setProperty('--glass-frost', String(s.glassFrost / 100));
    st.setProperty('--glass-sheen', String(s.glassSheen / 100));
    const blurRow = $('gl-blur-row');
    if (blurRow) blurRow.hidden = !hasBackground();   // размывать есть что только у своей картинки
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

const COLOR_INPUTS = [['color-accent', 'accentColor'], ['color-lesson', 'lessonColor'], ['color-break', 'breakColor']];

/** Цвета темы: переменные на странице и поля в разделе «Цвета». */
function variantBg(s) {
    const vs = PRESETS[s.preset].variants;
    return (vs.find(x => x.set.theme === s.theme) || vs[0]).bg;
}

/** Цвета, которые реально применяются: при автоконтрасте свои цвета подгоняются под фон темы. */
function effectiveColors(s, bg) {
    const fix = (c, min) => (s.autoContrast && s.colorsFrom !== 'theme' ? readable(c, bg, min) : c);
    return {
        accent: fix(s.accentColor, 3), lesson: fix(s.lessonColor, 3), brk: fix(s.breakColor, 3),
        text: s.textColor ? (s.autoContrast ? readable(s.textColor, bg, 4.5) : s.textColor) : ''
    };
}

/** Ставит цвета на переданный корень — страницы или превью темы. */
function paintColors(root, s, bg) {
    const c = effectiveColors(s, bg);
    const st = root.style;
    st.setProperty('--accent-override', c.accent);
    st.setProperty('--accent-text-override', pickTextColor(c.accent));
    st.setProperty('--lesson-color-override', c.lesson);
    st.setProperty('--break-color-override', c.brk);
    if (c.text) {
        st.setProperty('--text', c.text);
        st.setProperty('--text-muted', `color-mix(in srgb, ${c.text} 68%, ${bg})`);
    } else {
        st.removeProperty('--text');
        st.removeProperty('--text-muted');
    }
}

function syncColors(s = state.settings) {
    paintColors(document.documentElement, s, variantBg(s));
    syncPreviews();
    const auto = $('color-auto');
    if (auto) auto.checked = s.autoContrast;
    const text = $('color-text');
    if (text) {
        const own = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
        text.value = (s.textColor || (/^#[0-9a-f]{6}$/i.test(own) ? own : '#000000')).toLowerCase();
    }
    COLOR_INPUTS.forEach(([id, key]) => { const el = $(id); if (el) el.value = s[key].toLowerCase(); });
    const fromBg = $('colors-from-bg');
    if (fromBg) fromBg.hidden = !hasBackground();
    const reset = $('colors-reset');
    if (reset) reset.hidden = s.colorsFrom === 'theme' && !s.textColor;
}

/** Берёт цвета из своего фона с учётом светлой/тёмной темы. */
async function useBackgroundColors() {
    const src = getBackground();
    if (!src) return;
    const theme = state.settings.theme;
    let p;
    try { p = await paletteFromImage(src, theme); } catch (e) { return; }
    if (theme !== state.settings.theme) return;   // пока считали, тему переключили — есть более свежий расчёт
    Object.assign(state.settings, { accentColor: p.accent, lessonColor: p.lesson, breakColor: p.brk, colorsFrom: 'bg' });
    syncColors();
    saveSettings();
}

/** Цвета текущего варианта темы. */
function themeColors(s = state.settings) {
    const v = PRESETS[s.preset].variants.find(x => x.set.theme === s.theme) || PRESETS[s.preset].variants[0];
    const { accentColor, lessonColor, breakColor } = v.set;
    return { accentColor, lessonColor, breakColor };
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

    syncColors(s);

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
    // Свои цвета переживают смену темы; цвета из фона пересчитываются под светлую/тёмную.
    const keep = st.colorsFrom === 'theme' ? {} : { accentColor: st.accentColor, lessonColor: st.lessonColor, breakColor: st.breakColor };
    Object.assign(st, { preset: id }, v.set, keep);
    try { store.set(STORAGE_KEYS.THEME_EXPLICIT, '1'); } catch (e) {}
    applySettings();
    if (st.colorsFrom === 'bg') useBackgroundColors();
    requestAnimationFrame(() => {
        saveSettings();
        renderStatus();
        requestAnimationFrame(() => root.classList.remove('no-tr'));
    });
}

/** Системная тема сменилась (пользователь свою не выбирал): берём и цвета соответствующего варианта. */
export function followSystemTheme(theme) {
    const s = state.settings;
    s.theme = theme;
    if (s.colorsFrom === 'theme') Object.assign(s, themeColors(s));
    applySettings();
    saveSettings();
    if (s.colorsFrom === 'bg') useBackgroundColors();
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
    let colorTimer = 0;
    COLOR_INPUTS.forEach(([id, key]) => {
        $(id)?.addEventListener('input', e => {
            state.settings[key] = sanitizeHex(e.target.value, state.settings[key]);
            state.settings.colorsFrom = 'custom';
            syncColors();
            clearTimeout(colorTimer);
            colorTimer = setTimeout(saveSettings, 300);
        });
    });
    $('color-text')?.addEventListener('input', e => {
        state.settings.textColor = sanitizeHex(e.target.value, '');
        syncColors();
        clearTimeout(colorTimer);
        colorTimer = setTimeout(saveSettings, 300);
    });
    $('color-auto')?.addEventListener('change', e => {
        state.settings.autoContrast = e.target.checked;
        syncColors();
        saveSettings();
    });
    $('colors-from-bg')?.addEventListener('click', useBackgroundColors);
    $('colors-reset')?.addEventListener('click', () => {
        Object.assign(state.settings, themeColors(), { colorsFrom: 'theme', textColor: '' });
        syncColors();
        saveSettings();
    });
    initCustomEditor();
    syncSchedulePresetUI();
    let glassTimer = 0;
    GLASS_RANGES.forEach(([id, key]) => {
        $(id)?.addEventListener('input', e => {
            state.settings[key] = clamp(+e.target.value, 0, key === 'glassBlur' ? 40 : 100);
            syncGlass();
            syncBackground(state.settings);
            clearTimeout(glassTimer);
            glassTimer = setTimeout(saveSettings, 300);
        });
    });
    initBackground({
        get: () => state.settings,
        save: saveSettings,
        changed: () => {
            syncBackground(state.settings);
            if (state.settings.colorsFrom === 'bg') {
                if (hasBackground()) useBackgroundColors();
                else { state.settings.colorsFrom = 'custom'; saveSettings(); }
            }
            syncGlass();
            syncColors();
        }
    });
    // Картинка читается из IndexedDB асинхронно.
    loadBackground().then(() => { syncBackground(state.settings); syncGlass(); syncColors(); });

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
 * Карточки тем: разрезаны косой линией пополам, на каждой половине — лёгкий макет (js/mock.js).
 */
const THEME_ORDER = ['blank', 'graphite', 'glass'];
const FRAME_W = 390;
const TILT = 9;        // наклон разреза, % ширины

/** Многоугольник i-й доли карточки из n долей (косые границы «/»). */
function slicePoly(i, n) {
    const L = i === 0 ? [0, 0] : [(i / n) * 100 + TILT, (i / n) * 100 - TILT];
    const R = i === n - 1 ? [100, 100] : [((i + 1) / n) * 100 + TILT, ((i + 1) / n) * 100 - TILT];
    return `polygon(${L[0]}% 0, ${R[0]}% 0, ${R[1]}% 100%, ${L[1]}% 100%)`;
}

function buildThemeCards() {
    const track = $('theme-switch');
    if (!track || track.dataset.built) return;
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
            <span class="tc-frame">${P.variants.map((v, i) => mockHtml(id, i).replace('<div class="mock', `<div style="clip-path:${slicePoly(i, n)}" class="mock`)).join('')}${halves}<svg class="tc-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg></span>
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

    // Долгое нажатие на половину — макет этой темы крупно.
    let full = null;
    const openFull = (id, vi) => {
        if (!full) {
            full = document.createElement('div');
            full.id = 'theme-full';
            full.addEventListener('click', () => { full.hidden = true; });
            document.body.appendChild(full);
        }
        const mock = track.querySelector(`.theme-card[data-tp="${id}"] .mock[data-variant="${vi}"]`).cloneNode(true);
        mock.style.clipPath = 'none';
        mock.style.transform = `scale(${Math.min((window.innerWidth - 24) / FRAME_W, (window.innerHeight - 90) / 520)})`;
        const hint = document.createElement('span');
        hint.textContent = 'Нажми, чтобы закрыть';
        full.replaceChildren(mock, hint);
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
