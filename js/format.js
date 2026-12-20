import { clamp, pad2 } from './utils.js';

export function formatTime(seconds) {
    if (seconds < 0) seconds = 0;
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (d > 0) return `${d}д ${h}ч`;
    if (h > 0) return `${h}ч ${pad2(m)}м`;
    if (m > 0) return `${m}м ${pad2(s)}с`;
    return `${s}с`;
}

function formatMinutesPretty(totalMin) {
    totalMin = Math.max(0, Math.round(totalMin));
    if (totalMin < 60) return `${totalMin} мин`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m === 0 ? `${h} ч` : `${h} ч ${m} мин`;
}

export function formatProgressDetail(event) {
    if (!event || !event.total || event.total < 60) return '';
    const totalMin = Math.max(1, Math.round(event.total / 60));
    const elapsedMin = clamp(Math.floor(event.elapsed / 60), 0, totalMin);
    return `${formatMinutesPretty(elapsedMin)} из ${formatMinutesPretty(totalMin)}`;
}
