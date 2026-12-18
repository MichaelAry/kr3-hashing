import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { distributions } from "../src/data.js";
import { hashes } from "../src/hash.js";
import { popcount } from "../src/stats.js";
import { names } from "../src/table.js";
import { esc } from "../visual/charts.js";
import { figures, modeNames } from "./figures.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const fmt = (x, digits = 3) => typeof x === "number" ?
    x.toLocaleString("ru", { maximumFractionDigits: digits }) : x ?? "—";
const pct = (x, digits = 3) => fmt(x * 100, digits);
const yes = x => x ? "да" : "нет";

export function report(out = "results") {
    const dir = resolve(out);
    const main = dir === resolve(root, "results");
    const mdfile = main ? join(root, "docs/report.md") : join(dir, "report.md");
    const prefix = relative(dirname(mdfile), dir).replaceAll("\\", "/") || ".";
    const sourcePath = file => relative(dirname(mdfile), join(root, "docs", file)).replaceAll("\\", "/");
    const data = {};
    for (let name of ["constants", "comparison", "avalanche", "precision", "methods", "benchmark"]) {
        data[name] = JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));
    }
    const { constants: c, comparison: q, avalanche: a, precision: p, methods: t, benchmark: b } = data;
    const charts = figures(data);
    mkdirSync(join(dir, "charts"), { recursive: true });
    for (let item of charts) writeFileSync(join(dir, "charts", item.id + ".svg"), item.svg + "\n");

    let md = [];
    let html = [];
    let headings = [];
    function title(level, text) {
        let id = "part-" + headings.length;
        if (level <= 2) headings.push({ text, id, level });
        md.push("#".repeat(level) + " " + text);
        html.push(`<h${level}${level <= 2 ? ' id="' + id + '"' : ""}>${esc(text)}</h${level}>`);
    }
    function para(text) {
        md.push(text);
        html.push("<p>" + esc(text) + "</p>");
    }
    function rows(headers, body) {
        const pipe = items => "| " + items.map(v => String(v ?? "—").replaceAll("|", "\\|")).join(" | ") + " |";
        md.push([pipe(headers), pipe(headers.map(() => "---")), ...body.map(pipe)].join("\n"));
        html.push('<div class="scroll"><table><thead><tr>' + headers.map(v => "<th>" + esc(v) + "</th>").join("") +
            "</tr></thead><tbody>" + body.map(row => "<tr>" + row.map(v => "<td>" + esc(v) + "</td>").join("") +
            "</tr>").join("") + "</tbody></table></div>");
    }
    function link(label, url, local = url) {
        md.push(`- [${label}](${local})`);
        html.push(`<p><a href="${esc(url)}">${esc(label)}</a></p>`);
    }
    function image(id) {
        let chart = charts.find(x => x.id === id);
        if (!chart) return;
        md.push(`![${chart.title}](${prefix}/charts/${id}.svg)`);
        html.push(`<figure>${chart.svg}</figure>`);
    }
    function slide(n, caption) {
        let file = "slide-" + n + ".png";
        let buf = readFileSync(join(root, "docs", file)).toString("base64");
        md.push(`![${caption}](${sourcePath(file)})`);
        html.push(`<figure><img alt="${esc(caption)}" src="data:image/png;base64,${buf}"><figcaption>${esc(caption)}</figcaption></figure>`);
    }

    title(1, "Контрольная работа № 3. Хэширование");
    title(2, "1. Цель работы");
    para("Исследовать распределение начальных индексов, разрешение коллизий и лавинное перемешивание, измерив эти свойства на воспроизводимых данных.");
    title(2, "2. Постановка задачи");
    para("Реализовать хэширование умножением, три способа разрешения коллизий и автоматический подбор константы. Сравнить Кнута, Jenkins One-at-a-Time и MurmurHash3 x86_32 по распределению, Q, SAC, численной точности и времени.");
    title(2, "3. Теоретические сведения");
    para("Полный хэш H — 32-битное слово, h — начальный индекс из [0, m). Число пар коллизий C суммирует b(b−1)/2 по ячейкам. Разность между длиной максимальной цепочки и ceil(n/m) показывает, насколько результат далёк от доказуемой нижней границы.");
    link("Теоретические выводы и ручные примеры", "../docs/theory.md", sourcePath("theory.md"));
    title(2, "4. Задание 1. Мультипликативное хэширование");
    title(3, "4.1–4.4. Индекс и разрешение коллизий");
    para("h(k) = floor(m·frac(ka)). Цепочки сохраняют пары в ячейке h. Линейное зондирование прибавляет 1, двойное — один раз рассчитанный шаг, взаимно простой с m. Обе схемы ограничены m пробами. Tombstone сохраняет достижимость ранее вставленных ключей после удаления.");
    for (let method of ["chain", "linear", "double"]) image("scheme-" + method);
    title(3, "4.5–4.6. Подбор константы");
    para("Цель — лексикографически минимизировать (максимум цепочки, число пар). Хэш ключа меняется на границах j/(mk). Адаптивный поиск делит шаг, сохраняет восемь лучших кандидатов и выполняет глобальные рестарты. Целевой поиск проверяет границы ключей в перегруженных цепочках, учитывает представимость Number и заново оценивает все ключи. Гибрид добавляет кандидатов между резонансами часто встречающихся разностей.");
    image("events");
    image("event-states");
    if (c.movement) {
        const mv = c.movement;
        para(`Для ключа ${mv.k} у границы ${mv.edge} индекс изменился ${mv.from} → ${mv.to}. При переходе от ${mv.before.a} к ${mv.after.a} максимум по всем ключам изменился ${mv.before.max} → ${mv.after.max}, пары ${mv.before.collisions} → ${mv.after.collisions}.`);
        image("target");
    }
    title(3, "4.7. Протокол измерения");
    const { node, os, arch, cpu, kernel } = b.machine;
    para(`Среда замера — Node.js ${node}, ${os}, ${arch}, ${cpu}, ядро ${kernel}. Замеряли медиану каждого полного прохода после ${b.cfg.warm} прогревов, сохраняли ${b.cfg.repeats} повторов. Время операций в нс/операцию; генерация, подготовка порядка, статистические снимки и сохранение вынесены за границы таймера. Порядок методов в повторах циклически сдвигался. Инструментированные и обычные проходы выполнялись отдельно.`);
    para(`Подбор использует n = ${c.info.n}, m = ${c.info.m}, seed = ${c.cfg.seed} и ключи до ${c.cfg.upper}. Пробы методов сравниваются при одинаковом порядке вставки, одинаковых запросах и Кнуте. Удаляется первая четверть вставленных записей в перемешанном порядке. Временная серия полных хэшей использует ${b.cfg.benchN} ключей на проход и контрольную сумму.`);
    title(3, "4.8. Результаты подбора и точный эталон");
    rows(["Метод", "Бюджет", "a", "Макс.", "Пары", "Дисп.", "До границы M / C", "Δ, %", "Оценки", "Хэши", "Итерации", "мс", "Оптимум M"],
        c.rows.map(r => [modeNames[r.mode], r.limit, r.a, r.max, r.collisions, fmt(r.variance), r.gap + " / " + r.pairGap,
            fmt(r.improvement), r.checked, r.hashes, r.iterations, fmt(r.elapsed, 2), yes(r.proven)]));
    for (let id of ["chains", "local-max", "local-pairs", "local-zoom", "global", "history", "history-pairs",
        "search-methods", "budget"]) image(id);
    rows(["K", "m", "События / группы", "Хэши", "Точный M / C", "Интервал a", "Number", "Прибл. M / C",
        "Хэши прибл.", "Точный мс", "Прибл. мс", "Окрестность M / C"],
    c.cases.map(x => [x.keys.join(", "), x.m, x.exact.events + " / " + x.exact.groups, x.exact.hashes,
        x.exact.best.max + " / " + x.exact.best.collisions,
        x.exact.interval.map(r => r.p + "/" + r.q).join(" … "), yes(x.exact.matches),
        x.approximate.max + " / " + x.approximate.collisions, x.approxHashes,
        fmt(x.exact.elapsed, 4), fmt(x.approxMs, 4),
        x.intervalOnly.best.max + " / " + x.intervalOnly.best.collisions]));
    para("Точный событийный результат доказывает минимум обоих критериев на исследованном рациональном интервале. Узкое окно в таблице — [0.617; 0.619). Сетка на графиках показана точками, ступени по всему интервалу строятся только для точного малого примера.");
    rows(["Ключи", "НОД ключей", "НОД разностей", "Частые разности d×частота", "Кнут M", "Подбор M"],
        c.structures.map(r => [distributions[r.type], r.info.divisor, r.info.diffdiv,
            r.info.frequent.slice(0, 3).map(([d, n]) => d + "×" + n).join(", "), r.start.max, r.best.max]));
    para("Пример резонанса. k равны 10, 20, 30, 40, 50, размер m = 11. При 3/5 все произведения целые в точной арифметике. Возмущения порядка 10⁻⁶ по обе стороны всё ещё оставляют ключи в одной ячейке во взятом примере.");
    rows(["a", "Индексы в порядке ключей", "Макс.", "Пары"], c.resonance.map(r =>
        [r.a, r.indices.join(", "), r.max, r.collisions]));
    para(`Дискретный эксперимент проверил ${c.integer.rows.length} нечётных множителей вокруг 2654435769. Победитель C = ${c.integer.best.c}, максимум ${c.integer.baseline.max} → ${c.integer.best.max}, число пар ${c.integer.baseline.collisions} → ${c.integer.best.collisions}. Это отдельная дискретная задача, в которой индекс получается сокращением полного слова.`);
    title(3, "4.9. Проверка переноса и сравнение таблиц");
    para(`Для переноса использованы ${c.cfg.train} обучающих и ${c.cfg.holdout} проверочных наборов, каждый n = ${c.held.n}, m = ${c.held.m}. Начальные состояния перемешивает MurmurHash3, параметры фиксируются до оценки проверочной группы. Для нескольких наборов минимизируется средний максимум, затем среднее число пар. Победа, проигрыш и ничья считаются по максимуму.`);
    rows(["Группа", "Подбор", "a", "Средний M", "Медиана", "Мин.", "Макс.", "σ", "Средние пары", "Победы / поражения / ничьи"],
        c.held.rows.map(r => [r.sample === "train" ? "Обучение" : "Проверка", r.name, r.a, fmt(r.maxima.mean),
            r.maxima.median, r.maxima.min, r.maxima.max, fmt(r.maxima.std), fmt(r.pairs.mean), `${r.wins} / ${r.losses} / ${r.ties}`]));
    image("holdout");
    let loads = t.rows.filter(r => r.alpha === 0.5 || r.alpha === 0.99 || r.alpha === 10);
    rows(["m", "Метод", "α", "Нач. повторы / занято при вставке", "Макс. цепь / кластер", "Ср. пробы попад.", "Ср. пробы пром.",
        "Ср. сравнения попад. / пром.", "Проб пром. после удаления", "Метки", "Живая / эффективная α", "Вставка / попад. / пром. / удаление, нс"],
    loads.map(r => [r.m, names[r.method], fmt(r.actual), `${r.initial} / ${r.primary}`, r.maxchain ?? r.cluster,
        fmt(r.operations.hit.avgprobes), fmt(r.operations.miss.avgprobes),
        `${fmt(r.operations.hit.avgcomparisons)} / ${fmt(r.operations.miss.avgcomparisons)}`, fmt(r.missAfterDelete),
        r.tombs, fmt(r.active) + " / " + fmt(r.effective), Object.values(r.time).map(s => fmt(s.median, 1)).join(" / ")]));
    for (let chart of charts) {
        if (/^(probes-|time-|chains-load-)/.test(chart.id)) image(chart.id);
    }
    if (b.memory.available) {
        rows(["Метод", "m", "n", "Медиана heap, байты", "Медиана ArrayBuffer, байты", "Точный размер состояний, байты"],
            b.memory.rows.map(r => [names[r.method], r.m, r.n, fmt(r.heap.median, 0), fmt(r.buffers.median, 0), r.stateBytes]));
        para("Замер памяти выполнен отдельно по разности process.memoryUsage до и после удержания нескольких таблиц с принудительной сборкой мусора. Heap включает представление массива и объектов V8, ArrayBuffer выделен отдельно. Разности зависят от состояния GC и рантайма.");
    }

    title(2, "5. Задание 2. Сравнение хэш-функций");
    title(3, "5.1–5.5. Функции, качество и коллизии");
    para(`Кнут умножает слово на нечётное число, Jenkins обрабатывает байты по одному, MurmurHash3 x86_32 обрабатывает 4-байтовые little-endian блоки с seed = 0. В основном опыте используется n = ${q.cfg.n}, m = ${q.cfg.m}, seed = ${q.cfg.seed}. Структурные ограничения отдельных наборов отражены в их фактическом n.`);
    para("Q = (n + C)/(n + n(n−1)/(2m)). Эквивалентная формула через длины цепочек проверяется при каждом сравнении. Зона 0,95–1,05 измеряет близость к ожидаемому числу сравнений в независимой равномерной модели. При Q < 0,95 фактических пар меньше этого ожидаемого количества.");
    rows(["Данные", "Функция", "n", "Q", "В зоне", "Q min", "Пары / ожидание", "Макс.", "Повторы индекса", "Пустые / ожидание", "Дисп.", "Полные пары"],
        q.rows.filter(r => r.reduction !== "mod").map(r => [distributions[r.type], r.name, r.n, fmt(r.q, 5),
            yes(r.accepted), fmt(r.qmin, 5), r.collisions + " / " + fmt(r.expectedPairs, 1), r.max,
            r.collisioninserts, r.empty + " / " + fmt(r.expectedEmpty, 1), fmt(r.variance, 5), r.fullPairs]));
    for (let chart of charts) {
        if (/^(quality$|pairs$|maximum$|variance$|index-|reduction-)/.test(chart.id)) image(chart.id);
    }
    title(3, "5.6–5.7. Лавинный коэффициент и матрица SAC");
    para(`На функцию взято ${a.cfg.avalancheN} ключей, ${a.cfg.avalancheN * 32} однобитных изменений, ${a.cfg.avalancheN * 1024} проверок выходных битов. 50% — эталон среднего изменения. Для SAC важны отклонения каждой клетки. Бит 0 — младший. Цветовая шкала одинакова на всех матрицах.`);
    rows(["Функция", "A, %", "Среднее битов", "Средняя ошибка, п. п.", "Макс., п. п.", "RMSE, п. п."],
        a.rows.map(r => [r.name, pct(r.a, 5), fmt(r.changedavg, 5), pct(r.error), pct(r.maxerror), pct(r.rmse)]));
    for (let id of ["sac-0", "sac-1", "sac-2", "sac-3", "avalanche", "sac-mean", "sac-max", "sac-input", "sac-output", "hamming"]) image(id);
    let { key, bit } = a.example;
    let other = (key ^ (1 << bit)) >>> 0;
    function bits(x, diff) {
        let s = "";
        for (let i = 31; i >= 0; i--) {
            let b = String((x >>> i) & 1);
            s += ((diff >>> i) & 1) ? "[" + b + "]" : b;
            if (i % 8 === 0 && i) s += " ";
        }
        return s;
    }
    para(`Двоичный пример, изменён входной бит ${bit}. Скобки выделяют изменившиеся биты.`);
    rows(["Слово", "До", "После", "Расстояние"], [["Ключ", bits(key, 1 << bit), bits(other, 1 << bit), 1],
        ...a.rows.map(r => {
            let h = hashes[r.name](key);
            let next = hashes[r.name](other);
            return [r.name, bits(h, h ^ next), bits(next, h ^ next), popcount(h ^ next)];
        })]);

    title(3, "5.8–5.9. Производительность и точность");
    rows(["Функция", "Режим", "Мин.", "Макс.", "Среднее", "Медиана", "σ", "p95", "Млн ключей/с"],
        b.rows.map(r => [r.name, r.kind, fmt(r.min), fmt(r.max), fmt(r.mean), fmt(r.median),
            fmt(r.std), fmt(r.p95), fmt(r.millionPerSecond)]));
    image("speed");
    para(`BigInt-эталон использует ту же двоичную константу ${p.numerator}/${p.denominator}. Столбцы показывают расхождения двух порядков операций с точным расчётом. Зависимости от разрядности исходного ключа представлены отдельно от качества распределения.`);
    rows(["Масштаб ключа", "Проверки", "Уникальных", "Через frac", "Через mod", "Средний |Δ|", "Макс. |Δ|", "M Number / BigInt", "Пары Number / BigInt"],
        p.rows.map(r => ["10^" + r.exp, r.count, r.unique, r.bad, r.altBad, fmt(r.meanError),
            r.maxError, r.float.max + " / " + r.exact.max, r.float.collisions + " / " + r.exact.collisions]));
    image("precision");

    title(3, "5.10–5.11. Проверка гипотез");
    const core = ["Knuth", "Jenkins", "MurmurHash3"];
    const pick = (type, name) => q.rows.find(r => r.name === name && r.type === type && r.reduction === "scale");
    const mainSac = core.map(name => a.rows.find(r => r.name === name));
    let largeBudget = c.rows.slice(2).filter(r => r.limit === c.cfg.budgets.at(-1));
    let fast = Object.fromEntries(largeBudget.map(r => [r.mode, r]));
    let validate = c.held.rows.find(r => r.sample === "test" && r.name === "Несколько наборов");
    let highLoad = t.rows.filter(r => r.alpha === 0.99 && r.m === t.cfg.methodSizes[0]);
    let timing = b.rows.filter(r => core.includes(r.name) && r.kind === "H");
    let largest = timing.reduce((x, y) => x.median <= y.median ? x : y);
    let linear = highLoad.find(r => r.method === "linear");
    let double = highLoad.find(r => r.method === "double");
    rows(["№", "Проверка"], [
        [1, `Кнут использует одно умножение. На текущем стенде минимальная медиана полного слова у ${largest.name}.`],
        [2, `Последовательные ключи. Пары Кнут / Jenkins / Murmur = ${core.map(n => pick("sequence", n).collisions).join(" / ")}.`],
        [3, `Murmur: A = ${pct(mainSac[2].a)}%, средняя ошибка SAC ${pct(mainSac[2].error)} п. п.`],
        [4, `Jenkins: A = ${pct(mainSac[1].a)}%, средняя ошибка SAC ${pct(mainSac[1].error)} п. п.`],
        [5, `При ${fast.local.limit} оценках целевой поиск дал M/C = ${fast.target.max}/${fast.target.collisions}, локальный перебор ${fast.local.max}/${fast.local.collisions}. Хэшей ${fast.target.hashes} и ${fast.local.hashes} соответственно.`],
        [6, `На независимых выборках у подбора по нескольким наборам ${validate.wins} побед, ${validate.losses} поражений и ${validate.ties} ничьих. Преимущество на каждом новом наборе требует отдельной проверки.`],
        [7, `При α ≈ 0.99 линейное: ${fmt(linear.operations.miss.avgprobes)} проб, ${fmt(linear.time.miss.median)} нс; двойное: ${fmt(double.operations.miss.avgprobes)} проб, ${fmt(double.time.miss.median)} нс.`],
        [8, `A и число пар измеряют разные свойства. Для кратных 65536 при масштабировании пары Кнут / Jenkins / Murmur = ${core.map(n => pick("times65536", n).collisions).join(" / ")}.`],
        [9, `На последовательных ключах у Кнута Q = ${fmt(pick("sequence", "Knuth").q, 5)}, C = ${pick("sequence", "Knuth").collisions}, Q min = ${fmt(pick("sequence", "Knuth").qmin, 5)}.`]
    ]);
    title(2, "6. Сводное сравнение");
    rows(["Свойство", ...core], [
        ["Математический принцип", "Нечётное умножение modulo 2³²", "Побайтовое накопление + финализация", "Multiply–Rotate, блоки + fmix32"],
        ["Выход", "uint32", "uint32", "uint32"],
        ["Вход и порядок байтов", "Число uint32", "Байты, little-endian для uint32", "Байты, little-endian блоки"],
        ["На 4 байтах, ядро без декодирования", "1 умножение", "10 сложений, 11 простых сдвигов, 5 XOR", "5 умножений, 1 сложение, 2 вращения, 3 простых сдвига, 5 XOR"],
        ["Итерации, длинные данные", "Одно преобразование; требуется другая схема для байтов", "l итераций по байту", "floor(l/4) итераций и 0–3 остаточных байта"],
        ["Время и рабочая память", "O(1) / O(1)", "O(l) / O(1)", "O(l) / O(1)"],
        ["Время полного слова, медиана нс", ...core.map(name => fmt(timing.find(r => r.name === name).median))],
        ["Пропускная способность, млн ключей/с", ...core.map(name => fmt(timing.find(r => r.name === name).millionPerSecond))],
        ["Q случайных / последовательных / кратных 65536", ...core.map(name =>
            ["uniform", "sequence", "times65536"].map(type => fmt(pick(type, name).q, 5)).join(" / "))],
        ["Макс. цепь случайных / последоват. / кратных 65536", ...core.map(name =>
            ["uniform", "sequence", "times65536"].map(type => pick(type, name).max).join(" / "))],
        ["Пары коллизий случайных / последоват. / кратных 65536", ...core.map(name =>
            ["uniform", "sequence", "times65536"].map(type => pick(type, name).collisions).join(" / "))],
        ["Первичные повторы индекса на случайных", ...core.map(name => pick("uniform", name).collisioninserts)],
        ["Дисперсия случайных", ...core.map(name => fmt(pick("uniform", name).variance))],
        ["Критерий Q на случайных / последовательных", ...core.map(name =>
            ["uniform", "sequence"].map(type => yes(pick(type, name).accepted)).join(" / "))],
        ["Наблюдаемые полные пары на случайных", ...core.map(name => pick("uniform", name).fullPairs)],
        ["A, %", ...mainSac.map(r => pct(r.a))],
        ["SAC mean / max / RMSE, п. п.", ...mainSac.map(r => [r.error, r.maxerror, r.rmse].map(v => pct(v)).join(" / "))],
        ["Связь старших и младших битов", "Старшие входные не меняют младшие выходные", "Два направления перемешивания, систематические отклонения SAC", "Два направления перемешивания, слабые отклонения SAC в опыте"],
        ["Детерминированность", "При фиксированном C", "При фиксированных байтах", "При фиксированных байтах и seed"],
        ["Точность арифметики", "Точно в uint32", "Точно modulo 2³²", "Точно modulo 2³²"],
        ["Обратимость 4 байтов", "Да для нечётного C", "Отсутствует по перебору автора", "Да при фиксированном seed"],
        ["Настройка / seed", "C / нет", "Фиксированная схема / нет", "Константы фиксированы / uint32 seed"],
        ["Простота и архитектура", "Одно умножение; цена связана с imul/JIT", "Короткий цикл с зависимостью по состоянию", "Блочная загрузка, умножения и вращения"],
        ["Применение", "ID, компактная числовая индексация", "Строки, простое побайтовое перемешивание", "Строки, бинарные ключи, вероятностные структуры"],
        ["Преимущество", "Биекция и малое число операций", "Малый код для потока байтов", "Малые ошибки SAC на проверенных данных"],
        ["Ограничение", "Слабый SAC и чувствительность к сокращению", "Максимальное отклонение SAC заметно", "Больше операций и явная сериализация"],
        ["Криптографическое применение", "Нет", "Нет", "Нет"]
    ]);

    title(2, "7. Ограничения эксперимента");
    para("Измерения относятся к собранным распределениям и одной машине. JIT, представление объектов V8, таймер, сборка мусора и фоновая нагрузка влияют на время. Отдельные повторения и перцентили доступны в JSON/CSV. Независимые наборы генерируются другими начальными состояниями; ГПСЧ и конечный объём выборки ограничивают перенос на реальные данные.");
    para("Формула Q сравнивает число пар с эталоном независимого размещения. Матрица SAC описывает выборочные частоты, а биномиальная кривая служит эталоном при независимых битовых изменениях. Близость к эталону по одному показателю оставляет остальные свойства открытыми.");
    title(2, "8. Общий вывод");
    let best = c.best;
    let lowestSac = mainSac.reduce((x, y) => x.error <= y.error ? x : y);
    para(`На основной выборке максимум цепочки изменился ${c.base.max} → ${best.max}, пары — ${c.base.collisions} → ${best.collisions}, дисперсия — ${fmt(c.base.variance)} → ${fmt(best.variance)} при a = ${best.a}. Нижний предел максимума — ${c.info.lower}, а числа пар — ${c.info.cmin}. ${best.max === c.info.lower ? "Минимум максимума достигнут и доказан." : "Глобальный минимум на полном интервале остаётся открытым."} На проверочных наборах результат зависит от конкретного массива. Сравнение структурированных ключей показывает зависимость числа пар от сокращения. Меньшая средняя ошибка SAC в этой серии у ${lowestSac.name}.`);
    title(2, "9. Источники");
    para("Основной источник — «Тема 8. Поиск без упорядочивания и эффективная индексация», слайды 16–29, 30–31, 37–50. На слайде 29 число 2654435761 отличается от floor(2³²a) = 2654435769. Оба множителя измерены отдельно. На слайде 28 m понимается как число возможных индексов. На слайде 31 изображён Jenkins One-at-a-Time.");
    link("Полный разбор презентации и расхождений", "../docs/sources.md", sourcePath("sources.md"));
    link("Монография, § 2.4", "https://linux.ime.usp.br/~brelf/mac0499/monografia.pdf");
    link("Aho, Lam, Sethi, Ullman — Compilers: Principles, Techniques, and Tools", "https://www.pearson.com/en-us/subject-catalog/p/compilers-principles-techniques-and-tools/P200000003472/9780321486813");
    link("Wolfram — лавинный эффект", "https://www.wolfram.com/language/12/cryptography/demonstrate-the-avalanche-effect-of-a-hash-function.html");
    link("Austin Appleby — исходный MurmurHash3", "https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp");
    link("Bob Jenkins — One-at-a-Time", "https://burtleburtle.net/bob/hash/doobs.html");
    title(2, "10. Приложения");
    slide(28, "Фрагмент слайда 28. Формула оценки качества.");
    slide(45, "Фрагмент слайда 45. Двойное хэширование по модулю 101.");
    for (let [name, file] of [["Оценки констант", "constants"], ["Распределения и способы сокращения", "comparison"],
        ["Матрицы SAC", "sac"], ["Статистика операций и замеры", "operations"], ["Замеры полного хэша и индекса", "benchmark"]]) {
        link(name + " (CSV)", "tables/" + file + ".csv", prefix + "/tables/" + file + ".csv");
    }
    writeFileSync(mdfile, md.join("\n\n") + "\n");
    const style = `
        :root{font:15px/1.5 system-ui,sans-serif;color:#232827;background:white}
        *{box-sizing:border-box} body{width:min(1180px,calc(100% - 32px));margin:28px auto 50px}
        h1{font-size:clamp(24px,4vw,36px);font-weight:550} h2{border-top:1px solid #dde2e0;padding-top:12px;margin-top:30px}
        h3{font-size:17px;margin-top:24px} a{color:#08725e} nav{display:flex;flex-wrap:wrap;gap:6px 16px}
        p{max-width:90ch}.scroll{overflow:auto} table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
        th,td{padding:5px 7px;text-align:left;border-bottom:1px solid #dde2e0} th{background:#e9f4f0}
        figure{margin:12px 0} figure svg,figure img{max-width:100%;height:auto;vertical-align:middle}
        #part-5~figure svg[width="390"]{width:min(100%,390px)} figcaption{font-size:13px;color:#596361}
        @page{size:A4 landscape;margin:12mm}
        @media print{body{width:100%;margin:0} :root{font-size:10pt} table{font-size:8pt}
            .scroll{overflow:visible} tr,figure{break-inside:avoid} h1,h2,h3{break-after:avoid}
            figure svg{width:auto;height:auto;max-height:147mm} nav{font-size:8pt} *{print-color-adjust:exact}}`;
    const menu = headings.slice(1).map(({ id, text }) => `<a href="#${id}">${esc(text)}</a>`).join("");
    const page = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<title>Контрольная № 3. Хэширование</title><style>${style}</style></head>
<body>${html[0]}<nav aria-label="Содержание">${menu}</nav>${html.slice(1).join("\n")}</body></html>\n`;
    writeFileSync(join(dir, "report.html"), page);
    console.log("Отчёт и графики сохранены", join(dir, "report.html"), "(" + charts.length + " SVG)");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const i = process.argv.indexOf("--out");
    report(i === -1 ? undefined : process.argv[i + 1]);
}
