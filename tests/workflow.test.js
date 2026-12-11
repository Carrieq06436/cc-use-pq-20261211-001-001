import assert from "node:assert/strict";
import test from "node:test";
import { departments, stages } from "../intake/catalog.js";
import { attachment, hash, seal } from "../intake/evidence.js";
import { harness } from "./scenario.js";
import { detail, evidencePage, list } from "../casework/projections.js";

test("跨部门线索、调查、双责任、整改复查按唯一阶段推进", () => {
  const app = harness(),
    created = app.observe(),
    id = created.id;
  assert.equal(id, "C0001");
  assert.equal(app.state().cases[id].stage, "signal");
  app.assess(id);
  assert.equal(app.state().cases[id].stage, "dual");
  app.fine(id, 800);
  assert.equal(app.state().cases[id].stage, "dual");
  app.reject(
    "recommend",
    { actor: "oversight", id, deadline: 590, requirements: "要求" },
    "dual",
  );
  app.cost(id, 9200);
  assert.equal(app.state().cases[id].stage, "dual");
  app.recommend(id);
  assert.equal(app.state().cases[id].stage, "remedy");
  app.remedy(id, 65);
  assert.equal(app.state().cases[id].remedy.progress[0].percent, 65);
  app.verify(id, false);
  assert.equal(app.state().cases[id].stage, "remedy");
  app.remedy(id, 100);
  app.verify(id, true);
  assert.equal(app.state().cases[id].stage, "review");
  app.close(id);
  assert.equal(app.state().cases[id].stage, "closed");
  assert.deepEqual(Object.keys(stages), [
    "signal",
    "investigating",
    "dual",
    "remedy",
    "review",
    "closed",
  ]);
  assert.equal(
    app
      .state()
      .events.map((row) => row.action)
      .join(","),
    "observe,assess,fine,cost,recommend,remedy,verify,remedy,verify,close",
  );
});

test("来源证据摘要具备内容摘要与不可变案卷封印", () => {
  const app = harness(),
    created = app.observe(),
    id = created.id,
    record = app.state().cases[id];
  const initial = record.evidenceSeal;
  assert.match(record.evidence[0].digest, /^[a-f0-9]{64}$/);
  assert.equal(seal(record), initial);
  app.step("evidence", {
    actor: "ranger",
    id,
    minute: 492,
    evidence: {
      name: "救援交接摘要",
      kind: "rescue-record",
      body: "合成救援记录编号 DEMO-1",
    },
  });
  const changed = app.state().cases[id];
  assert.notEqual(changed.evidenceSeal, initial);
  assert.equal(changed.evidence.length, 2);
  assert.equal(changed.evidence[0].digest, record.evidence[0].digest);
  assert.equal(hash("alpha"), hash("alpha"));
  assert.notEqual(hash("alpha"), hash("beta"));
});

test("评估仅引用本案现存证据，结论冻结当前的证据封印", () => {
  const app = harness(),
    first = app.observe(),
    second = app.observe({ point: "M-B" });
  app.reject(
    "assess",
    {
      actor: "county",
      id: first.id,
      outcome: "substantiated",
      summary: "错引证据",
      evidenceIds: [app.state().cases[second.id].evidence[0].id],
    },
    "evidence",
  );
  const before = app.state().cases[first.id].evidenceSeal;
  app.assess(first.id, "substantiated");
  assert.equal(app.state().cases[first.id].assessment.seal, before);
  app.reject(
    "evidence",
    {
      actor: "ranger",
      id: first.id,
      minute: 493,
      evidence: {
        name: "调查后追加",
        kind: "field-note",
        body: "不允许改变已核事实",
      },
    },
    "stage",
  );
});

test("跨部门岗位能力彼此独立，错误岗位不污染当前版次", () => {
  const app = harness(),
    row = app.observe(),
    id = row.id;
  assert.equal(departments.ranger.can.includes("observe"), true);
  assert.equal(departments.ranger.can.includes("fine"), false);
  app.reject(
    "observe",
    {
      actor: "county",
      minute: 491,
      source: "x",
      point: "M-A",
      observed: 490,
      summary: "bad",
      evidence: { name: "n", kind: "field-note", body: "b" },
    },
    "role",
  );
  app.reject(
    "fine",
    { actor: "rescue", id, amount: 30, reference: "R" },
    "role",
  );
  app.reject(
    "cost",
    { actor: "county", id, amount: 50, operationId: "RES-X", minutes: 3 },
    "role",
  );
  assert.equal(app.state().revision, 1);
  assert.equal(app.state().nextCase, 2);
  assert.equal(app.state().events.length, 1);
});

test("行政决定与救援费用分别可为零，但两项事实均需显式核定", () => {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.reject(
    "recommend",
    { actor: "oversight", id, deadline: 580, requirements: "要求" },
    "dual",
  );
  app.fine(id, 0);
  assert.equal(app.state().cases[id].fine.status, "not-issued");
  app.reject(
    "recommend",
    { actor: "oversight", id, deadline: 580, requirements: "要求" },
    "dual",
  );
  app.cost(id, 0);
  assert.equal(app.state().cases[id].rescue.status, "not-invoiced");
  app.recommend(id);
  assert.equal(app.state().cases[id].stage, "remedy");
});

test("不属实与待补证结论不会虚构处罚或救援收费", () => {
  for (const outcome of ["unsubstantiated", "inconclusive"]) {
    const app = harness(),
      { id } = app.observe();
    app.assess(id, outcome);
    assert.equal(app.state().cases[id].stage, "review");
    app.reject(
      "fine",
      { actor: "county", id, amount: 100, reference: "不应办理" },
      "stage",
    );
    app.reject(
      "cost",
      { actor: "rescue", id, amount: 100, operationId: "RES-X", minutes: 2 },
      "stage",
    );
    app.close(id);
    assert.equal(app.state().cases[id].review.department, "公益监督");
  }
});

test("金额、时间、证据和说明边界在业务入口验证", () => {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.reject(
    "fine",
    { actor: "county", id, amount: -1, reference: "R" },
    "number",
  );
  app.reject(
    "fine",
    { actor: "county", id, amount: 1000001, reference: "R" },
    "number",
  );
  app.reject(
    "fine",
    { actor: "county", id, amount: 3.5, reference: "R" },
    "number",
  );
  app.reject(
    "fine",
    { actor: "county", id, amount: 3, reference: " " },
    "text",
  );
  assert.equal(app.state().revision, 2);
  app.fine(id, 300);
  app.cost(id, 700);
  app.reject(
    "recommend",
    { actor: "oversight", id, deadline: 600, requirements: " " },
    "text",
  );
  app.reject(
    "recommend",
    { actor: "oversight", id, deadline: 1450, requirements: "要求" },
    "number",
  );
  assert.equal(app.state().cases[id].remedy, null);
});

test("按案分页读取原证据且正文不进入摘要投影", () => {
  const app = harness(),
    { id } = app.observe();
  app.step("evidence", {
    actor: "ranger",
    id,
    minute: 492,
    evidence: { name: "补充 A", kind: "witness-note", body: "A".repeat(80) },
  });
  app.step("evidence", {
    actor: "ranger",
    id,
    minute: 493,
    evidence: { name: "补充 B", kind: "photo-note", body: "B".repeat(80) },
  });
  const current = app.state();
  assert.equal(detail(current, id).evidence[0].body, undefined);
  const first = evidencePage(current, id, { version: 3, size: 2 });
  assert.deepEqual(
    first.items.map((row) => row.name),
    ["入口踏痕记录", "补充 A"],
  );
  assert.equal(first.next, 2);
  const second = evidencePage(current, id, { version: 3, after: 2, size: 2 });
  assert.deepEqual(
    second.items.map((row) => row.name),
    ["补充 B"],
  );
  assert.equal(second.next, null);
  const frozen = evidencePage(current, id, { version: 2, size: 8 });
  assert.equal(frozen.total, 2);
  assert.equal(list(current).cases[0].evidenceCount, 3);
});

test("冻结前案卷阶段事实不随当前进度修改", () => {
  const app = harness(),
    { id } = app.observe(),
    signal = structuredClone(app.state());
  app.assess(id);
  app.fine(id);
  app.cost(id);
  assert.equal(signal.cases[id].stage, "signal");
  assert.equal(signal.cases[id].assessment, null);
  assert.equal(signal.events.length, 1);
  assert.equal(app.state().events.length, 4);
});
