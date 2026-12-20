import { DAYS_EN } from './constants.js';
import { hasSubject, schoolNow } from './utils.js';
import { getBellsForDay, getLessonsForDay } from './schedule.js';

/**
 * Единая модель дня: звонки + предметы (с учётом замен) превращаются один раз
 * в список настоящих уроков со временем в секундах. Таймер, список и статус
 * читают только её и нигде больше не разбирают строки «08:00».
 */
export function toSec(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 3600 + m * 60;
}

export function dayModel(day) {
    const bells = getBellsForDay(day);
    const lessons = getLessonsForDay(day);
    const real = [];
    bells.forEach((b, i) => {
        if (hasSubject(lessons[i])) real.push({ i, subject: lessons[i], start: toSec(b.start), end: toSec(b.end) });
    });
    return { day, real, count: real.length };
}

/**
 * Что происходит в секунду `sec` этого дня. Между двумя уроками это перемена,
 * а если между ними пустые слоты — «окно». После последнего урока — null.
 */
export function phaseAt(model, sec) {
    const r = model.real;
    for (let k = 0; k < r.length; k++) {
        const cur = r[k];
        const next = r[k + 1];
        if (sec < cur.start) return { kind: 'before', cur, k, rest: r.length - k };
        if (sec < cur.end) return { kind: 'lesson', cur, k, rest: r.length - k - 1 };
        if (next && sec < next.start) {
            return { kind: next.i === cur.i + 1 ? 'break' : 'window', cur, next, k, rest: r.length - k - 1 };
        }
    }
    return null;
}

/** Подсветка урока в списке: прошёл / идёт / ещё впереди. */
export function slotStatus(day, slot) {
    const now = schoolNow();
    if (day !== DAYS_EN[now.getDay()]) return 'normal';
    const sec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    if (sec >= slot.end) return 'past';
    if (sec >= slot.start) return 'current';
    return 'normal';
}

/** Все уроки сегодняшнего дня уже прошли (и они были). */
export function afterLastLesson(now) {
    const m = dayModel(DAYS_EN[now.getDay()]);
    if (!m.count) return false;
    return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() >= m.real[m.count - 1].end;
}
