import assert from "node:assert/strict";
import test from "node:test";
import { apply } from "../casework/workflow.js";
import { fresh } from "../casework/state.js";
import { list, detail } from "../casework/projections.js";
import { listOperations, operationDetail, lineTotals } from "../casework/operations.js";
import { reconcile } from "../casework/reconciliation.js";
import { freeze } from "../casework/report.js";

function desk() {
  let state = fresh();
  function step(action, fields = {}) {
    const result = apply(state, {
      action,
      actor: "rescue",
      revision: state.revision,
      minute: state.minute,
      ...fields,
    });
    state = result.state;
    return result.receipt;
  }
  return { state: () => state, step };
}

function seedTwoCases() {
  const app = desk();
  // 两个分别调查的案卷，均已确认属实并核定行政处理。
  app.step("observe", {
    actor: "ranger", revision: 0, minute: 490, source: "巡护合成", point: "M-A",
    observed: 480, summary: "雾松岭同一救援行动关联线索",
    evidence: { name: "现场记录 A", kind: "field-note", body: "合成记录 A" },
  });
  app.step("observe", {
    actor: "ranger", revision: 1, minute: 491, source: "巡护合成", point: "M-B",
    observed: 481, summary: "石门坳同一救援行动关联线索",
    evidence: { name: "现场记录 B", kind: "field-note", body: "合成记录 B" },
  });
  app.step("assess", {
    actor: "county", revision: 2, minute: 492, id: "C0001", outcome: "substantiated",
    summary: "A 案调查属实", evidenceIds: ["E0001"],
  });
  app.step("assess", {
    actor: "county", revision: 3, minute: 493, id: "C0002", outcome: "substantiated",
    summary: "B 案调查属实", evidenceIds: ["E0002"],
  });
  app.step("fine", { actor: "county", revision: 4, minute: 494, id: "C0001", amount: 800, reference: "R-A" });
  app.step("fine", { actor: "county", revision: 5, minute: 495, id: "C0002", amount: 600, reference: "R-B" });
  return app;
}

test("同一救援行动编号关联两案：实际总成本与最终份额逐元对上且不重复计入", () => {
  const app = seedTwoCases();
  // 第一件案卷先核定 5000 并到账 2000。
  app.step("cost", {
    revision: 6, minute: 496, id: "C0001", operationId: "RES-SHARED-01", minutes: 125, amount: 5000,
  });
  app.step("collectRescue", {
    revision: 7, minute: 497, id: "C0001", amount: 2000, reference: "PAY-C1-1",
  });
  // 第二件案卷稍后拿到材料，登记同一个行动编号及其专属费用 3000。
  app.step("cost", {
    revision: 8, minute: 498, id: "C0002", operationId: "RES-SHARED-01", minutes: 95, amount: 3000,
  });
  // 共用支出材料 4000 入行动总账，待双方协调。
  app.step("rescueLine", {
    revision: 9, minute: 499, operationId: "RES-SHARED-01", scope: "shared",
    label: "两案共用索道与指挥材料", amount: 4000,
  });

  const mid = app.state();
  const midView = operationDetail(mid, "RES-SHARED-01");
  assert.equal(midView.totals.actual, 12000);
  assert.equal(midView.totals.sharedPool, 4000);
  assert.equal(midView.totals.pendingShared, 4000);
  assert.equal(listOperations(mid).operations[0].status, "coordinating");
  // 份额未定前，共享行动的案卷不能推进整改。
  assert.throws(
    () => app.step("recommend", { actor: "oversight", revision: 10, minute: 500, id: "C0001", deadline: 620, requirements: "整改" }),
    (error) => error.code === "allocation",
  );
  assert.equal(app.state().revision, 10); // 失败动作不推进版次

  // 等额确定共用份额：C1 最终 5000+2000=7000，C2 最终 3000+2000=5000。
  app.step("allocateRescue", {
    revision: 10, minute: 501, operationId: "RES-SHARED-01",
    allocations: [
      { caseId: "C0001", sharedAmount: 2000, method: "equal", basis: "共用材料 4000 元由两案等额分担" },
      { caseId: "C0002", sharedAmount: 2000, method: "equal", basis: "共用材料 4000 元由两案等额分担" },
    ],
  });
  const settled = app.state();
  const view = operationDetail(settled, "RES-SHARED-01");
  assert.deepEqual(
    view.participants.map((p) => [p.caseId, p.direct, p.sharedShare, p.shareAmount, p.received, p.balance]),
    [
      ["C0001", 5000, 2000, 7000, 2000, 5000],
      ["C0002", 3000, 2000, 5000, 0, 5000],
    ],
  );
  assert.equal(view.totals.allocated, 12000);
  assert.equal(view.totals.pendingShared, 0);
  assert.deepEqual(view.issues, []);
  assert.equal(settled.cases.C0001.rescue.amount, 7000);
  assert.equal(settled.cases.C0002.rescue.amount, 5000);
  // 逐案核定金额合计恰好等于行动实际总成本——同一段支出只计一次。
  const caseRescueSum = Object.values(settled.cases).reduce((s, c) => s + c.rescue.amount, 0);
  assert.equal(caseRescueSum, 12000);
  assert.equal(reconcile(settled).consistent, true);
  assert.deepEqual(reconcile(settled).mismatches, []);

  // C1 仍可继续登记确实属于本案的到账。
  app.step("collectRescue", {
    revision: 11, minute: 502, id: "C0001", amount: 3000, reference: "PAY-C1-2",
  });
  const after = operationDetail(app.state(), "RES-SHARED-01");
  const c1 = after.participants.find((p) => p.caseId === "C0001");
  assert.equal(c1.received, 5000);
  assert.equal(c1.balance, 2000);

  // 份额确定后两案均可推进后续整改。
  app.step("recommend", { actor: "oversight", revision: 12, minute: 503, id: "C0001", deadline: 620, requirements: "A 点警示整改" });
  app.step("recommend", { actor: "oversight", revision: 13, minute: 504, id: "C0002", deadline: 620, requirements: "B 点警示整改" });
  assert.equal(app.state().cases.C0001.stage, "remedy");
  assert.equal(app.state().cases.C0002.stage, "remedy");
});

test("份额分摊合计必须与共用池完全一致且覆盖全部关联案卷，失败保持原子", () => {
  const app = seedTwoCases();
  app.step("cost", { revision: 6, minute: 496, id: "C0001", operationId: "RES-BAD", minutes: 10, amount: 1000 });
  app.step("cost", { revision: 7, minute: 497, id: "C0002", operationId: "RES-BAD", minutes: 10, amount: 1000 });
  app.step("rescueLine", { revision: 8, minute: 498, operationId: "RES-BAD", scope: "shared", label: "共用", amount: 4000 });
  const before = app.state();
  assert.throws(
    () =>
      app.step("allocateRescue", {
        revision: 9, minute: 499, operationId: "RES-BAD",
        allocations: [
          { caseId: "C0001", sharedAmount: 1999, method: "manual", basis: "少一元" },
          { caseId: "C0002", sharedAmount: 2000, method: "manual", basis: "约定" },
        ],
      }),
    (error) => error.code === "allocation" && error.status === 422,
  );
  assert.deepEqual(app.state(), before);
  assert.deepEqual(app.state().operations["RES-BAD"].shares, {});
  assert.throws(
    () =>
      app.step("allocateRescue", {
        revision: 9, minute: 499, operationId: "RES-BAD",
        allocations: [{ caseId: "C0001", sharedAmount: 4000, method: "equal", basis: "只分一案" }],
      }),
    (error) => error.code === "allocation",
  );
  // 角色隔离：属地执法不能确定救援份额。
  assert.throws(
    () =>
      app.step("allocateRescue", {
        actor: "county", revision: 9, minute: 499, operationId: "RES-BAD",
        allocations: [
          { caseId: "C0001", sharedAmount: 2000, method: "equal", basis: "x" },
          { caseId: "C0002", sharedAmount: 2000, method: "equal", basis: "x" },
        ],
      }),
    (error) => error.code === "role",
  );
});

test("份额确定后到账仍以最终份额为上限，唯一凭据不可重复", () => {
  const app = seedTwoCases();
  app.step("cost", { revision: 6, minute: 496, id: "C0001", operationId: "RES-PAY", minutes: 10, amount: 5000 });
  app.step("collectRescue", { revision: 7, minute: 497, id: "C0001", amount: 2000, reference: "PAY-BIG" });
  app.step("cost", { revision: 8, minute: 498, id: "C0002", operationId: "RES-PAY", minutes: 10, amount: 1000 });
  app.step("rescueLine", { revision: 9, minute: 499, operationId: "RES-PAY", scope: "shared", label: "共用池", amount: 1000 });
  app.step("allocateRescue", {
    revision: 10, minute: 500, operationId: "RES-PAY",
    allocations: [
      { caseId: "C0001", sharedAmount: 500, method: "equal", basis: "共用池等额" },
      { caseId: "C0002", sharedAmount: 500, method: "equal", basis: "共用池等额" },
    ],
  });
  // C1 最终份额 5500，已到账 2000，余额 3500。
  assert.equal(app.state().cases.C0001.rescue.amount, 5500);
  assert.throws(
    () => app.step("collectRescue", { revision: 11, minute: 501, id: "C0001", amount: 3501, reference: "PAY-TOO-MUCH" }),
    (error) => error.code === "number",
  );
  assert.throws(
    () => app.step("collectRescue", { revision: 11, minute: 501, id: "C0001", amount: 100, reference: "PAY-BIG" }),
    (error) => error.code === "receipt",
  );
  app.step("collectRescue", { revision: 11, minute: 501, id: "C0001", amount: 3500, reference: "PAY-OK" });
  assert.equal(app.state().cases.C0001.rescue.receipts.reduce((s, r) => s + r.amount, 0), 5500);
});

test("同等规模的独立行动分账不需要协调份额即可推进", () => {
  const app = seedTwoCases();
  app.step("cost", { revision: 6, minute: 496, id: "C0001", operationId: "RES-INDEP-1", minutes: 125, amount: 5000 });
  app.step("collectRescue", { revision: 7, minute: 497, id: "C0001", amount: 2000, reference: "PAY-I1" });
  app.step("cost", { revision: 8, minute: 498, id: "C0002", operationId: "RES-INDEP-2", minutes: 95, amount: 3000 });
  const rows = listOperations(app.state()).operations;
  assert.deepEqual(rows.map((row) => row.status), ["independent", "independent"]);
  app.step("recommend", { actor: "oversight", revision: 9, minute: 499, id: "C0001", deadline: 620, requirements: "整改" });
  app.step("recommend", { actor: "oversight", revision: 10, minute: 500, id: "C0002", deadline: 620, requirements: "整改" });
  assert.equal(app.state().cases.C0001.stage, "remedy");
  assert.equal(app.state().cases.C0002.stage, "remedy");
  // 列表投影不携带完整收款凭据行，详情投影仍携带。
  const listed = list(app.state());
  const c1 = listed.cases.find((row) => row.id === "C0001");
  assert.equal(Object.hasOwn(c1.rescue, "receipts"), false);
  assert.equal(c1.rescue.received, 2000);
  assert.equal(c1.rescue.receiptCount, 1);
  const full = detail(app.state(), "C0001");
  assert.deepEqual(full.rescue.receipts.map((r) => r.reference), ["PAY-I1"]);
});

test("冻结报表固定当时份额与到账，后续变更不回写旧批次", () => {
  const app = seedTwoCases();
  app.step("cost", { revision: 6, minute: 496, id: "C0001", operationId: "RES-FREEZE", minutes: 125, amount: 5000 });
  app.step("collectRescue", { revision: 7, minute: 497, id: "C0001", amount: 2000, reference: "PAY-F1" });
  app.step("cost", { revision: 8, minute: 498, id: "C0002", operationId: "RES-FREEZE", minutes: 95, amount: 3000 });
  app.step("rescueLine", { revision: 9, minute: 499, operationId: "RES-FREEZE", scope: "shared", label: "共用", amount: 4000 });
  app.step("allocateRescue", {
    revision: 10, minute: 500, operationId: "RES-FREEZE",
    allocations: [
      { caseId: "C0001", sharedAmount: 2000, method: "duration", basis: "按时长 125:95 协调" },
      { caseId: "C0002", sharedAmount: 2000, method: "duration", basis: "按时长 125:95 协调" },
    ],
  });
  app.step("collectRescue", { revision: 11, minute: 501, id: "C0002", amount: 1000, reference: "PAY-F2" });
  const frozen = freeze(app.state(), { name: "shared-freeze-01", version: app.state().revision });
  const frozenJson = JSON.stringify(frozen);
  const op = frozen.operations[0];
  assert.equal(op.id, "RES-FREEZE");
  const c1 = op.participants.find((p) => p.caseId === "C0001");
  const c2 = op.participants.find((p) => p.caseId === "C0002");
  assert.equal(c1.shareAmount, 7000);
  assert.equal(c1.received, 2000);
  assert.deepEqual(c1.receipts.map((r) => r.reference), ["PAY-F1"]);
  assert.equal(c2.shareAmount, 5000);
  assert.equal(c2.received, 1000);
  assert.match(c1.basis, /时长/);
  assert.equal(frozen.records.find((r) => r.id === "C0001").rescue.operationId, "RES-FREEZE");

  // 冻结后又有新到账，旧批次内容不变。
  app.step("collectRescue", { revision: 12, minute: 502, id: "C0001", amount: 1000, reference: "PAY-F3" });
  const again = freeze(app.state(), { name: "shared-freeze-01", version: app.state().revision });
  assert.equal(JSON.stringify(again), frozenJson);
  assert.equal(again.operations[0].participants.find((p) => p.caseId === "C0001").received, 2000);
  assert.equal(app.state().operations["RES-FREEZE"].shares.C0001.amount, 7000);
});

test("逐案核定合计超过行动实际总成本时核对页标记重复计入", () => {
  const app = seedTwoCases();
  app.step("cost", { revision: 6, minute: 496, id: "C0001", operationId: "RES-DUP", minutes: 60, amount: 5000 });
  app.step("cost", { revision: 7, minute: 497, id: "C0002", operationId: "RES-DUP", minutes: 30, amount: 3000 });
  app.step("rescueLine", { revision: 8, minute: 498, operationId: "RES-DUP", scope: "shared", label: "共用", amount: 0 });
  app.step("allocateRescue", {
    revision: 9, minute: 499, operationId: "RES-DUP",
    allocations: [
      { caseId: "C0001", sharedAmount: 0, method: "equal", basis: "无共用池" },
      { caseId: "C0002", sharedAmount: 0, method: "equal", basis: "无共用池" },
    ],
  });
  assert.equal(reconcile(app.state()).consistent, true);
  // 模拟主管担心的情形：同一行动下 C1 的已确认支出又被重复核入一次。
  app.state().cases.C0001.rescue.amount += 5000;
  const check = reconcile(app.state());
  assert.equal(check.consistent, false);
  assert.ok(check.mismatches.some((message) => message.includes("重复计入")));
});

test("行动总账汇总说明已核定、待分担与未回收", () => {
  const app = seedTwoCases();
  app.step("cost", { revision: 6, minute: 496, id: "C0001", operationId: "RES-LEDGER", minutes: 60, amount: 4000 });
  app.step("collectRescue", { revision: 7, minute: 497, id: "C0001", amount: 1500, reference: "PAY-L1" });
  app.step("cost", { revision: 8, minute: 498, id: "C0002", operationId: "RES-LEDGER", minutes: 30, amount: 2000 });
  app.step("rescueLine", { revision: 9, minute: 499, operationId: "RES-LEDGER", scope: "shared", label: "待协调共用", amount: 1000 });
  const { summary, operations } = listOperations(app.state());
  const row = operations.find((op) => op.id === "RES-LEDGER");
  assert.equal(row.actualTotal, 7000); // 4000 + 2000 两笔单案核定行 + 1000 共用行
  assert.equal(row.assessed, 6000); // 逐案已核定金额
  assert.equal(row.sharedPool, 1000);
  assert.equal(row.pendingShared, 1000); // 仍待双方协调分担
  assert.equal(row.received, 1500); // 已回收
  assert.equal(row.outstanding, 4500); // C1 余额 2500 + C2 余额 2000
  assert.equal(summary.pendingShared, 1000);
  assert.equal(row.status, "coordinating");
  assert.equal(reconcile(app.state()).consistent, true);
});
