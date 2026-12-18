import test from "node:test";
import assert from "node:assert/strict";
import { bytes, cknuth, cslide, gcd, hash, high, jbytes, jenkins, jstring, knuth,
    knuthhash, mbytes, mstring, murmur, rot, scale, stepper, word } from "../src/hash.js";
import { keys, random } from "../src/data.js";
import { cluster, methods, table } from "../src/table.js";
import { avalanche, bounds, counts, popcount, qpair, quality } from "../src/stats.js";
import { analyze, boundary, compare, evaluate, nextfloat, optimize } from "../src/optimize.js";
import { exact, fraction } from "../src/events.js";

test("Мультипликативные индексы и беззнаковые слова", () => {
    assert.equal(hash(2, 5, 0.3), 3);
    assert.equal(hash(0, 5), 0);
    assert.equal(hash(50, 5, 0.6), 0);
    for (let k of [0, 1, 0x80000000, 0xffffffff, Number.MAX_SAFE_INTEGER]) {
        for (let m of [1, 5, 2048, word]) assert.ok(hash(k, m) >= 0 && hash(k, m) < m);
    }
    for (let [k, m, a] of [[-1, 5, knuth], [0, 0, knuth], [1, 1.1, knuth], [1, 7, 1], [1, 7, NaN]]) {
        assert.throws(() => hash(k, m, a), RangeError);
    }
    for (let c of [cknuth, cslide]) {
        assert.equal(knuthhash(0xffffffff, c), word - c);
        assert.equal(knuthhash(0, c), 0);
    }
    assert.equal(cknuth, Math.floor(knuth * word));
    assert.equal(high(0xffffffff, 0), 0);
    assert.equal(high(0xffffffff, 32), 0xffffffff);
    assert.equal(high(0x80000000, 1), 1);
    assert.throws(() => high(0, 33), RangeError);
    assert.equal(scale(0xffffffff, word - 1), word - 2);
    assert.equal(rot(0x80000001, 1) >>> 0, 3);
    assert.equal(popcount(0xffffffff), 32);
    assert.equal(popcount(0x80000000 ^ 1), 2);
});

test("C-векторы MurmurHash3 и Jenkins, хвосты длины 0–3", () => {
    for (let [s, m, j] of [
        ["", 0, 0], ["a", 0x3c2569b2, 0xca2e9442], ["ab", 0x9bbfd75f, 0x45e61e58],
        ["foo", 0xf6a5c420, 0x238678dd], ["test", 0xba6bd213, 0x3f75ccc1],
        ["hello", 0x248bfa47, 0xc8fd181b], ["hello world", 0x5e928f0f, 0x3e4a5a57],
        ["The quick brown fox jumps over the lazy dog", 0x2e4ff723, 0x519e91f5]
    ]) {
        assert.equal(mstring(s), m);
        assert.equal(jstring(s), j);
    }
    assert.equal(mbytes(new Uint8Array(), 1), 0x514e28b7);
    let next = random(31);
    for (let k of [0, 1, 255, 0x80000000, 0xffffffff, ...keys(200, "uniform")]) {
        assert.equal(jenkins(k), jbytes(bytes(k)));
        for (let seed of [0, 9, 0xffffffff]) {
            assert.equal(murmur(k, seed), mbytes(bytes(k), seed));
            next();
            assert.equal(murmur(k, seed), mbytes(bytes(k), seed));
        }
    }
    assert.deepEqual([...bytes(0x12345678)], [0x78, 0x56, 0x34, 0x12]);
    assert.equal(jstring("я"), jbytes(Uint8Array.of(0xd1, 0x8f)));
});

for (let method of methods) {
    test("Пары ключ–значение: " + method, () => {
        let t = table(5, 0.5, method);
        assert.equal(t.search(90), undefined);
        assert.equal(t.insert(0, "0"), true);
        assert.equal(t.insert(2, "2"), true);
        assert.equal(t.insert(1, undefined), true);
        assert.equal(t.has(1), true);
        assert.equal(t.search(2), "2");
        assert.equal(t.remove(0), true);
        assert.equal(t.remove(0), false);
        assert.equal(t.insert(2, "новое"), true);
        assert.equal(t.search(2), "новое");
        assert.equal(t.size, 2);
        t.insert(0, "возврат");
        assert.equal(t.search(0), "возврат");
        assert.equal(t.size, 3);
        assert.equal(t.statistics().primary, method === "chain" ? 2 : 1);
        t.clear();
        assert.equal(t.size, 0);
        assert.equal(t.has(2), false);
        assert.equal(t.statistics().tombs, 0);
    });
}

test("Переполнение, полный цикл и tombstone без пустых ячеек", () => {
    for (let m of [1, 5, 8, 12, 21, 64]) {
        let step = stepper(m);
        for (let k of keys(60, "uniform")) {
            assert.equal(gcd(step(k), m), 1);
            let path = new Set();
            for (let i = 0; i < m; i++) path.add((2 + i * step(k)) % m);
            assert.equal(path.size, m);
        }
        for (let method of ["linear", "double"]) {
            let t = table(m, 0.5, method);
            for (let k = 0; k < m; k++) assert.equal(t.insert(2 * k, k), true);
            let path = [];
            assert.equal(t.insert(99999, 0, path), false);
            assert.equal(path.length, m);
            t.remove(0);
            path = [];
            assert.equal(t.search(99999, path), undefined);
            assert.equal(path.length, m);
            assert.equal(t.insert(99999, 0), true);
            assert.equal(t.statistics().tombs, 0);
        }
    }
    assert.equal(cluster(Uint8Array.of(1, 1, 0, 2, 1)), 3);
    assert.equal(cluster(Uint8Array.of(1, 1, 1)), 3);
});

test("Ручной расчёт Q, дисперсии и нижних границ", () => {
    let b = [3, 0, 1, 0];
    assert.equal(quality(b, 4), 7 / 5.5);
    assert.equal(quality(b, 4), qpair(4, 4, 3));
    assert.equal(quality([0], 0), null);
    assert.deepEqual(bounds(5, 3), { lower: 2, cmin: 2 });
    assert.equal(bounds(4, 3, 3).lower, 3);
    let res = counts([0, 4, 8, 1], 4, k => k % 4);
    assert.equal(res.collisions, 3);
    assert.equal(res.variance, 1.5);
    assert.equal(res.collisioninserts, 2);
    assert.equal(analyze([2, 2, 2, 4], 3).maxfreq, 3);
});

test("Матрица SAC тождественного преобразования", () => {
    let res = avalanche([0, 42, 0xffffffff], k => k);
    assert.equal(res.a, 1 / 32);
    assert.equal(res.hist[1], 96);
    for (let i = 0; i < 32; i++) {
        for (let j = 0; j < 32; j++) assert.equal(res.matrix[i][j], Number(i === j));
    }
});

test("Границы, синхронные события и точный оптимум", () => {
    assert.deepEqual(boundary(2, 5, 0.25), { left: 0.2, right: 0.3, delta: 0.1 });
    assert.equal(boundary(0, 5, 0.25), null);
    assert.equal(nextfloat(0.5, -1), 0.5 - 2 ** -54);
    assert.equal(nextfloat(0.5, 1), 0.5 + 2 ** -53);
    assert.deepEqual(fraction(0.5), { p: 1n, q: 2n });
    let manual = [0.0625, 0.1875, 0.3125, 0.4375, 0.5625, 0.6875, 0.8125, 0.9375];
    let input = [0, 1, 2, 2, 4];
    let expected = manual.map(a => evaluate(input, 2, a, new Uint32Array(2))).sort(compare)[0];
    let res = exact(input, 2, { trace: true });
    assert.equal(res.groups, 7);
    assert.equal(res.events, 14);
    assert.equal(compare(res.best, expected), 0);
    assert.equal(res.matches, true);
    for (let row of res.history) {
        let a = (row.left.a + row.right.a) / 2;
        assert.equal(compare(row, evaluate(input, 2, a, new Uint32Array(2))), 0);
    }
    assert.throws(() => exact([10 ** 9], 16384), RangeError);
    assert.equal(exact([2], 2, { left: 0.25, right: 0.5 }).events, 0);
});

test("Воспроизводимые ключи и поиск с фиксированным бюджетом", () => {
    assert.deepEqual(keys(500, "limited", 11), keys(500, "limited", 11));
    assert.equal(new Set(keys(1000, "limited", 42, 100)).size, 101);
    assert.equal(new Set(keys(100000, "times65536")).size, 65536);
    assert.equal(keys(10000, "sparse").length, 528);
    let data = keys(200, "limited");
    let opts = { limit: 150, seed: 56, stop: false };
    let a = optimize(data, 20, opts);
    let b = optimize(data, 20, opts);
    assert.deepEqual(a.history, b.history);
    assert.equal(a.checked, 150);
    assert.equal(new Set(a.history.map(x => x.a)).size, 150);
    assert.equal(compare(a.best, evaluate(data, 20, a.best.a, new Uint32Array(20))), 0);
    assert.ok(a.hashes >= data.length * a.checked);
    assert.equal(optimize([1], 2).checked, 1);
});
