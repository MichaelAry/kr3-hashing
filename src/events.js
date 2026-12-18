import { checkkey, checkparams, mul } from "./hash.js";
import { variance } from "./stats.js";
import { compare } from "./optimize.js";

export function fraction(x) {
    let view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, x);
    let bits = view.getBigUint64(0);
    let e = Number((bits >> 52n) & 2047n);
    let p = (bits & ((1n << 52n) - 1n)) + (e ? 1n << 52n : 0n);
    let q = 1n << BigInt(1075 - Math.max(1, e));
    while (q > 1n && p % 2n === 0n) {
        p /= 2n;
        q /= 2n;
    }
    return { p, q };
}

function rational(x) {
    if (typeof x !== "number") return x;
    if (!Number.isFinite(x) || x < 0 || x > 1) throw new RangeError("Граница вне [0; 1]");
    return fraction(x);
}

function order(a, b) {
    let d = a.p * b.q - b.p * a.q;
    return d < 0n ? -1 : d > 0n ? 1 : 0;
}

function view(x) {
    return { p: String(x.p), q: String(x.q), a: Number(x.p * (1n << 53n) / x.q) / 2 ** 53 };
}

export function exact(keys, m, { left = 0, right = 1, limit = 200000, trace = false } = {}) {
    checkparams(m, 0.5);
    let first = rational(left);
    let last = rational(right);
    if (first.q <= 0n || last.q <= 0n || first.p < 0n || last.p > last.q || order(first, last) >= 0 ||
        !Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Некорректный интервал или лимит");
    let start = performance.now();
    let size = BigInt(m);
    let events = [];
    let table = new Uint32Array(m);
    let lengths = new Uint32Array(keys.length + 1);
    lengths[0] = m;
    let max = 0;
    let collisions = 0;
    let hashes = 0;
    let best;
    let range;
    let history = [];
    let groups = 0;

    function change(i, delta) {
        let b = table[i];
        collisions += delta > 0 ? b : 1 - b;
        lengths[b]--;
        table[i] += delta;
        lengths[b + delta]++;
        if (b + delta > max) max = b + delta;
    }

    for (let k of keys) {
        checkkey(k);
        let q = size * BigInt(k);
        let j = q * first.p / first.q;
        change(Number(j % size), 1);
        hashes++;
        let stop = (q * last.p + last.q - 1n) / last.q;
        if (stop - j - 1n > BigInt(limit - events.length)) {
            throw new RangeError("Точный поиск превышает лимит событий " + limit);
        }
        for (let p = j + 1n; p < stop; p++) {
            events.push({ p, q, from: Number((p - 1n) % size), to: Number(p % size), k });
        }
    }
    events.sort(order);

    function save(lo, hi) {
        let res = { max, collisions };
        if (trace) history.push({ left: view(lo), right: view(hi), ...res });
        if (!best || compare(res, best) < 0) {
            best = res;
            range = [lo, hi];
        }
    }

    let lo = first;
    for (let i = 0; i < events.length;) {
        let event = events[i];
        save(lo, event);
        do {
            let { from, to } = events[i++];
            change(from, -1);
            change(to, 1);
        } while (i < events.length && order(event, events[i]) === 0);
        while (max && lengths[max] === 0) max--;
        lo = event;
        groups++;
    }
    save(lo, last);

    let [a, b] = range;
    let p = a.p * b.q + b.p * a.q;
    let q = 2n * a.q * b.q;
    let mid = view({ p, q }).a;
    let matches = mid > 0 && mid < 1;
    let numeric = new Uint32Array(m);
    let numericMax = 0;
    let numericPairs = 0;
    for (let k of keys) {
        let actual = mul(k, m, mid);
        if (actual !== Number((size * BigInt(k) * p / q) % size)) matches = false;
        let b = numeric[actual]++;
        numericPairs += b;
        numericMax = Math.max(numericMax, b + 1);
        hashes += 2;
    }
    return { best: { ...best, a: mid, variance: variance(keys.length, m, best.collisions) },
        interval: range.map(view), witness: view({ p, q }), matches, numericMax, numericPairs,
        events: events.length, groups, hashes, elapsed: performance.now() - start, history,
        points: trace ? events.map(e => ({ ...view(e), k: e.k })) : undefined };
}
