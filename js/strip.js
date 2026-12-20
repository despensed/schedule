import { state } from './state.js';
import { DAYS_EN } from './constants.js';
import { schoolNow } from './utils.js';
import { dayModel } from './day.js';

/** Полоса дня: весь учебный день одной линией (уроки и перемены), маркер «сейчас» едет по ней. */
let el = null;
let key = '';

export function initDayStrip() {
    const anchor = document.getElementById('today-date');
    if (!anchor || document.getElementById('day-strip')) return;
    el = document.createElement('div');
    el.id = 'day-strip';
    el.className = 'day-strip';
    el.setAttribute('aria-hidden', 'true');
    anchor.after(el);
    renderDayStrip();
}

export function renderDayStrip() {
    if (!el || !state.schedule) return;
    const day = state.selectedDay;
    const m = dayModel(day);
    el.hidden = !m.count;
    if (!m.count) return;
    const now = schoolNow();
    const sec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    const isToday = DAYS_EN[now.getDay()] === day;
    const first = m.real[0].start;
    const last = m.real[m.count - 1].end;
    const k = `${day}|${m.real.map(s => `${s.start}-${s.end}`).join(',')}`;
    if (k !== key) {
        key = k;
        let html = '';
        m.real.forEach((s, i) => {
            html += `<i class="ds-lesson" style="flex:${s.end - s.start}"></i>`;
            const nx = m.real[i + 1];
            if (nx) html += `<i class="ds-gap" style="flex:${nx.start - s.end}"></i>`;
        });
        el.innerHTML = html + '<b class="ds-now"></b>';
    }
    el.querySelectorAll('.ds-lesson').forEach((c, i) => {
        const s = m.real[i];
        const st = !isToday ? '' : sec >= s.end ? 'past' : sec >= s.start ? 'current' : '';
        if (c.dataset.st !== st) c.dataset.st = st;
    });
    el.querySelectorAll('.ds-gap').forEach((g, i) => {
        const a = m.real[i], b = m.real[i + 1];
        const st = !isToday ? '' : sec >= b.start ? 'past' : sec >= a.end ? 'current' : '';
        if (g.dataset.st !== st) g.dataset.st = st;
    });
    const mark = el.querySelector('.ds-now');
    const inside = isToday && sec >= first && sec < last;
    mark.hidden = !inside;
    if (inside) mark.style.left = `${((sec - first) / (last - first)) * 100}%`;
}
