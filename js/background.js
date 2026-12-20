import { STORAGE_KEYS } from './constants.js';
import { store } from './storage.js';
import { $, clamp } from './utils.js';

/**
 * Своё фоновое изображение. Картинка уменьшается (длинная сторона до 1600 px) и хранится
 * в localStorage как JPEG data-URL — никуда не загружается и работает офлайн.
 * Показывает её слой #bg-layer; затемнение и размытие — настройки bgDim и bgBlur.
 */
const KEY = STORAGE_KEYS.CUSTOM_BG;
const TRIES = [[1600, 0.82], [1200, 0.72], [800, 0.65]];   // если не влезло в хранилище — пробуем меньше
let image = null;

export function loadBackground() {
    try { image = store.get(KEY) || null; } catch (e) { image = null; }
}

export function hasBackground() { return !!image; }

/** Переносит данные в страницу: слой, миниатюру, ползунки. */
export function syncBackground(s) {
    const root = document.documentElement;
    if (image) {
        root.style.setProperty('--bg-image', `url("${image}")`);
        root.setAttribute('data-bg', 'on');
    } else {
        root.style.removeProperty('--bg-image');
        root.removeAttribute('data-bg');
    }
    root.style.setProperty('--bg-dim', String(s.bgDim / 100));
    root.style.setProperty('--bg-filter', s.bgBlur > 0 ? `blur(${s.bgBlur}px)` : 'none');

    const controls = $('bg-controls');
    if (controls) controls.hidden = !image;
    const rm = $('bg-remove');
    if (rm) rm.hidden = !image;
    const pick = $('bg-pick');
    if (pick) pick.textContent = image ? 'Заменить' : 'Выбрать изображение';
    const dim = $('bg-dim'), blur = $('bg-blur');
    if (dim) { dim.value = s.bgDim; $('bg-dim-out').textContent = `${s.bgDim}%`; }
    if (blur) { blur.value = s.bgBlur; $('bg-blur-out').textContent = `${s.bgBlur} px`; }
}

export function removeBackground() {
    image = null;
    try { store.remove(KEY); } catch (e) {}
}

async function decode(file) {
    if (window.createImageBitmap) {
        try {
            const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
            return { src: bmp, w: bmp.width, h: bmp.height };
        } catch (e) { /* пробуем через <img> */ }
    }
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return { src: img, w: img.naturalWidth, h: img.naturalHeight };
    } finally {
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
}

async function fromFile(file) {
    const { src, w, h } = await decode(file);
    for (const [side, quality] of TRIES) {
        const k = Math.min(1, side / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * k));
        canvas.height = Math.max(1, Math.round(h * k));
        canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/jpeg', quality);
        try {
            store.set(KEY, data);
            return data;
        } catch (e) { /* не влезло — следующая попытка поменьше */ }
    }
    throw new Error('quota');
}

/**
 * api.get() — текущие настройки, api.save() — сохранить их (вызывается с задержкой при движении ползунков),
 * api.changed() — перерисовать то, что зависит от фона.
 */
export function initBackground(api) {
    if (window.__preview) return;
    const file = $('bg-file');
    const pick = $('bg-pick');
    if (!file || !pick) return;
    const msg = $('bg-msg');
    const say = t => { if (msg) msg.textContent = t; };

    pick.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        file.value = '';
        if (!f) return;
        if (!/^image\//.test(f.type)) { say('Это не изображение.'); return; }
        say('Обработка…');
        try {
            image = await fromFile(f);
            say('');
        } catch (e) {
            say(e && e.message === 'quota' ? 'Не хватило места в браузере. Выберите изображение поменьше.' : 'Не удалось открыть файл.');
            return;
        }
        api.changed();
    });

    $('bg-remove')?.addEventListener('click', () => {
        removeBackground();
        say('');
        api.changed();
    });

    let t = 0;
    const slider = (id, key, lo, hi) => {
        $(id)?.addEventListener('input', e => {
            api.get()[key] = clamp(+e.target.value, lo, hi);
            syncBackground(api.get());
            clearTimeout(t);
            t = setTimeout(api.save, 300);
        });
    };
    slider('bg-dim', 'bgDim', 0, 90);
    slider('bg-blur', 'bgBlur', 0, 20);
}
