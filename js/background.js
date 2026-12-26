import { STORAGE_KEYS } from './constants.js';
import { store } from './storage.js';
import { $, clamp } from './utils.js';

/**
 * Своё фоновое изображение. Уменьшенный JPEG хранится в IndexedDB и подключается короткой blob-ссылкой.
 * Для «Стекла» один раз делается размытая копия (--glass-frosted): панели показывают её как обычный фон,
 * поэтому при прокрутке ничего не размывается заново (backdrop-filter не используется).
 */
const LEGACY_KEY = STORAGE_KEYS.CUSTOM_BG;   // раньше картинка лежала строкой в localStorage
const DB = 'schedule-bg', TABLE = 'images', ITEM = 'custom';
const MAX_SIDE = 2000;

let url = null;          // blob-ссылка на картинку
let frostedUrl = null;
let frostedKey = '';

function db(mode, run) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open(DB, 1);
        open.onupgradeneeded = () => open.result.createObjectStore(TABLE);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const base = open.result;
            const tx = base.transaction(TABLE, mode);
            const req = run(tx.objectStore(TABLE));
            tx.oncomplete = () => { base.close(); resolve(req.result); };
            tx.onerror = tx.onabort = () => { base.close(); reject(tx.error); };
        };
    });
}

function setBlob(blob) {
    if (url) URL.revokeObjectURL(url);
    url = blob ? URL.createObjectURL(blob) : null;
}

export async function loadBackground() {
    let blob = null;
    try { blob = await db('readonly', t => t.get(ITEM)); } catch (e) { /* IndexedDB недоступна */ }
    if (!blob) {
        const old = store.get(LEGACY_KEY);
        if (old) {
            try {
                blob = await (await fetch(old)).blob();
                await db('readwrite', t => t.put(blob, ITEM));
                store.remove(LEGACY_KEY);
            } catch (e) { /* оставляем старую запись до следующего раза */ }
        }
    }
    setBlob(blob);
}

export function hasBackground() { return !!url; }
export function getBackground() { return url; }

export function removeBackground() {
    setBlob(null);
    try { store.remove(LEGACY_KEY); } catch (e) {}
    db('readwrite', t => t.delete(ITEM)).catch(() => {});
}

async function loadImage(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
}

function scaled(source, w, h, alpha = 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = alpha;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
}

/** Размытие без фильтров: сильно уменьшаем и плавно растягиваем обратно в два шага. */
async function makeFrosted(blur) {
    const key = url && blur > 0 ? `${url}|${blur}` : '';
    if (key === frostedKey) return;
    frostedKey = key;
    const root = document.documentElement;
    let next = null;
    if (key) {
        const img = await loadImage(url);
        const ratio = img.naturalHeight / img.naturalWidth;
        const w = clamp(48 - blur, 8, 48);
        const small = scaled(img, w, w * ratio);
        const mid = scaled(small, w * 3, w * 3 * ratio);
        const out = scaled(mid, 360, 360 * ratio, Math.min(1, blur / 14));
        const blob = await new Promise(r => out.toBlob(r, 'image/png'));
        if (key !== frostedKey) return;   // ползунок уже ушёл дальше
        next = URL.createObjectURL(blob);
    }
    if (next) root.style.setProperty('--glass-frosted', `url("${next}")`);
    else root.style.removeProperty('--glass-frosted');
    if (frostedUrl) URL.revokeObjectURL(frostedUrl);
    frostedUrl = next;
}

/** Переносит данные в страницу: слой, миниатюру, ползунки. */
export function syncBackground(s) {
    const root = document.documentElement;
    if (url) {
        root.style.setProperty('--bg-image', `url("${url}")`);
        root.setAttribute('data-bg', 'on');
    } else {
        root.style.removeProperty('--bg-image');
        root.removeAttribute('data-bg');
    }
    root.style.setProperty('--bg-dim', String(s.bgDim / 100));
    root.style.setProperty('--bg-filter', s.bgBlur > 0 ? `blur(${s.bgBlur}px)` : 'none');
    makeFrosted(s.preset === 'glass' ? s.glassBlur : 0).catch(() => { frostedKey = ''; });

    const controls = $('bg-controls');
    if (controls) controls.hidden = !url;
    const rm = $('bg-remove');
    if (rm) rm.hidden = !url;
    const pick = $('bg-pick');
    if (pick) pick.textContent = url ? 'Заменить' : 'Выбрать изображение';
    const dim = $('bg-dim'), blur = $('bg-blur');
    if (dim) { dim.value = s.bgDim; $('bg-dim-out').textContent = `${s.bgDim}%`; }
    if (blur) { blur.value = s.bgBlur; $('bg-blur-out').textContent = `${s.bgBlur} px`; }
}

async function shrink(file) {
    const local = URL.createObjectURL(file);
    try {
        const img = await loadImage(local);   // <img> сам учитывает поворот из EXIF
        const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = scaled(img, img.naturalWidth * k, img.naturalHeight * k);
        const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
        if (!blob) throw new Error('encode');
        return blob;
    } finally {
        URL.revokeObjectURL(local);
    }
}

/**
 * api.get() — текущие настройки, api.save() — сохранить их (с задержкой при движении ползунков),
 * api.changed() — перерисовать то, что зависит от картинки.
 */
export function initBackground(api) {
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
        let blob;
        try { blob = await shrink(f); } catch (e) { say('Не удалось открыть файл.'); return; }
        setBlob(blob);
        try {
            await db('readwrite', t => t.put(blob, ITEM));
            say('');
        } catch (e) {
            say('Браузер не разрешил сохранить картинку: она пропадёт после перезагрузки.');
        }
        api.changed();
    });

    $('bg-remove')?.addEventListener('click', () => {
        removeBackground();
        say('');
        api.changed();
    });

    let timer = 0;
    const slider = (id, key, lo, hi) => {
        $(id)?.addEventListener('input', e => {
            api.get()[key] = clamp(+e.target.value, lo, hi);
            syncBackground(api.get());
            clearTimeout(timer);
            timer = setTimeout(api.save, 300);
        });
    };
    slider('bg-dim', 'bgDim', 0, 90);
    slider('bg-blur', 'bgBlur', 0, 20);
}
