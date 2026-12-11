import { button, el, field, form, input, metrics, panel, status, table, minute } from "./ui.js";
import { get, submitter } from "./api.js";

const SCOPE_LABEL = { direct: "可归到单案", shared: "共用 · 待协调" };
const METHOD_OPTIONS = [
  ["equal", "等额分担"],
  ["duration", "按救援时长"],
  ["manual", "双方约定金额"],
];

function lineForm(data, send) {
  const scope = document.createElement("select");
  scope.name = "scope";
  for (const [value, label] of [
    ["direct", "可归到单案（选择归属案卷）"],
    ["shared", "共用支出（待双方协调）"],
  ]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    scope.append(option);
  }
  const caseSelect = document.createElement("select");
  caseSelect.name = "caseId";
  for (const participant of data.participants) {
    const option = document.createElement("option");
    option.value = participant.caseId;
    option.textContent = participant.caseId + " · " + (participant.point ?? "合成案卷");
    caseSelect.append(option);
  }
  scope.addEventListener("change", () => {
    caseSelect.disabled = scope.value === "shared";
  });
  const label = input("label", "", { required: true, maxlength: 80, placeholder: "例如：两案共用索道与指挥材料" });
  const amount = input("amount", 0, { type: "number", min: 0, max: 5000000, step: 1, required: true });
  return form(
    [
      field("费用归属", scope),
      field("归属案卷（仅可归单案时）", caseSelect),
      field("费用说明", label),
      field("费用金额（元）", amount),
    ],
    "登记行动费用材料",
    (values) =>
      send({
        action: "rescueLine",
        actor: "rescue",
        revision: data.revision,
        minute: data.minute,
        operationId: data.id,
        scope: values.scope,
        caseId: values.caseId ?? "",
        label: values.label,
        amount: Number(values.amount),
      }),
  );
}

function suggestedShared(participants, pool) {
  const n = participants.length;
  if (!n) return {};
  const base = Math.floor(pool / n);
  const result = {};
  participants.forEach((p, index) => {
    result[p.caseId] = p.sharedShare ?? (index === n - 1 ? pool - base * (n - 1) : base);
  });
  return result;
}

function allocationForm(data, send) {
  const suggested = suggestedShared(data.participants, data.totals.sharedPool);
  const fields = [];
  const sharedInputs = [];
  for (const participant of data.participants) {
    const shared = input("shared_" + participant.caseId, suggested[participant.caseId] ?? 0, {
      type: "number",
      min: 0,
      max: 5000000,
      step: 1,
      required: true,
    });
    sharedInputs.push(shared);
    const method = document.createElement("select");
    method.name = "method_" + participant.caseId;
    for (const [value, label] of METHOD_OPTIONS) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      if ((participant.method ?? "equal") === value) option.selected = true;
      method.append(option);
    }
    const basis = input(
      "basis_" + participant.caseId,
      participant.basis ?? "共用费用按双方协调结果分担（合成核对依据）",
      { required: true, maxlength: 180 },
    );
    fields.push(
      el(
        "fieldset",
        { class: "alloc-case" },
        el("legend", {}, participant.caseId + " · " + (participant.point ?? "合成案卷")),
        field("可归单案费用（元）", el("input", { value: participant.direct, disabled: true })),
        field("分摊共用金额（元）", shared),
        field("分摊方式", method),
        field("份额核对依据", basis),
      ),
    );
  }
  const hint = el("p", { class: "muted share-sum" });
  const sync = () => {
    const sum = sharedInputs.reduce((total, node) => total + (Number(node.value) || 0), 0);
    hint.textContent =
      "共用池合计 " + data.totals.sharedPool + " 元 · 当前填写分摊合计 " + sum + " 元" +
      (sum === data.totals.sharedPool ? "（一致）" : "（必须完全一致才能确定份额）");
  };
  sharedInputs.forEach((node) => node.addEventListener("input", sync));
  sync();
  return form(
    [...fields, field("分摊核对", hint)],
    "确定各案份额",
    (values) =>
      send({
        action: "allocateRescue",
        actor: "rescue",
        revision: data.revision,
        minute: data.minute,
        operationId: data.id,
        allocations: data.participants.map((p) => ({
          caseId: p.caseId,
          sharedAmount: Number(values["shared_" + p.caseId] ?? 0),
          method: values["method_" + p.caseId],
          basis: values["basis_" + p.caseId],
        })),
      }),
  );
}

function render(data, send) {
  const participants = data.participants;
  const received = participants.reduce((sum, p) => sum + p.received, 0);
  const outstanding = participants.reduce((sum, p) => sum + (p.balance ?? 0), 0);
  const settled = participants.every((p) => p.settled);
  const receiptRows = participants.flatMap((p) =>
    p.receipts.map((row) => [p.caseId, row.reference, row.amount, minute(row.minute)]),
  );
  const sections = [
    metrics([
      ["行动实际总成本", data.totals.actual],
      ["其中可归单案", data.totals.direct],
      ["共用待协调池", data.totals.sharedPool],
      ["已确定份额合计", data.totals.allocated],
      ["仍待分担", Math.max(0, data.totals.pendingShared)],
      ["已到账", received],
      ["尚未回收", outstanding],
    ]),
    data.issues.length
      ? table("行动核对异常", ["问题"], data.issues.map((issue) => [issue]))
      : status(
          settled
            ? "份额已按核对依据确定，各案核定金额与行动总成本逐元对上；后续到账逐案登记。"
            : data.shared
              ? "该行动关联多个案卷：先登记费用归属，再由双方协调确定每案份额；份额确定前相关案卷不能推进整改。"
              : "独立行动：费用已随案卷核定，可在案卷编辑器继续登记到账。",
        ),
    table(
      "行动费用明细（每笔支出只登记一次）",
      ["明细", "归属", "费用说明", "金额", "时点", "登记部门"],
      data.lines.map((line) => [
        line.id,
        line.scope === "shared" ? SCOPE_LABEL.shared : SCOPE_LABEL.direct + " · " + (line.caseId ?? "—"),
        line.label,
        line.amount,
        minute(line.minute),
        line.department ?? "救援核算",
      ]),
    ),
    table(
      "关联案卷与核对依据",
      ["案号", "风险点", "阶段", "可归单案", "分摊共用", "最终份额", "已到账", "未回收", "核对依据"],
      participants.map((p) => [
        el("a", { href: "/case?id=" + p.caseId }, p.caseId),
        p.point ?? "—",
        p.stageName ?? p.stage ?? "—",
        p.direct,
        p.sharedShare ?? "待确定",
        p.shareAmount ?? "—",
        p.received,
        p.balance ?? "—",
        p.basis ?? "尚未确定份额",
      ]),
    ),
    receiptRows.length
      ? table("各案救援到账记录（展开行动后读取）", ["案号", "到账凭据", "金额", "时点"], receiptRows)
      : status("关联案卷暂无救援到账记录。"),
    panel(el("h3", {}, "登记行动费用材料"), lineForm(data, send)),
  ];
  if (data.shared || data.totals.sharedPool > 0)
    sections.push(panel(el("h3", {}, "协调并确定各案份额"), allocationForm(data, send)));
  return panel(el("h2", {}, "救援行动总账 · " + data.id), ...sections);
}

export async function showAction(root, options) {
  const { id, signal, onChanged } = options;
  const feedback = el("div", { "aria-live": "polite" });
  const body = el("div");
  const refreshButton = button("刷新行动总账");
  let epoch = 0;
  const sender = submitter({
    feedback,
    signal,
    onSuccess: async () => {
      await load();
      onChanged?.();
    },
  });
  async function load() {
    const run = ++epoch;
    try {
      const data = await get("rescue-action?id=" + encodeURIComponent(id), { signal });
      if (signal.aborted || run !== epoch) return;
      body.replaceChildren(render(data, sender.send));
    } catch (error) {
      if (!signal.aborted && run === epoch) body.replaceChildren(status(error.message, true));
    }
  }
  refreshButton.addEventListener("click", () => load());
  root.replaceChildren(el("div", { class: "row" }, refreshButton), feedback, body);
  await load();
}
