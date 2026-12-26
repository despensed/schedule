/**
 * «Цвета из фона» (по мотивам Material You): находим самый заметный цвет картинки
 * и подгоняем его яркость под светлую или тёмную тему.
 * Заметность = сколько пикселей такого оттенка × насколько они насыщенные,
 * чтобы серое небо или чёрные поля не побеждали всегда.
 */
const BINS = 24;   // сектора цветового круга по 15°

function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const l = (max + min) / 2;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    return [h, Math.min(1, s), l];
}

function hslToHex(h, s, l) {
    const a = s * Math.min(l, 1 - l);
    const f = n => {
        const k = (n + h / 30) % 12;
        const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(255 * c).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

/** pixels — RGBA-массив. Возвращает { accent, lesson, brk } в #rrggbb. */
export function paletteFromPixels(pixels, theme) {
    const bins = Array.from({ length: BINS }, () => ({ w: 0, x: 0, y: 0, s: 0 }));
    let colorful = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue;
        const [h, s, l] = rgbToHsl(pixels[i], pixels[i + 1], pixels[i + 2]);
        if (s < 0.2 || l < 0.12 || l > 0.9) continue;
        const b = bins[Math.floor(h / (360 / BINS)) % BINS];
        const w = 0.3 + s;
        b.w += w; b.s += s * w;
        b.x += Math.cos(h * Math.PI / 180) * w;
        b.y += Math.sin(h * Math.PI / 180) * w;
        colorful++;
    }
    const L = theme === 'dark' ? 0.68 : 0.42;
    // Почти чёрно-белая картинка — нейтральные цвета.
    if (colorful < pixels.length / 4 * 0.03) {
        const n = hslToHex(220, 0.08, theme === 'dark' ? 0.78 : 0.28);
        return { accent: n, lesson: n, brk: hslToHex(220, 0.08, 0.55) };
    }
    const hue = b => (Math.atan2(b.y, b.x) * 180 / Math.PI + 360) % 360;
    const sorted = bins.filter(b => b.w > 0).sort((a, b) => b.w - a.w);
    const main = sorted[0];
    const h1 = hue(main);
    const s1 = Math.max(0.55, Math.min(0.9, main.s / main.w));
    // Второй цвет — следующий по весу, заметно отличающийся оттенком.
    const second = sorted.find(b => {
        const d = Math.abs(hue(b) - h1);
        return Math.min(d, 360 - d) >= 45 && b.w > main.w * 0.08;
    });
    const h2 = second ? hue(second) : (h1 + 160) % 360;
    const accent = hslToHex(h1, s1, L);
    return { accent, lesson: accent, brk: hslToHex(h2, 0.7, L) };
}

export async function paletteFromImage(src, theme) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    const k = 64 / Math.max(img.naturalWidth, img.naturalHeight);
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return paletteFromPixels(ctx.getImageData(0, 0, canvas.width, canvas.height).data, theme);
}

const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function luminance(hex) {
    const [r, g, b] = rgbOf(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Тот же оттенок, но осветлённый или затемнённый настолько, чтобы читаться на фоне bg. */
export function readable(hex, bg, min = 3) {
    if (contrast(hex, bg) >= min) return hex;
    let [h, s, l] = rgbToHsl(...rgbOf(hex));
    const up = luminance(bg) < 0.18;
    let out = hex;
    for (let i = 0; i < 25 && contrast(out, bg) < min; i++) {
        l = Math.max(0, Math.min(1, l + (up ? 0.04 : -0.04)));
        out = hslToHex(h, s, l);
    }
    return out;
}
