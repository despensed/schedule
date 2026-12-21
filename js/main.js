import { state } from './state.js';
import { DAYS_EN, STORAGE_KEYS } from './constants.js';
import { markEntrance, schoolNow } from './utils.js';
import { initSliders } from './slider.js';
import { initNotes } from './notes.js';
import { initDayStrip } from './strip.js';
import { useScheduleSource, refreshEditor } from './custom-schedule.js';
import { loadSettings, applySettings, initSettingsUI, saveSettings } from './settings.js';
import { loadSchedule, updateTempBadge, isCustomSchedule } from './schedule.js';
import { fetchOverridesCsv, applyOverrides, applyCachedWhileLoading, hasCachedOverrides, overridesEnabled } from './overrides.js';
import { renderStatus } from './status.js';
import { renderDayStrip } from './strip.js';
import { renderSchedule } from './schedule-view.js';
import { initNavigation, pickInitialDay, followAutoDay, startStatusInterval, renderNav } from './navigation.js';
import { store } from './storage.js';

/**
 * Рандомизирует сторону въезда для карточки дня.
 * Значения задаются один раз и переживают последующие перерисовки,
 * потому что лежат на самом элементе, а не в его содержимом.
 */
function prepareCardEntrance(el) {
    if (!el) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    el.style.setProperty('--card-from-x', side * (48 + Math.random() * 56) + 'px');
}

/** Сколько ждать таблицу при первом показе, если кэша ещё нет. */
const FIRST_PAINT_WAIT_MS = 1500;
/** Как часто перечитывать замены, пока вкладка открыта. */
const OVERRIDES_REFRESH_MS = 5 * 60 * 1000;

let uiReady = false;
let lastOverridesFetch = 0;

/** Перерисовывает всё, что зависит от замен. */
function refreshView() {
    if (!uiReady) return;
    followAutoDay();
    updateTempBadge();
    if (document.querySelector('.note-input')) state.lastListSig = '';   // перерисует tick, когда поле закроется
    else renderSchedule(state.selectedDay);
    renderStatus();
    renderDayStrip();
}

async function refreshOverrides() {
    if (!overridesEnabled() || document.hidden) return;
    lastOverridesFetch = Date.now();
    applyOverrides(await fetchOverridesCsv());
    refreshView();
}

function registerServiceWorker() {
    if (window.__preview || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('Офлайн-режим недоступен:', e));
}

async function init() {
    loadSettings();
    applySettings();
    initSettingsUI();

    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    if (mql.addEventListener) {
        mql.addEventListener('change', e => {
            if (store.get(STORAGE_KEYS.THEME_EXPLICIT) === '1') return;
            if (state.settings.theme === 'custom') return;
            state.settings.theme = e.matches ? 'dark' : 'light';
            applySettings();
            saveSettings();
        });
    }

    state.currentActualDay = DAYS_EN[schoolNow().getDay()];

    // «Своё» расписание лежит в браузере и доступно сразу, не дожидаясь schedule.json.
    useScheduleSource();
    pickInitialDay();
    initNavigation();

    try {
        // Таблица с заменами грузится параллельно с основным расписанием.
        const csvPromise = fetchOverridesCsv();
        lastOverridesFetch = Date.now();
        try {
            state.defaultSchedule = await loadSchedule();
        } catch (e) {
            // Своё расписание работает и без schedule.json (например, офлайн).
            if (!isCustomSchedule()) throw e;
            console.warn('schedule.json недоступен:', e);
        }
        useScheduleSource();
        refreshEditor();

        const settle = csvPromise.then(text => {
            applyOverrides(text);
            refreshView();
        });
        if (!overridesEnabled()) {
            applyOverrides(null);
        } else if (hasCachedOverrides()) {
            // Есть кэш прошлого раза: показываем сразу, свежие замены подтянутся следом.
            applyCachedWhileLoading();
        } else {
            // Кэша нет: ждём таблицу недолго, дальше показываем обычное расписание.
            applyCachedWhileLoading();
            await Promise.race([settle, new Promise(r => setTimeout(r, FIRST_PAINT_WAIT_MS))]);
        }

        // Расписание загружено, замены учтены — теперь можно выбрать день (после уроков это уже завтра).
        renderNav();
        pickInitialDay();
        updateTempBadge();

        renderSchedule(state.selectedDay);
        prepareCardEntrance(document.getElementById('schedule-view'));
        markEntrance();
        initSliders();
        initNotes(() => renderSchedule(state.selectedDay));
        initDayStrip();

        startStatusInterval();

        uiReady = true;
        refreshView();   // если таблица ответила, пока строился интерфейс
        if (!window.__preview) {
            setInterval(refreshOverrides, OVERRIDES_REFRESH_MS);
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden && Date.now() - lastOverridesFetch > 60 * 1000) refreshOverrides();
            });
            registerServiceWorker();
        }
    } catch (error) {
        console.error('Ошибка загрузки:', error);
        const home = document.querySelector('#home');
        if (home) {
            home.innerHTML = '<h2 class="section-title">Сейчас</h2><p class="status-text-only">Ошибка загрузки данных.</p>';
        }
    }
}

init();
