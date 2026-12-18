import { checkkey, checkparams, knuth, mul, stepper } from "./hash.js";

export const methods = ["chain", "linear", "double"];
export const names = { chain: "Цепочки", linear: "Линейное", double: "Двойное" };
const empty = 0;
const used = 1;
const deleted = 2;

function counter() {
    return { count: 0, probes: 0, maxprobes: 0, comparisons: 0, maxcomparisons: 0 };
}

export function cluster(state) {
    let m = state.length;
    let start = state.findIndex(s => s !== used);
    if (start < 0) return m;
    let max = 0;
    let len = 0;
    for (let j = 1; j <= m; j++) {
        len = state[(start + j) % m] === used ? len + 1 : 0;
        if (len > max) max = len;
    }
    return max;
}

export function table(m, a = knuth, method = "chain", measure = true) {
    checkparams(m, a);
    if (m > 2 ** 24) throw new RangeError("Запрошена слишком большая таблица");
    if (!methods.includes(method)) throw new RangeError("Неизвестный метод");
    const chains = method === "chain";
    const cells = new Array(m).fill(null);
    const state = chains ? null : new Uint8Array(m);
    const step = method === "double" ? stepper(m) : () => 1;
    let size = 0;
    let tombs = 0;
    let primary = 0;
    let stats;
    let index, home, pos, found, wasused;

    function reset() {
        stats = { insert: counter(), hit: counter(), miss: counter(), remove: counter() };
        primary = 0;
    }
    reset();

    function record(op, probes, comparisons) {
        let s = stats[op];
        s.count++;
        s.probes += probes;
        s.comparisons += comparisons;
        s.maxprobes = Math.max(s.maxprobes, probes);
        s.maxcomparisons = Math.max(s.maxcomparisons, comparisons);
    }

    function locate(k, op, path) {
        checkkey(k);
        home = mul(k, m, a);
        index = home;
        pos = -1;
        found = false;
        let probes = 1;
        let comparisons = 0;
        if (chains) {
            let chain = cells[home];
            wasused = chain !== null;
            if (path) path.push(home);
            if (chain) {
                for (let i = 0; i < chain.length; i++) {
                    comparisons++;
                    if (chain[i].key === k) {
                        pos = i;
                        found = true;
                        break;
                    }
                }
            }
        } else {
            let first = -1;
            let s = step(k);
            wasused = state[home] === used;
            for (let i = 0; i < m; i++) {
                probes = i + 1;
                if (path) path.push(index);
                if (state[index] === empty) {
                    if (first < 0) first = index;
                    break;
                }
                if (state[index] === deleted) {
                    if (first < 0) first = index;
                } else {
                    comparisons++;
                    if (cells[index].key === k) {
                        found = true;
                        break;
                    }
                }
                index += s;
                if (index >= m) index -= m;
            }
            if (!found) index = first;
        }
        if (measure && op) record(op === "search" ? (found ? "hit" : "miss") : op, probes, comparisons);
    }

    function insert(key, value, path) {
        locate(key, "insert", path);
        if (found) {
            let entry = chains ? cells[home][pos] : cells[index];
            entry.value = value;
            return true;
        }
        if (index < 0) return false;
        if (measure && wasused) primary++;
        let entry = { key, value };
        if (chains) {
            if (!cells[home]) cells[home] = [];
            cells[home].push(entry);
        } else {
            if (state[index] === deleted) tombs--;
            cells[index] = entry;
            state[index] = used;
        }
        size++;
        return true;
    }

    function search(k, path) {
        locate(k, "search", path);
        return found ? (chains ? cells[home][pos] : cells[index]).value : undefined;
    }

    function has(k) {
        locate(k);
        return found;
    }

    function remove(k, path) {
        locate(k, "remove", path);
        if (!found) return false;
        if (chains) {
            cells[home].splice(pos, 1);
            if (cells[home].length === 0) cells[home] = null;
        } else {
            cells[index] = null;
            state[index] = deleted;
            tombs++;
        }
        size--;
        return true;
    }

    function clear() {
        cells.fill(null);
        if (state) state.fill(empty);
        size = tombs = 0;
        reset();
    }

    function snapshot() {
        let out = [];
        for (let i = 0; i < m; i++) {
            if (chains) out.push(cells[i]?.map(e => ({ ...e })) ?? []);
            else out.push(state[i] === deleted ? "deleted" : cells[i] ? { ...cells[i] } : null);
        }
        return out;
    }

    function statistics() {
        let maxchain = 0;
        let occupied = 0;
        let lengths = chains ? new Uint32Array(m) : null;
        if (chains) {
            for (let i = 0; i < m; i++) {
                let b = cells[i]?.length ?? 0;
                lengths[i] = b;
                if (b) occupied++;
                if (b > maxchain) maxchain = b;
            }
        } else occupied = size;
        let operations = {};
        let probes = 0;
        let count = 0;
        let maxprobes = 0;
        for (let op of Object.keys(stats)) {
            let s = stats[op];
            operations[op] = { ...s, avgprobes: s.count ? s.probes / s.count : null,
                avgcomparisons: s.count ? s.comparisons / s.count : null };
            count += s.count;
            probes += s.probes;
            maxprobes = Math.max(maxprobes, s.maxprobes);
        }
        return { size, m, alpha: size / m, effective: (size + tombs) / m, occupied,
            tombs, primary, probes, avgprobes: count ? probes / count : null, maxprobes,
            maxchain: chains ? maxchain : null, lengths, cluster: chains ? null : cluster(state), operations };
    }

    return { insert, search, has, remove, clear, snapshot, statistics, reset,
        get size() { return size; } };
}
