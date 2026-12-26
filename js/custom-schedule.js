import { state } from './state.js';
import { DAYS_ORDER, DAYS_RU, DAYS_SHORT, DEFAULT_DAYS, STORAGE_KEYS, SUBJECT_ICON_MAP } from './constants.js';
import { $, escapeHtml, pad2, plural } from './utils.js';
import { store } from './storage.js';
import { refreshScheduleSource } from './navigation.js';

/**
 * «Своё» расписание: пользователь сам выбирает дни недели (любые из семи)
 * и для каждого дня составляет список уроков со временем начала и конца.
 *
 * Хранится в localStorage как { v: 1, days: { monday: { on, lessons: [{ s, a, b }] } } },
 * где s — предмет, a и b — «ЧЧ:ММ». Для остального кода собирается в тот же вид,
 * что и schedule.json (bellSchedules + days), поэтому таймер и список ничего не знают о пресетах.
 */
const MAX_LESSONS = 12;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

const toMin = t => {
    const m = TIME_RE.exec(String(t || '').trim());
    return m ? +m[1] * 60 + +m[2] : null;
};
const fmt = min => `${pad2(Math.floor(min / 60))}:${pad2(min % 60)}`;

function emptyData() {
    const days = {};
    DAYS_ORDER.forEach(d => { days[d] = { on: DEFAULT_DAYS.includes(d), fold: false, lessons: [] }; });
    return { v: 1, days };
}

export function loadCustomData() {
    const data = emptyData();
    let raw = null;
    try { raw = JSON.parse(store.get(STORAGE_KEYS.CUSTOM_SCHEDULE)); } catch (e) { /* пусто — берём заготовку */ }
    if (raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object') {
        DAYS_ORDER.forEach(d => {
            const r = raw.days[d];
            if (!r || typeof r !== 'object') return;
            data.days[d].on = r.on === true;
            data.days[d].fold = r.fold === true;
            if (Array.isArray(r.lessons)) {
                data.days[d].lessons = r.lessons.slice(0, MAX_LESSONS).map(l => ({
                    s: String(l?.s ?? '').slice(0, 60),
                    a: String(l?.a ?? ''),
                    b: String(l?.b ?? '')
                }));
            }
        });
        if (!DAYS_ORDER.some(d => data.days[d].on)) data.days.monday.on = true;
    }
    state.customData = data;
    return data;
}

function saveCustomData() {
    try { store.set(STORAGE_KEYS.CUSTOM_SCHEDULE, JSON.stringify(state.customData)); } catch (e) { /* хранилище недоступно */ }
}

/**
 * Разбор уроков одного дня. Строка без предмета игнорируется; строка с предметом
 * нужна с корректным временем (конец позже начала) и не должна пересекаться с другими.
 */
export function analyzeDay(rows) {
    const info = rows.map(r => ({ r, a: toMin(r.a), b: toMin(r.b), error: '', skip: !String(r.s).trim() }));
    info.forEach(x => {
        if (x.skip) return;
        if (x.a === null || x.b === null) x.error = 'Укажите начало и конец';
        else if (x.b <= x.a) x.error = 'Конец должен быть позже начала';
    });
    const ok = info.filter(x => !x.skip && !x.error).sort((p, q) => p.a - q.a);
    let prevEnd = -1;
    ok.forEach(x => {
        if (x.a < prevEnd) x.error = 'Пересекается с другим уроком';
        else prevEnd = x.b;
    });
    return { info, valid: ok.filter(x => !x.error) };
}

/** Собирает расписание в формате schedule.json из «Своего». */
export function buildCustomSchedule() {
    const bellSchedules = {};
    const days = {};
    let errors = 0;
    DAYS_ORDER.forEach(day => {
        const d = state.customData?.days?.[day];
        if (!d?.on) return;
        const { valid, info } = analyzeDay(d.lessons);
        errors += info.filter(x => x.error).length;
        const name = `custom-${day}`;
        bellSchedules[name] = valid.map(x => ({ start: fmt(x.a), end: fmt(x.b) }));
        days[day] = { bellSchedule: name, lessons: valid.map(x => x.r.s.trim()) };
    });
    return { version: 2, bellSchedules, days, custom: true, errors };
}

/** Переносит уроки с ошибкой времени после последнего правильного (длительность сохраняется, иначе 40 минут). */
function fixTimes(lessons) {
    const { info, valid } = analyzeDay(lessons);
    let end = valid.length ? Math.max(...valid.map(x => x.b)) : 8 * 60 - 10;
    info.filter(x => x.error).forEach(x => {
        const dur = x.a !== null && x.b !== null && x.b > x.a ? x.b - x.a : 40;
        const start = end + 10;
        if (start + dur > 23 * 60 + 59) return;
        x.r.a = fmt(start);
        x.r.b = fmt(start + dur);
        end = start + dur;
    });
}

/** Выбирает, по какому расписанию работает сайт. */
export function useScheduleSource() {
    state.schedule = state.settings.schedulePreset === 'custom' ? buildCustomSchedule() : state.defaultSchedule;
}

/** Пресет или данные «Своего» поменялись — пересобрать расписание и обновить страницу. */
export function applyScheduleSourceChange() {
    useScheduleSource();
    refreshScheduleSource();
}

/* ───────────── редактор в настройках ───────────── */

let built = false;
let refreshTimer = 0;
let focusAfterRender = null;
let enterSel = null;     // что только что появилось — анимируем только это, а не весь список
const LEAVE_MS = 180;

function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(applyScheduleSourceChange, 250);
}

function commit(rerender) {
    saveCustomData();
    if (rerender) renderDays();
    scheduleRefresh();
}

function subjectOptions() {
    const set = new Set();
    Object.keys(SUBJECT_ICON_MAP).forEach(k => set.add(k.charAt(0).toUpperCase() + k.slice(1)));
    Object.values(state.defaultSchedule?.days || {}).forEach(d => (d.lessons || []).forEach(l => { if (l) set.add(l); }));
    return [...set].sort((a, b) => a.localeCompare(b, 'ru')).map(v => `<option value="${escapeHtml(v)}"></option>`).join('');
}

function rowHtml(day, info, i) {
    const { r, error } = info[i];
    const n = i + 1;
    return `<li class="cs-row${error ? ' is-bad' : ''}" data-i="${i}">
        <span class="cs-num">${n}</span>
        <input class="cs-subj" type="text" maxlength="60" list="cs-subjects" autocomplete="off" enterkeyhint="done"
               placeholder="Предмет" value="${escapeHtml(r.s)}" aria-label="Предмет, урок ${n}">
        <button type="button" class="cs-del" data-act="del" aria-label="Удалить урок ${n}">убрать</button>
        <span class="cs-times">
            <input class="cs-time" type="time" data-f="a" value="${escapeHtml(r.a)}" aria-label="Начало урока ${n}">
            <span class="cs-dash" aria-hidden="true">–</span>
            <input class="cs-time" type="time" data-f="b" value="${escapeHtml(r.b)}" aria-label="Конец урока ${n}">
            <span class="cs-err" role="status">${error}</span>
        </span>
    </li>`;
}

function dayHtml(day) {
    const d = state.customData.days[day];
    const { info } = analyzeDay(d.lessons);
    const canImport = !!state.defaultSchedule?.days?.[day];
    const rows = d.lessons.map((_, i) => rowHtml(day, info, i)).join('');
    const others = DAYS_ORDER.filter(x => x !== day && state.customData.days[x].on);
    const copy = d.lessons.length && others.length
        ? `<div class="cs-copy"><span>Скопировать в</span>${others.map(x => `<button type="button" class="cs-copy-to" data-act="copy" data-to="${x}" aria-label="Скопировать в ${DAYS_RU[x]}">${DAYS_SHORT[x]}</button>`).join('')}</div>`
        : '';
    const tools = [
        canImport ? '<button type="button" class="cs-link" data-act="import">из основного</button>' : '',
        d.lessons.length ? '<button type="button" class="cs-link" data-act="clear">очистить</button>' : ''
    ].join('');
    const n = d.lessons.length;
    const bad = info.filter(x => x.error).length;
    return `<section class="cs-day" data-day="${day}" data-open="${!d.fold}">
        <button type="button" class="cs-day-toggle" data-act="fold" aria-expanded="${!d.fold}">
            <span class="cs-title">${DAYS_RU[day]}</span>
            <span class="cs-count">${n ? `${n} ${plural(n, ['урок', 'урока', 'уроков'])}` : 'пусто'}</span>
            <span class="cs-bad-count"${bad ? '' : ' hidden'}>${bad ? `ошибок: ${bad}` : ''}</span>
            <span class="cs-chev" aria-hidden="true">›</span>
        </button>
        <div class="cs-day-body"><div class="cs-day-inner">
            ${tools ? `<div class="cs-tools">${tools}</div>` : ''}
            <button type="button" class="mini-btn cs-fix" data-act="fix"${bad ? '' : ' hidden'}>Исправить время</button>
            ${rows ? `<ol class="cs-rows">${rows}</ol>` : '<p class="cs-empty">Уроков нет</p>'}
            <button type="button" class="mini-btn cs-add" data-act="add"${n >= MAX_LESSONS ? ' disabled' : ''}>+ Урок</button>
            ${copy}
        </div></div>
    </section>`;
}

function renderChips() {
    const box = $('cs-days');
    if (!box) return;
    box.innerHTML = DAYS_ORDER.map(day => {
        const on = state.customData.days[day].on;
        return `<button type="button" class="cs-chip${on ? ' on' : ''}" data-day="${day}" aria-pressed="${on}" aria-label="${DAYS_RU[day]}">${DAYS_SHORT[day]}</button>`;
    }).join('');
}

function renderDays() {
    const box = $('cs-list');
    if (!box) return;
    box.innerHTML = DAYS_ORDER.filter(d => state.customData.days[d].on).map(dayHtml).join('');
    if (enterSel) {
        const fresh = box.querySelector(enterSel);
        enterSel = null;
        if (fresh) {
            fresh.classList.add('is-new');
            fresh.addEventListener('animationend', () => fresh.classList.remove('is-new'), { once: true });
        }
    }
    if (focusAfterRender) {
        const el = box.querySelector(focusAfterRender);
        focusAfterRender = null;
        if (el) el.focus();
    }
}

/** Подсветка ошибок без перерисовки (чтобы поле не теряло фокус). */
function paintDay(card) {
    const day = card.dataset.day;
    const { info } = analyzeDay(state.customData.days[day].lessons);
    card.querySelectorAll('.cs-row').forEach(li => {
        const x = info[+li.dataset.i];
        if (!x) return;
        li.classList.toggle('is-bad', !!x.error);
        li.querySelector('.cs-err').textContent = x.error;
    });
    const bad = info.filter(x => x.error).length;
    const count = card.querySelector('.cs-bad-count');
    count.hidden = !bad;
    count.textContent = bad ? `ошибок: ${bad}` : '';
    card.querySelector('.cs-fix').hidden = !bad;
}

function importDefault(day) {
    const def = state.defaultSchedule?.days?.[day];
    if (!def) return;
    const bells = state.defaultSchedule.bellSchedules?.[def.bellSchedule] || [];
    const rows = [];
    bells.forEach((b, i) => {
        const s = (def.lessons[i] || '').trim();
        if (s) rows.push({ s, a: b.start, b: b.end });
    });
    state.customData.days[day].lessons = rows.slice(0, MAX_LESSONS);
}

function newRow(lessons) {
    const last = lessons[lessons.length - 1];
    const end = last ? toMin(last.b) : null;
    const start = end !== null ? Math.min(end + 10, 23 * 60) : 8 * 60;
    return { s: '', a: fmt(start), b: fmt(Math.min(start + 40, 23 * 60 + 59)) };
}

/** Показывает редактор (рисует при первом показе). */
export function ensureEditor() {
    if (built || !state.customData) return;
    built = true;
    const dl = document.createElement('datalist');
    dl.id = 'cs-subjects';
    dl.innerHTML = subjectOptions();
    $('custom-editor')?.appendChild(dl);
    renderChips();
    renderDays();
}

/** Основное расписание загрузилось позже редактора: обновляем подсказки предметов и кнопки «Из основного». */
export function refreshEditor() {
    if (!built) return;
    const dl = $('cs-subjects');
    if (dl) dl.innerHTML = subjectOptions();
    renderDays();
}

export function initCustomEditor() {
    const editor = $('custom-editor');
    if (!editor || editor.dataset.ready) return;
    editor.dataset.ready = '1';

    editor.addEventListener('click', e => {
        const data = state.customData;
        const chip = e.target.closest('.cs-chip');
        if (chip) {
            const day = chip.dataset.day;
            const d = data.days[day];
            const enabled = DAYS_ORDER.filter(x => data.days[x].on);
            if (d.on && enabled.length <= 1) {
                chip.classList.remove('shake'); void chip.offsetWidth; chip.classList.add('shake');
                return;
            }
            d.on = !d.on;
            chip.classList.toggle('on', d.on);
            chip.setAttribute('aria-pressed', String(d.on));
            if (d.on) enterSel = `.cs-day[data-day="${day}"]`;
            commit(true);
            return;
        }
        const btn = e.target.closest('[data-act]');
        const card = e.target.closest('.cs-day');
        if (!btn || !card) return;
        const day = card.dataset.day;
        const d = data.days[day];
        const act = btn.dataset.act;
        if (act === 'fold') {
            d.fold = !d.fold;
            card.dataset.open = String(!d.fold);
            btn.setAttribute('aria-expanded', String(!d.fold));
            saveCustomData();
            return;
        }
        if (act === 'fix') {
            fixTimes(d.lessons);
            commit(true);
        } else if (act === 'add') {
            if (d.lessons.length >= MAX_LESSONS) return;
            d.lessons.push(newRow(d.lessons));
            enterSel = `.cs-day[data-day="${day}"] .cs-row:last-child`;
            focusAfterRender = `${enterSel} .cs-subj`;
            commit(true);
        } else if (act === 'del') {
            const row = btn.closest('.cs-row');
            if (card.querySelector('.is-leaving')) return;
            row.classList.add('is-leaving');
            setTimeout(() => {
                d.lessons.splice(+row.dataset.i, 1);
                commit(true);
            }, LEAVE_MS);
        } else if (act === 'copy') {
            const to = btn.dataset.to;
            data.days[to].lessons = d.lessons.map(l => ({ ...l }));
            commit(true);
            const again = $('cs-list').querySelector(`.cs-day[data-day="${day}"] .cs-copy-to[data-to="${to}"]`);
            if (again) { again.classList.add('done'); again.textContent = '✓'; }
        } else if (act === 'import' || act === 'clear') {
            // Если уроки уже есть, просим нажать ещё раз — чтобы не стереть случайно.
            if (d.lessons.length && btn.dataset.armed !== '1') {
                const label = btn.textContent;
                btn.dataset.armed = '1';
                btn.textContent = 'точно?';
                setTimeout(() => { btn.dataset.armed = ''; btn.textContent = label; }, 3000);
                return;
            }
            if (act === 'clear') d.lessons = []; else importDefault(day);
            commit(true);
        }
    });

    editor.addEventListener('input', e => {
        const input = e.target.closest('.cs-subj');
        if (!input) return;
        const card = input.closest('.cs-day');
        const row = input.closest('.cs-row');
        state.customData.days[card.dataset.day].lessons[+row.dataset.i].s = input.value;
        paintDay(card);
        commit(false);
    });

    editor.addEventListener('change', e => {
        const input = e.target.closest('.cs-time');
        if (!input) return;
        const card = input.closest('.cs-day');
        const row = input.closest('.cs-row');
        state.customData.days[card.dataset.day].lessons[+row.dataset.i][input.dataset.f] = input.value;
        paintDay(card);
        commit(false);
    });
}
