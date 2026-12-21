/**
 * Единая точка доступа к localStorage.
 * В режиме превью темы (iframe в карусели) значения живут в памяти окна (window.__previewMem),
 * поэтому превью не читает и не портит настоящие настройки пользователя.
 */
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export const store = {
    get(k) {
        const m = window.__previewMem;
        if (m) return has(m, k) ? m[k] : null;
        return localStorage.getItem(k);
    },
    set(k, v) {
        const m = window.__previewMem;
        if (m) { m[k] = String(v); return; }
        localStorage.setItem(k, v);
    },
    remove(k) {
        const m = window.__previewMem;
        if (m) { delete m[k]; return; }
        localStorage.removeItem(k);
    }
};
