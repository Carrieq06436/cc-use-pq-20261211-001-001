import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../casework/server.js";

async function server(t) {
  const root = await mkdtemp(join(tmpdir(), "mountain-shared-http-"));
  const app = createApp(root);
  await new Promise((resolve, reject) => {
    app.once("error", reject);
    app.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => app.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + app.address().port;
  let op = 0;
  async function action(payload, actorKey) {
    op += 1;
    const response = await fetch(base + "/api/action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Operation-Id": actorKey ?? "shared-http-op-" + String(op).padStart(4, "0"),
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    assert.equal(response.status, payload.__expect ?? 201, JSON.stringify(data));
    return data;
  }
  async function get(path, status = 200) {
    const response = await fetch(base + "/api/" + path);
    assert.equal(response.status, status, path);
    return response.json();
  }
  return { base, action, get };
}

function seedCase(action, id, point, revision) {
  return action({
    action: "observe", actor: "ranger", revision, minute: 490 + revision,
    source: "合成巡护", point, observed: 480, summary: "共享行动 HTTP 案卷 " + id,
    evidence: { name: "记录 " + id, kind: "field-note", body: "合成正文 " + id },
  });
}

test("HTTP 共享行动列表不返回完整收款记录，展开行动才返回关联案卷与依据", async (t) => {
  const { action, get } = await server(t);
  await seedCase(action, "C0001", "M-A", 0);
  await seedCase(action, "C0002", "M-B", 1);
  await action({ action: "assess", actor: "county", revision: 2, minute: 492, id: "C0001", outcome: "substantiated", summary: "属实", evidenceIds: ["E0001"] });
  await action({ action: "assess", actor: "county", revision: 3, minute: 493, id: "C0002", outcome: "substantiated", summary: "属实", evidenceIds: ["E0002"] });
  await action({ action: "cost", actor: "rescue", revision: 4, minute: 494, id: "C0001", operationId: "RES-HTTP-SHARED", minutes: 120, amount: 6000 });
  await action({ action: "collectRescue", actor: "rescue", revision: 5, minute: 495, id: "C0001", amount: 2000, reference: "PAY-HTTP-SECRET" });
  await action({ action: "cost", actor: "rescue", revision: 6, minute: 496, id: "C0002", operationId: "RES-HTTP-SHARED", minutes: 60, amount: 2000 });

  const cases = await get("cases");
  const listText = JSON.stringify(cases);
  assert.ok(!listText.includes("PAY-HTTP-SECRET"), "列表不得泄露关联案卷完整收款凭据");
  const c1 = cases.cases.find((row) => row.id === "C0001");
  assert.equal(Object.hasOwn(c1.rescue, "receipts"), false);
  assert.equal(c1.rescue.received, 2000);

  const actions = await get("rescue-actions");
  const row = actions.operations.find((item) => item.id === "RES-HTTP-SHARED");
  assert.equal(row.shared, true);
  assert.equal(row.status, "coordinating");
  assert.equal(row.actualTotal, 8000);
  assert.equal(row.received, 2000);
  assert.ok(!JSON.stringify(actions).includes("PAY-HTTP-SECRET"), "行动列表同样不含凭据行");

  const detail = await get("rescue-action?id=RES-HTTP-SHARED");
  assert.deepEqual(detail.participants.map((p) => p.caseId), ["C0001", "C0002"]);
  assert.equal(detail.participants[0].receipts[0].reference, "PAY-HTTP-SECRET");

  await action({
    action: "rescueLine", actor: "rescue", revision: 7, minute: 497,
    operationId: "RES-HTTP-SHARED", scope: "shared", label: "共用支出材料", amount: 4000,
  });
  await action({
    action: "allocateRescue", actor: "rescue", revision: 8, minute: 498, operationId: "RES-HTTP-SHARED",
    allocations: [
      { caseId: "C0001", sharedAmount: 2400, method: "duration", basis: "按 120:60 时长分担 4000" },
      { caseId: "C0002", sharedAmount: 1600, method: "duration", basis: "按 120:60 时长分担 4000" },
    ],
  });
  const settled = await get("rescue-action?id=RES-HTTP-SHARED");
  const byId = Object.fromEntries(settled.participants.map((p) => [p.caseId, p]));
  assert.equal(byId.C0001.shareAmount, 8400);
  assert.equal(byId.C0002.shareAmount, 3600);
  assert.equal(settled.totals.actual, 12000);
  assert.deepEqual(settled.issues, []);

  await action({
    action: "publish", actor: "oversight", revision: 9, minute: 499,
    name: "http-shared-01", version: 9,
  });
  const report = await get("freeze?name=http-shared-01");
  assert.equal(report.operations[0].id, "RES-HTTP-SHARED");
  assert.equal(report.operations[0].participants[0].shareAmount, 8400);
  assert.ok(JSON.stringify(report).includes("PAY-HTTP-SECRET"));
});

test("HTTP 共享分账边界：分摊不平、未知行动与越权动作返回标准错误", async (t) => {
  const { action, get } = await server(t);
  await seedCase(action, "C0001", "M-A", 0);
  await action({ action: "assess", actor: "county", revision: 1, minute: 491, id: "C0001", outcome: "substantiated", summary: "属实", evidenceIds: ["E0001"] });
  await action({ action: "cost", actor: "rescue", revision: 2, minute: 492, id: "C0001", operationId: "RES-EDGE", minutes: 10, amount: 1000 });
  await action({
    action: "rescueLine", actor: "rescue", revision: 3, minute: 493,
    operationId: "RES-EDGE", scope: "shared", label: "池", amount: 500,
  });
  const bad = await action({
    __expect: 422,
    action: "allocateRescue", actor: "rescue", revision: 4, minute: 494, operationId: "RES-EDGE",
    allocations: [{ caseId: "C0001", sharedAmount: 400, method: "manual", basis: "差一百" }],
  }, "shared-http-edge-0001");
  assert.equal(bad.code, "allocation");
  assert.equal(bad.details.pool, 500);

  const role = await action({
    __expect: 403,
    action: "allocateRescue", actor: "county", revision: 4, minute: 494, operationId: "RES-EDGE",
    allocations: [{ caseId: "C0001", sharedAmount: 500, method: "equal", basis: "x" }],
  }, "shared-http-edge-0002");
  assert.equal(role.code, "role");

  await get("rescue-action?id=RES-MISSING", 404);
  const missingLine = await action({
    __expect: 404,
    action: "rescueLine", actor: "rescue", revision: 4, minute: 494,
    operationId: "RES-NONE", scope: "shared", label: "x", amount: 1,
  }, "shared-http-edge-0003");
  assert.equal(missingLine.code, "missing");

  // 失败后版次不前进，修正分摊后成功。
  await action({
    action: "allocateRescue", actor: "rescue", revision: 4, minute: 495, operationId: "RES-EDGE",
    allocations: [{ caseId: "C0001", sharedAmount: 500, method: "equal", basis: "单案承担共用池" }],
  }, "shared-http-edge-0004");
  const detail = await get("rescue-action?id=RES-EDGE");
  assert.equal(detail.participants[0].shareAmount, 1500);
});
