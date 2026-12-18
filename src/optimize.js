import { checkkey, checkparams, gcd, knuth, mul, word } from "./hash.js";
import { bounds, variance } from "./stats.js";
import { random } from "./data.js";

export function compare(x, y) {
    return x.max - y.max || x.collisions - y.collisions;
}

export function evaluate(keys, m, a, table) {
    table.fill(0);
    let max = 0;
    let collisions = 0;
    for (let k of keys) {
        let i = mul(k, m, a);
        collisions += table[i];
        let b = ++table[i];
        if (b > max) max = b;
    }
    return { a, max, collisions, variance: variance(keys.length, m, collisions) };
}

export function analyze(keys, m, seed = 42) {
    let n = keys.length;
    let min = Infinity;
    let max = 0;
    let maxfreq = 0;
    let divisor = 0;
    let diffdiv = 0;
    let freq = new Map();
    for (let k of keys) {
        checkkey(k);
        min = Math.min(min, k);
        max = Math.max(max, k);
        let b = (freq.get(k) ?? 0) + 1;
        freq.set(k, b);
        maxfreq = Math.max(maxfreq, b);
        divisor = gcd(divisor, k);
        diffdiv = gcd(diffdiv, Math.abs(k - keys[0]));
    }

    // Соседние и пары через 2, 4, 8 и 16 позиций после сортировки.
    let sorted = [...freq.keys()].sort((a, b) => a - b);
    let diffs = new Map();
    function add(d) {
        if (d > 0) diffs.set(d, (diffs.get(d) ?? 0) + 1);
    }
    for (let gap of [1, 2, 4, 8, 16]) {
        for (let i = gap; i < sorted.length; i++) add(sorted[i] - sorted[i - gap]);
    }
    let next = random(seed);
    let pairs = Math.min(2048, n * 2);
    for (let i = 0; i < pairs; i++) {
        let j = Math.floor(next() / word * n);
        let k = Math.floor(next() / word * n);
        add(Math.abs(keys[j] - keys[k]));
    }
    let frequent = [...diffs].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 8);
    return { n, m, min: n ? min : null, max, maxfreq, divisor, diffdiv, frequent, pairs,
        alpha: n / m, delta: max ? 1 / (m * max) : null, ...bounds(n, m, maxfreq) };
}

const bits = new DataView(new ArrayBuffer(8));

export function nextfloat(x, dir) {
    if (Number.isNaN(x) || x === dir * Infinity) return x;
    if (x === 0) return dir * Number.MIN_VALUE;
    bits.setFloat64(0, x);
    bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(x > 0 ? dir : -dir));
    return bits.getFloat64(0);
}

export function boundary(k, m, a) {
    if (!k) return null;
    let d = m * k;
    let j = Math.floor(d * a);
    return { left: j / d, right: (j + 1) / d, delta: 1 / d };
}

function targeted(keys, m, a, table, max, visit, work, next) {
    let targets = [];
    let seen = new Set();
    let sample = 0;
    for (let k of keys) {
        let i = mul(k, m, a);
        work.hashes++;
        if (k === 0 || table[i] !== max || seen.has(k)) continue;
        seen.add(k);
        // Резервуар ограничивает число границ и сохраняет разные цепочки.
        sample++;
        if (targets.length < 48) targets.push([k, i]);
        else {
            let j = Math.floor(next() / word * sample);
            if (j < 48) targets[j] = [k, i];
        }
    }

    let options = [];
    for (let [k, from] of targets) {
        let { left, right, delta } = boundary(k, m, a);
        for (let dir of [-1, 1]) {
            let edge = dir < 0 ? left : right;
            let x = dir < 0 ? nextfloat(edge, -1) : edge;
            for (let j = 0; j < 5; j++) {
                if (j === 4) x = edge + dir * delta / 4;
                if (x > 0 && x < 1 && (x - a) * dir > 0) {
                    let to = mul(k, m, x);
                    work.hashes++;
                    if (to !== from) {
                        options.push({ a: x, k, from, to, edge, dir, load: table[to],
                            distance: Math.abs(x - a) });
                        // Справа проверяем также соседнее представимое число за границей.
                        if (j === 0 && dir > 0) {
                            let after = nextfloat(x, 1);
                            if (after < 1) {
                                let dest = mul(k, m, after);
                                work.hashes++;
                                if (dest !== from) options.push({ a: after, k, from, to: dest,
                                    edge, dir, load: table[dest], distance: Math.abs(after - a) });
                            }
                        }
                        break;
                    }
                }
                x = nextfloat(x, dir);
            }
        }
    }
    options.sort((x, y) => x.load - y.load || x.distance - y.distance);
    for (let opt of options) {
        if (!visit(opt.a, opt)) break;
    }
}

const starts = [knuth, Math.sqrt(2) - 1, Math.sqrt(3) - 1, Math.sqrt(7) - 2,
    Math.sqrt(11) - 3, Math.E - 2, Math.PI - 3];

export function optimize(keys, m, { mode = "hybrid", limit = 10000, seed = 42,
    step = 0.000001, rounds = 1000, stop = true, info = null } = {}) {
    checkparams(m, knuth);
    if (!["baseline", "local", "random", "adaptive", "target", "hybrid"].includes(mode) ||
        !Number.isSafeInteger(limit) || limit < 1 || !Number.isInteger(rounds) || rounds < 0 ||
        !(Number.isFinite(step) && step > 0)) throw new RangeError("Некорректный режим или бюджет");
    const start = performance.now();
    info ??= analyze(keys, m, seed);
    let table = new Uint32Array(m);
    let counts = new Uint32Array(m);
    let next = random(seed);
    let seen = new Set();
    let history = [];
    let improvements = [];
    let elite = [];
    let work = { hashes: 0, iterations: 0 };
    let best;
    let reason = "кандидаты исчерпаны";
    let movement = null;

    function done() {
        if (stop && best?.max === info.lower) {
            reason = "нижняя граница максимума";
            return true;
        }
        if (history.length >= limit) {
            reason = "бюджет";
            return true;
        }
        return false;
    }

    function visit(a, opt) {
        if (done()) return false;
        if (!(a > 0 && a < 1) || seen.has(a)) return true;
        seen.add(a);
        let res = evaluate(keys, m, a, table);
        work.hashes += keys.length;
        history.push(res);
        if (!best || compare(res, best) < 0) {
            best = res;
            improvements.push({ ...res, index: history.length });
        }
        if (opt && (!movement || compare(res, movement.after) < 0)) {
            movement = { ...opt, before: opt.before, after: res };
        }
        if (elite.length < 8 || compare(res, elite.at(-1)) < 0) {
            elite.push(res);
            elite.sort(compare);
            if (elite.length > 8) elite.pop();
        }
        return true;
    }

    visit(knuth);
    if (mode === "local") {
        for (let i = 1; i <= rounds && !done(); i++) {
            work.iterations++;
            visit(knuth - i * step);
            visit(knuth + i * step);
        }
    } else if (mode === "random") {
        while (!done()) {
            work.iterations++;
            visit((next() + 0.5) / word);
        }
    } else if (mode !== "baseline") {
        for (let a of starts) visit(a);
        if (mode !== "target") {
            for (let i = 1; i < 256 && !done(); i++) visit(i / 256);
            // Для частых d пробуем центр между соседними резонансами p/d.
            if (mode === "hybrid") {
                for (let [d] of info.frequent) {
                    let p = Math.floor(knuth * d);
                    for (let shift of [-1, 0, 1]) visit((p + shift + 0.5) / d);
                }
            }
        }
        let init = Math.min(limit, Math.max(history.length, Math.min(500, Math.floor(limit / 4))));
        while (history.length < init && !done()) visit((next() + 0.5) / word);
        let targetedStarts = new Set();
        let delta = 1 / 256;
        let floor = info.delta ? Math.max(info.delta / 32, Number.EPSILON / 4) : Number.EPSILON;
        let restart = best;
        while (!done()) {
            work.iterations++;
            let before = history.length;
            for (let base of [...elite, restart]) {
                if (done()) break;
                if (mode !== "target") {
                    for (let j of [-2, -1, 1, 2]) visit(base.a + j * delta);
                }
                if (mode !== "adaptive" && !done() && !targetedStarts.has(base.a)) {
                    targetedStarts.add(base.a);
                    evaluate(keys, m, base.a, counts);
                    work.hashes += keys.length;
                    targeted(keys, m, base.a, counts, base.max, (a, opt) =>
                        visit(a, { ...opt, before: base }), work, next);
                }
            }
            if (mode !== "target" && delta > floor) delta = Math.max(delta / 2, floor);
            else if (mode === "adaptive" && stop) {
                reason = "масштаб уточнения";
                break;
            }
            for (let j = 0; j < 8 && !done(); j++) {
                if (visit((next() + 0.5) / word) && history.at(-1)) restart = history.at(-1);
            }
            if (history.length === before) {
                reason = "представимые кандидаты исчерпаны";
                break;
            }
        }
    }
    done();
    return { mode, limit, best, history, improvements, movement, info, ...work,
        checked: history.length, elapsed: performance.now() - start, reason,
        proven: best.max === info.lower, pairsProven: best.collisions === info.cmin };
}
