import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { cpus, arch, platform, release } from "node:os";
import { parseArgs } from "node:util";
import { hash, knuth } from "../src/hash.js";
import { methods, names, table } from "../src/table.js";
import { constants, comparison, avalRuns, precision } from "./studies.js";
import { hashRuns, memoryRuns, methodRuns, ops } from "./measure.js";

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    quick: { type: "boolean" }, extended: { type: "boolean" },
    n: { type: "string" }, m: { type: "string" }, seed: { type: "string" },
    upper: { type: "string" }, "chain-n": { type: "string" }, "chain-m": { type: "string" },
    "method-sizes": { type: "string" }, "avalanche-n": { type: "string" },
    "bench-n": { type: "string" }, limit: { type: "string" }, step: { type: "string" },
    train: { type: "string" }, holdout: { type: "string" }, "train-limit": { type: "string" },
    warm: { type: "string" }, repeats: { type: "string" }, out: { type: "string" }
} });

if (values.quick && values.extended) throw Error("Выберите один режим");
const mode = positionals[0] ?? "all";
const q = values.quick;
const x = values.extended;
const cfg = { n: q ? 1000 : x ? 100000 : 10000, m: q ? 2048 : x ? 131072 : 16384, seed: 42,
    upper: 1000000, chainN: q ? 1000 : x ? 100000 : 10000, chainM: q ? 100 : x ? 10000 : 1000,
    avalancheN: q ? 1000 : x ? 100000 : 10000, benchN: q ? 30000 : 400000,
    methodSizes: q ? [101, 128] : x ? [8191, 8192] : [1009, 1024],
    budgets: q ? [100, 1000] : [100, 1000, 10000], step: 0.000001,
    train: 10, holdout: 30, trainLimit: q ? 150 : 1000, warm: q ? 3 : 5, repeats: q ? 5 : 10 };

for (let key of ["n", "m", "seed", "upper", "chainN", "chainM", "avalancheN", "benchN",
    "step", "train", "holdout", "trainLimit", "warm", "repeats", "methodSizes", "budgets"]) {
    let flag = key === "budgets" ? "limit" : key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    if (values[flag] === undefined) continue;
    if (Array.isArray(cfg[key])) {
        cfg[key] = [...new Set(values[flag].split(",").map(Number))].sort((a, b) => a - b);
        if (cfg[key].some(n => !Number.isSafeInteger(n) || n < 2)) throw Error("Некорректный " + flag);
    } else {
        let n = Number(values[flag]);
        if (!Number.isFinite(n) || n < 0 || (key !== "step" && !Number.isSafeInteger(n)) ||
            (n === 0 && !["seed", "warm"].includes(key))) throw Error("Некорректный " + flag);
        cfg[key] = n;
    }
}
if (cfg.seed >= 2 ** 32 || cfg.methodSizes.some(m => m < 10) || cfg.train > 100 || cfg.holdout > 100) {
    throw Error("seed должен быть uint32, размеры таблиц ≥ 10, число наборов ≤ 100");
}

const out = values.out ?? (q ? "results/quick" : x ? "results/extended" : "results");

function csv(name, rows) {
    if (!rows.length) return;
    let fields = Object.keys(rows[0]);
    function cell(x) {
        if (x == null) return "";
        return typeof x === "string" ? '"' + x.replaceAll('"', '""') + '"' : String(x);
    }
    let lines = [fields.join(",")];
    for (let row of rows) lines.push(fields.map(key => cell(row[key])).join(","));
    writeFileSync(out + "/tables/" + name + ".csv", lines.join("\n") + "\n");
}

function scalar(row) {
    return Object.fromEntries(Object.entries(row).filter(([, value]) => value === null || typeof value !== "object"));
}

let os = platform();
if (os === "linux") {
    try {
        os = readFileSync("/etc/os-release", "utf8").match(/^PRETTY_NAME="?([^"\n]+)/m)?.[1] ?? os;
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
}
const machine = { node: process.version, os, arch: arch(), kernel: release(), cpu: cpus()[0]?.model };

function save(name, data) {
    mkdirSync(out + "/tables", { recursive: true });
    writeFileSync(out + "/" + name + ".json", JSON.stringify({ cfg, machine, ...data }) + "\n");
    console.log("Сохранено", out + "/" + name + ".json");
    if (data.rows) csv(name, data.rows.map(scalar));
    if (name === "constants") {
        csv("local", data.local);
        csv("global", data.global);
        csv("integer", data.integer.rows);
        csv("holdout", data.held.rows.map(row => ({ ...scalar(row),
            ...Object.fromEntries(Object.entries(row.maxima).map(([k, v]) => ["max_" + k, v])),
            pairsMean: row.pairs.mean })));
    }
    if (name === "avalanche") {
        let cells = [];
        for (let row of data.rows) {
            for (let i = 0; i < 32; i++) {
                for (let j = 0; j < 32; j++) cells.push({ name: row.name, i, j, p: row.matrix[i][j] });
            }
        }
        csv("sac", cells);
    }
    if (name === "methods") {
        let operations = [];
        for (let row of data.rows) {
            for (let op of ops) operations.push({ ...scalar(row), op, ...row.operations[op], ...row.time[op],
                instrumentedMedian: row.instrumented[op].median });
        }
        csv("operations", operations);
    }
    if (name === "benchmark") csv("memory", data.memory.rows.map(row => ({
        ...scalar(row), heapMedian: row.heap.median, buffersMedian: row.buffers.median })));
}

switch (mode) {
    case "demo":
        for (let method of methods) {
            let t = table(7, knuth, method);
            for (let k of [3, 6, 11]) {
                let path = [];
                t.insert(k, k, path);
                console.log(names[method], "ключ", k, "пробы", path.join(" → "));
            }
            console.log(t.snapshot());
        }
        console.log("Пример h(10, 5, 0.6) =", hash(10, 5, 0.6));
        break;
    case "all":
    case "constants":
    case "comparison":
    case "avalanche":
    case "bench":
        if (mode === "all" || mode === "constants") save("constants", constants(cfg));
        if (mode === "all" || mode === "comparison") save("comparison", comparison(cfg));
        if (mode === "all" || mode === "avalanche") save("avalanche", avalRuns(cfg));
        if (mode === "all" || mode === "comparison") save("precision", precision(cfg));
        if (mode === "all" || mode === "bench") {
            save("benchmark", { rows: hashRuns(cfg), memory: memoryRuns(cfg.seed) });
            save("methods", methodRuns(cfg));
        }
        if (mode === "all") {
            const { report } = await import("./report.js");
            report(out);
        }
        break;
    default:
        throw Error("Неизвестный режим " + mode);
}
