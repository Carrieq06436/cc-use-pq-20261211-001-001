import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { createApp } from "../casework/server.js";
import { session } from "./browser-profile.js";

const button = (page, name) => page.getByRole("button", { name, exact: true });
async function start(mode) {
  const server = createApp(resolve("dist", mode));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: "http://127.0.0.1:" + server.address().port };
}
async function api(page, path, options) {
  return page.evaluate(
    async ([path, options]) => {
      const response = await fetch("/api/" + path, options);
      return { status: response.status, data: await response.json() };
    },
    [path, options],
  );
}
async function workflow(browser, mode) {
  const { server, url } = await start(mode),
    clients = [];
  try {
    for (const mobile of [true, false, false]) clients.push(await session(browser, mobile));
    const [fieldDesk, county, rescue] = clients;
    let caseId;
    await fieldDesk.step(
      "线索采集工作台冷开",
      async (page) => {
        await page.goto(url + "/field");
        await page.getByRole("heading", { name: "巡护线索", exact: true }).waitFor();
        await page.locator("[data-revision='0']").waitFor();
      },
      { navigation: true },
    );
    await fieldDesk.step("线索确认已提交但回执丢失", async (page) => {
      await page.getByLabel("线索来源").fill("合成巡护");
      await page.getByLabel("虚构风险点").fill("M-A");
      await page.getByLabel("发现时点").fill("490");
      await page.getByLabel("线索说明").fill("合成步道边界发现重复踩踏痕迹");
      await page.getByLabel("首条证据名称").fill("巡护摘要");
      await page.getByLabel("证据摘要").fill("本地合成证据，不含实地坐标");
      await page.route(
        "**/api/action",
        async (route) => {
          const response = await route.fetch();
          assert.equal(response.status(), 201);
          await route.abort("connectionreset");
        },
        { times: 1 },
      );
      await button(page, "登记线索").click();
      await button(page, "重试原操作").waitFor();
      const accepted = page.waitForResponse((response) => response.url().endsWith("/api/action"));
      await button(page, "重试原操作").click();
      assert.equal((await accepted).status(), 200);
      await page.getByRole("table", { name: "待处理治理线索" }).waitFor();
    });
    const list = await api(fieldDesk.page, "cases");
    caseId = list.data.cases[0].id;
    assert.equal(caseId, "C0001");
    await county.step(
      "属地执法结论引用本案证据",
      async (page) => {
        await page.goto(url + "/county");
        await button(page, "办理 " + caseId).click();
        await page.getByLabel("结论说明").fill("已核对合成现场材料");
        await page
          .getByLabel("证据名称", { exact: true })
          .check()
          .catch(async () => page.locator('input[name="evidenceIds"]').first().check());
        await button(page, "确认调查").click();
        await page.getByText("已确认 · 第 2 版").waitFor();
        const result = await api(page, "case?id=" + caseId);
        assert.equal(result.data.stage, "dual");
        await button(page, "办理 " + caseId).click();
        await page.getByLabel("行政处理金额").fill("800");
        await button(page, "核定行政处理").click();
        await page.getByText("已确认 · 第 3 版").waitFor();
      },
      { navigation: true },
    );
    await rescue.step(
      "救援岗位独立核算费用",
      async (page) => {
        await page.goto(url + "/rescue");
        await button(page, "核算 " + caseId).click();
        await page.getByLabel("合成救援行动编号").fill("RES-DEMO-77");
        await page.getByLabel("救援时长（分钟）").fill("125");
        await page.getByLabel("核定费用").fill("9200");
        await button(page, "确认救援核算").click();
        await page.getByText("已确认 · 第 4 版").waitFor();
      },
      { navigation: true },
    );
    await clients[2].step("监督复查并正式闭环", async (page) => {
      await page.goto(url + "/oversight");
      await button(page, "发出整改要求").click();
      await page.getByText("已确认 · 第 5 版").waitFor();
      const recommended = await api(page, "case?id=" + caseId);
      assert.equal(recommended.data.stage, "remedy", JSON.stringify(recommended));
      await page.goto(url + "/county");
      const resumed = await api(page, "case?id=" + caseId);
      assert.equal(resumed.data.stage, "remedy", JSON.stringify(resumed));
      const currentCases = await api(page, "cases");
      assert.equal(currentCases.data.cases[0].stage, "remedy", JSON.stringify(currentCases));
      await button(page, "刷新联办案卷").click();
      await page.locator('[data-revision="5"]').waitFor();
      assert.match(await page.locator("tr").filter({ hasText: caseId }).innerText(), /整改跟踪/);
      await button(page, "办理 " + caseId).click();
      await page.getByLabel("完成比例").fill("60");
      await page.getByLabel("进度说明").fill("合成警示与巡护整改进行中");
      await button(page, "登记整改进度").click();
      await page.getByText("已确认 · 第 6 版").waitFor();
      await button(page, "办理 " + caseId).click();
      await page.getByLabel("完成比例").fill("100");
      await page.getByLabel("进度说明").fill("合成风险点警示已完成");
      await button(page, "登记整改进度").click();
      await page.getByText("已确认 · 第 7 版").waitFor();
      await page.goto(url + "/oversight");
      await page.getByLabel("复查结论").fill("合成现场已复核");
      await page.getByLabel("确认整改通过").check();
      await button(page, "复查整改").click();
      await page.getByText("已确认 · 第 8 版").waitFor();
      await button(page, "确认闭环").click();
      await page.getByText("已确认 · 第 9 版").waitFor();
    });
    await fieldDesk.step("案卷页面冷开", async (page) => {
      await page.goto(url + "/case?id=" + caseId);
      await page.getByRole("heading", { name: caseId + " · 已闭环" }).waitFor();
      assert.equal(await page.getByText("本地合成证据，不含实地坐标").count(), 0);
    }, true);
    await fieldDesk.step("访客端按需读取调查证据", async (page) => {
      await button(page, "按需查阅证据摘要").click();
      await button(page, "展开 巡护摘要").click();
      await page.getByText("本地合成证据，不含实地坐标").waitFor();
    });
    await clients[2].step("运营首页按需读取趋势与原据", async (page) => {
      await page.goto(url + "/");
      await page.getByRole("heading", { name: "运营总览" }).waitFor();
      assert.equal(await page.locator("canvas").count(), 0);
      await button(page, "查看办理趋势").click();
      await page.locator("canvas").waitFor();
      await button(page, "展开批次原据").click();
      await page.getByRole("table", { name: "冻结范围内的办理事件" }).waitFor();
      const response = page.waitForEvent("download");
      await page.getByRole("link", { name: "下载当班 CSV" }).click();
      const download = await response;
      assert.ok(download.suggestedFilename().endsWith(".csv"));
    });
    const summary = (await api(rescue.page, "dashboard")).data;
    assert.equal(summary.total, 1);
    assert.equal(summary.dual.administrative, 800);
    assert.equal(summary.dual.rescue, 9200);
    assert.equal(summary.byStage.find((row) => row.id === "closed").count, 1);
    const profiles = await Promise.all(clients.map((item) => item.finish()));
    for (const profile of profiles) {
      assert.deepEqual(profile.errors, []);
      assert.ok(profile.steps.every((row) => !row.overflow));
    }
    return {
      summary,
      profiles,
      case: await api(rescue.page, "case?id=" + caseId),
    };
  } finally {
    await Promise.all(clients.map((item) => item.close()));
    await new Promise((done) => server.close(done));
  }
}
const browser = await chromium.launch({
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const manifest = JSON.parse(await readFile("dist/split/manifest.json", "utf8"));
  const split = await workflow(browser, "split"),
    single = await workflow(browser, "single");
  assert.deepEqual(split.summary, single.summary);
  assert.deepEqual(split.case.data, single.case.data);
  const first = split.profiles[0].steps[0],
    bytes = first.scripts.bytes,
    full = single.profiles[0].steps[0].scripts.bytes;
  assert.ok(bytes < full * 0.72);
  const files = new Set(
    manifest.chunks
      .filter((row) => first.scripts.rows.some((item) => item.path === row.path))
      .flatMap((row) => row.modules),
  );
  for (const file of [
    "portal/county.js",
    "portal/rescue.js",
    "portal/oversight.js",
    "portal/chart.js",
    "portal/case-detail.js",
  ])
    assert.equal(files.has(file), false);
  assert.ok(
    split.profiles[0].steps.some((step) =>
      step.api.rows.some((row) => row.path === "/api/evidence-body"),
    ),
  );
  console.log(
    JSON.stringify(
      {
        chromium: browser.version(),
        firstScreen: { split: bytes, single: full },
        split: split.profiles,
        single: single.profiles,
        summary: split.summary,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
