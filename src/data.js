import { word } from "./hash.js";

export function random(seed = 42) {
    let s = seed >>> 0;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s;
    };
}

export const distributions = {
    sequence: "Последовательные", uniform: "Случайные 32-битные",
    limited: "Случайные до 10⁶", times256: "Кратные 256",
    times65536: "Кратные 65536", step17: "Прогрессия, шаг 17",
    step999: "Прогрессия, шаг 999", large: "Рядом с 10⁹",
    low: "Общие младшие биты", high: "Общие старшие биты",
    sparse: "Один или два бита", clustered: "Четыре кластера"
};

export function keys(n, type = "uniform", seed = 42, upper = 1000000) {
    if (!Number.isSafeInteger(n) || n < 0 || !Object.hasOwn(distributions, type)) {
        throw new RangeError("Некорректный объём или распределение");
    }
    if (!Number.isInteger(upper) || upper < 0 || upper >= word) throw new RangeError("Некорректная верхняя граница");
    const rules = {
        sequence: [0, 1], times256: [0, 256], times65536: [0, 65536],
        step17: [13, 17], step999: [19, 999], large: [1000000000, 1],
        low: [77, 4096], high: [0xf5120000, 1]
    };
    if (type === "sparse") n = Math.min(n, 528);
    else if (type === "limited") n = Math.min(n, upper + 1);
    else if (type === "clustered") n = Math.min(n, 4 * 65536);
    else if (rules[type]) {
        let [start, step] = rules[type];
        n = Math.min(n, type === "high" ? 65536 : 1 + Math.floor((word - 1 - start) / step));
    } else n = Math.min(n, word);

    let data = new Uint32Array(n);
    let next = random(seed);
    if (rules[type]) {
        let [start, step] = rules[type];
        for (let i = 0; i < n; i++) data[i] = start + i * step;
    } else if (type === "sparse") {
        let i = 0;
        for (let b = 0; b < 32 && i < n; b++) {
            data[i++] = 2 ** b;
            for (let c = 0; c < b && i < n; c++) data[i++] = 2 ** b + 2 ** c;
        }
    } else if (type === "uniform") {
        // Генератор имеет полный период 2³², повторов внутри периода нет.
        for (let i = 0; i < n; i++) data[i] = next();
    } else {
        let seen = new Set();
        for (let i = 0; i < n;) {
            let u = next();
            let k = type === "limited" ? Math.floor(u / word * (upper + 1)) :
                (u >>> 30) * 2 ** 30 + ((u >>> 10) & 65535);
            if (!seen.has(k)) {
                seen.add(k);
                data[i++] = k;
            }
        }
    }
    return data;
}

export function shuffle(data, next) {
    for (let i = data.length - 1; i > 0; i--) {
        let j = Math.floor(next() / word * (i + 1));
        [data[i], data[j]] = [data[j], data[i]];
    }
    return data;
}
