import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Rejection, assertThat, number } from "../intake/guards.js";
import { departments } from "../intake/catalog.js";
import { openLedger } from "./ledger.js";
import { attachmentBody, detail, evidencePage, list } from "./projections.js";
import { dashboard, exportDashboard, published, trend } from "./report.js";
import { integrity, stageMovement } from "./integrity.js";
import { search } from "./search.js";
import { reconcile } from "./reconciliation.js";
import { listOperations, operationDetail } from "./operations.js";

function send(res, value, status = 200, type = "application/json", headers = {}) {
  res.writeHead(status, {
    "Content-Type": type + "; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(type === "application/json" ? JSON.stringify(value) : value);
}
async function body(req) {
  assertThat(/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? ""), "format", "需要 JSON 请求", 415);
  const chunks = [];
  let bytes = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    bytes += part.length;
    if (bytes > 20000) {
      req.resume();
      throw new Rejection("large", "提交内容超限", 413);
    }
    chunks.push(part);
  }
  let result;
  try {
    result = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new Rejection("json", "内容无法读取", 400);
  }
  assertThat(result && typeof result === "object" && !Array.isArray(result), "json", "需要 JSON 对象", 400);
  return result;
}
function integerParam(params, name) {
  if (!params.has(name)) return undefined;
  return /^\d+$/.test(params.get(name)) ? Number(params.get(name)) : NaN;
}
function safePath(path) {
  return /^\/js\/[a-zA-Z0-9_-]+\.js$/.test(path);
}
export function createApp(webRoot, dbPath = ":memory:") {
  const store = openLedger(dbPath);
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost"),
        path = url.pathname,
        p = url.searchParams,
        latest = store.current();
      const requested = p.has("version") ? number(integerParam(p, "version"), 0, latest.revision, "查询版本") : undefined;
      const state = requested === undefined ? latest : store.at(requested);
      if (path === "/api/action" && req.method === "POST") {
        const result = store.accept(req.headers["x-operation-id"], await body(req));
        return send(res, result.receipt, result.replay ? 200 : 201);
      }
      assertThat(req.method === "GET", "method", "此入口只接受读取", 405);
      if (path === "/api/departments")
        return send(res, {
          departments: Object.entries(departments).map(([id, item]) => ({
            id,
            name: item.name,
            can: item.can,
          })),
          revision: state.revision,
        });
      if (path === "/api/cases") return send(res, list(state));
      if (path === "/api/search")
        return send(
          res,
          search(state, {
            stage: p.get("stage") || undefined,
            point: p.get("point") || undefined,
            outcome: p.get("outcome") || undefined,
            query: p.get("q") || undefined,
            from: integerParam(p, "from"),
            to: integerParam(p, "to"),
            after: integerParam(p, "after"),
            size: integerParam(p, "size"),
          }),
        );
      if (path === "/api/integrity") return send(res, integrity(state));
      if (path === "/api/reconciliation") return send(res, reconcile(state));
      if (path === "/api/rescue-actions") return send(res, listOperations(state));
      if (path === "/api/rescue-action")
        return send(res, operationDetail(state, p.get("id") ?? ""));
      if (path === "/api/shared-actions") return send(res, listOperations(state));
      if (path === "/api/shared-action")
        return send(res, operationDetail(state, p.get("id") ?? ""));
      if (path === "/api/stages")
        return send(res, {
          revision: state.revision,
          stages: stageMovement(state),
        });
      if (path === "/api/events") return send(res, { revision: state.revision, events: state.events });
      if (path === "/api/case") return send(res, detail(state, p.get("id")));
      if (path === "/api/evidence")
        return send(
          res,
          evidencePage(state, p.get("id"), {
            version: integerParam(p, "version"),
            after: integerParam(p, "after"),
            size: integerParam(p, "size"),
          }),
        );
      if (path === "/api/evidence-body") {
        const value = attachmentBody(state, p.get("id"), p.get("evidence"));
        assertThat(value, "evidence", "没有此证据", 404);
        return send(res, value);
      }
      if (path === "/api/dashboard") return send(res, dashboard(state));
      if (path === "/api/trend") return send(res, trend(state, { version: integerParam(p, "version") }));
      if (path === "/api/freeze") return send(res, published(state, p.get("name")));
      if (path === "/api/dashboard.csv")
        return send(res, exportDashboard(dashboard(state)), 200, "text/csv", {
          "Content-Disposition": 'attachment; filename="mountain-cases.csv"',
        });
      if (safePath(path))
        return send(res, await readFile(join(webRoot, path)), 200, "text/javascript", {
          "Cache-Control": "public, max-age=31536000, immutable",
        });
      if (path === "/style.css") return send(res, await readFile(join(webRoot, "style.css")), 200, "text/css");
      assertThat(["/", "/field", "/county", "/rescue", "/oversight", "/case"].includes(path), "path", "没有此页面", 404);
      return send(res, await readFile(join(webRoot, "index.html")), 200, "text/html");
    } catch (error) {
      if (res.destroyed) return;
      const known = error instanceof Rejection;
      if (!known && error.code !== "ENOENT") console.error(error);
      const status = known ? error.status : error.code === "ENOENT" ? 404 : 500;
      send(
        res,
        {
          code: known ? error.code : error.code === "ENOENT" ? "build" : "internal",
          message: known ? error.message : error.code === "ENOENT" ? "请先构建界面" : "暂时无法办理",
          details: known ? error.details : undefined,
        },
        status,
      );
    }
  });
  server.on("close", () => store.close());
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const database = resolve(process.env.MOUNTAIN_DB ?? "var/mountain.sqlite");
  await mkdir(dirname(database), { recursive: true });
  const server = createApp(resolve(process.env.MOUNTAIN_WEB ?? "dist/split"), database);
  server.listen(Number(process.env.PORT ?? 4200), "127.0.0.1", () => console.log("山域治理联办台 " + server.address().port));
}
