import { toIso } from './overrides.js';
import { schoolNow, escapeHtml } from './utils.js';
import { store } from './storage.js';

/**
 * Заметки к урокам: localStorage по ключу «дата|предмет|какой по счёту в этот день»,
 * поэтому заметка переезжает вместе с уроком при перестановке. После своей даты удаляется.
 * Значение — { t: текст, s: предмет, i: номер урока }.
 * Если предмет из этого дня исчез (замена), заметка показывается на прежнем месте с пометкой «Урок заменён».
 */
const KEY = 'lesson-notes-v1';
let notes = {};

function load() {
    try { notes = JSON.parse(store.get(KEY)) || {}; } catch (e) { notes = {}; }
    if (typeof notes !== 'object' || Array.isArray(notes)) notes = {};
    // Записи старого формата «дата|номер» переводим на новый ключ.
    Object.keys(notes).forEach(k => {
        const [date, rest, n] = k.split('|');
        const v = notes[k];
        if (n !== undefined || !/^\d+$/.test(rest) || !v?.s) return;
        notes[`${date}|${v.s}|0`] = { ...v, i: +rest };
        delete notes[k];
    });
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

/** subjects — предметы дня по номерам уроков. Возвращает ключ заметки для урока i и признак «урок заменён». */
function findKey(date, i, subject, subjects) {
    const n = subjects.slice(0, +i).filter(x => x === subject).length;
    const own = `${date}|${subject}|${n}`;
    if (notes[own]) return { key: own, stale: false };
    const orphan = Object.keys(notes).find(k => k.startsWith(`${date}|`) && notes[k]?.i === +i && !subjects.includes(notes[k].s));
    return orphan ? { key: orphan, stale: true } : { key: own, stale: false };
}

/** Разметка заметки внутри строки урока (пустая строка, если заметки нет). */
export function noteHtml(date, i, subject, subjects) {
    const { key, stale } = findKey(date, i, subject, subjects);
    const text = textOf(notes[key]);
    if (!text) return '';
    return `<span class="note-btn" aria-hidden="true">${stale ? '⚠' : '✎'}</span>`
        + `<p class="lesson-note${stale ? ' stale' : ''}">${stale ? 'Урок заменён · ' : ''}${escapeHtml(text)}</p>`;
}

function openEditor(li) {
    if (!li || li.querySelector('.note-input')) return;
    markHint();
    const date = li.dataset.date;
    const i = li.dataset.i;
    const subject = li.dataset.subject || '';
    const subjects = [];
    li.parentElement.querySelectorAll('li[data-i]').forEach(x => { subjects[+x.dataset.i] = x.dataset.subject || ''; });
    const { key } = findKey(date, i, subject, subjects);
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
        if (!input.dataset.cancel) {
            const text = input.value.trim();
            const own = findKey(date, i, subject, subjects);
            if (own.stale) delete notes[own.key];          // заметка заменённого урока переходит на новый
            const n = subjects.slice(0, +i).filter(x => x === subject).length;
            const k = `${date}|${subject}|${n}`;
            if (text) notes[k] = { t: text, s: subject, i: +i }; else delete notes[k];
            save();
        }
        // Меняем только эту строку, а не перерисовываем весь список: иначе клик
        // по соседнему уроку терялся бы вместе с удалённым из DOM элементом.
        input.remove();
        li.querySelector('.lesson-note')?.remove();
        li.querySelector('.note-btn')?.remove();
        li.insertAdjacentHTML('beforeend', noteHtml(date, i, subject, subjects));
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
