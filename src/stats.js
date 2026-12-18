export function bounds(n, m, maxfreq = 0) {
    let q = Math.floor(n / m);
    let r = n % m;
    return { lower: Math.max(Math.ceil(n / m), maxfreq),
        cmin: (m - r) * q * (q - 1) / 2 + r * q * (q + 1) / 2 };
}

export function quality(table, n, m = table.length) {
    if (n === 0) return null;
    let sum = 0;
    for (let b of table) sum += b * (b + 1) / 2;
    return sum / (n / (2 * m) * (n + 2 * m - 1));
}

export function qpair(n, m, collisions) {
    return n === 0 ? null : (n + collisions) / (n + n * (n - 1) / (2 * m));
}

export function variance(n, m, collisions) {
    return ((2 * collisions + n) * m - n * n) / (m * m);
}

export function counts(data, m, index, table = new Uint32Array(m)) {
    table.fill(0);
    let max = 0;
    let collisions = 0;
    let occupied = 0;
    for (let k of data) {
        let i = index(k);
        let b = table[i]++;
        collisions += b;
        if (b === 0) occupied++;
        if (b + 1 > max) max = b + 1;
    }
    let n = data.length;
    return { max, collisions, occupied, empty: m - occupied, collisioninserts: n - occupied,
        variance: variance(n, m, collisions) };
}

export function histogram(values, length = 0) {
    let out = Array(length).fill(0);
    for (let x of values) {
        while (out.length <= x) out.push(0);
        out[x]++;
    }
    return out;
}

export function summary(data) {
    if (!data.length) return null;
    let sorted = [...data].sort((a, b) => a - b);
    let n = sorted.length;
    let mean = sorted.reduce((s, x) => s + x, 0) / n;
    let std = Math.sqrt(sorted.reduce((s, x) => s + (x - mean) ** 2, 0) / n);
    return { min: sorted[0], max: sorted[n - 1], mean, std,
        median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
        p95: sorted[Math.ceil(n * 0.95) - 1] };
}

export function popcount(x) {
    let n = 0;
    while (x !== 0) {
        x &= x - 1;
        n++;
    }
    return n;
}

export function avalanche(data, hash) {
    if (!data.length) throw new RangeError("Пустая выборка SAC");
    let n = data.length;
    let matrix = Array.from({ length: 32 }, () => new Uint32Array(32));
    let hist = Array(33).fill(0);
    let changed = 0;
    for (let k of data) {
        let h = hash(k);
        for (let i = 0; i < 32; i++) {
            let diff = h ^ hash((k ^ (1 << i)) >>> 0);
            let d = 0;
            let row = matrix[i];
            while (diff !== 0) {
                let j = 31 - Math.clz32(diff & -diff);
                row[j]++;
                diff &= diff - 1;
                d++;
            }
            changed += d;
            hist[d]++;
        }
    }

    let input = Array(32).fill(0);
    let output = Array(32).fill(0);
    let error = 0;
    let maxerror = 0;
    let square = 0;
    let prob = [];
    for (let i = 0; i < 32; i++) {
        prob[i] = [];
        for (let j = 0; j < 32; j++) {
            let p = matrix[i][j] / n;
            prob[i][j] = p;
            input[i] += p / 32;
            output[j] += p / 32;
            let e = Math.abs(p - 0.5);
            error += e;
            square += e * e;
            maxerror = Math.max(maxerror, e);
        }
    }
    let binomial = [1 / 2 ** 32];
    for (let d = 1; d <= 32; d++) binomial[d] = binomial[d - 1] * (33 - d) / d;
    let a = changed / (n * 1024);
    return { n, changed, a, changedavg: a * 32, error: error / 1024, maxerror,
        rmse: Math.sqrt(square / 1024), matrix: prob, hist, binomial, input, output };
}
