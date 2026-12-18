import { cknuth, checkparams, hashes, knuth, knuthhash, mul, murmur, scale, word } from "../src/hash.js";
import { distributions, keys, random } from "../src/data.js";
import { analyze, compare, evaluate, optimize } from "../src/optimize.js";
import { exact, fraction } from "../src/events.js";
import { avalanche, bounds, counts, histogram, quality, qpair, summary } from "../src/stats.js";

export function comparison(cfg) {
    let rows = [];
    for (let type of Object.keys(distributions)) {
        let data = keys(cfg.n, type, cfg.seed, cfg.upper);
        let n = data.length;
        let m = cfg.m;
        let { cmin } = bounds(n, m);
        let table = new Uint32Array(m);

        function save(name, reduction, index, full, values = data) {
            let res = counts(values, m, index, table);
            let q = quality(table, n);
            if (Math.abs(q - qpair(n, m, res.collisions)) > 1e-12) throw Error("Формулы Q расходятся");
            let bins = new Uint32Array(Math.min(128, m));
            for (let i = 0; i < m; i++) bins[Math.floor(i * bins.length / m)] += table[i];
            rows.push({ type, name, reduction, n, m, fullDuplicates: full?.duplicates ?? null,
                fullPairs: full?.pairs ?? null, ...res, q, accepted: q >= 0.95 && q <= 1.05,
                qmin: qpair(n, m, cmin), expectedPairs: n * (n - 1) / (2 * m),
                expectedEmpty: m * Math.exp(n * Math.log1p(-1 / m)),
                birthday: n > m ? 1 : -Math.expm1(-n * (n - 1) / (2 * m)),
                hist: histogram(table), bins: Array.from(bins) });
        }

        save("Knuth (Number)", "frac", k => mul(k, m, knuth));
        for (let [name, hash] of Object.entries(hashes)) {
            let full = new Map();
            let pairs = 0;
            let values = new Uint32Array(n);
            for (let i = 0; i < n; i++) {
                let h = hash(data[i]);
                values[i] = h;
                let b = full.get(h) ?? 0;
                pairs += b;
                full.set(h, b + 1);
            }
            let stats = { duplicates: n - full.size, pairs };
            // Одинаковое сокращение для одних и тех же полных хэшей.
            save(name, "scale", k => scale(k, m), stats, values);
            save(name, "mod", k => k % m, stats, values);
        }

    }
    return { rows };
}

export function avalRuns(cfg) {
    let data = keys(cfg.avalancheN, "uniform", cfg.seed);
    let rows = [];
    for (let [name, hash] of Object.entries(hashes)) rows.push({ name, ...avalanche(data, hash) });
    return { rows, example: { key: data[0], bit: 0 } };
}

function compact(res, kn) {
    return { mode: res.mode, limit: res.limit, ...res.best, checked: res.checked, hashes: res.hashes,
        iterations: res.iterations, elapsed: res.elapsed, gap: res.best.max - res.info.lower,
        pairGap: res.best.collisions - res.info.cmin,
        improvement: kn.max ? 100 * (kn.max - res.best.max) / kn.max : 0,
        proven: res.proven, pairsProven: res.pairsProven, reason: res.reason };
}

function holdout(cfg) {
    let next = random(cfg.seed ^ 0x45dccca1);
    let n = Math.min(cfg.chainN, 1000, cfg.upper + 1);
    let m = Math.max(1, Math.floor(n / 2));
    let trainSeeds = Array.from({ length: cfg.train }, () => murmur(next(), 17));
    let testSeeds = Array.from({ length: cfg.holdout }, () => murmur(next(), 17));
    let train = trainSeeds.map(seed => keys(n, "limited", seed, cfg.upper));
    let test = testSeeds.map(seed => keys(n, "limited", seed, cfg.upper));
    let t = new Uint32Array(m);
    let single = optimize(train[0], m, { limit: cfg.trainLimit, seed: cfg.seed });
    let best;
    let rows = [];
    let start = performance.now();
    for (let i = 0; i < cfg.trainLimit; i++) {
        let a = i === 0 ? knuth : (next() + 0.5) / word;
        let max = 0;
        let collisions = 0;
        for (let data of train) {
            let res = evaluate(data, m, a, t);
            max += res.max;
            collisions += res.collisions;
        }
        let res = { a, max: max / train.length, collisions: collisions / train.length };
        if (!best || compare(res, best) < 0) best = res;
    }
    let elapsed = performance.now() - start;
    for (let [sample, sets] of [["train", train], ["test", test]]) {
        for (let [name, a] of [["Кнут", knuth], ["Один набор", single.best.a], ["Несколько наборов", best.a]]) {
            let maxima = [];
            let pairs = [];
            let wins = 0;
            let losses = 0;
            for (let data of sets) {
                let base = evaluate(data, m, knuth, t);
                let res = a === knuth ? base : evaluate(data, m, a, t);
                maxima.push(res.max);
                pairs.push(res.collisions);
                wins += res.max < base.max;
                losses += res.max > base.max;
            }
            rows.push({ sample, name, a, maxima: summary(maxima), pairs: summary(pairs), wins, losses,
                ties: sets.length - wins - losses, count: sets.length });
        }
    }
    return { n, m, best, elapsed, checked: cfg.trainLimit, trainSeeds, testSeeds, rows };
}

function integer(cfg, data) {
    let m = cfg.chainM;
    let t = new Uint32Array(m);
    let best;
    let rows = [];
    for (let i = -1000; i <= 1000; i++) {
        let c = cknuth + i * 2;
        let res = { c, a: c / word, ...counts(data, m, k => scale(knuthhash(k, c), m), t) };
        if (!best || compare(res, best) < 0) best = res;
        rows.push(res);
    }
    return { baseline: rows[1000], best, rows };
}

export function constants(cfg) {
    let data = keys(cfg.chainN, "limited", cfg.seed, cfg.upper);
    let m = cfg.chainM;
    let info = analyze(data, m, cfg.seed);
    let settings = { seed: cfg.seed, info, stop: false };
    let base = optimize(data, m, { ...settings, mode: "baseline", limit: 1 });
    let local = optimize(data, m, { ...settings, mode: "local", limit: 2001, step: cfg.step });
    let rows = [compact(base, base.best), compact(local, base.best)];
    let history;
    let movement;
    let global;
    let best = base.best;
    for (let budget of cfg.budgets) {
        for (let mode of ["local", "random", "adaptive", "target", "hybrid"]) {
            let res = optimize(data, m, { ...settings, mode, limit: budget,
                step: cfg.step, rounds: Math.ceil(budget / 2) });
            rows.push(compact(res, base.best));
            if (compare(res.best, best) < 0) best = res.best;
            if (mode === "hybrid") {
                history = res.improvements;
                movement = res.movement;
            }
            if (mode === "random") global = res.history;
        }
    }
    if (compare(local.best, best) < 0) best = local.best;
    let table = new Uint32Array(m);
    evaluate(data, m, knuth, table);
    let before = histogram(table);
    evaluate(data, m, best.a, table);
    let after = histogram(table);
    let small = [2, 3, 7];
    let example = exact(small, 5, { trace: true });
    let cases = [];
    for (let [data, m] of [[small, 5], [[1, 3, 4, 7, 12, 17, 24, 35, 38], 5],
        [[10, 20, 30, 40, 50, 60, 70, 80], 7]]) {
        let res = exact(data, m);
        let approx = optimize(data, m, { ...settings, info: null, limit: 100 });
        cases.push({ keys: data, m, exact: res, approximate: approx.best, approxHashes: approx.hashes,
            approxMs: approx.elapsed, intervalOnly: exact(data, m, { left: 0.617, right: 0.619 }) });
    }
    let structures = [];
    for (let type of ["sequence", "uniform", "limited", "times256", "times65536", "step17", "step999", "low"]) {
        let keysHere = keys(Math.min(1000, data.length), type, cfg.seed, cfg.upper);
        let res = optimize(keysHere, 509, { limit: 400, seed: cfg.seed });
        let start = evaluate(keysHere, 509, knuth, new Uint32Array(509));
        structures.push({ type, info: res.info, start, best: res.best, checked: res.checked });
    }
    let resonance = [];
    let points = [10, 20, 30, 40, 50];
    for (let a of [0.6 - 0.000001, 0.6, 0.6 + 0.000001, knuth]) {
        let bins = new Uint32Array(11);
        let res = evaluate(points, 11, a, bins);
        resonance.push({ ...res, indices: points.map(k => mul(k, 11, a)) });
    }
    return { info, rows, base: base.best, best, resonance, local: local.history, global, history, movement,
        chains: { before, after }, example, cases, structures, held: holdout(cfg), integer: integer(cfg, data) };
}

export function precision(cfg) {
    let { p, q } = fraction(knuth);
    let out = [];
    let m = cfg.chainM;
    checkparams(m, knuth);
    for (let exp of [3, 6, 9, 12, 15]) {
        let start = 10 ** exp;
        let data = keys(2000, "limited", cfg.seed, Math.min(start - 1, 99999));
        let numbers = [];
        let exactIndex = [];
        let bad = 0;
        let altBad = 0;
        let total = 0;
        let max = 0;
        for (let k of data) {
            k += start;
            let a = mul(k, m, knuth);
            let b = Number(BigInt(m) * ((BigInt(k) * p) % q) / q);
            bad += a !== b;
            altBad += Math.floor(m * k * knuth) % m !== b;
            total += Math.abs(a - b);
            max = Math.max(max, Math.abs(a - b));
            numbers.push(a);
            exactIndex.push(b);
        }
        let float = counts(numbers, m, k => k);
        let exact = counts(exactIndex, m, k => k);
        out.push({ exp, count: data.length, unique: data.length,
            m, bad, altBad, meanError: total / data.length, maxError: max, float, exact });
    }
    return { numerator: String(p), denominator: String(q), rows: out };
}
