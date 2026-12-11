import assert from "node:assert/strict";
import test from "node:test";
import {
  integrity,
  closeReadiness,
  stageMovement,
} from "../casework/integrity.js";
import { search } from "../casework/search.js";
import { totals, outstanding } from "../casework/financial.js";
import {
  classifySignal,
  sourceReview,
  normalizedSource,
} from "../intake/triage.js";
import { harness } from "./scenario.js";

test("结构化风险提示由线索与合成证据内容生成", () => {
  const app = harness();
  const access = app.observe({ summary: "入口边界有跨越踏痕" });
  const ecological = app.observe({ point: "M-B", summary: "坡面植被受到踩踏" });
  const safety = app.observe({ point: "M-C", summary: "模拟失联救援记录" });
  assert.deepEqual(classifySignal(app.state().cases[access.id]).map((row) => row.id), ["access"]);
  assert.deepEqual(
    classifySignal(app.state().cases[ecological.id]).map((row) => row.id),
    ["ecological"],
  );
  assert.deepEqual(
    classifySignal(app.state().cases[safety.id]).map((row) => row.id),
    ["safety"],
  );
});

test("调查证据审阅识别来源类别及重复摘要，不把建议当成自动结论", () => {
  const app = harness(),
    { id } = app.observe();
  app.step("evidence", {
    actor: "ranger",
    id,
    minute: 492,
    evidence: {
      name: "入口踏痕记录",
      kind: "field-note",
      body: "中性合成记录说明",
    },
  });
  const record = app.state().cases[id];
  const review = sourceReview(
    record,
    record.evidence.map((item) => item.id),
  );
  assert.equal(review.independentKinds, 1);
  assert.equal(review.duplicates.length, 1);
  assert.ok(review.advisories.some((text) => text.includes("一种证据类型")));
  assert.equal(normalizedSource("  合成Ａ "), "合成a");
  assert.throws(() => sourceReview(record, ["E9999"]), { code: "evidence" });
});

test("账本完整性核对证据封印、责任到账与阶段约束", () => {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.fine(id, 1000);
  app.cost(id, 5000);
  app.step("collectFine", {
    actor: "county",
    id,
    minute: 492,
    amount: 400,
    reference: "PAY-1",
  });
  app.step("collectRescue", {
    actor: "rescue",
    id,
    minute: 493,
    amount: 1800,
    reference: "PAY-2",
  });
  const check = integrity(app.state());
  assert.equal(check.failed, 0);
  assert.equal(check.money.assessed, 6000);
  assert.equal(check.money.received, 2200);
  assert.equal(check.money.balance, 3800);
  assert.equal(closeReadiness(app.state().cases[id]).ready, false);
  app.recommend(id);
  app.remedy(id);
  app.verify(id);
  assert.equal(closeReadiness(app.state().cases[id]).ready, true);
  const movements = stageMovement(app.state());
  assert.equal(movements.find((row) => row.stage === "review").cases, 1);
});

test("两项追偿各自限额，唯一到账凭据不可重复", () => {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.fine(id, 90);
  app.cost(id, 1000);
  app.step("collectFine", {
    actor: "county",
    id,
    minute: 492,
    amount: 30,
    reference: "F-1",
  });
  assert.equal(outstanding(app.state().cases[id], "fine").balance, 60);
  assert.equal(outstanding(app.state().cases[id], "rescue").balance, 1000);
  app.reject(
    "collectFine",
    { actor: "county", id, minute: 493, amount: 61, reference: "F-2" },
    "number",
  );
  app.reject(
    "collectFine",
    { actor: "county", id, minute: 493, amount: 10, reference: "F-1" },
    "receipt",
  );
  app.reject(
    "collectRescue",
    { actor: "county", id, minute: 493, amount: 100, reference: "R-1" },
    "role",
  );
  assert.equal(totals([app.state().cases[id]]).balance, 1060);
});

test("高级案卷检索按阶段点位和关键词游标分页", () => {
  const app = harness();
  const ids = [
    app.observe({ point: "M-A", summary: "北线入口边界疑似跨越" }).id,
    app.observe({ point: "M-B", summary: "南侧环境扰动观察" }).id,
    app.observe({ point: "M-A", summary: "再次巡护核对入口痕迹" }).id,
  ];
  app.assess(ids[0], "substantiated");
  app.assess(ids[1], "unsubstantiated");
  const first = search(app.state(), { point: "M-A", query: "入口", size: 1 });
  assert.equal(first.total, 2);
  assert.equal(first.rows[0].id, ids[2]);
  assert.equal(first.next, 1);
  const second = search(app.state(), {
    point: "M-A",
    query: "入口",
    size: 1,
    after: first.next,
  });
  assert.equal(second.rows[0].id, ids[0]);
  assert.equal(search(app.state(), { stage: "dual" }).total, 1);
  assert.equal(search(app.state(), { outcome: "unsubstantiated" }).total, 1);
  assert.equal(search(app.state(), { from: 490, to: 490 }).total, 3);
  assert.throws(() => search(app.state(), { stage: "unknown" }), /阶段/);
});

test("冻结版历史检索不混入后续案卷或补充证据", () => {
  const app = harness(),
    first = app.observe();
  const frozen = structuredClone(app.state());
  app.step("evidence", {
    actor: "ranger",
    id: first.id,
    minute: 491,
    evidence: { name: "后来证据", kind: "witness-note", body: "新增观察" },
  });
  app.observe({ point: "M-B" });
  const before = search(frozen, { size: 10 });
  const current = search(app.state(), { size: 10 });
  assert.equal(before.total, 1);
  assert.equal(before.rows[0].evidenceCount, 1);
  assert.equal(current.total, 2);
  assert.equal(
    current.rows.find((row) => row.id === first.id).evidenceCount,
    2,
  );
});

test("对非法调查引用、角色转移和超时操作的失败保持快照原子", () => {
  const app = harness(),
    { id } = app.observe(),
    prior = app.state();
  app.reject(
    "assess",
    {
      actor: "rescue",
      id,
      outcome: "substantiated",
      summary: "no",
      evidenceIds: ["E0001"],
    },
    "role",
  );
  app.reject(
    "investigate",
    { actor: "ranger", id, summary: "无调查授权" },
    "role",
  );
  app.reject(
    "collectFine",
    { actor: "county", id, amount: 1, reference: "X" },
    "liability",
  );
  assert.equal(prior.revision, 1);
  assert.equal(prior.cases[id].stage, "signal");
  assert.equal(app.state().events.length, 1);
});
