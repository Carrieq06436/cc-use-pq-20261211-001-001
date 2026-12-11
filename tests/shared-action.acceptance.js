import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { createApp } from "../casework/server.js";
import { session } from "./browser-profile.js";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const BUDGET_BYTES = 15 * 1024;

async function startServer() {
  const server = createApp(resolve("dist", "split"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: "http://127.0.0.1:" + server.address().port };
}
async function postAction(base, payload, key) {
  const response = await fetch(base + "/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Operation-Id": key },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  assert.equal(response.status, 201, JSON.stringify(data));
  return data;
}
async function getJson(base, path) {
  const response = await fetch(base + "/api/" + path);
  assert.equal(response.status, 200, path + " " + JSON.stringify(await response.clone().json().catch(() => null)));
  return response.json();
}

// 共享行动场景：一次出动关联 C0001/C0002，C1 已核定 5000 并到账 2000，
// C2 已登记同一编号与专属费用 3000；共用材料 4000 与份额协调由移动界面完成。
async function seedShared(base) {
  await postAction(base, {
    action: "observe", actor: "ranger", revision: 0, minute: 490,
    source: "合成巡护", point: "M-A", observed: 480,
    summary: "雾松岭一次救援同时协助两个案卷",
    evidence: { name: "巡护摘要 A", kind: "field-note", body: "合成记录 A" },
  }, "shared-seed-op-0001");
  await postAction(base, {
    action: "observe", actor: "ranger", revision: 1, minute: 491,
    source: "合成巡护", point: "M-B", observed: 481,
    summary: "石门坳同一次救援的第二个案卷",
    evidence: { name: "巡护摘要 B", kind: "field-note", body: "合成记录 B" },
  }, "shared-seed-op-0002");
  await postAction(base, {
    action: "assess", actor: "county", revision: 2, minute: 492, id: "C0001",
    outcome: "substantiated", summary: "A 案调查属实", evidenceIds: ["E0001"],
  }, "shared-seed-op-0003");
  await postAction(base, {
    action: "assess", actor: "county", revision: 3, minute: 493, id: "C0002",
    outcome: "substantiated", summary: "B 案调查属实", evidenceIds: ["E0002"],
  }, "shared-seed-op-0004");
  await postAction(base, {
    action: "fine", actor: "county", revision: 4, minute: 494, id: "C0001",
    amount: 800, reference: "FINE-SHARED-A",
  }, "shared-seed-op-0005");
  await postAction(base, {
    action: "fine", actor: "county", revision: 5, minute: 495, id: "C0002",
    amount: 600, reference: "FINE-SHARED-B",
  }, "shared-seed-op-0006");
  await postAction(base, {
    action: "cost", actor: "rescue", revision: 6, minute: 496, id: "C0001",
    operationId: "RES-SHARED-01", minutes: 125, amount: 5000,
  }, "shared-seed-op-0007");
  await postAction(base, {
    action: "collectRescue", actor: "rescue", revision: 7, minute: 497, id: "C0001",
    amount: 2000, reference: "PAY-SHARED-C1-1",
  }, "shared-seed-op-0008");
  await postAction(base, {
    action: "cost", actor: "rescue", revision: 8, minute: 498, id: "C0002",
    operationId: "RES-SHARED-01", minutes: 95, amount: 3000,
  }, "shared-seed-op-0009");
}

// 同等规模对照：同样两案、同样 5000/3000 核定与 2000 到账，但各自独立行动编号、分账办理。
async function seedIndependent(base) {
  await postAction(base, {
    action: "observe", actor: "ranger", revision: 0, minute: 490,
    source: "合成巡护", point: "M-A", observed: 480,
    summary: "独立行动对照案卷 A",
    evidence: { name: "巡护摘要 A", kind: "field-note", body: "合成记录 A" },
  }, "indep-seed-op-0001");
  await postAction(base, {
    action: "observe", actor: "ranger", revision: 1, minute: 491,
    source: "合成巡护", point: "M-B", observed: 481,
    summary: "独立行动对照案卷 B",
    evidence: { name: "巡护摘要 B", kind: "field-note", body: "合成记录 B" },
  }, "indep-seed-op-0002");
  await postAction(base, {
    action: "assess", actor: "county", revision: 2, minute: 492, id: "C0001",
    outcome: "substantiated", summary: "A 案调查属实", evidenceIds: ["E0001"],
  }, "indep-seed-op-0003");
  await postAction(base, {
    action: "assess", actor: "county", revision: 3, minute: 493, id: "C0002",
    outcome: "substantiated", summary: "B 案调查属实", evidenceIds: ["E0002"],
  }, "indep-seed-op-0004");
  await postAction(base, {
    action: "fine", actor: "county", revision: 4, minute: 494, id: "C0001",
    amount: 800, reference: "FINE-IND-A",
  }, "indep-seed-op-0005");
  await postAction(base, {
    action: "fine", actor: "county", revision: 5, minute: 495, id: "C0002",
    amount: 600, reference: "FINE-IND-B",
  }, "indep-seed-op-0006");
  await postAction(base, {
    action: "cost", actor: "rescue", revision: 6, minute: 496, id: "C0001",
    operationId: "RES-INDEP-1", minutes: 125, amount: 5000,
  }, "indep-seed-op-0007");
  await postAction(base, {
    action: "collectRescue", actor: "rescue", revision: 7, minute: 497, id: "C0001",
    amount: 2000, reference: "PAY-IND-C1-1",
  }, "indep-seed-op-0008");
  await postAction(base, {
    action: "cost", actor: "rescue", revision: 8, minute: 498, id: "C0002",
    operationId: "RES-INDEP-2", minutes: 95, amount: 3000,
  }, "indep-seed-op-0009");
}

function assertListPrivacy(body, receiptMarker) {
  const text = JSON.stringify(body);
  assert.equal(text.includes(receiptMarker), false, "核算列表不得携带关联案卷完整收款记录");
  for (const row of body.cases) {
    if (row.rescue) assert.equal(Object.hasOwn(row.rescue, "receipts"), false, "列表救援投影不含 receipts 行");
    if (row.fine) assert.equal(Object.hasOwn(row.fine, "receipts"), false, "列表行政投影不含 receipts 行");
  }
}

const browser = await chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const manifest = JSON.parse(await readFile("dist/split/manifest.json", "utf8"));
const rescueChunk = manifest.chunks.find((row) => row.modules.includes("portal/rescue.js"));
const rescueActionChunk = manifest.chunks.find((row) => row.modules.includes("portal/rescue-action.js"));
assert.ok(rescueChunk, "构建清单缺少 rescue 岗位块");
assert.ok(rescueActionChunk, "构建清单缺少 rescue-action 延迟块");
assert.ok(rescueChunk.bytes <= BUDGET_BYTES, "rescue 脚本正文 " + rescueChunk.bytes + " 超过 15 KiB");

const shared = await startServer();
const independent = await startServer();
const sharedSession = await session(browser, true);
const indepSession = await session(browser, true);
const comparison = { budgetBytes: BUDGET_BYTES, rescueChunkBytes: rescueChunk.bytes, rescueChunkPath: rescueChunk.path };

try {
  await seedShared(shared.url);
  await seedIndependent(independent.url);

  // ---------- 共享行动：移动救援岗列表冷开 ----------
  let sharedList = null;
  await sharedSession.step("移动救援岗核算列表到可选中案卷", async (page) => {
    const listResponse = page.waitForResponse((response) => response.url().endsWith("/api/cases"));
    await page.goto(shared.url + "/rescue");
    await page.getByRole("heading", { name: "救援核算", exact: true }).waitFor();
    await button(page, "核算 C0001").waitFor();
    await button(page, "核算 C0002").waitFor();
    await page.getByRole("table", { name: "救援行动总账" }).waitFor();
    await button(page, "展开行动 RES-SHARED-01").waitFor();
    const response = await listResponse;
    sharedList = { bytes: (await response.body()).length, data: await response.json() };
  }, { navigation: true });
  assertListPrivacy(sharedList.data, "PAY-SHARED-C1-1");
  assert.equal(sharedList.data.cases.find((row) => row.id === "C0001").rescue.received, 2000);

  // ---------- 对照：同等规模独立行动列表 ----------
  let indepList = null;
  await indepSession.step("移动救援岗对照独立行动列表", async (page) => {
    const listResponse = page.waitForResponse((response) => response.url().endsWith("/api/cases"));
    await page.goto(independent.url + "/rescue");
    await page.getByRole("heading", { name: "救援核算", exact: true }).waitFor();
    await button(page, "核算 C0001").waitFor();
    await button(page, "核算 C0002").waitFor();
    await page.getByRole("table", { name: "救援行动总账" }).waitFor();
    const response = await listResponse;
    indepList = { bytes: (await response.body()).length, data: await response.json() };
  }, { navigation: true });
  assertListPrivacy(indepList.data, "PAY-IND-C1-1");

  // ---------- 展开共享行动：其他案卷与核对依据、完整收款记录才到达 ----------
  let actionDetail = null;
  await sharedSession.step("展开共享行动核对其他案卷与依据", async (page) => {
    const detailResponse = page.waitForResponse((response) => response.url().includes("/api/rescue-action?"));
    await button(page, "展开行动 RES-SHARED-01").click();
    await page.getByRole("table", { name: "关联案卷与核对依据" }).waitFor();
    actionDetail = await (await detailResponse).json();
    assert.deepEqual(actionDetail.participants.map((p) => p.caseId), ["C0001", "C0002"]);
    const basisTable = page.getByRole("table", { name: "关联案卷与核对依据" });
    await basisTable.innerText();
    await page.getByText("PAY-SHARED-C1-1").waitFor();
    await page.getByText("尚未确定份额").first().waitFor();
    const text = await page.locator("main").innerText();
    for (const fragment of ["C0002", "RES-SHARED-01", "5000", "3000", "可归单案", "核对依据"])
      assert.ok(text.includes(fragment), "行动展开后缺少 " + fragment);
  });
  assert.equal(actionDetail.totals.actual, 8000);
  assert.equal(actionDetail.participants[0].receipts[0].reference, "PAY-SHARED-C1-1");

  // ---------- 移动端登记共用材料并确定份额 ----------
  await sharedSession.step("登记共用支出材料并等额确定份额", async (page) => {
    await page.getByLabel("费用归属").selectOption("shared");
    await page.getByLabel("费用说明").fill("两案共用索道与指挥材料");
    await page.getByLabel("费用金额（元）").fill("4000");
    await button(page, "登记行动费用材料").click();
    await page.getByText("已确认 · 第 10 版").waitFor();
    await page.getByText("两案共用索道与指挥材料").waitFor();

    await page.locator('input[name="shared_C0001"]').fill("2000");
    await page.locator('input[name="shared_C0002"]').fill("2000");
    await page.locator('input[name="basis_C0001"]').fill("共用材料 4000 元由两案等额分担");
    await page.locator('input[name="basis_C0002"]').fill("共用材料 4000 元由两案等额分担");
    await button(page, "确定各案份额").click();
    await page.getByText("已确认 · 第 11 版").waitFor();
    // 成功提示先于面板重绘出现，等待只有重绘后才有的结清标记再断言。
    await page.getByText("份额已按核对依据确定").waitFor();
    const tableText = await page.getByRole("table", { name: "关联案卷与核对依据" }).innerText();
    assert.ok(tableText.includes("7000") && tableText.includes("5000"));
    assert.ok(tableText.includes("共用材料 4000 元由两案等额分担"));
    const actionMetrics = await page.locator(".stats").last().innerText();
    assert.ok(actionMetrics.includes("12000"), "行动总账总成本应为 12000：" + actionMetrics);
    assert.match(actionMetrics, /仍待分担\s*0/);
  });

  // ---------- 协调后继续登记 C1 真实到账 ----------
  await sharedSession.step("继续登记第一件案卷的到账", async (page) => {
    await button(page, "核算 C0001").click();
    await page.getByLabel("到账凭据").fill("PAY-SHARED-C1-2");
    await page.getByLabel("到账金额").fill("3000");
    await button(page, "登记救援费用到账").click();
    await page.getByText("已确认 · 第 12 版").waitFor();
    // 重新展开行动，总账应反映新到账与最终份额。
    await button(page, "展开行动 RES-SHARED-01").click();
    await page.getByText("PAY-SHARED-C1-2").waitFor();
    const detail = await getJson(shared.url, "rescue-action?id=RES-SHARED-01");
    const c1 = detail.participants.find((p) => p.caseId === "C0001");
    assert.equal(c1.shareAmount, 7000);
    assert.equal(c1.received, 5000);
    assert.equal(c1.balance, 2000);
    assert.equal(detail.totals.actual, 12000);
    assert.deepEqual(detail.issues, []);
  });
  await postAction(shared.url, {
    action: "collectRescue", actor: "rescue", revision: 12, minute: 499, id: "C0002",
    amount: 1000, reference: "PAY-SHARED-C2-1",
  }, "shared-seed-op-0013");

  // ---------- 冻结报表在移动监督页打开，呈现当时份额与到账 ----------
  await sharedSession.step("打开冻结报表核对当时份额与到账", async (page) => {
    await page.goto(shared.url + "/oversight");
    await page.getByRole("heading", { name: "公益监督", exact: true }).waitFor();
    await page.getByLabel("发布批次名").fill("shared-freeze-01");
    await button(page, "冻结当班核对").click();
    await page.getByText("已确认 · 第 14 版").waitFor();
    await button(page, "打开冻结报表 shared-freeze-01").waitFor();
    await button(page, "打开冻结报表 shared-freeze-01").click();
    await page.getByRole("table", { name: "冻结案卷份额与到账" }).waitFor();
    const text = await page.locator("main").innerText();
    for (const fragment of [
      "shared-freeze-01", "7000", "5000", "RES-SHARED-01",
      "PAY-SHARED-C1-1", "PAY-SHARED-C1-2", "PAY-SHARED-C2-1",
      "共用材料 4000 元由两案等额分担",
    ])
      assert.ok(text.includes(fragment), "冻结报表缺少 " + fragment);
  }, { navigation: true });

  // 冻结后再发生到账，旧批次保持当时快照。
  await postAction(shared.url, {
    action: "collectRescue", actor: "rescue", revision: 14, minute: 500, id: "C0001",
    amount: 2000, reference: "PAY-SHARED-C1-3",
  }, "shared-seed-op-0015");
  const frozen = await getJson(shared.url, "freeze?name=shared-freeze-01");
  const frozenC1 = frozen.operations[0].participants.find((p) => p.caseId === "C0001");
  assert.equal(frozenC1.received, 5000);
  assert.deepEqual(frozenC1.receipts.map((r) => r.reference), ["PAY-SHARED-C1-1", "PAY-SHARED-C1-2"]);
  assert.ok(!JSON.stringify(frozen).includes("PAY-SHARED-C1-3"));

  // 主管核对页：共享行动分账表与逐案责任同时呈现，账本保持一致。
  await sharedSession.step("主管核对页查看共享行动分账", async (page) => {
    await page.goto(shared.url + "/");
    await page.getByRole("heading", { name: "运营总览", exact: true }).waitFor();
    await button(page, "核对双项责任与回收").click();
    const tieTable = page.getByRole("table", { name: /共享行动分账核对/ });
    await tieTable.waitFor();
    const text = await page.locator("main").innerText();
    assert.ok(text.includes("RES-SHARED-01"), "核对页缺少共享行动编号");
    assert.ok(text.includes("共享行动 · 份额已确定"), "核对页应显示份额已确定");
    assert.ok(text.includes("一致"), "账本核对应一致");
    await page.getByRole("table", { name: "双项责任逐案对照" }).waitFor();
  }, { navigation: true });

  // ---------- 对照场景展开独立行动 ----------
  await indepSession.step("展开同等规模独立行动核对", async (page) => {
    await button(page, "展开行动 RES-INDEP-1").click();
    await page.getByRole("table", { name: "关联案卷与核对依据" }).waitFor();
    await page.getByText("PAY-IND-C1-1").waitFor();
    const detail = await getJson(independent.url, "rescue-action?id=RES-INDEP-1");
    assert.equal(detail.shared, false);
    assert.equal(detail.participants.length, 1);
    assert.equal(detail.totals.actual, 5000);
  });

  const sharedProfile = await sharedSession.finish();
  const indepProfile = await indepSession.finish();

  const firstShared = sharedProfile.steps[0];
  const firstIndep = indepProfile.steps[0];
  assert.ok(
    firstShared.scripts.bytes <= BUDGET_BYTES,
    "核算列表可选中时已加载脚本正文合计 " + firstShared.scripts.bytes + " 超过 15 KiB",
  );
  const rescueRowsShared = firstShared.scripts.rows.filter((row) => row.path.includes("/js/rescue-"));
  const rescueRow = rescueRowsShared.find((row) => !row.path.includes("rescue-action"));
  assert.ok(rescueRow, "移动列表未加载 rescue 岗位块");
  assert.ok(rescueRow.bytes <= BUDGET_BYTES, "浏览器实测 rescue 脚本正文超过 15 KiB：" + rescueRow.bytes);
  assert.equal(
    firstShared.scripts.rows.some((row) => row.path.includes("rescue-action")),
    false,
    "进入列表即可选中案卷时不应加载共享行动明细块",
  );
  comparison.shared = {
    rescueChunkBytes: rescueRow.bytes,
    casesResponseBytes: sharedList.bytes,
    apiPaths: firstShared.api.rows.map((row) => row.path),
    apiBytes: firstShared.api.bytes,
    listHasFullReceipts: JSON.stringify(sharedList.data).includes("PAY-SHARED-C1-1"),
    actionDetailRequestedBeforeExpand: firstShared.api.rows.some((row) => row.path === "/api/rescue-action"),
  };
  comparison.independent = {
    rescueChunkBytes: firstIndep.scripts.rows
      .filter((row) => row.path.includes("/js/rescue-") && !row.path.includes("rescue-action"))
      .reduce((n, row) => Math.max(n, row.bytes), 0),
    casesResponseBytes: indepList.bytes,
    apiPaths: firstIndep.api.rows.map((row) => row.path),
    apiBytes: firstIndep.api.bytes,
    listHasFullReceipts: JSON.stringify(indepList.data).includes("PAY-IND-C1-1"),
  };
  for (const [label, profile] of [["shared", sharedProfile], ["independent", indepProfile]]) {
    assert.deepEqual(profile.errors, [], label + " 移动救援岗存在页面错误");
    for (const step of profile.steps)
      assert.equal(step.overflow, false, label + " 步骤横向溢出：" + step.title);
  }
  console.log(JSON.stringify({ chromium: browser.version(), comparison, sharedSteps: sharedProfile.steps.map((s) => ({ title: s.title, ms: s.ms, overflow: s.overflow, scripts: s.scripts.bytes, api: s.api.bytes })) }, null, 2));
} finally {
  await sharedSession.close().catch(() => {});
  await indepSession.close().catch(() => {});
  await browser.close();
  await Promise.all([
    new Promise((done) => shared.server.close(done)),
    new Promise((done) => independent.server.close(done)),
  ]);
}
console.log("共享行动移动 Chromium 分账验收通过");
