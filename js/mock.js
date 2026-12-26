/**
 * Лёгкие макеты тем для карточек в настройках: обычная разметка вместо копий сайта в iframe.
 * Чёткие на любом экране, берут ваши цвета и фон. При смене дизайна темы обновляйте и макет.
 */
export const MOCK_COLORS = {
    blank: { light: ['#16140f', '#fffdf5', '#16140f'], dark: ['#f1ecdc', '#242119', '#f1ecdc'] },
    graphite: { light: ['#24231f', '#cfcbc1', '#ebe8e1'], dark: ['#e8e6e1', '#2a2b2e', '#45464a'] },
    glass: { light: ['#10203a', 'rgba(255,255,255,.45)', 'rgba(255,255,255,.85)'], dark: ['#eef3ff', 'rgba(255,255,255,.1)', 'rgba(255,255,255,.25)'] }
};

const row = (n, name, on) => `<span class="m-row${on ? ' on' : ''}"><b>${n}</b>${name}</span>`;

export const mockHtml = (preset, variant) => `<div class="mock mock-${preset}" data-variant="${variant}" aria-hidden="true">
    <div class="m-title">Расписание</div>
    <div class="m-date">Среда, 21 октября</div>
    <div class="m-card"><span class="m-chip">Сейчас</span><span class="m-time">27м 00с</span><span class="m-bar"><i></i></span><span class="m-sub">Алгебра</span></div>
    <div class="m-card"><span class="m-h">Среда</span>${row(1, 'Русский язык')}${row(2, 'Алгебра', true)}${row(3, 'Геометрия')}</div>
    <div class="m-nav"><span>Пн</span><span>Вт</span><span class="on">Ср</span><span>Чт</span><span>Пт</span></div>
</div>`;
