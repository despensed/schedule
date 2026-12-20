import { toIso } from './overrides.js';
import { schoolNow, escapeHtml } from './utils.js';
import { store } from './storage.js';

/**
 * Заметки к урокам: localStorage по ключу «дата|номер урока».
 * Значение — { t: текст, s: предмет на момент записи }; старые записи-строки тоже читаются.
 * Если предмет потом заменили, заметка остаётся, но помечается «Урок заменён».
 */
const KEY = 'lesson-notes-v1';
let notes = {};

function load() {
    try { notes = JSON.parse(store.get(KEY)) || {}; } catch (e) { notes = {}; }
    if (typeof notes !== 'object' || Array.isArray(notes)) notes = {};
}

/** Прошедшие даты чистим при запуске, при смене дня и при обновлении из другой вкладки. */
export function pruneNotes() {
    const today = toIso(schoolNow());
    let changed = false;
    Object.keys(notes).forEach(k => { if (k.split('|')[0] < today) { delete notes[k]; changed = true; } });
    if (changed) save();
}

const HINT_KEY = 'notes-hint-seen';
export const hintSeen = () => { try { return !!store.get(HINT_KEY); } catch (e) { return true; } };
const markHint = () => { try { store.set(HINT_KEY, '1'); } catch (e) { /* ничего */ } };

function save() { try { store.set(KEY, JSON.stringify(notes)); } catch (e) { /* хранилище недоступно */ } }

const textOf = v => (typeof v === 'string' ? v : (v && v.t) || '');

export const getNote = (date, i) => textOf(notes[`${date}|${i}`]);

export function setNote(date, i, text, subject) {
    const k = `${date}|${i}`;
    if (text) notes[k] = { t: text, s: subject || '' }; else delete notes[k];
    save();
}

/** Разметка заметки внутри строки урока (пустая строка, если заметки нет). */
export function noteHtml(date, i, subject) {
    const v = notes[`${date}|${i}`];
    const text = textOf(v);
    if (!text) return '';
    const stale = !!(v && typeof v === 'object' && v.s && v.s !== subject);
    return `<span class="note-btn" aria-hidden="true">${stale ? '⚠' : '✎'}</span>`
        + `<p class="lesson-note${stale ? ' stale' : ''}">${stale ? 'Урок заменён · ' : ''}${escapeHtml(text)}</p>`;
}

function openEditor(li) {
    if (!li || li.querySelector('.note-input')) return;
    markHint();
    const date = li.dataset.date;
    const i = li.dataset.i;
    const subject = li.dataset.subject || '';
    const key = `${date}|${i}`;
    li.querySelector('.lesson-note')?.remove();
    li.querySelector('.note-btn')?.remove();
    const input = document.createElement('input');
    input.className = 'note-input';
    input.maxLength = 120;
    input.placeholder = 'Заметка к уроку…';
    input.setAttribute('aria-label', 'Заметка к уроку');
    input.value = textOf(notes[key]);
    li.appendChild(input);
    input.focus();
    input.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { input.dataset.refocus = '1'; input.blur(); }
        if (ev.key === 'Escape') { input.dataset.cancel = '1'; input.dataset.refocus = '1'; input.blur(); }
    });
    input.addEventListener('blur', () => {
        if (!input.dataset.cancel) setNote(date, i, input.value.trim(), subject);
        // Меняем только эту строку, а не перерисовываем весь список: иначе клик
        // по соседнему уроку терялся бы вместе с удалённым из DOM элементом.
        input.remove();
        li.querySelector('.lesson-note')?.remove();
        li.querySelector('.note-btn')?.remove();
        li.insertAdjacentHTML('beforeend', noteHtml(date, i, subject));
        if (input.dataset.refocus && li.isConnected) li.focus({ preventScroll: true });
    });
}

export function initNotes(rerender) {
    document.addEventListener('click', e => openEditor(e.target.closest('.schedule-list li')));

    // С клавиатуры: Enter или пробел на строке урока открывает заметку.
    document.addEventListener('keydown', e => {
        if ((e.key !== 'Enter' && e.key !== ' ') || e.target.tagName !== 'LI') return;
        const li = e.target.closest('.schedule-list li');
        if (!li) return;
        e.preventDefault();
        openEditor(li);
    });

    // Заметка изменена в другой вкладке.
    window.addEventListener('storage', e => {
        if (e.key !== KEY) return;
        load();
        pruneNotes();
        if (!document.querySelector('.note-input')) rerender();
    });
}

load();
pruneNotes();
