import { jenkins, knuth, knuthhash, mul, murmur, scale } from "../src/hash.js";
import { distributions, keys } from "../src/data.js";
import { avalanche, counts, histogram, quality } from "../src/stats.js";
import { table } from "../src/table.js";
import { compare } from "../src/optimize.js";
import { esc, heat, plot, probes } from "./charts.js";

const el = id => document.getElementById(id);
const number = id => el(id).valueAsNumber;
const format = (value, digits = 0) => value.toLocaleString("ru", { maximumFractionDigits: digits });
const seed = 42;
const step = 0.000001;
const rounds = 1000;
const methods = {
    chain: "Цепочки переполнения",
    linear: "Линейное зондирование",
    double: "Двойное хэширование"
};
let sample;
let selected;
let worker;

function drawTable() {
    const { m, data } = sample;
    const method = el("method").value;
    const a = el("constant").value === "best" ? selected.a : knuth;
    const insertion = el("insertion");
    if (!insertion.reportValidity()) return;

    const index = insertion.valueAsNumber - 1;
    const key = data[index];
    const hashTable = table(m, a, method, false);
    const path = [];
    let inserted = false;
    for (const [i, k] of data.entries()) {
        if (i === index) {
            inserted = hashTable.insert(k, k, path);
        } else if (method === "chain" || hashTable.size < m) {
            hashTable.insert(k, k);
        }
    }

    el("diagram").innerHTML = probes(methods[method], hashTable.snapshot(), path);
    const result = inserted ? `Ячейка ${path.at(-1)}` : "Не вставлен, таблица заполнена";
    el("trace").textContent = `Ключ ${key} · Путь вставки ${path.join(" → ")} · ${result}`;
    el("table-summary").textContent = `Таблица после заполнения · Сохранено ${format(hashTable.size)} из ${format(data.length)} · a = ${format(a, 17)}`;
}

function showSweep(history) {
    const baseline = history[0];
    selected = baseline;
    for (const candidate of history) {
        if (compare(candidate, selected) < 0) selected = candidate;
    }

    el("opt-results").innerHTML = [
        ["Кнута", baseline],
        ["Подобранная", selected]
    ].map(([label, row]) => `<tr><th scope="row">${label}</th><td>${format(row.a, 17)}</td><td>${row.max}</td></tr>`).join("");
    const difference = baseline.max - selected.max;
    el("opt-summary").textContent = difference > 0
        ? `На этом наборе максимум уменьшился с ${baseline.max} до ${selected.max}.`
        : selected.collisions < baseline.collisions
            ? `Максимум сохранился, число пар коллизий уменьшилось с ${baseline.collisions} до ${selected.collisions}.`
            : "В проверенной окрестности минимум достигнут на константе Кнута.";
    const offset = a => Math.round((a - knuth) / step);
    el("optplot").innerHTML = plot("Перебор в окрестности Кнута", [
        { name: "Проверенные значения", kind: "dots", points: history.map(({ a, max }) => [offset(a), max]) },
        { name: "Выбранное a", kind: "dots", points: [[offset(selected.a), selected.max]], radius: 5 }
    ], { width: 580, xlabel: "Смещение относительно Кнута, шагов", ylabel: "Максимальная длина цепочки", ref: 0 });
    drawChainHistogram(baseline.a, selected.a);
    el("chain-histogram-section").hidden = false;
    el("constant").options[1].disabled = false;
    el("experiment").hidden = false;
    el("status").textContent = "";
}

function drawChainHistogram(baseline, best) {
    const { m, data } = sample;
    const lengths = new Uint32Array(m);
    const frequencies = [baseline, best].map(a => {
        counts(data, m, key => mul(key, m, a), lengths);
        return histogram(lengths);
    });
    const categories = [0];
    const maxLength = Math.max(...frequencies.map(freq => freq.length)) - 1;
    for (let length = 1; length <= maxLength; length++) {
        if (frequencies.some(freq => freq[length])) categories.push(length);
    }
    const series = ["Кнута", "Подобранная"].map((name, i) => ({
        name, kind: "bars", points: categories.map((length, j) => [j, frequencies[i][length] ?? 0])
    }));
    el("chain-histogram").innerHTML = plot("Частоты по длинам цепочек", series, {
        width: Math.max(580, categories.length * 30 + 100),
        labels: categories.map(String), x: [-0.5, categories.length - 0.5],
        y: [0, Math.max(...series.flatMap(item => item.points.map(([, count]) => count)))],
        ylabel: "Число ячеек"
    });
}

function drawInsertionCost() {
    const { m, data } = sample;
    const a = el("constant").value === "best" ? selected.a : knuth;
    const limit = Math.min(m, data.length);
    const batchSize = Math.ceil(m / 20);
    const series = Object.entries(methods).map(([method, name]) => {
        const hashTable = table(m, a, method);
        const points = [];
        for (let start = 0; start < limit; start += batchSize) {
            const end = Math.min(start + batchSize, limit);
            for (let i = start; i < end; i++) hashTable.insert(data[i], data[i]);
            const batch = hashTable.statistics().operations.insert;
            const meanLoad = 100 * (start + end - 1) / (2 * m);
            points.push([meanLoad, method === "chain" ? batch.avgcomparisons : batch.avgprobes]);
            hashTable.reset();
        }
        return { name, points };
    });
    const axes = { width: 540, x: [0, 100], xlabel: "Заполнение перед вставкой, %" };
    el("insertion-probes").innerHTML = plot("Открытая адресация", series.slice(1), {
        ...axes, ylabel: "Среднее число проверенных ячеек"
    });
    el("insertion-comparisons").innerHTML = plot("Цепочки переполнения", series.slice(0, 1), {
        ...axes, ylabel: "Среднее число сравнений ключей"
    });
    el("insertion-sample").textContent =
        `Первые ${format(limit)} ключей выбранного набора при a = ${format(a, 17)}. Точки показывают среднее по группам до ${format(batchSize)} вставок.`;
}

function runExperiment() {
    worker?.terminate();
    const m = number("m");
    const data = keys(number("n"), el("distribution").value, seed);
    sample = { m, data };
    selected = null;
    el("constant").value = "knuth";
    el("constant").options[1].disabled = true;
    el("insertion").max = data.length;
    el("insertion").value = data.length;
    el("experiment").hidden = true;
    el("chain-histogram-section").hidden = true;
    el("status").textContent = "Вычисляем длины цепочек…";
    drawTable();
    drawInsertionCost();

    const current = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker = current;
    function finish(error, history) {
        if (worker !== current) return;
        current.terminate();
        worker = null;
        if (error) el("status").textContent = error;
        else showSweep(history);
    }
    current.onmessage = ({ data: { error, result } }) => finish(error, result?.history);
    current.onerror = event => finish(event.message || "Не удалось выполнить вычисление.");
    current.postMessage({ keys: data, m, options: { mode: "local", limit: 2 * rounds + 1, rounds, step, stop: false, seed } });
}

function compareHashes() {
    const n = 10000;
    const m = 16384;
    const data = keys(n, "uniform", seed);
    el("comparison-sample").textContent =
        `Общая выборка · ${format(n)} случайных 32-битных ключей · ${format(m)} ячеек · seed ${seed}`;
    const hashes = [
        ["MurmurHash3 x86_32", murmur],
        ["Мультипликативный хэш Кнута", knuthhash],
        ["Дженкинс One-at-a-Time", jenkins]
    ];
    const bucketSizes = new Uint32Array(m);
    const rows = hashes.map(([name, hash]) => {
        counts(data, m, key => scale(hash(key), m), bucketSizes);
        const { a, matrix } = avalanche(data, hash);
        return { name, q: quality(bucketSizes, n), a, matrix };
    });
    el("quality").innerHTML = rows.map(({ name, q }) => `<tr>
        <th scope="row">${esc(name)}</th><td>${format(q, 4)}</td><td>${q >= 0.95 && q <= 1.05 ? "Да" : "Нет"}</td></tr>`).join("");
    el("avalanche").innerHTML = rows.map(({ name, a }) => `<div class="bar-row">
        <div class="bar-label"><span>${esc(name)}</span><strong>${format(100 * a, 2)}%</strong></div>
        <div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${100 * a}%"></div></div>
    </div>`).join("");
    el("sac-maps").innerHTML = rows.map(heat).join("");
}

for (const button of document.querySelectorAll("[data-page]")) {
    button.addEventListener("click", () => {
        for (const other of document.querySelectorAll("[data-page]")) {
            other.classList.toggle("active", other === button);
            other.setAttribute("aria-pressed", other === button);
            el(other.dataset.page).hidden = other !== button;
        }
    });
}
for (const [key, name] of Object.entries(methods)) el("method").add(new Option(name, key));
for (const key of ["step17", "sequence", "uniform", "limited", "times256"]) {
    el("distribution").add(new Option(distributions[key], key));
}
el("settings").addEventListener("submit", event => {
    event.preventDefault();
    runExperiment();
});
for (const id of ["method", "constant", "insertion"]) {
    el(id).addEventListener("change", drawTable);
}
el("constant").addEventListener("change", drawInsertionCost);
el("sweep").textContent = `Проверяем ${format(2 * rounds + 1)} значений по формуле a = (√5 − 1) / 2 + i · ${format(step, 6)}, где i меняется от −${format(rounds)} до ${format(rounds)}.`;
runExperiment();
compareHashes();
