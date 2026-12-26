import { state } from './state.js';
import { DAYS_EN, DAYS_RU } from './constants.js';
import { escapeHtml, hasSubject, schoolNow, $ } from './utils.js';
import { getBellsForDay, getLessonsForDay } from './schedule.js';
import { getSubjectIcon } from './icons.js';
import { dayModel, slotStatus } from './day.js';
import { noteHtml, hintSeen } from './notes.js';
import { dateForDay } from './overrides.js';

/** Подпись состояния списка: меняется, только когда меняется подсветка уроков. */
export function listSignature(day) {
    const statuses = dayModel(day).real.map(slot => slotStatus(day, slot));
    return `${state.currentActualDay}|${day}|${statuses.join(',')}`;
}

export function renderSchedule(day) {
    document.querySelectorAll('nav ul li a').forEach(a => {
        a.classList.remove('active', 'today');
        const isActive = a.dataset.day === day;
        const isToday = a.dataset.day === state.currentActualDay;
        if (isActive) a.classList.add('active');
        if (isToday) a.classList.add('today');
        if (isActive) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    });

    if (!state.schedule) return;

    // Открытое поле заметки сохраняем до перерисовки, чтобы текст не пропал.
    document.querySelector('.note-input')?.blur();

    const bells = getBellsForDay(day);

    const entering = state.lastRenderedDay !== day;
    state.lastRenderedDay = day;
    const prev = state.prevStatus || {};
    const nextStatus = {};
    let seq = 0;
    let listHtml = '';
    const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    let prevEnd = null;
    const subjects = [];
    dayModel(day).real.forEach(x => { subjects[x.i] = x.subject; });
    dayModel(day).real.forEach(slot => {
        const { i: index, subject } = slot;
        const bell = bells[index];
        const status = slotStatus(day, slot);
        const date = dateForDay(day);
        const dur = toMin(bell.end) - toMin(bell.start);
        const gap = prevEnd === null ? 0 : Math.max(0, toMin(bell.start) - prevEnd);
        prevEnd = toMin(bell.end);
        const key = `${day}:${index}`;
        nextStatus[key] = status;
        const cls = [status === 'normal' ? '' : status, prev[key] === 'current' && status === 'past' ? 'just-done' : ''].filter(Boolean).join(' ');
        const statusClass = cls ? ` class="${cls}"` : '';
        listHtml += `
            <li${statusClass} tabindex="0" style="--n:${seq++};--dur:${dur};--gap:${gap}" data-i="${index}" data-date="${date}" data-subject="${escapeHtml(subject)}">
                <span class="lesson-num">${index + 1}</span>
                <span class="lesson-time">${escapeHtml(bell.start)} – ${escapeHtml(bell.end)}</span>
                <span class="lesson-subject">
                    ${getSubjectIcon(subject)}
                    <span>${escapeHtml(subject)}</span>
                </span>
                ${noteHtml(date, index, subject, subjects)}
            </li>`;
    });

    const dayIso = dateForDay(day);
    const dayDate = dayIso ? dayIso.split('-').reverse().slice(0, 2).join('.') : '';
    let html = `<h2>${escapeHtml(DAYS_RU[day] || '')}${dayDate ? ` <span class="day-date">${dayDate}</span>` : ''}</h2>`;
    if (listHtml && !hintSeen()) html += '<p class="notes-hint">Нажмите на урок, чтобы добавить заметку</p>';
    if (listHtml) html += `<ul class="schedule-list">${listHtml}</ul>`;
    else html += '<p class="status-text-only">В этот день уроков нет.</p>';

    let container = $('schedule-view');
    if (!container) {
        container = document.createElement('section');
        container.id = 'schedule-view';
        const main = document.querySelector('main');
        if (!main) return;
        main.appendChild(container);
    }
    container.innerHTML = html;
    container.removeAttribute('aria-hidden');
    state.prevStatus = nextStatus;
    const ul = container.querySelector('.schedule-list');
    if (ul && entering) {
        ul.classList.add('is-entering');
        setTimeout(() => ul.classList.remove('is-entering'), 1300);
    }
}
