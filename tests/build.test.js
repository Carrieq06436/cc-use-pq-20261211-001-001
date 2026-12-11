import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, initialChunks } from "../lab/build.js";
import { layoutScore, buckets } from "./browser-profile.js";

test("Rollup 构建清单中的首次依赖确实不含其它岗位与重型明细", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mountain-build-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const built = await build(dir),
    start = initialChunks(built.split.chunks, built.split.entry),
    modules = start.flatMap((row) => row.modules);
  assert.ok(modules.includes("portal/entry.js"));
  for (const name of [
    "portal/county.js",
    "portal/rescue.js",
    "portal/oversight.js",
    "portal/chart.js",
    "portal/case-detail.js",
    "portal/history.js",
  ]) {
    assert.equal(modules.includes(name), false);
    assert.ok(built.split.chunks.some((row) => row.modules.includes(name)));
    assert.ok(built.single.chunks[0].modules.includes(name));
  }
  assert.equal(built.single.chunks.length, 1);
  assert.ok(built.split.initial.bytes < built.single.initial.bytes * 0.72);
  const rescueChunk = built.split.chunks.find((row) => row.modules.includes("portal/rescue.js"));
  const rescueActionChunk = built.split.chunks.find((row) => row.modules.includes("portal/rescue-action.js"));
  assert.ok(rescueChunk, "救援核算岗位块必须存在");
  assert.ok(rescueChunk.bytes <= 15 * 1024, "核算列表可选中时救援岗位脚本正文不得超过 15 KiB，实际 " + rescueChunk.bytes);
  assert.ok(rescueActionChunk, "共享行动总账明细必须拆为展开时才加载的延迟块");
  assert.ok(rescueChunk.deferred.includes(rescueActionChunk.path), "rescue 列表块应动态导入共享行动块");
  for (const mode of [built.split, built.single]) {
    const path = join(dir, mode.mode);
    assert.ok(
      (await readFile(join(path, "index.html"), "utf8")).includes(mode.entry),
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(path, "manifest.json"), "utf8")),
      mode,
    );
    for (const item of mode.chunks) {
      const contents = await readFile(join(path, item.path));
      assert.equal(contents.length, item.bytes);
      assert.ok(item.brotli < item.bytes);
    }
  }
});

test("资源测量独立统计脚本、数据与其它；布局分窗累加", () => {
  const report = buckets([
    { path: "/js/case.js", bytes: 120, wire: 480 },
    { path: "/api/cases", bytes: 330, wire: 660 },
    { path: "/js/detail.js", bytes: 90, wire: 0 },
    { path: "/style.css", bytes: 140, wire: 480 },
  ]);
  assert.equal(report.scripts.count, 2);
  assert.equal(report.scripts.bytes, 210);
  assert.equal(report.scripts.wire, 480);
  assert.equal(report.api.bytes, 330);
  assert.equal(report.other.count, 1);
  assert.equal(layoutScore([]), 0);
  assert.ok(
    Math.abs(
      layoutScore([
      { time: 0, value: 0.04 },
      { time: 500, value: 0.03 },
      { time: 900, value: 0.02 },
        { time: 2200, value: 0.05 },
      ]) - 0.09,
    ) < 1e-10,
  );
  assert.equal(
    layoutScore(
      Array.from({ length: 8 }, (_, index) => ({
        time: index * 900,
        value: 1,
      })),
    ),
    6,
  );
});
