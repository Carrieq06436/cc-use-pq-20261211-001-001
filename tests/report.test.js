import assert from "node:assert/strict";
import test from "node:test";
import {
  dashboard,
  exportDashboard,
  freeze,
  trend,
} from "../casework/report.js";
import { harness } from "./scenario.js";

test("联办概览将行政金额与救援核算分开汇总并列出整改逾期", () => {
  const app = harness();
  const a = app.observe({ point: "M-A" }),
    b = app.observe({ point: "M-B" });
  app.assess(a.id);
  app.fine(a.id, 800);
  app.cost(a.id, 9200);
  app.recommend(a.id, { deadline: 520 });
  app.remedy(a.id, 20);
  app.assess(b.id, "unsubstantiated");
  app.step("tick", { actor: "oversight", minute: 530 });
  const report = dashboard(app.state());
  assert.equal(report.total, 2);
  assert.equal(report.dual.administrative, 800);
  assert.equal(report.dual.rescue, 9200);
  assert.equal(report.dual.pending, 0);
  assert.equal(report.overdue.length, 1);
  assert.equal(report.overdue[0].id, a.id);
  assert.equal(report.points.find((row) => row.point === "M-A").open, 1);
  assert.equal(report.byStage.find((row) => row.id === "review").count, 1);
});

test("时间趋势按窗口分别计线索、调查、整改和闭环", () => {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.fine(id);
  app.cost(id);
  app.recommend(id);
  app.step("tick", { actor: "oversight", minute: 510 });
  app.remedy(id);
  app.verify(id);
  app.close(id);
  const current = trend(app.state());
  assert.equal(current.bins.find((row) => row.start === 480).reported, 1);
  assert.equal(current.bins.find((row) => row.start === 480).assessed, 1);
  assert.equal(current.bins.find((row) => row.start === 480).remediation, 1);
  assert.equal(current.bins.find((row) => row.start === 510).closed, 1);
  const old = trend(app.state(), { version: 4 });
  assert.equal(old.bins.at(-1).closed, 0);
  assert.equal(old.version, 4);
});

test("冻结批次固定已发布案卷与旧金额，后续案件只进入新概览", () => {
  const app = harness(),
    first = app.observe();
  app.assess(first.id);
  app.fine(first.id, 500);
  app.cost(first.id, 1500);
  app.recommend(first.id);
  app.remedy(first.id);
  app.verify(first.id);
  app.close(first.id);
  const frozen = freeze(app.state(), {
    name: "shift-demo-001",
    version: app.state().revision,
  });
  const old = JSON.stringify(frozen);
  const second = app.observe({ point: "M-B" });
  app.assess(second.id);
  app.fine(second.id, 700);
  app.cost(second.id, 1800);
  assert.equal(
    JSON.stringify(
      freeze(app.state(), {
        name: "shift-demo-001",
        version: app.state().revision,
      }),
    ),
    old,
  );
  assert.equal(
    freeze(app.state(), {
      name: "shift-demo-002",
      version: app.state().revision,
    }).records.length,
    2,
  );
  assert.equal(dashboard(app.state()).total, 2);
  assert.equal(frozen.records.length, 1);
});

test("批次标识和冻结版次必须有效", () => {
  const app = harness();
  app.observe();
  assert.throws(
    () => freeze(app.state(), { name: "中文批次", version: 1 }),
    /批次名称/,
  );
  assert.throws(
    () => freeze(app.state(), { name: "demo-001", version: 8 }),
    /版次/,
  );
});

test("CSV 正确转义并保持 UTF-8 BOM 与同版数字", () => {
  const app = harness(),
    { id } = app.observe({ summary: '描述包含,"引号"' });
  app.assess(id, "unsubstantiated");
  const raw = exportDashboard(dashboard(app.state()));
  assert.ok(raw.startsWith("\ufeff"));
  assert.ok(raw.includes('"案卷环节","数量"'));
  assert.ok(raw.includes('"行政处理合计","0"'));
  assert.ok(raw.endsWith("\r\n"));
});
