export const word = 2 ** 32;
export const knuth = (Math.sqrt(5) - 1) / 2;
export const cknuth = 2654435769;
export const cslide = 2654435761;

export function checkkey(k, max = Number.MAX_SAFE_INTEGER) {
    if (!Number.isSafeInteger(k) || k < 0 || k > max) {
        throw new RangeError("Ключ должен быть целым числом от 0 до " + max);
    }
}

export function checkparams(m, a) {
    if (!Number.isSafeInteger(m) || m < 1 || m > word) {
        throw new RangeError("Размер должен быть целым числом от 1 до 2³²");
    }
    if (!(Number.isFinite(a) && a > 0 && a < 1)) {
        throw new RangeError("Константа должна лежать в (0; 1)");
    }
}

// Внутренний цикл: параметры проверяются на входе операции или опыта.
export function mul(k, m, a) {
    let x = k * a;
    return Math.floor(m * (x - Math.floor(x)));
}

export function hash(k, m, a = knuth) {
    checkkey(k);
    checkparams(m, a);
    return mul(k, m, a);
}

export function gcd(a, b) {
    while (b !== 0) {
        let r = a % b;
        a = b;
        b = r;
    }
    return a;
}

export function prime(m) {
    if (m < 2) return false;
    for (let d = 2; d * d <= m; d++) {
        if (m % d === 0) return false;
    }
    return true;
}

export function stepper(m) {
    if (m === 1) return () => 1;
    if (Number.isInteger(Math.log2(m))) return k => 2 * (k % (m / 2)) + 1;
    if (prime(m)) return k => 1 + k % (m - 1);
    return k => {
        let s = 1 + k % (m - 1);
        while (gcd(s, m) !== 1) s++;
        return s;
    };
}

export function knuthhash(k, c = cknuth) {
    return Math.imul(k, c) >>> 0;
}

// Операнды — беззнаковые 32-битные слова. Для больших m нужен точный продукт.
export function scale(h, m) {
    if (m <= 2 ** 21 || Number.isInteger(Math.log2(m))) {
        return Math.floor(h / word * m);
    }
    return Number((BigInt(h) * BigInt(m)) >> 32n);
}

export function high(h, p) {
    if (!Number.isInteger(p) || p < 0 || p > 32) throw new RangeError("p вне [0; 32]");
    return p === 0 ? 0 : h >>> (32 - p);
}

export function bytes(k) {
    return Uint8Array.of(k, k >>> 8, k >>> 16, k >>> 24);
}

function jbyte(h, b) {
    h = (h + b) | 0;
    h = (h + (h << 10)) | 0;
    return h ^ (h >>> 6);
}

function jmix(h) {
    h = (h + (h << 3)) | 0;
    h ^= h >>> 11;
    return (h + (h << 15)) >>> 0;
}

export function jenkins(k) {
    let h = 0;
    for (let i = 0; i < 32; i += 8) h = jbyte(h, (k >>> i) & 255);
    return jmix(h);
}

export function jbytes(data) {
    let h = 0;
    for (let b of data) h = jbyte(h, b);
    return jmix(h);
}

export function rot(x, r) {
    return (x << r) | (x >>> (32 - r));
}

function block(k) {
    return Math.imul(rot(Math.imul(k, 0xcc9e2d51), 15), 0x1b873593);
}

function mix(h, k) {
    h = rot(h ^ block(k), 13);
    return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function fmix(h) {
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}

export function murmur(k, seed = 0) {
    return fmix(mix(seed, k) ^ 4);
}

export function mbytes(data, seed = 0) {
    let h = seed | 0;
    let i = 0;
    for (; i + 4 <= data.length; i += 4) {
        let k = data[i] | data[i + 1] << 8 | data[i + 2] << 16 | data[i + 3] << 24;
        h = mix(h, k);
    }

    // Остаток перемешивается как блок, без полного шага mix.
    if (i < data.length) {
        let k = 0;
        for (let j = 0; i + j < data.length; j++) k |= data[i + j] << (8 * j);
        h ^= block(k);
    }
    return fmix(h ^ data.length);
}

const utf8 = new TextEncoder();
export const jstring = s => jbytes(utf8.encode(s));
export const mstring = (s, seed = 0) => mbytes(utf8.encode(s), seed);

export const hashes = {
    Knuth: knuthhash,
    Jenkins: jenkins,
    MurmurHash3: murmur,
    "Knuth (слайд 29)": k => knuthhash(k, cslide)
};
