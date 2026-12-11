import { stages } from "../intake/catalog.js";
import { assertThat, choose, number } from "../intake/guards.js";
import { totals as financialTotals } from "./financial.js";
import { classifySignal } from "../intake/triage.js";
import { operationDetail } from "./operations.js";

export function dashboard(state) {
  const all = Object.values(state.cases),
    byStage = Object.entries(stages).map(([id, name]) => ({
      id,
      name,
      count: all.filter((row) => row.stage === id).length,
    }));
  const substantiated = all.filter((row) => row.assessment?.outcome === "substantiated");
  return {
    revision: state.revision,
    minute: state.minute,
    total: all.length,
    byStage,
    dual: {
      administrative: substantiated.reduce((sum, row) => sum + (row.fine?.amount ?? 0), 0),
      rescue: substantiated.reduce((sum, row) => sum + (row.rescue?.amount ?? 0), 0),
      pending: substantiated.filter((row) => !row.fine || !row.rescue).length,
    },
    recovery: financialTotals(all),
    overdue: all
      .filter((row) => row.remedy && row.remedy.deadline < state.minute && !row.remedy.verified?.passed)
      .map((row) => ({
        id: row.id,
        point: row.point,
        deadline: row.remedy.deadline,
        progress: row.remedy.progress.at(-1)?.percent ?? 0,
      })),
    concerns: [...new Set(all.flatMap((row) => classifySignal(row).map((tag) => tag.id)))].map((id) => ({
      id,
      label: all.flatMap((row) => classifySignal(row)).find((tag) => tag.id === id).label,
      count: all.filter((row) => classifySignal(row).some((tag) => tag.id === id)).length,
    })),
    points: [...new Set(all.map((row) => row.point))].map((point) => ({
      point,
      count: all.filter((row) => row.point === point).length,
      open: all.filter((row) => row.point === point && row.stage !== "closed").length,
    })),
    published: Object.keys(state.published ?? {}),
  };
}
export function published(state, id) {
  return choose(state.published, id, "已发布批次");
}
export function freeze(state, raw) {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  assertThat(/^[A-Za-z0-9_-]{3,30}$/.test(name), "name", "批次名称需要 3 至 30 位字符");
  if (Object.hasOwn(state.published, name)) return state.published[name];
  const version = number(raw.version ?? state.revision, 0, state.revision, "冻结版次");
  assertThat(version === state.revision, "version", "批次冻结必须针对当前已读取版本", 409);
  const at = state.events.filter((event) => event.sequence <= version).at(-1)?.minute ?? 0;
  const records = Object.values(state.cases)
    .filter((row) => row.created <= at)
    .map((row) => ({
      id: row.id,
      stage: row.stage,
      point: row.point,
      outcome: row.assessment?.outcome ?? null,
      fine: row.fine ? { amount: row.fine.amount, receipts: [...row.fine.receipts] } : null,
      rescue: row.rescue
        ? {
            amount: row.rescue.amount,
            operationId: row.rescue.operationId ?? null,
            receipts: [...row.rescue.receipts],
          }
        : null,
      deadline: row.remedy?.deadline ?? null,
      verified: row.remedy?.verified?.passed ?? null,
    }));
  const operations = Object.values(state.operations ?? {}).map((op) => operationDetail(state, op.id));
  return (state.published[name] = { name, version, minute: at, records, operations });
}
export function trend(state, options = {}) {
  const version = number(options.version ?? state.revision, 0, state.revision, "趋势版本");
  const through = state.events.filter((row) => row.sequence <= version).at(-1)?.minute ?? 0;
  const bins = [];
  for (let start = 480; start <= through; start += 30) {
    const rows = state.events.filter((row) => row.sequence <= version && row.minute >= start && row.minute < start + 30);
    bins.push({
      start,
      reported: rows.filter((row) => row.action === "observe").length,
      assessed: rows.filter((row) => row.action === "assess").length,
      remediation: rows.filter((row) => row.action === "recommend").length,
      closed: rows.filter((row) => row.action === "close").length,
    });
  }
  return { version, through, bins };
}
export function exportDashboard(data) {
  const rows = [
    ["版本", data.revision, "时点", data.minute],
    ["案卷环节", "数量"],
    ...data.byStage.map((row) => [row.name, row.count]),
    ["行政处理合计", data.dual.administrative],
    ["救援费用核定合计", data.dual.rescue],
    ["已回收", data.recovery.received],
    ["待回收", data.recovery.balance],
  ];
  const cell = (value) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  return "\ufeff" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
