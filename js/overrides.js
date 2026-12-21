import { state } from './state.js';
import { DAYS_ORDER, DEFAULT_DAYS } from './constants.js';
import { schoolNow } from './utils.js';
import { OVERRIDES_CSV_URL, OVERRIDES_TIMEOUT_MS } from './config.js';
import { store } from './storage.js';

/**
 * Замены расписания из Google Таблицы.
 *
 * Строка таблицы: дата | звонки | урок 1 | урок 2 | …
 *  - дата: 21.10.2026 или 2026-10-21;
 *  - звонки: пусто (как обычно в этот день), имя расписания звонков
 *    из schedule.json (short, long) или «выходной» — тогда уроков нет;
 *  - уроки: по ячейке на слот, пустая ячейка — урока нет.
 *
 * state.tempSchedule хранит результат как { 'YYYY-MM-DD': { bellSchedule, lessons } }.
 */

const DAY_OFF_WORDS = ['выходной', 'нет уроков'];

function pad2(n) {
    return String(n).padStart(2, '0');
}

export function toIso(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Дата ближайшего дня недели, считая от сегодня (сегодня включительно).
 * Совпадает с логикой таймера: выбранный «понедельник» в среду — это следующий.
 */
export function dateForDay(day, now = schoolNow()) {
    const idx = DAYS_ORDER.indexOf(day);
    if (idx < 0) return null;
    const todayIdx = (now.getDay() + 6) % 7;
    const offset = (idx - todayIdx + 7) % 7;
    return toIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
}

export function getOverrideForDay(day) {
    const map = state.tempSchedule;
    if (!map || state.settings.schedulePreset === 'custom') return null;
    const date = dateForDay(day);
    return (date && map[date]) || null;
}

/** Замены, которые сейчас действуют на карточках дней, по порядку дат. */
export function listUpcomingOverrides() {
    if (state.settings.schedulePreset === 'custom') return [];
    return DEFAULT_DAYS
        .map(day => ({ day, date: dateForDay(day) }))
        .filter(x => x.date && state.tempSchedule?.[x.date])
        .sort((a, b) => (a.date < b.date ? -1 : 1));
}

function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') quoted = false;
            else cell += c;
        } else if (c === '"') quoted = true;
        else if (c === ',') { row.push(cell); cell = ''; }
        else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (c !== '\r') cell += c;
    }
    row.push(cell);
    rows.push(row);
    return rows;
}

function parseDate(raw) {
    const s = String(raw).trim();
    let y, m, d;
    let match = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(s);
    if (match) {
        d = +match[1]; m = +match[2]; y = +match[3];
        if (y < 100) y += 2000;
    } else if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) {
        y = +match[1]; m = +match[2]; d = +match[3];
    } else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(s))) {
        // Таблица в английской локали отдаёт месяц/день/год. Если первое число > 12 — это день.
        const a = +match[1], b = +match[2];
        y = +match[3];
        if (y < 100) y += 2000;
        if (a > 12) { d = a; m = b; } else { m = a; d = b; }
    } else {
        return null;
    }
    const date = new Date(y, m - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
    return date;
}

function findBellName(raw) {
    const names = Object.keys(state.defaultSchedule?.bellSchedules || {});
    return names.find(n => n.toLowerCase() === raw) || null;
}

const CACHE_KEY = 'overrides-csv-cache';

export function overridesEnabled() {
    return !!OVERRIDES_CSV_URL && !window.__preview;
}

function readCachedCsv() {
    try { return store.get(CACHE_KEY) || null; } catch (e) { return null; }
}

/** Есть ли в кэше последний удачный ответ таблицы. */
export function hasCachedOverrides() {
    return !!readCachedCsv();
}

/** Пока таблица грузится — показываем замены из кэша (если он есть). */
export function applyCachedWhileLoading() {
    const cached = readCachedCsv();
    state.tempSchedule = cached ? parseOverrides(cached) : null;
    state.overridesStatus = 'loading';
}

/**
 * Применяет ответ таблицы. text === null — загрузка не удалась:
 * берём кэш последнего удачного ответа и честно помечаем, что данные могут быть устаревшими.
 */
export function applyOverrides(text) {
    if (!overridesEnabled()) {
        state.tempSchedule = null;
        state.overridesStatus = 'off';
        return;
    }
    if (text !== null) {
        state.tempSchedule = parseOverrides(text);
        state.overridesStatus = 'ok';
        return;
    }
    const cached = readCachedCsv();
    state.tempSchedule = cached ? parseOverrides(cached) : null;
    state.overridesStatus = cached ? 'cached' : 'failed';
}

export async function fetchOverridesCsv() {
    if (!overridesEnabled()) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), OVERRIDES_TIMEOUT_MS);
    try {
        const r = await fetch(OVERRIDES_CSV_URL, { cache: 'no-store', signal: ctrl.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const text = await r.text();
        // Страница ошибки Google приходит как HTML с кодом 200 — это не таблица.
        if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('вместо CSV пришла HTML-страница');
        try { store.set(CACHE_KEY, text); } catch (e) { /* без кэша */ }
        return text;
    } catch (e) {
        console.warn('Замены недоступны, показываю обычное расписание:', e);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Разбирает CSV в замены. Плохие строки пропускаются поодиночке
 * (с предупреждением в консоли), остальные продолжают работать.
 * Нужен уже загруженный state.defaultSchedule — по нему проверяются звонки.
 */
const WEEKDAY_WORDS = {
    'понедельник': 1, 'пн': 1, 'вторник': 2, 'вт': 2, 'среда': 3, 'ср': 3, 'четверг': 4, 'чт': 4, 'пятница': 5, 'пт': 5,
    monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5
};
const CANCEL_MARKS = ['-', '—', '–', 'нет'];
const isWeekdayWord = c => Object.hasOwn(WEEKDAY_WORDS, String(c).trim().toLowerCase());

/** Звонки из ячейки-списка: пусто и «обычные» = как в основном расписании, «30/35» и «40» = типы звонков. */
function bellFromCell(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s || s === 'обычные' || s === 'обычный' || s === 'как обычно') return { name: null };
    if (s === 'выходной' || s === 'нет уроков') return { off: true };
    const byKey = findBellName(s);
    if (byKey) return { name: byKey };
    const guess = s.includes('30') ? findBellName('long') : s.includes('40') ? findBellName('short') : null;
    return guess ? { name: guess } : { bad: true };
}

/**
 * Табличный формат (неделя): сверху названия дней, ниже даты, ниже тип звонков, ниже уроки по слотам.
 * Пустая ячейка урока = как в основном расписании, «-» = урока нет, любой текст = замена.
 * День без единой правки (и со звонками «обычные») замены не создаёт.
 */
function parseMatrix(rows, todayIso) {
    const hr = rows.findIndex(r => r.filter(isWeekdayWord).length >= 2);
    if (hr < 0) return null;
    const out = {};
    rows[hr].forEach((cell, col) => {
        if (!isWeekdayWord(cell)) return;
        const rawDate = (rows[hr + 1] || [])[col] || '';
        const date = parseDate(rawDate);
        if (!date) {
            if (String(rawDate).trim()) console.warn(`Замены: непонятная дата «${String(rawDate).trim()}» в столбце «${String(cell).trim()}» — день пропущен`);
            return;
        }
        if (WEEKDAY_WORDS[String(cell).trim().toLowerCase()] !== ((date.getDay() + 6) % 7) + 1) {
            console.warn(`Замены: «${String(cell).trim()}» и дата ${rawDate} — разные дни недели, берётся день недели по дате`);
        }
        const iso = toIso(date);
        const dayName = DEFAULT_DAYS[(date.getDay() + 6) % 7];
        if (iso < todayIso || !dayName) return;
        const bell = bellFromCell((rows[hr + 2] || [])[col]);
        if (bell.bad) { console.warn(`Замены, ${iso}: непонятные звонки «${(rows[hr + 2] || [])[col]}» — день пропущен`); return; }
        if (bell.off) { out[iso] = { bellSchedule: null, lessons: [] }; return; }
        const baseBell = state.defaultSchedule.days?.[dayName]?.bellSchedule;
        const slots = (state.defaultSchedule.bellSchedules?.[bell.name || baseBell] || []).length;
        const base = state.defaultSchedule.days?.[dayName]?.lessons || [];
        let touched = !!bell.name;
        const lessons = [];
        for (let i = 0; i < slots; i++) {
            const raw = String(((rows[hr + 3 + i] || [])[col]) || '').trim();
            if (!raw) { lessons.push(base[i] || ''); continue; }
            touched = true;
            lessons.push(CANCEL_MARKS.includes(raw.toLowerCase()) ? '' : raw);
        }
        if (touched) out[iso] = { bellSchedule: bell.name, lessons };
    });
    return Object.keys(out).length ? out : {};
}

export function parseOverrides(csvText) {
    if (!csvText || !state.defaultSchedule) return null;

    const todayIso = toIso(schoolNow());
    const out = {};
    const allRows = parseCsv(csvText.replace(/^\uFEFF/, ''));
    const matrix = parseMatrix(allRows, todayIso);
    if (matrix) return Object.keys(matrix).length ? matrix : null;

    allRows.forEach((cells, i) => {
        if (!cells.some(c => c.trim())) return;
        const [dateRaw = '', bellRaw = '', ...rest] = cells;
        const where = `Замены, строка ${i + 1}`;

        const date = parseDate(dateRaw);
        if (!date) {
            if (i > 0) console.warn(`${where}: непонятная дата «${dateRaw.trim()}» — строка пропущена`);
            return;
        }
        const iso = toIso(date);
        if (iso < todayIso) return;

        const dayName = DEFAULT_DAYS[(date.getDay() + 6) % 7];
        if (!dayName) {
            console.warn(`${where}: ${iso} — выходной по календарю, строка пропущена`);
            return;
        }

        const bell = bellRaw.trim().toLowerCase();
        if (DAY_OFF_WORDS.includes(bell)) {
            out[iso] = { bellSchedule: null, lessons: [] };
            return;
        }

        let bellName = null;
        if (bell) {
            bellName = findBellName(bell);
            if (!bellName) {
                console.warn(`${where}: нет звонков «${bell}» — строка пропущена`);
                return;
            }
        }

        const lessons = rest.map(l => l.trim());
        while (lessons.length && !lessons[lessons.length - 1]) lessons.pop();
        if (!lessons.length) {
            console.warn(`${where}: нет уроков — строка пропущена (для выходного напишите «выходной»)`);
            return;
        }

        const baseBell = state.defaultSchedule.days?.[dayName]?.bellSchedule;
        const slots = (state.defaultSchedule.bellSchedules?.[bellName || baseBell] || []).length;
        if (lessons.length > slots) {
            console.warn(`${where}: уроков ${lessons.length}, а звонков только ${slots} — строка пропущена`);
            return;
        }
        while (lessons.length < slots) lessons.push('');

        out[iso] = { bellSchedule: bellName, lessons };
    });

    return Object.keys(out).length ? out : null;
}
