import { createDefaultSettings } from './constants.js';

export const state = {
    /** Расписание, по которому сейчас работает сайт: основное или собранное из «Своего». */
    schedule: null,
    /** Основное расписание из schedule.json (на него опираются замены из таблицы). */
    defaultSchedule: null,
    /** Данные «Своего» расписания: { days: { monday: { on, lessons: [{ s, a, b }] }, … } }. */
    customData: null,
    tempSchedule: null,
    /** 'off' | 'loading' | 'ok' | 'cached' | 'failed' — как дела у таблицы с заменами. */
    overridesStatus: 'off',
    selectedDay: 'monday',
    currentActualDay: null,
    manualDaySelection: false,
    lastTitleStr: '',
    lastListSig: '',
    statusInterval: null,
    settings: createDefaultSettings()
};
