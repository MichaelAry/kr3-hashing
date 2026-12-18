export const colors = ["#08725e", "#a65316", "#3466a0", "#81619c", "#586671"];
export const esc = s => String(s ?? "—").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function line(x, y, x2, y2, stroke = "#dde2e0") {
    return `<path d="M${x},${y} L${x2},${y2}" stroke="${stroke}" fill="none"/>`;
}

function label(x, y, s, extra = "") {
    return `<text x="${x}" y="${y}" ${extra}>${esc(s)}</text>`;
}

function frame(w, h, title, body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
    <style>text{font:12px system-ui,sans-serif;fill:#283330} .title{font-weight:600;font-size:16px}</style>
    <title>${esc(title)}</title><rect width="100%" height="100%" fill="white"/>${body}</svg>`;
}

function tick(a) {
    return Number(a.toPrecision(4)).toLocaleString("ru", { maximumFractionDigits: 9 });
}

export function plot(title, series, opts = {}) {
    let w = opts.width ?? 880;
    let h = opts.labels ? 422 : 340;
    let l = 74, r = w - 24, t = 53, b = 263;
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (let { points } of series) {
        for (let [x, y] of points) {
            xmin = Math.min(xmin, x);
            xmax = Math.max(xmax, x);
            ymin = Math.min(ymin, y);
            ymax = Math.max(ymax, y);
        }
    }
    if (opts.x) [xmin, xmax] = opts.x;
    if (opts.y) [ymin, ymax] = opts.y;
    if (!Number.isFinite(xmin)) [xmin, xmax] = [0, 1];
    if (!Number.isFinite(ymin)) [ymin, ymax] = [0, 1];
    if (xmin === xmax) xmax++;
    if (ymin === ymax) ymax++;
    let log = opts.log && ymin > 0;
    let f = y => log ? Math.log(y) : y;
    const px = x => l + (x - xmin) / (xmax - xmin) * (r - l);
    const py = y => b - (f(y) - f(ymin)) / (f(ymax) - f(ymin)) * (b - t);
    let s = label(l, 25, title, 'class="title"') + label(l, 44, opts.ylabel ?? "");
    if (opts.band) {
        let [lo, hi] = opts.band;
        s += `<rect x="${l}" y="${py(hi)}" width="${r-l}" height="${py(lo)-py(hi)}" fill="#e9f4f0"/>`;
    }
    for (let i = 0; i <= 5; i++) {
        let y = f(ymin) + i * (f(ymax) - f(ymin)) / 5;
        if (log) y = Math.exp(y);
        s += line(l, py(y), r, py(y)) + label(l - 8, py(y) + 4, tick(y), 'text-anchor="end"');
    }
    if (opts.labels) {
        for (let [i, text] of opts.labels.entries()) {
            let x = px(i);
            s += label(x, b + 12, text, `text-anchor="end" transform="rotate(-43 ${x} ${b+12})"`);
        }
    } else {
        for (let i = 0; i <= 5; i++) {
            let x = xmin + (xmax - xmin) * i / 5;
            s += label(px(x), b + 17, tick(x), 'text-anchor="middle"');
        }
        s += label(r, b + 40, opts.xlabel ?? "", 'text-anchor="end"');
    }
    s += line(l, t, l, b, "#82918e") + line(l, b, r, b, "#82918e");
    if (opts.ref !== undefined && opts.ref >= xmin && opts.ref <= xmax) {
        let x = px(opts.ref);
        s += `<path d="M${x},${t}V${b}" stroke="#333" stroke-dasharray="3 4"/>`;
    }

    let legend = l;
    let ly = h - 15;
    for (let [i, item] of series.entries()) {
        let c = item.color ?? colors[i % colors.length];
        let kind = item.kind ?? "line";
        let points = item.points;
        if (kind === "line" && points.length) {
            let d = points.map(([x, y]) => `${px(x).toFixed(2)},${py(y).toFixed(2)}`).join(" ");
            s += `<polyline points="${d}" fill="none" stroke="${c}" stroke-width="1.7"/>`;
        }
        if (kind === "step") {
            for (let [x, y, end] of points) s += line(px(x), py(y), px(end), py(y), c);
        }
        if (kind === "bars") {
            let width = Math.min(42, (r - l) / Math.max(points.length + 2, 4) / series.length * 0.8);
            for (let [x, y] of points) {
                let left = px(x) + (i - series.length / 2) * width;
                s += `<rect x="${left}" y="${py(y)}" width="${width}" height="${b - py(y)}" fill="${c}"><title>${esc(item.name)} · ${esc(opts.labels?.[x] ?? tick(x))} → ${tick(y)}</title></rect>`;
            }
        }
        if (kind === "dots" || (kind === "line" && points.length <= 160)) {
            let opacity = points.length > 200 ? 0.34 : 0.95;
            let radius = item.radius ?? (points.length > 200 ? 1.45 : 3.2);
            for (let [x, y] of points) {
                s += `<circle cx="${px(x).toFixed(2)}" cy="${py(y).toFixed(2)}" r="${radius}" fill="${c}" opacity="${opacity}"><title>${esc(item.name)} · ${esc(x)} → ${esc(y)}</title></circle>`;
            }
        }
        s += line(legend, ly - 4, legend + 12, ly - 4, c) +
            label(legend + 17, ly, item.name);
        legend += 28 + item.name.length * 7.3;
    }
    return frame(w, h, title, s);
}

export function heat(row) {
    let step = 10;
    let left = 44, top = 43;
    let s = label(left, 23, row.name, 'class="title"');
    let tone = ["#123765", "#f7f7f4", "#b21c32"];
    function color(p) {
        let a = p <= 0.5 ? tone[0] : tone[1];
        let b = p <= 0.5 ? tone[1] : tone[2];
        let t = p <= 0.5 ? p * 2 : (p - 0.5) * 2;
        let rgb = [];
        for (let k of [1, 3, 5]) {
            let x = parseInt(a.slice(k, k + 2), 16);
            let y = parseInt(b.slice(k, k + 2), 16);
            rgb.push(Math.round(x + t * (y - x)));
        }
        return "rgb(" + rgb.join(",") + ")";
    }
    for (let i = 0; i < 32; i++) {
        for (let j = 0; j < 32; j++) {
            let p = row.matrix[i][j];
            s += `<rect x="${left + j * step}" y="${top + i * step}" width="${step}" height="${step}" fill="${color(p)}"><title>Вход ${i} → выход ${j} · ${(p * 100).toFixed(2)}%</title></rect>`;
        }
        if (i % 4 === 0 || i === 31) {
            s += label(left - 5, top + i * step + 9, i, 'text-anchor="end"');
            s += label(left + i * step + 5, 379, i, 'text-anchor="middle"');
        }
    }
    s += label(200, 397, "Выходной бит", 'text-anchor="middle"') +
        label(12, 208, "Входной бит", 'text-anchor="middle" transform="rotate(-90 12 208)"');
    for (let i = 0; i <= 100; i++) {
        s += `<rect x="${105 + i * 2}" y="408" width="2" height="9" fill="${color(i / 100)}"/>`;
    }
    for (let i of [0, 50, 100]) s += label(105 + i * 2, 434, i + "%", 'text-anchor="middle"');
    return frame(390, 447, "SAC · " + row.name, s);
}

export function probes(method, snapshot, path, active = path.length) {
    let width = Math.max(480, Math.min(830, snapshot.length * 68 + 28));
    let cols = Math.max(1, Math.floor((width - 20) / 66));
    let order = new Map();
    for (let i = 0; i < active; i++) order.set(path[i], i + 1);
    let rows = [];
    let y = 16;
    for (let i = 0; i < snapshot.length; i += cols) {
        let max = 1;
        for (let j = i; j < Math.min(i + cols, snapshot.length); j++) {
            let v = snapshot[j];
            if (Array.isArray(v)) max = Math.max(max, v.length);
        }
        rows.push({ i, y });
        y += 42 + Math.min(max, 7) * 18;
    }
    let body = "";
    for (let row of rows) {
        for (let i = row.i; i < Math.min(row.i + cols, snapshot.length); i++) {
            let x = 14 + (i - row.i) * 66;
            let y = row.y;
            let v = snapshot[i];
            let checked = order.get(i);
            let fill = checked ? "#e9f4f0" : v === "deleted" ? "#fff2df" : "#f5f6f5";
            body += label(x + 4, y + 10, i);
            if (checked) body += label(x + 58, y + 10, "№" + checked, 'text-anchor="end"');
            let values = Array.isArray(v) ? v.slice(0, 6).map(e => e.key) :
                [v?.key ?? (v === "deleted" ? "†" : "∅")];
            if (Array.isArray(v) && v.length > 6) values.push("+" + (v.length - 6));
            if (values.length === 0) values.push("∅");
            for (let [j, key] of values.entries()) {
                let top = y + 16 + j * 18;
                body += `<rect x="${x}" y="${top}" width="62" height="18" rx="3" fill="${fill}" stroke="${checked ? "#08725e" : "#dde2e0"}"/>`;
                body += label(x + 31, top + 13, String(key).length > 8 ? String(key).slice(0, 7) + "…" : key,
                    'text-anchor="middle"');
            }
        }
    }
    return frame(width, y, method, body);
}
