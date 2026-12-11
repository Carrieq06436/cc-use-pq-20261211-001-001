import { field, form, input, el, metrics, panel, status, table, minute, button } from "./ui.js";
import { get, submitter } from "./api.js";

function newSignal(revision, now, send) {
  const source = input("source", "现场巡护", { maxlength: 50, required: true });
  const point = input("point", "M-A", { maxlength: 30, required: true });
  const observed = input("observed", now, {
    type: "number",
    min: 0,
    max: 1440,
    required: true,
  });
  const summary = el("textarea", { name: "summary", required: true, maxlength: 180 }, "合成风险观察");
  const evidenceName = input("name", "坡面步道边缘踩踏痕迹", {
    maxlength: 80,
    required: true,
  });
  const kind = document.createElement("select");
  kind.name = "kind";
  for (const [value, label] of [
    ["field-note", "现场记录"],
    ["photo-note", "照片说明"],
    ["witness-note", "目击摘要"],
    ["rescue-record", "救援记录"],
  ]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    kind.append(option);
  }
  const evidenceBody = el("textarea", { name: "body", required: true, maxlength: 1500 }, "本地合成证据描述，不含真实坐标或个人资料。");
  return form(
    [field("线索来源", source), field("虚构风险点", point), field("发现时点", observed), field("线索说明", summary), field("首条证据名称", evidenceName), field("证据类型", kind), field("证据摘要", evidenceBody)],
    "登记线索",
    (values) =>
      send({
        action: "observe",
        actor: "ranger",
        revision,
        minute: Number(values.observed),
        source: values.source,
        point: values.point,
        observed: Number(values.observed),
        summary: values.summary,
        evidence: { name: values.name, kind: values.kind, body: values.body },
      }),
  );
}
function tableRows(data) {
  return table(
    "待处理治理线索",
    ["案号", "风险点", "阶段", "证据数", "发现时点", "线索"],
    data.cases.map((row) => [row.id, row.point, row.status, row.evidenceCount, minute(row.observed), row.summary]),
  );
}
export async function show(root, signal) {
  const feedback = el("div", { "aria-live": "polite" }),
    content = el("div");
  let serial = 0;
  const writer = submitter({ feedback, signal, onSuccess: refresh });
  async function refresh() {
    const index = ++serial;
    const [cases, departments] = await Promise.all([get("cases", { signal }), get("departments", { signal })]);
    if (signal.aborted || index !== serial) return;
    content.dataset.revision = cases.revision;
    content.replaceChildren(
      metrics([
        ["案卷数量", cases.cases.length],
        ["当前时点", minute(cases.minute)],
        ["线索来源", departments.departments.find((row) => row.id === "ranger").name],
      ]),
      panel(el("h2", {}, "巡护线索登记"), newSignal(cases.revision, cases.minute, writer.send)),
      tableRows(cases),
    );
  }
  root.replaceChildren(el("h1", {}, "巡护线索"), feedback, content);
  await refresh();
}
