import { state } from './state.js';
import { DAYS_EN, DAYS_ORDER, DAYS_SHORT } from './constants.js';
import { schoolNow } from './utils.js';
import { afterLastLesson, dayModel } from './day.js';
import { pruneNotes } from './notes.js';
import { renderStatus } from './status.js';
import { renderSchedule, listSignature } from './schedule-view.js';
import { updateTempBadge, activeDays } from './schedule.js';
import { renderDayStrip } from './strip.js';

/**
 * Какой день показывать сам по себе: сегодняшний учебный; в выходной и после
 * последнего урока — ближайший следующий день с уроками.
 */
export function autoDay(now = schoolNow()) {
    const days = activeDays();
    const todayIdx = (now.getDay() + 6) % 7;
    const today = DAYS_ORDER[todayIdx];
    if (days.includes(today) && (!state.schedule || !dayModel(today).count || !afterLastLesson(now))) return today;
    if (state.schedule) {
        for (let k = 1; k <= 7; k++) {
            const d = DAYS_ORDER[(todayIdx + k) % 7];
            if (days.includes(d) && dayModel(d).count) return d;
        }
    }
    for (let k = 0; k <= 7; k++) {
        const d = DAYS_ORDER[(todayIdx + k) % 7];
        if (days.includes(d)) return d;
    }
    return days[0] || 'monday';
}

/** Если пользователь не выбирал день руками — ставим тот, что показывается автоматически. */
export function followAutoDay(now = schoolNow()) {
    if (!state.schedule || state.manualDaySelection) return false;
    const auto = autoDay(now);
    if (state.selectedDay === auto) return false;
    state.selectedDay = auto;
    writeHash(auto);
    return true;
}

function writeHash(day) {
    const target = `#${day}`;
    if (location.hash === target) return;
    try {
        history.replaceState(null, '', target);
    } catch (e) {
        location.hash = day;
    }
}

function readHashDay() {
    const h = location.hash.slice(1);
    return activeDays().includes(h) ? h : null;
}

function selectDay(day, manual) {
    if (!activeDays().includes(day)) return;
    state.selectedDay = day;
    state.manualDaySelection = (manual !== false) && (day !== autoDay());
    writeHash(day);
    renderSchedule(day);
    renderStatus();
    renderDayStrip();
}

function tick() {
    const now = schoolNow();
    const today = DAYS_EN[now.getDay()];

    if (state.currentActualDay !== today) {
        state.currentActualDay = today;
        pruneNotes();
        updateTempBadge();
        renderToday();
        // Смена суток: если выбранный день стал «сегодняшним», снова следуем за календарём.
        if (state.schedule) state.manualDaySelection = state.selectedDay !== autoDay(now);
    }

    // Автоматический день переезжает сам: после последнего урока — на следующий учебный.
    if (followAutoDay(now) && !document.querySelector('.note-input')) renderSchedule(state.selectedDay);

    if (state.schedule && !document.hidden) {
        // Список перерисовываем только когда меняется подсветка уроков.
        const sig = listSignature(state.selectedDay);
        if (sig !== state.lastListSig && !document.querySelector('.note-input')) {
            state.lastListSig = sig;
            renderSchedule(state.selectedDay);
        }
        renderStatus();
        renderDayStrip();
    }
}

export function startStatusInterval() {
    if (state.statusInterval) return;
    tick();
    // Превью темы в карусели рисуется одним кадром: без таймеров оно ничего не тратит.
    if (window.__preview) return;
    state.statusInterval = setInterval(tick, 1000);
}

function initSwipe() {
    let startX = 0;
    let startY = 0;
    let moved = false;

    document.addEventListener('touchstart', e => {
        // #confirm-overlay — сосед панели, а не потомок, поэтому ищем
        // его отдельно: иначе свайп по диалогу переключал день.
        if (e.target.closest('.settings-panel, .settings-overlay, .confirm-overlay')) return;
        if (e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        moved = false;
    }, { passive: true });

    document.addEventListener('touchmove', e => {
        if (moved || e.touches.length !== 1) return;
        const dx = Math.abs(e.touches[0].clientX - startX);
        const dy = Math.abs(e.touches[0].clientY - startY);
        if (dx > 10 || dy > 10) moved = true;
    }, { passive: true });

    document.addEventListener('touchend', e => {
        if (!moved || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const days = activeDays();
        const idx = days.indexOf(state.selectedDay);
        if (idx < 0) return;
        const nextIdx = dx < 0 ? idx + 1 : idx - 1;
        if (nextIdx < 0 || nextIdx >= days.length) return;
        selectDay(days[nextIdx], true);
    }, { passive: true });
}

function isModalOpen() {
    const panel = document.getElementById('settings-panel');
    if (panel && panel.classList.contains('open')) return true;
    const confirm = document.getElementById('confirm-overlay');
    return !!(confirm && confirm.classList.contains('open'));
}

function initKeyboard() {
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            const panel = document.getElementById('settings-panel');
            if (panel && panel.classList.contains('open')) {
                const closeBtn = document.getElementById('settings-close');
                if (closeBtn) closeBtn.click();
                return;
            }
        }
        if (e.target instanceof Element && e.target.matches('input, textarea, select')) return;
        if (isModalOpen()) return;
        // Ctrl/Cmd/Alt + стрелка — это история браузера и переключение
        // вкладок, день здесь переключать не нужно.
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const days = activeDays();
        const idx = days.indexOf(state.selectedDay);
        if (e.key === 'ArrowLeft') {
            if (idx > 0) selectDay(days[idx - 1], true);
        } else if (e.key === 'ArrowRight') {
            if (idx >= 0 && idx < days.length - 1) selectDay(days[idx + 1], true);
        }
    });
}

export function renderToday() {
    const el = document.getElementById('today-date');
    if (!el) return;
    el.textContent = schoolNow().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Рисует кнопки дней по активному расписанию. Маркер выбора (.slide) остаётся на месте. */
export function renderNav() {
    const ul = document.querySelector('nav ul');
    if (!ul) return;
    const days = activeDays();
    const sig = days.join(',');
    if (ul.dataset.days === sig) return;
    const prev = ul.dataset.days ? ul.dataset.days.split(',') : null;
    ul.dataset.days = sig;
    ul.style.setProperty('--days', String(days.length));
    ul.querySelectorAll(':scope > li').forEach(li => li.remove());
    const slide = ul.querySelector(':scope > .slide');
    days.forEach(day => {
        const li = document.createElement('li');
        li.innerHTML = `<a href="#${day}" data-day="${day}">${DAYS_SHORT[day]}</a>`;
        if (prev && !prev.includes(day)) li.classList.add('nav-in');
        ul.insertBefore(li, slide);
    });
}

/**
 * Расписание или его источник поменялись (пресет, правка «Своего»):
 * перерисовываем навигацию, проверяем выбранный день и обновляем всё, что от него зависит.
 */
export function refreshScheduleSource() {
    renderNav();
    const days = activeDays();
    if (!days.includes(state.selectedDay)) {
        state.selectedDay = autoDay();
        state.manualDaySelection = false;
        writeHash(state.selectedDay);
    } else if (!state.manualDaySelection) {
        followAutoDay();
    }
    state.lastListSig = '';
    const home = document.getElementById('home');
    if (home) home.dataset.key = '';
    updateTempBadge();
    if (document.querySelector('.note-input')) return;
    renderSchedule(state.selectedDay);
    renderStatus();
    renderDayStrip();
}

export function initNavigation() {
    renderToday();
    renderNav();
    initSwipe();
    initKeyboard();

    window.addEventListener('hashchange', () => {
        const h = readHashDay();
        if (h && h !== state.selectedDay) selectDay(h, true);
    });

    const navList = document.querySelector('nav ul');
    if (navList) navList.addEventListener('click', e => {
        const link = e.target.closest('a[data-day]');
        if (!link) return;
        e.preventDefault();
        selectDay(link.dataset.day, true);
    });

    const title = document.getElementById('header-title');
    if (title) {
        title.addEventListener('click', () => selectDay(autoDay(), false));
    }
}

export function pickInitialDay() {
    const hashDay = readHashDay();
    const auto = autoDay();
    state.selectedDay = hashDay || auto;
    state.manualDaySelection = state.selectedDay !== auto;
}
