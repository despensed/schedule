/** Единая точка доступа к localStorage. */
export const store = {
    get: k => localStorage.getItem(k),
    set: (k, v) => localStorage.setItem(k, v),
    remove: k => localStorage.removeItem(k)
};
