import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
    ".svg": "image/svg+xml", ".png": "image/png", ".csv": "text/csv", ".pdf": "application/pdf", ".md": "text/plain" };
const host = "127.0.0.1";
const port = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError("PORT должен лежать в 0–65535");

const server = createServer(async (req, res) => {
    try {
        if (req.method !== "GET" && req.method !== "HEAD") {
            res.writeHead(405, { Allow: "GET, HEAD" }).end();
            return;
        }
        let path = decodeURIComponent(new URL(req.url, "http://" + host).pathname);
        if (path === "/") path = "/visual/index.html";
        if (!/^\/(visual|src|results|docs)\/[\w./-]+$/u.test(path) ||
            path.split("/").some(part => part === ".." || part.startsWith(".")) ||
            path.startsWith("/docs/agent/")) {
            res.writeHead(404).end("Файл не найден");
            return;
        }
        let file = resolve(root, "." + path);
        if (!file.startsWith(resolve(root) + sep) || !(await stat(file)).isFile()) {
            res.writeHead(404).end("Файл не найден");
            return;
        }
        let type = types[extname(file)] ?? "application/octet-stream";
        res.writeHead(200, { "Content-Type": type + (type === "application/pdf" ? "" : "; charset=utf-8"),
            "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" });
        if (req.method === "HEAD") res.end();
        else createReadStream(file).on("error", () => res.destroy()).pipe(res);
    } catch (error) {
        res.writeHead(error instanceof URIError ? 400 : 404).end("Файл не найден");
    }
});

server.on("listening", () => console.log(`Контрольная № 3 · http://${host}:${server.address().port}`));
server.on("error", error => {
    if (error.code === "EADDRINUSE" && process.env.PORT === undefined) server.listen(0, host);
    else {
        console.error(error.message);
        process.exitCode = 1;
    }
});
server.listen(port, host);
