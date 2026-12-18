import { hashes, knuth, mul, scale } from "../src/hash.js";
import { keys, random, shuffle } from "../src/data.js";
import { methods, table } from "../src/table.js";
import { summary } from "../src/stats.js";

export const loads = [0.1, 0.25, 0.5, 0.7, 0.8, 0.9, 0.95, 0.99, 1, 2, 5, 10];
export const ops = ["insert", "hit", "miss", "remove"];
let checksum = 0;

function timed(fn, n) {
    let start = performance.now();
    let sum = fn();
    let elapsed = performance.now() - start;
    checksum = (checksum + sum) >>> 0;
    return elapsed * 1e6 / n;
}

function rotate(list, i) {
    return list.slice(i % list.length).concat(list.slice(0, i % list.length));
}

function measure(t, data, missing, hit, del, collect) {
    let times = {};
    times.insert = timed(() => {
        let sum = 0;
        for (let k of data) sum += t.insert(k, k);
        return sum;
    }, data.length);

    times.hit = timed(() => {
        let sum = 0;
        for (let k of hit) sum += t.search(k);
        return sum;
    }, hit.length);

    times.miss = timed(() => {
        let sum = 0;
        for (let k of missing) sum += t.search(k) === undefined;
        return sum;
    }, missing.length);

    // Для статистики состояния снимки делаются вне измеряемых участков.
    let before = collect ? t.statistics() : null;
    times.remove = timed(() => {
        let sum = 0;
        for (let k of del) sum += t.remove(k);
        return sum;
    }, del.length);
    let after = collect ? t.statistics() : null;
    if (collect) for (let k of missing) t.search(k);
    let tombmiss = collect ? t.statistics().operations.miss : null;
    return { times, before, after, tombmiss };
}

export function methodRuns(cfg) {
    let rows = [];
    let sizes = cfg.methodSizes;
    for (let m of sizes) {
        let all = keys(20 * m, "uniform", cfg.seed);
        for (let alpha of loads) {
            let n = Math.floor(m * alpha);
            let data = all.subarray(0, n);
            let missing = all.subarray(10 * m, 10 * m + n);
            let hit = shuffle(data.slice(), random(cfg.seed ^ 4231));
            let del = shuffle(data.slice(0, Math.max(1, Math.floor(n / 4))), random(cfg.seed ^ 1831));
            let list = alpha >= 1 ? ["chain"] : methods;
            let rowsHere = {};
            let homes = new Set();
            for (let k of data) homes.add(mul(k, m, knuth));
            for (let method of list) {
                let stat = measure(table(m, knuth, method), data, missing, hit, del, true);
                let before = stat.before;
                if (before.size !== n || stat.after.size !== n - del.length) throw Error("Размер после операции");
                let miss = before.operations.miss;
                rowsHere[method] = { method, m, alpha, actual: n / m, n, primary: before.primary,
                    initial: n - homes.size, cluster: before.cluster, maxchain: before.maxchain,
                    lengths: before.lengths ? Array.from(before.lengths) : null,
                    tombs: stat.after.tombs, active: stat.after.alpha, effective: stat.after.effective,
                    operations: stat.after.operations, missAfterDelete: (stat.tombmiss.probes - miss.probes) / missing.length,
                    avgprobes: stat.after.avgprobes, maxprobes: stat.after.maxprobes,
                    stateBytes: method === "chain" ? 0 : m, time: {}, instrumented: {} };
                for (let op of ops) {
                    rowsHere[method].time[op] = [];
                    rowsHere[method].instrumented[op] = [];
                }
            }

            for (let i = -cfg.warm; i < cfg.repeats; i++) {
                for (let method of rotate(list, i + cfg.warm)) {
                    for (let detailed of (i % 2 ? [true, false] : [false, true])) {
                        let t = table(m, knuth, method, detailed);
                        let { times } = measure(t, data, missing, hit, del, false);
                        if (i < 0) continue;
                        let dest = detailed ? rowsHere[method].instrumented : rowsHere[method].time;
                        for (let op of ops) dest[op].push(times[op]);
                    }
                }
            }
            for (let method of list) {
                let row = rowsHere[method];
                for (let op of ops) {
                    row.time[op] = summary(row.time[op]);
                    row.instrumented[op] = summary(row.instrumented[op]);
                }
                rows.push(row);
            }
        }
    }
    return { rows, checksum, unit: "нс/операцию" };
}

export function hashRuns(cfg) {
    let data = keys(cfg.benchN, "uniform", cfg.seed);
    let list = [];
    for (let [name, hash] of Object.entries(hashes)) {
        list.push({ name, kind: "H", fn: k => hash(k) });
        list.push({ name, kind: "индекс", fn: k => scale(hash(k), cfg.m) });
    }
    list.push({ name: "Knuth (Number)", kind: "индекс", fn: k => mul(k, cfg.m, knuth) });
    for (let row of list) row.times = [];
    for (let i = -cfg.warm; i < cfg.repeats; i++) {
        for (let row of rotate(list, i + cfg.warm)) {
            let t = timed(() => {
                let sum = 0;
                for (let j = 0; j < data.length; j++) sum = (sum + row.fn(data[j])) >>> 0;
                return sum;
            }, data.length);
            if (i >= 0) row.times.push(t);
        }
    }
    return list.map(({ name, kind, times }) => {
        let stat = summary(times);
        return { name, kind, ...stat, millionPerSecond: 1000 / stat.median, checksum };
    });
}

export function memoryRuns(seed) {
    if (!global.gc) return { available: false, rows: [] };
    const m = 65537;
    const copies = 4;
    let data = keys(Math.floor(m * 0.8), "uniform", seed);
    let rows = [];
    for (let method of methods) {
        let heap = [];
        let buffers = [];
        for (let i = 0; i < 5; i++) {
            global.gc();
            let start = process.memoryUsage();
            let held = [];
            for (let c = 0; c < copies; c++) {
                let t = table(m, knuth, method, false);
                for (let k of data) t.insert(k, k);
                held.push(t);
            }
            global.gc();
            let end = process.memoryUsage();
            if (held[0].size !== data.length) throw Error("Таблица не заполнена");
            heap.push((end.heapUsed - start.heapUsed) / copies);
            buffers.push((end.arrayBuffers - start.arrayBuffers) / copies);
        }
        rows.push({ method, m, n: data.length, heap: summary(heap), buffers: summary(buffers),
            stateBytes: method === "chain" ? 0 : m });
    }
    return { available: true, rows, copies, repeats: 5 };
}
