import { button, el, link, metrics, panel, status, table, minute } from "./ui.js";
import { get, query } from "./api.js";

function resultBlock(data) {
  const failing = data.integrity.records.flatMap((record) => record.issues.map((issue) => [record.id, issue]));
  return [
    metrics([
      ["账本核对", data.consistent ? "一致" : "存在差异"],
      ["行政与救援核定", data.financial.assessed],
      ["已回收", data.financial.received],
      ["未回收", data.financial.balance],
      ["案卷校验失败", data.integrity.failed],
    ]),
    table(
      "双项责任逐案对照",
      ["案号", "风险点", "阶段", "行政核定", "行政到账", "救援核定", "救援到账", "未完成项"],
      data.accountability.map((row) => [link(row.id, "/case?id=" + row.id), row.point, row.stage, row.fine.assessed ?? "待核", row.fine.received, row.rescue.assessed ?? "待核", row.rescue.received, row.missing.join("、") || "已齐全"]),
    ),
    table(
      "部门待办",
      ["部门", "待办数"],
      data.workload.map((row) => [row.name, row.count]),
    ),
    failing.length ? table("案卷不变量待查", ["案号", "问题"], failing) : status("案卷证据封印、金额守恒及事件版次均通过核对。"),
  ];
}
export async function showReconciliation(root, signal) {
  const area = el("div"),
    buttonLoad = button("重新核对");
  let request = 0;
  async function load() {
    const id = ++request;
    buttonLoad.disabled = true;
    try {
      const data = await get("reconciliation", { signal });
      if (signal.aborted || id !== request) return;
      area.replaceChildren(...resultBlock(data));
    } catch (error) {
      if (!signal.aborted) area.replaceChildren(status(error.message, true));
    } finally {
      buttonLoad.disabled = false;
    }
  }
  buttonLoad.addEventListener("click", load);
  root.replaceChildren(el("h2", {}, "责任与账本核对"), buttonLoad, area);
  await load();
}
