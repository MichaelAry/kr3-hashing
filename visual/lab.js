import { checkkey, hashes, knuth, mul, word } from "../src/hash.js";
import { distributions, keys } from "../src/data.js";
import { counts, popcount } from "../src/stats.js";
import { methods, names, table } from "../src/table.js";
import { esc, heat, plot, probes } from "./charts.js";

const el = id => document.getElementById(id);
const input = id => el(id).valueAsNumber;
const fmt = (n, digits = 3) => n.toLocaleString("ru", { maximumFractionDigits: digits });
const sources = ["constants", "comparison", "avalanche", "precision", "benchmark", "methods"];
const saved = {};
let sample, t, trace, worker;

function options(id, list, selected) {
    for (let [key, name] of list) el(id).add(new Option(name, key));
    if (selected) el(id).value = selected;
}

function safe(fn) {
    try {
        el("lab-status").textContent = "";
        fn();
    } catch (error) {
        el("lab-status").textContent = error.message;
    }
}

function params() {
    if (!el("params").reportValidity()) return null;
    let m = input("lab-m"), a = input("lab-a"), seed = input("lab-seed");
    let method = el("lab-method").value;
    let data = keys(input("lab-n"), el("lab-dist").value, seed);
    if (data.length > m && method !== "chain") throw RangeError("Для открытой адресации должно быть n ≤ m");
    return { m, a, seed, method, data };
}

function draw() {
    let path = trace?.path ?? [];
    let i = input("probe");
    let state = t.snapshot();
    let s = t.statistics();
    let shown = i < path.length ? trace.before : state;
    el("lab-diagram").innerHTML = probes(names[sample.method], shown, path, i);
    el("table-stats").textContent = `n = ${s.size} · α = ${fmt(s.alpha)} · эффективная α = ${fmt(s.effective)} · ` +
        (s.maxchain === null ? `макс. кластер ${s.cluster} · метки ${s.tombs}` : `макс. цепочка ${s.maxchain}`) +
        ` · первичные коллизии ${s.primary}`;
    el("probe-text").textContent = path.length ?
        `${i}/${path.length} · ${path.slice(0, i).join(" → ")}${i === path.length ? " · " + trace.result : ""}` : "Проб ещё нет";
    el("prev").disabled = i === 0;
    el("forward").disabled = i >= path.length;
    let lines = Object.entries(s.operations).filter(([, r]) => r.count).map(([name, r]) =>
        `${name} · ${r.count} операций · ${r.probes} проб · ${r.comparisons} сравнений`);
    for (let [i, v] of state.entries()) {
        let entries = Array.isArray(v) ? v : v ? [v] : [];
        lines.push(`${i} → ${entries.map(e => e === "deleted" ? "†" : e.key + ": " + e.value).join(", ") || "∅"}`);
    }
    el("table-state").textContent = lines.join("\n");
}

function setTrace(value) {
    trace = value;
    el("probe").max = trace?.path.length ?? 0;
    el("probe").value = trace?.path.length ? 1 : 0;
    draw();
}

function rebuild(p) {
    if (!p) return;
    if (worker) {
        worker.terminate();
        worker = null;
        el("pick-a").disabled = false;
        el("search-status").textContent = "";
    }
    let next = table(p.m, p.a, p.method);
    for (let k of p.data) next.insert(k, k);
    t = next;
    sample = p;
    setTrace(null);
}

function operation(event) {
    let k = input("op-key");
    checkkey(k, word - 1);
    let path = [];
    let before = t.snapshot();
    let result;
    switch (event.submitter?.value ?? "insert") {
        case "insert":
            result = t.insert(k, el("op-value").value, path) ? "Сохранён ключ " + k : "Таблица заполнена";
            break;
        case "search": {
            let v = t.search(k, path);
            result = v === undefined ? "Ключ отсутствует" : "Значение: " + v;
            break;
        }
        case "remove":
            result = t.remove(k, path) ? "Удалён ключ " + k : "Ключ отсутствует";
            break;
    }
    setTrace({ path, before, result });
}

function optimize() {
    let p = params();
    if (!p) return;
    let step = input("step"), limit = input("limit");
    if (!(step > 0) || !(p.a > 0 && p.a < 1)) throw RangeError("Проверьте шаг и константу a");
    let mode = el("algorithm").value;
    let current = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker = current;
    el("pick-a").disabled = true;
    el("search-status").textContent = "Идёт подбор…";
    function finish(error, res) {
        if (worker !== current) return;
        current.terminate();
        worker = null;
        el("pick-a").disabled = false;
        if (error) {
            el("search-status").textContent = error;
            return;
        }
        let { best, info, checked, history } = res;
        let base = counts(p.data, p.m, k => mul(k, p.m, knuth));
        el("lab-a").value = best.a;
        rebuild({ ...p, a: best.a });
        el("search-status").textContent = `a = ${best.a} · максимум ${base.max} → ${best.max} · пары ${base.collisions} → ${best.collisions} · нижняя граница ${info.lower} · оценок ${checked}`;
        el("search-plot").innerHTML = plot("Проверенные кандидаты", [{ name: "Максимум цепочки", kind: "dots",
            points: history.map(r => [r.a, r.max]) }], { xlabel: "Константа a", ylabel: "Максимум цепочки", ref: knuth });
    }
    current.onmessage = ({ data }) => finish(data.error, data.result);
    current.onerror = event => finish(event.message || "Ошибка Web Worker");
    current.postMessage({ keys: p.data, m: p.m, options: { mode, limit, seed: p.seed, step,
        rounds: Math.ceil(limit / 2) } });
}

function binary() {
    let k = input("word"), i = input("bit");
    checkkey(k, word - 1);
    checkkey(i, 31);
    let h = hashes[el("lab-hash").value];
    let mask = 1 << i, changed = (k ^ mask) >>> 0;
    let first = h(k), second = h(changed), diff = first ^ second;
    function bits(x, d) {
        let bytes = [];
        for (let b = 24; b >= 0; b -= 8) {
            let s = "";
            for (let j = b + 7; j >= b; j--) {
                let v = (x >>> j) & 1;
                s += ((d >>> j) & 1) ? "<mark>" + v + "</mark>" : v;
            }
            bytes.push("<span>" + s + "</span>");
        }
        return "<code>" + bytes.join("") + "</code>";
    }
    el("binary").innerHTML = `<div>k &nbsp; ${bits(k, mask)}</div><div>k′ &nbsp;${bits(changed, mask)}</div>
        <div>H(k) &nbsp; ${bits(first, diff)}</div><div>H(k′) ${bits(second, diff)}</div>
        <p class="note">Изменилось ${popcount(diff)} из 32 битов.</p>`;
}

function quality() {
    let list = saved.comparison?.rows.filter(r =>
        r.type === el("compare-dist").value && r.reduction === el("reduction").value);
    if (!list?.length) return;
    let body = list.map(r => `<tr><th scope="row">${esc(r.name)}</th><td>${fmt(r.q, 5)}</td><td>${fmt(r.qmin, 5)}</td>
        <td>${fmt(r.collisions, 0)}</td><td>${fmt(r.max, 0)}</td><td>${r.accepted ? "Да" : "Нет"}</td></tr>`).join("");
    el("lab-quality").innerHTML = `<p class="note">n = ${fmt(list[0].n, 0)}, m = ${fmt(list[0].m, 0)}.</p>
        <table><thead><tr><th>Функция</th><th>Q</th><th>Q min</th><th>Пары</th><th>Макс.</th><th>В диапазоне</th></tr></thead>
        <tbody>${body}</tbody></table>`;
}

function show(name, data) {
    if (name === "avalanche") {
        el("heat").innerHTML = data.rows.map(heat).join("");
        return;
    }
    if (name === "comparison") {
        quality();
        return;
    }
    let svg;
    if (name === "constants") {
        svg = plot("Сохранённые оценки около Кнута", [{ name: "Оценённые точки", kind: "dots",
            points: data.local.map(r => [(r.a - knuth) * 1e6, r.max]) }],
        { xlabel: "Отклонение от Кнута, ×10⁻⁶", ylabel: "Максимум цепочки", ref: 0 });
    } else if (name === "methods") {
        let m = data.cfg.methodSizes[0];
        let rows = data.rows.filter(r => r.m === m && r.alpha < 1);
        svg = plot("Неуспешный поиск · m = " + m, methods.map(method => ({
            name: names[method], points: rows.filter(r => r.method === method)
                .map(r => [r.actual, r.operations.miss.avgprobes])
        })), { xlabel: "Коэффициент заполнения", ylabel: "Среднее число проб" });
    } else if (name === "precision") {
        svg = plot("Расхождения Number и BigInt", [{ name: "Вещественный индекс",
            points: data.rows.map(r => [r.exp, 100 * r.bad / r.count]) }],
        { xlabel: "Порядок ключа (10ˣ)", ylabel: "%" });
    } else {
        let rows = data.rows.filter(r => r.kind === "H");
        svg = plot("Вычисление полного хэша", [{ name: "Медиана", kind: "bars",
            points: rows.map((r, i) => [i, r.median]) }],
        { x: [-0.5, rows.length - 0.5], y: [0, Math.max(...rows.map(r => r.median)) * 1.05],
            labels: rows.map(r => r.name), ylabel: "нс/ключ" });
    }
    let node = el("saved-" + name);
    if (!node) {
        node = document.createElement("div");
        node.id = "saved-" + name;
        el("saved-plots").append(node);
    }
    node.innerHTML = svg;
}

options("lab-method", Object.entries(names));
options("lab-dist", Object.entries(distributions), "step17");
options("compare-dist", Object.entries(distributions), "uniform");
options("lab-hash", Object.keys(hashes).map(name => [name, name]), "MurmurHash3");
el("lab-a").value = knuth;
for (let [id, handler] of [["params", () => rebuild(params())], ["operation", operation], ["search-a", optimize]]) {
    el(id).onsubmit = event => {
        event.preventDefault();
        safe(() => handler(event));
    };
}
el("reset-a").onclick = () => safe(() => {
    el("lab-a").value = knuth;
    rebuild(params());
});
el("empty").onclick = () => {
    t.clear();
    setTrace(null);
};
el("probe").oninput = draw;
for (let [id, d] of [["prev", -1], ["forward", 1]]) {
    el(id).onclick = () => {
        el("probe").value = input("probe") + d;
        draw();
    };
}
for (let id of ["lab-hash", "bit", "word"]) el(id).onchange = () => safe(binary);
for (let id of ["compare-dist", "reduction"]) el(id).onchange = () => safe(quality);
el("upload").onchange = async () => {
    for (let file of el("upload").files) {
        try {
            let name = file.name.replace(/\.json$/i, "");
            if (!sources.includes(name)) throw Error("Неизвестный тип результатов: " + name);
            let data = JSON.parse(await file.text());
            saved[name] = data;
            safe(() => show(name, data));
        } catch (error) {
            el("lab-status").textContent = error.message;
        }
    }
};
safe(() => {
    rebuild(params());
    binary();
});
for (let name of sources) {
    fetch("/results/" + name + ".json").then(r => {
        if (!r.ok) throw Error("Нет файла " + name + ".json");
        return r.json();
    }).then(data => {
        saved[name] ??= data;
        show(name, saved[name]);
    }).catch(error => { el("lab-status").textContent = error.message; });
}
