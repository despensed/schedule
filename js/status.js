import { afterLastLesson } from './day.js';
import { state } from './state.js';
import { DAYS_EN, DAYS_RU, DAYS_ORDER, DAYS_SHORT } from './constants.js';
import { escapeHtml, schoolNow, plural } from './utils.js';
import { getSubjectIcon } from './icons.js';
import { getNextEvent } from './events.js';
import { formatTime, formatProgressDetail } from './format.js';

/** Таймер снятия класса .animating — общий, чтобы не наслаивался. */
let animTimer = 0;

function updateTitle(timeStr) {
    const t = timeStr ? `${timeStr} · Расписание` : 'Расписание';
    if (t !== state.lastTitleStr) {
        document.title = t;
        state.lastTitleStr = t;
    }
}

function dayDistanceLabel(day, now) {
    const todayIdx = (now.getDay() + 6) % 7;
    const targetIdx = DAYS_ORDER.indexOf(day);
    if (targetIdx < 0) return 'Далее';

    let diff = targetIdx - todayIdx;
    if (diff <= 0) diff += 7;

    if (diff === 1) return 'Завтра';
    if (diff === 2) return 'Послезавтра';

    const word = plural(diff, ['день', 'дня', 'дней']);

    return `Через ${diff} ${word}`;
}

export function renderStatus() {
    const home = document.querySelector('#home');
    if (!home) return;

    if (!state.schedule) return;
    const now = schoolNow();
    const event = getNextEvent(now, state.selectedDay);

    home.classList.toggle('event-lesson', !!event && event.type === 'lesson');
    home.classList.toggle('event-break', !!event && event.type === 'break');
    home.classList.toggle('event-upcoming', !!event && event.mode === 'upcoming');
    home.classList.toggle('is-ending', !!event && event.mode === 'active' && event.type === 'lesson' && event.remaining <= 300);
    home.classList.toggle('is-resting', !!event && event.mode === 'active' && event.type === 'break');

    const todayName = DAYS_EN[now.getDay()];
    const isOtherDay = event && event.day && event.day !== todayName;

    if (event && event.mode === 'empty') {
        home.innerHTML = `<h2 class="section-title">${escapeHtml(DAYS_RU[event.day] || '')}</h2><p class="status-text-only">В этот день уроков нет.</p>`;
        home.dataset.key = `empty-${event.day}`;
        updateTitle('');
        return;
    }
    if (!event) {
        home.innerHTML = '<h2 class="section-title">Сейчас</h2><p class="status-text-only">Уроков нет — время вне расписания</p>';
        home.dataset.key = 'empty';
        updateTitle('');
        return;
    }

    const timeStr = formatTime(event.remaining);
    const iconHtml = event.type === 'lesson' ? getSubjectIcon(event.subject) : '';

    let title;
    if (event.mode === 'active') title = 'Сейчас';
    else if (isOtherDay) title = `${dayDistanceLabel(event.day, now)} · ${DAYS_SHORT[event.day] || ''}`;
    else title = 'Далее';

    const progress = event.mode === 'upcoming'
        ? 1
        : (event.total > 0 ? event.elapsed / event.total : 0);
    const detail = event.mode === 'upcoming' ? '' : [formatProgressDetail(event), event.restText].filter(Boolean).join(' · ');

    const detailInlineHtml = detail
        ? `<span class="status-detail-inline">· ${escapeHtml(detail)}</span>`
        : '';

    const safeSubject = escapeHtml(event.subject);
    const safeLabel = escapeHtml(event.label);

    const key = `${event.type}|${event.mode}|${event.subject}|${event.day}|${event.index}|${title}`;

    if (home.dataset.key !== key) {
        const fillColor = event.type === 'lesson' ? 'var(--lesson-color)' : 'var(--break-color)';
        const timerHtml = `
            <div class="status-bar">
                <div class="status-bar-top">
                    <span class="status-bar-time">${timeStr}</span>
                    <span class="status-bar-label">${safeLabel}</span>
                </div>
                <div class="status-bar-track">
                    <div class="status-bar-fill" style="width: ${progress * 100}%; background: ${fillColor};"></div>
                </div>
            </div>`;

        home.innerHTML = `
            <h2 class="section-title">${escapeHtml(title)}</h2>
            ${timerHtml}
            <div class="status-ring-subject">
                ${iconHtml}
                <span>${safeSubject}</span>
                ${detailInlineHtml}
            </div>`;
        home.dataset.key = key;

        // Смену карточки анимируем только внутри одного дня (урок → перемена),
        // при переключении дня карточка меняется без анимации.
        const sameDay = home.dataset.day === state.selectedDay;
        home.dataset.day = state.selectedDay;
        if (sameDay) {
            home.classList.remove('animating');
            void home.offsetWidth;
            home.classList.add('animating');
            // Предыдущий таймер нельзя оставлять: он снял бы класс
            // посреди новой анимации и карточка «залипла» бы полупрозрачной.
            clearTimeout(animTimer);
            animTimer = setTimeout(() => home.classList.remove('animating'), 300);
        }
    } else {
        const timeEl = home.querySelector('.status-bar-time');
        if (timeEl) timeEl.textContent = timeStr;

        const inline = home.querySelector('.status-detail-inline');
        if (inline) inline.textContent = detail ? `· ${detail}` : '';

        const fill = home.querySelector('.status-bar-fill');
        if (fill) fill.style.width = `${progress * 100}%`;
    }

    updateTitle(timeStr);
}
