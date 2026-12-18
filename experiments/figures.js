import { distributions } from "../src/data.js";
import { knuth } from "../src/hash.js";
import { methods, names, table } from "../src/table.js";
import { colors, heat, plot, probes } from "../visual/charts.js";

const modeNames = { baseline: "Кнут", local: "Окрестность", random: "Случайный",
    adaptive: "Адаптивный", target: "Целевой", hybrid: "Гибрид" };
export { modeNames };

export function figures({ constants: c, comparison: q, avalanche: a, methods: t, benchmark: b, precision: p }) {
    let list = [];
    function add(id, title, series, opts) {
        list.push({ id, title, svg: plot(title, series, opts) });
    }
    function raw(id, title, svg) {
        list.push({ id, title, svg });
    }
    const hist = (name, data, kind = "bars") => ({ name, kind, points: data.map((v, i) => [i, v]) });
    const field = (name, data, x, y, kind = "line") => ({
        name, kind, points: data.map(row => [x(row), y(row)])
    });

    let { before, after } = c.chains;
    add("chains", "Распределение длин цепочек", [hist("Кнут", before), hist("Лучший кандидат", after)],
        { x: [-0.5, Math.max(before.length, after.length) - 0.5], xlabel: "Длина цепочки", ylabel: "Ячейки" });
    for (let [id, label, y] of [["local-max", "Максимум цепочки", r => r.max],
        ["local-pairs", "Пары коллизий", r => r.collisions]]) {
        add(id, label + " около Кнута", [field("2001 кандидат", c.local, r => (r.a - knuth) * 1e6, y, "dots")],
            { ref: 0, xlabel: "Отклонение от Кнута, ×10⁻⁶", ylabel: label });
    }
    let zoom = c.local.filter(r => Math.abs(r.a - knuth) <= 23 * c.cfg.step);
    add("local-zoom", "Ближайшие кандидаты к константе Кнута",
        [field("Оценённые точки", zoom, r => (r.a - knuth) * 1e6, r => r.max, "dots")],
        { ref: 0, xlabel: "Отклонение от Кнута, ×10⁻⁶", ylabel: "Максимум цепочки" });
    add("global", "Случайный поиск на (0; 1)",
        [field("Оценённые точки", c.global, r => r.a, r => r.max, "dots")],
        { x: [0, 1], ref: knuth, xlabel: "Константа a", ylabel: "Максимум цепочки" });
    let bestSteps = c.history.map((r, i) => [r.index, r.max, c.history[i + 1]?.index ?? c.cfg.budgets.at(-1)]);
    add("history", "Лучший максимум по ходу гибридного поиска",
        [{ name: "Лучший максимум к моменту оценки", kind: "step", points: bestSteps }],
        { xlabel: "Число оценок", ylabel: "Максимум цепочки", x: [1, c.cfg.budgets.at(-1)] });
    add("history-pairs", "Число пар у лучшего кандидата гибридного поиска",
        [{ name: "Лексикографически лучший", kind: "step", points: c.history.map((r, i) =>
            [r.index, r.collisions, c.history[i + 1]?.index ?? c.cfg.budgets.at(-1)]) }],
        { xlabel: "Число оценок", ylabel: "Пары коллизий", x: [1, c.cfg.budgets.at(-1)] });
    let modes = Object.keys(modeNames).slice(1);
    let at = c.cfg.budgets.at(-1);
    // Первая запись local — отдельная базовая серия из 2001 точки.
    let budgetRows = c.rows.slice(2);
    add("search-methods", "Сравнение методов при бюджете " + at, [{
        name: "Пары у лучшего кандидата", kind: "bars",
        points: modes.map((mode, i) => [i, budgetRows.find(r => r.mode === mode && r.limit === at).collisions])
    }], { x: [-0.5, modes.length - 0.5], labels: modes.map(k => modeNames[k]),
        y: [0, Math.max(...c.rows.map(r => r.collisions))], ylabel: "Пары коллизий" });
    add("budget", "Максимум цепочки и бюджет оценки", modes.map(mode =>
        field(modeNames[mode], budgetRows.filter(r => r.mode === mode), r => Math.log10(r.limit), r => r.max)),
    { xlabel: "log₁₀ бюджета", ylabel: "Максимум цепочки" });
    add("holdout", "Средний максимум на обучении и проверке",
        ["train", "test"].map(sample => ({ name: sample === "train" ? "Обучение" : "Проверка", kind: "bars",
            points: c.held.rows.filter(r => r.sample === sample).map((r, i) => [i, r.maxima.mean]) })),
        { x: [-0.5, 2.5], y: [0, Math.max(...c.held.rows.map(r => r.maxima.max))],
            labels: ["Кнут", "Один набор", "Несколько наборов"], ylabel: "Средний максимум" });

    let event = c.example;
    let unique = event.history.slice(1).map(r => [r.left.a, 4]);
    add("events", "Точки изменения при m = 5, K = [2, 3, 7]",
        [2, 3, 7].map((k, i) => ({ name: "k = " + k, kind: "dots",
            points: event.points.filter(e => e.k === k).map(e => [e.a, i + 1]) }))
            .concat({ name: "Объединение", kind: "dots", points: unique }),
        { x: [0, 1], y: [0, 5], xlabel: "a", ylabel: "Дорожка событий" });
    add("event-states", "Точные интервалы постоянства максимума цепочки", [{
        name: "Значение на [левая, правая)", kind: "step",
        points: event.history.map(r => [r.left.a, r.max, r.right.a]) }],
    { x: [0, 1], y: [0, 3], xlabel: "a", ylabel: "Максимум цепочки" });

    let move = c.movement;
    if (move) {
        let d = a => (a - move.edge) * 1e9;
        add("target", "Переход ключа " + move.k + " из ячейки " + move.from + " в " + move.to, [
            { name: "Исходная константа", kind: "dots", points: [[d(move.before.a), move.before.max]] },
            { name: "После перехода", kind: "dots", points: [[d(move.after.a), move.after.max]] }
        ], { ref: 0, xlabel: "Отклонение от границы, ×10⁻⁹", ylabel: "Пересчитанный максимум" });
    }
    for (let method of methods) {
        let t = table(7, knuth, method);
        for (let k of [3, 6, 11]) t.insert(k, k);
        let path = [];
        let state = t.snapshot();
        t.insert(16, 16, path);
        raw("scheme-" + method, names[method] + " · вставка 16", probes(names[method], state, path));
    }

    for (let m of t.cfg.methodSizes) {
        let rows = t.rows.filter(r => r.m === m && r.alpha < 1);
        for (let [op, name] of [["insert", "Вставка"], ["hit", "Успешный поиск"],
            ["miss", "Неуспешный поиск"], ["remove", "Удаление"]]) {
            for (let [type, y, unit] of [
                ["probes", r => r.operations[op].avgprobes, "Средние пробы"],
                ["time", r => r.time[op].median, "Медиана, нс/операцию"]
            ]) {
                let max = Math.max(...rows.map(y));
                let min = Math.min(...rows.map(y));
                let log = max / min > 15;
                add(`${type}-${op}-${m}`, `${name} · m = ${m}`, methods.map(method =>
                    field(names[method], rows.filter(r => r.method === method), r => r.actual, y)),
                { x: [0.09, 1], y: [log ? min * 0.85 : 0, max * 1.08], log,
                    xlabel: "Коэффициент заполнения перед удалением", ylabel: unit + (log ? ", лог. шкала" : "") });
            }
        }
        let chains = t.rows.filter(r => r.m === m && r.method === "chain");
        add("chains-load-" + m, "Длины цепочек при разной загрузке · m = " + m, [
            field("Максимум", chains, r => r.actual, r => r.maxchain),
            field("Средняя, включая пустые", chains, r => r.actual, r => r.actual)
        ], { xlabel: "Коэффициент заполнения", ylabel: "Длина цепочки" });
    }

    let types = Object.keys(distributions);
    let hashNames = ["Knuth", "Jenkins", "MurmurHash3", "Knuth (слайд 29)", "Knuth (Number)"];
    function pick(name, reduction, type) {
        return q.rows.find(r => r.name === name && r.type === type && r.reduction === reduction);
    }
    for (let [id, title, key] of [["quality","Коэффициент качества Q","q"],
        ["pairs","Пары коллизий индексов","collisions"], ["maximum","Максимальная длина цепочки","max"],
        ["variance","Дисперсия цепочек","variance"]]) {
        let s = hashNames.map((name, j) => ({ name, kind: "dots", points: types.map((type, i) =>
            [i + (j - 2) * 0.075, pick(name, j < 4 ? "scale" : "frac", type)[key]]) }));
        let all = s.flatMap(x => x.points.map(p => p[1]));
        add(id, title, s, { x: [-0.5, types.length - 0.5], labels: types.map(k => distributions[k]),
            y: [key === "q" ? Math.min(...all, 0.95) * 0.98 : 0, Math.max(...all, key === "q" ? 1.05 : 1) * 1.035],
            band: key === "q" ? [0.95, 1.05] : null, ylabel: title });
    }
    for (let type of ["sequence", "uniform", "times65536"]) {
        add("index-" + type, "Ключи по группам соседних ячеек · " + distributions[type],
            hashNames.slice(0, 3).map(name => hist(name, pick(name, "scale", type).bins, "line")),
            { xlabel: "Номер группы ячеек", ylabel: "Число ключей" });
    }
    for (let type of ["uniform", "times65536"]) {
        let s = ["scale", "mod"].map(reduction => ({ name: reduction, kind: "bars",
            points: hashNames.slice(0, 4).map((name, i) => [i, pick(name, reduction, type).q]) }));
        add("reduction-" + type, "Сокращение индекса · " + distributions[type], s,
            { x: [-0.5, 3.5], y: [0, Math.max(1.05, ...s.flatMap(x => x.points.map(p => p[1]))) * 1.05],
                labels: hashNames.slice(0, 4), ylabel: "Коэффициент Q", band: [0.95, 1.05] });
    }

    for (let [i, row] of a.rows.entries()) raw("sac-" + i, "Матрица SAC · " + row.name, heat(row));
    let sac = a.rows.map(r => r.name);
    for (let [id, title, key, upper] of [["avalanche", "Средний лавинный коэффициент", "a", 100],
        ["sac-mean", "Средняя абсолютная ошибка SAC", "error", 50],
        ["sac-max", "Максимальная ошибка SAC", "maxerror", 50]]) {
        add(id, title, [{ name: title, kind: "bars", points: a.rows.map((r, i) => [i, r[key] * 100]) }],
            { labels: sac, x: [-0.5, sac.length - 0.5], y: [0, upper], ylabel: key === "a" ? "%" : "п. п." });
    }
    for (let [key, title] of [["input", "Среднее по входным битам"], ["output", "Среднее по выходным битам"]]) {
        add("sac-" + key, title, a.rows.map(row => hist(row.name, row[key], "line")),
            { x: [0, 31], y: [0, 1], xlabel: "Бит (0 — младший)", ylabel: "Вероятность изменения" });
    }
    add("hamming", "Распределение расстояний Хэмминга",
        a.rows.map(row => hist(row.name, row.hist.map(n => n / (32 * row.n))))
            .concat({ ...hist("Бином. эталон", a.rows[0].binomial, "line"), color: "#283330" }),
        { x: [-0.5, 32.5], xlabel: "Изменившиеся биты из 32", ylabel: "Доля пар" });
    let hnames = b.rows.filter(r => r.kind === "индекс").map(r => r.name);
    add("speed", "Время вычисления хэша и индекса", ["H", "индекс"].map(kind => ({
        name: kind, kind: "bars", points: b.rows.filter(r => r.kind === kind).map(r => [hnames.indexOf(r.name), r.median])
    })), { labels: hnames, x: [-0.5, hnames.length - 0.5], ylabel: "Медиана, нс/ключ",
        y: [0, Math.max(...b.rows.map(r => r.median)) * 1.05] });
    add("precision", "Индексы, отличающиеся от точного BigInt", [
        field("floor(m · frac(ka))", p.rows, r => r.exp, r => 100 * r.bad / r.count),
        field("floor(m · k · a) mod m", p.rows, r => r.exp, r => 100 * r.altBad / r.count)
    ], { x: [3, 15], y: [0, 100], xlabel: "Порядок ключа (10ˣ)", ylabel: "Расхождения, %" });
    return list;
}
