import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { brotliCompressSync } from "node:zlib";
import { rollup } from "rollup";

export function initialChunks(chunks, entry) {
  const byPath = new Map(chunks.map((row) => [row.path, row])),
    seen = new Set();
  function follow(path) {
    if (seen.has(path)) return;
    seen.add(path);
    const row = byPath.get(path);
    if (!row) throw new Error("构建清单缺少入口依赖 " + path);
    row.imports.forEach(follow);
  }
  follow(entry);
  return [...seen].map((path) => byPath.get(path));
}
function describe(files, mode) {
  const chunks = files
    .filter((row) => row.type === "chunk")
    .map((row) => ({
      path: "/" + row.fileName,
      entry: row.isEntry,
      imports: row.imports.map((name) => "/" + name),
      deferred: row.dynamicImports.map((name) => "/" + name),
      modules: Object.entries(row.modules)
        .filter(([, meta]) => meta.renderedLength)
        .map(([name]) => relative(process.cwd(), name))
        .sort(),
      bytes: Buffer.byteLength(row.code),
      brotli: brotliCompressSync(row.code).length,
    }));
  const entry = chunks.find((row) => row.entry).path,
    initial = initialChunks(chunks, entry);
  return {
    mode,
    entry,
    chunks,
    initial: {
      requests: initial.length,
      bytes: initial.reduce((sum, row) => sum + row.bytes, 0),
      brotli: initial.reduce((sum, row) => sum + row.brotli, 0),
    },
  };
}
async function render(bundle, root, mode, template) {
  const folder = join(root, mode);
  await mkdir(folder, { recursive: true });
  const { output } = await bundle.write({
    dir: folder,
    format: "es",
    inlineDynamicImports: mode === "single",
    entryFileNames: "js/case-[hash].js",
    chunkFileNames: "js/[name]-[hash].js",
  });
  const result = describe(output, mode);
  await Promise.all([
    writeFile(join(folder, "index.html"), template.replace("__ENTRY__", result.entry)),
    writeFile(join(folder, "manifest.json"), JSON.stringify(result, null, 2) + "\n"),
    copyFile("portal/style.css", join(folder, "style.css")),
  ]);
  return result;
}
export async function build(root = "dist") {
  const template = await readFile("portal/index.html", "utf8"),
    graph = await rollup({ input: "portal/entry.js" });
  try {
    return {
      split: await render(graph, root, "split", template),
      single: await render(graph, root, "single", template),
    };
  } finally {
    await graph.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await build();
  for (const row of Object.values(result)) console.log(JSON.stringify({ mode: row.mode, initial: row.initial }));
}
