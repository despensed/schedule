import { state } from './state.js';
import { DAYS_SHORT, DAYS_ORDER, DEFAULT_DAYS } from './constants.js';
import { $, hasSubject, plural } from './utils.js';
import { getOverrideForDay, listUpcomingOverrides } from './overrides.js';

const SCHEDULE_VERSION = 2;

/** Включено ли «Своё» расписание. */
export function isCustomSchedule() {
    return state.settings.schedulePreset === 'custom';
}

/** Дни, которые показываются в навигации: у основного расписания — пн–пт, у своего — отмеченные. */
export function activeDays() {
    if (!isCustomSchedule()) return DEFAULT_DAYS;
    const days = state.customData?.days || {};
    const on = DAYS_ORDER.filter(d => days[d]?.on);
    // Дни без единого урока в панели не показываем (кроме случая, когда пусто вообще всё).
    const filled = on.filter(d => state.schedule?.custom && state.schedule.days[d]?.lessons.length);
    if (filled.length) return filled;
    return on.length ? on : DEFAULT_DAYS;
}

export function getLessonsForDay(day) {
    const override = getOverrideForDay(day);
    if (override) return override.lessons;
    return state.schedule?.days?.[day]?.lessons || [];
}

export function getBellsForDay(day) {
    const override = getOverrideForDay(day);
    const name = override?.bellSchedule || state.schedule?.days?.[day]?.bellSchedule;
    const bells = name ? state.schedule?.bellSchedules?.[name] : null;
    return Array.isArray(bells) ? bells : [];
}

export function dayHasLessons(day) {
    return getLessonsForDay(day).some(hasSubject);
}

export function getBellLabel(index, genitive) {
    const n = index + 1;
    const forms = genitive ? ['урока', 'урока', 'уроков'] : ['урок', 'урока', 'уроков'];
    return `${n} ${plural(n, forms)}`;
}

export function updateTempBadge() {
    const badge = $('temp-badge');
    if (!badge) return;
    // Замены из таблицы относятся только к основному расписанию.
    if (isCustomSchedule()) {
        const n = state.schedule?.errors || 0;
        badge.classList.add('is-warn');
        badge.textContent = n ? `В своём расписании уроков с ошибкой времени: ${n}. Они не показаны — исправьте в настройках.` : '';
        badge.hidden = !n;
        return;
    }
    const list = listUpcomingOverrides();
    const status = state.overridesStatus;
    const parts = list.map(({ day, date }) => {
        const [, m, d] = date.split('-');
        return `${DAYS_SHORT[day]} ${d}.${m}`;
    });
    let text = '';
    if (status === 'failed') {
        text = 'Не удалось загрузить замены — показано обычное расписание';
    } else if (status === 'cached') {
        text = list.length
            ? `Замены · ${parts.join(', ')} · из кэша, могут быть устаревшими`
            : 'Не удалось обновить замены — данные могут быть устаревшими';
    } else if (list.length) {
        text = `Замены · ${parts.join(', ')}`;
    }
    badge.classList.toggle('is-warn', status === 'failed' || status === 'cached');
    badge.textContent = text;
    badge.hidden = !text;
}

function normalizeTime(value) {
    const m = /^(\d{1,2}):(\d{1,2})$/.exec(String(value ?? '').trim());
    if (!m) return null;
    const h = +m[1];
    const min = +m[2];
    if (h > 23 || min > 59) return null;
    return {
        seconds: h * 3600 + min * 60,
        text: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
    };
}

function validateSchedule(raw, source) {
    if (!raw || typeof raw !== 'object') throw new Error('ожидался объект');
    if (raw.version !== SCHEDULE_VERSION) {
        throw new Error(`версия ${JSON.stringify(raw.version)}, ожидается ${SCHEDULE_VERSION}`);
    }
    if (!raw.bellSchedules || typeof raw.bellSchedules !== 'object') {
        throw new Error('нет bellSchedules');
    }
    if (!raw.days || typeof raw.days !== 'object') throw new Error('нет days');

    for (const [name, bells] of Object.entries(raw.bellSchedules)) {
        try {
            if (!Array.isArray(bells) || !bells.length) throw new Error('пустой или не список');
            let prevEnd = -1;
            const fixed = [];
            for (const [i, bell] of bells.entries()) {
                const start = normalizeTime(bell?.start);
                const end = normalizeTime(bell?.end);
                if (!start || !end) throw new Error(`[${i}]: неверное время`);
                if (end.seconds <= start.seconds) throw new Error(`[${i}]: конец раньше начала`);
                if (start.seconds < prevEnd) throw new Error(`[${i}]: урок начинается до конца предыдущего`);
                prevEnd = end.seconds;
                fixed.push({ start: start.text, end: end.text });
            }
            raw.bellSchedules[name] = fixed;
        } catch (e) {
            console.error(`${source}: bellSchedules.${name}: ${e.message} — набор звонков отключён`);
            delete raw.bellSchedules[name];
        }
    }

    for (const day of DEFAULT_DAYS) {
        const entry = raw.days[day];
        if (!entry) {
            console.warn(`${source}: нет дня «${day}» — будет пустым`);
            continue;
        }
        try {
            if (typeof entry !== 'object' || Array.isArray(entry)) throw new Error('ожидался объект');
            if (typeof entry.bellSchedule !== 'string' || !Array.isArray(raw.bellSchedules[entry.bellSchedule])) {
                throw new Error(`неизвестный или неисправный bellSchedule «${entry.bellSchedule}»`);
            }
            if (!Array.isArray(entry.lessons)) throw new Error('поле lessons должно быть списком');
            const slots = raw.bellSchedules[entry.bellSchedule].length;
            const lessons = entry.lessons.map(l => (typeof l === 'string' ? l.trim() : ''));
            while (lessons.length > slots && !lessons[lessons.length - 1]) lessons.pop();
            if (lessons.length > slots) throw new Error(`уроков ${lessons.length}, а звонков только ${slots}`);
            while (lessons.length < slots) lessons.push('');
            entry.lessons = lessons;
        } catch (e) {
            console.error(`${source}: days.${day}: ${e.message} — день будет пустым`);
            delete raw.days[day];
        }
    }

    const extra = Object.keys(raw.days).filter(d => !DEFAULT_DAYS.includes(d));
    if (extra.length) console.warn(`${source}: игнорируются неизвестные дни ${extra.join(', ')}`);
    return raw;
}

export async function loadSchedule() {
    const r = await fetch('schedule.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return validateSchedule(await r.json(), 'schedule.json');
}
