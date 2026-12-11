import { button, el, link, metrics, panel, status, table, minute } from "./ui.js";
import { get, query } from "./api.js";

function summary(data) {
  return panel(
    metrics([
      ["线索案卷", data.total],
      ["行政处理合计", data.dual.administrative],
      ["救援费用核定", data.dual.rescue],
      ["已回收", data.recovery.received],
      ["待回收", data.recovery.balance],
      ["双项待核", data.dual.pending],
      ["整改逾期", data.overdue.length],
    ]),
    table(
      "案卷阶段分布",
      ["阶段", "数量"],
      data.byStage.map((row) => [row.name, row.count]),
    ),
    table(
      "合成风险点",
      ["点位", "案卷", "未闭环"],
      data.points.map((row) => [row.point, row.count, row.open]),
    ),
  );
}
export async function show(root, signal) {
  const main = el("div"),
    feedback = el("div", { "aria-live": "polite" });
  const data = await get("dashboard", { signal });
  if (signal.aborted) return;
  const trend = button("查看办理趋势");
  const chart = el("div");
  trend.addEventListener("click", async () => {
    trend.disabled = true;
    try {
      const { draw } = await import("./chart.js");
      const series = await get("trend?" + query({ version: data.revision }), {
        signal,
      });
      if (signal.aborted) return;
      const canvas = el("canvas", {
        width: 900,
        height: 300,
        role: "img",
        "aria-label": "办理事件趋势",
      });
      draw(canvas, series.bins);
      chart.replaceChildren(canvas);
      trend.hidden = true;
    } catch (error) {
      if (!signal.aborted) feedback.replaceChildren(status(error.message, true));
    } finally {
      trend.disabled = false;
    }
  });
  const open = button("展开批次原据");
  const archive = el("div");
  open.addEventListener("click", async () => {
    open.disabled = true;
    try {
      const { showEvents } = await import("./history.js");
      await showEvents(archive, data.revision, signal);
      open.hidden = true;
    } catch (error) {
      if (!signal.aborted) archive.replaceChildren(status(error.message, true));
    } finally {
      open.disabled = false;
    }
  });
  const searchButton = button("按条件筛选案卷"),
    searchArea = el("div");
  searchButton.addEventListener("click", async () => {
    searchButton.disabled = true;
    try {
      const { openSearch } = await import("./search.js");
      await openSearch(searchArea, signal);
      searchButton.hidden = true;
    } catch (error) {
      feedback.replaceChildren(status(error.message, true));
    } finally {
      searchButton.disabled = false;
    }
  });
  const reconcileButton = button("核对双项责任与回收"),
    reconcileArea = el("div");
  reconcileButton.addEventListener("click", async () => {
    reconcileButton.disabled = true;
    try {
      const { showReconciliation } = await import("./reconciliation.js");
      await showReconciliation(reconcileArea, signal);
      reconcileButton.hidden = true;
    } catch (error) {
      feedback.replaceChildren(status(error.message, true));
    } finally {
      reconcileButton.disabled = false;
    }
  });
  main.replaceChildren(
    el("h1", {}, "运营总览"),
    el("p", { class: "muted" }, "第 " + data.revision + " 版 · " + minute(data.minute)),
    summary(data),
    panel(reconcileButton, reconcileArea),
    panel(searchButton, searchArea),
    panel(trend, chart),
    panel(open, archive),
    el("div", { class: "row" }, link("巡护线索", "/field"), link("属地执法", "/county"), link("救援核算", "/rescue"), link("公益监督", "/oversight")),
    link("下载当班 CSV", "/api/dashboard.csv?" + query({ version: data.revision })),
  );
  root.replaceChildren(main, feedback);
}
