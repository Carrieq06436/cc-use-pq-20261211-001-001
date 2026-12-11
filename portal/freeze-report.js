import { el, metrics, panel, table, minute } from "./ui.js";
import { get, query } from "./api.js";

const STAGE_NAMES = {
  signal: "待核线索",
  investigating: "调查中",
  dual: "双项责任待核",
  remedy: "整改跟踪",
  review: "监督复核",
  closed: "已闭环",
};

function receiptText(receipts) {
  return receipts.length
    ? receipts.map((row) => row.reference + " " + row.amount + "元@" + minute(row.minute)).join("；")
    : "—";
}

export function renderFreezeReport(report) {
  const rescueTotal = report.records.reduce((sum, row) => sum + (row.rescue?.amount ?? 0), 0);
  const rescueReceived = report.records.reduce(
    (sum, row) => sum + (row.rescue?.receipts ?? []).reduce((n, r) => n + r.amount, 0),
    0,
  );
  const operationPanels = (report.operations ?? []).map((op) =>
    panel(
      el(
        "h3",
        {},
        "冻结行动 " + op.id + " · " + (op.shared ? "共享行动" : "独立行动") + " · 实际总成本 " + op.totals.actual,
      ),
      table(
        "冻结时各案份额与核对依据",
        ["案号", "最终份额", "可归单案", "分摊共用", "分摊方式", "核对依据", "已到账"],
        op.participants.map((p) => [
          p.caseId,
          p.shareAmount ?? "待核",
          p.direct,
          p.sharedShare ?? "未定",
          p.methodName ?? "—",
          p.basis ?? "—",
          p.received,
        ]),
      ),
      table(
        "冻结时行动到账记录",
        ["案号", "凭据", "金额", "时点"],
        op.participants.flatMap((p) => p.receipts.map((r) => [p.caseId, r.reference, r.amount, minute(r.minute)])),
      ),
    ),
  );
  return panel(
    el("h2", {}, "冻结报表 · " + report.name),
    el("p", { class: "muted" }, "冻结版次 " + report.version + " · 冻结时点 " + minute(report.minute) + " · 内容为发布当时快照，不随后续办理变化"),
    metrics([
      ["冻结案卷", report.records.length],
      ["冻结行动", (report.operations ?? []).length],
      ["救援份额合计", rescueTotal],
      ["救援到账合计", rescueReceived],
    ]),
    table(
      "冻结案卷份额与到账",
      ["案号", "风险点", "阶段", "救援行动", "救援份额", "救援到账", "到账凭据"],
      report.records.map((row) => [
        row.id,
        row.point,
        STAGE_NAMES[row.stage] ?? row.stage,
        row.rescue?.operationId ?? "—",
        row.rescue ? row.rescue.amount : "待核",
        row.rescue ? row.rescue.receipts.reduce((s, r) => s + r.amount, 0) : "—",
        row.rescue ? receiptText(row.rescue.receipts) : "—",
      ]),
    ),
    ...operationPanels,
  );
}

export async function openFreeze(root, name, signal) {
  root.replaceChildren(el("p", { class: "status" }, "正在打开冻结报表 " + name + " …"));
  const report = await get("freeze?" + query({ name }), { signal });
  if (signal.aborted) return;
  root.replaceChildren(renderFreezeReport(report));
}
