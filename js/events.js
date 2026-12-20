import { state } from './state.js';
import { DAYS_ORDER, DAYS_SHORT } from './constants.js';
import { getBellLabel, activeDays } from './schedule.js';
import { dayModel, phaseAt } from './day.js';
import { plural } from './utils.js';

const restText = rest => (rest > 0 ? `ещё ${rest} ${plural(rest, ['урок', 'урока', 'уроков'])}` : 'последний урок');

/** Ближайший урок другого дня: сколько секунд до его начала. */
function upcomingOn(day, secNow, dayOffset) {
    const model = dayModel(day);
    if (!model.count) return null;
    const first = model.real[0];
    const until = (24 * 3600 - secNow) + (dayOffset - 1) * 24 * 3600 + first.start;
    return {
        mode: 'upcoming', type: 'lesson', remaining: until, total: until, elapsed: 0,
        subject: first.subject, label: `${DAYS_SHORT[day]} · до начала ${getBellLabel(first.i, true)}`,
        day, index: first.i, rest: model.count
    };
}

/** Событие сегодняшнего дня по единой модели. */
function todayEvent(model, sec) {
    const ph = phaseAt(model, sec);
    if (!ph) return null;
    const { cur, next } = ph;
    const lessonLabel = getBellLabel(cur.i, true);
    if (ph.kind === 'before') {
        const left = cur.start - sec;
        return {
            mode: 'upcoming', type: 'lesson', remaining: left, total: left, elapsed: 0,
            subject: cur.subject, label: `до начала ${lessonLabel}`, index: cur.i, rest: ph.rest
        };
    }
    if (ph.kind === 'lesson') {
        return {
            mode: 'active', type: 'lesson', remaining: cur.end - sec, total: cur.end - cur.start, elapsed: sec - cur.start,
            subject: cur.subject, label: `до конца ${lessonLabel}`, index: cur.i, rest: ph.rest, restText: restText(ph.rest)
        };
    }
    const isWindow = ph.kind === 'window';
    return {
        mode: 'active', type: 'break', remaining: next.start - sec, total: next.start - cur.end, elapsed: sec - cur.end,
        subject: `${isWindow ? 'Окно' : 'Перемена'} после ${lessonLabel}`, label: isWindow ? 'до конца окна' : 'до конца перемены',
        index: cur.i, rest: ph.rest, restText: restText(ph.rest).replace('последний урок', 'дальше последний урок')
    };
}

export function getNextEvent(now, selected) {
    if (!state.schedule) return null;
    const days = activeDays();
    const todayIdx = (now.getDay() + 6) % 7;
    const todayName = DAYS_ORDER[todayIdx];
    const sec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

    if (selected && days.includes(selected)) {
        // В выбранный день уроков нет (в том числе сегодня — например, «выходной» из таблицы).
        if (!dayModel(selected).count) return { mode: 'empty', day: selected };
        if (selected !== todayName) {
            let offset = DAYS_ORDER.indexOf(selected) - todayIdx;
            if (offset <= 0) offset += 7;
            const ev = upcomingOn(selected, sec, offset);
            if (ev) return ev;
        }
    }

    if (days.includes(todayName)) {
        const ev = todayEvent(dayModel(todayName), sec);
        if (ev) return { ...ev, day: todayName };
    }

    for (let offset = 1; offset <= 7; offset++) {
        const next = DAYS_ORDER[(todayIdx + offset) % 7];
        if (!days.includes(next)) continue;
        const ev = upcomingOn(next, sec, offset);
        if (ev) return ev;
    }
    return null;
}
