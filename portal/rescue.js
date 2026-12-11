import { button, el, field, form, input, metrics, panel, status, table, minute } from "./ui.js";
import { get, submitter } from "./api.js";

function editor(record, revision, now, send, openAction) {
  const forms = [];
  if (record.stage === "dual" && !record.rescue)
    forms.push(
      form(
        [
          field(
            "合成救援行动编号",
            input("operationId", "RES-DEMO-01", {
              required: true,
              maxlength: 60,
            }),
          ),
          field(
            "救援时长（分钟）",
            input("minutes", 45, {
              type: "number",
              min: 0,
              max: 10000,
              required: true,
            }),
          ),
          field(
            "核定费用",
            input("amount", 0, {
              type: "number",
              min: 0,
              max: 5000000,
              required: true,
            }),
          ),
        ],
        "确认救援核算",
        (values) =>
          send({
            action: "cost",
            actor: "rescue",
            id: record.id,
            revision,
            minute: now,
            operationId: values.operationId,
            minutes: Number(values.minutes),
            amount: Number(values.amount),
          }),
      ),
    );
  if (record.rescue) {
    const received = record.rescue.receipts.reduce((sum, row) => sum + row.amount, 0),
      balance = record.rescue.amount - received;
    if (balance > 0)
      forms.push(
        form(
          [
            field("到账凭据", input("reference", "PAY-DEMO-" + record.id, { required: true })),
            field(
              "到账金额",
              input("amount", balance, {
                type: "number",
                min: 1,
                max: balance,
                required: true,
              }),
            ),
          ],
          "登记救援费用到账",
          (values) =>
            send({
              action: "collectRescue",
              actor: "rescue",
              id: record.id,
              revision,
              minute: now,
              reference: values.reference,
              amount: Number(values.amount),
            }),
        ),
      );
    forms.push(
      table(
        "救援费用到账",
        ["凭据", "金额", "时点"],
        record.rescue.receipts.map((row) => [row.reference, row.amount, minute(row.minute)]),
      ),
    );
    if (record.rescue.operationId) {
      const actionButton = button("展开行动总账 " + record.rescue.operationId);
      actionButton.addEventListener("click", () => openAction?.(record.rescue.operationId));
      forms.push(el("div", { class: "row" }, actionButton));
    }
  }
  return panel(el("h2", {}, record.id + " · 救援费用核对"), el("p", {}, record.assessment?.summary), ...forms);
}

function caseTable(cases, onOpen) {
  return table(
    "救援核算案卷",
    ["案号", "风险点", "调查结论", "救援状态", "行动编号", "核定金额", "到账合计", "操作"],
    cases
      .filter((row) => row.stage === "dual" || row.rescue)
      .map((row) => {
        const open = button("核算 " + row.id);
        open.addEventListener("click", () => onOpen(row));
        return [
          row.id,
          row.point,
          row.assessment?.outcome ?? "—",
          row.rescue?.status ?? "待核",
          row.rescue?.operationId ?? "—",
          row.rescue?.amount ?? "待核",
          row.rescue ? row.rescue.received ?? 0 : "—",
          open,
        ];
      }),
  );
}

function actionTable(actions, onOpen) {
  return table(
    "救援行动总账",
    ["行动编号", "类型与状态", "关联案卷", "实际总成本", "逐案已核定", "仍待分担", "已到账", "未回收", "操作"],
    actions.operations.map((row) => {
      const open = button("展开行动 " + row.id);
      open.addEventListener("click", () => onOpen(row.id));
      return [
        row.id,
        el("span", { class: "tag " + (row.shared ? "tag-warn" : "tag-ok") }, row.statusName),
        row.caseIds.join("、"),
        row.actualTotal,
        row.assessed,
        row.pendingShared,
        row.received,
        row.outstanding,
        open,
      ];
    }),
  );
}

export async function show(root, signal) {
  const feedback = el("div", { "aria-live": "polite" }),
    metricsArea = el("div"),
    listArea = el("div"),
    actionsArea = el("div"),
    editorArea = el("div"),
    actionArea = el("div");
  let version = 0,
    actionSerial = 0;
  const sender = submitter({ feedback, signal, onSuccess: refresh });

  async function openAction(operationId) {
    const serial = ++actionSerial;
    actionArea.replaceChildren(status("正在展开行动 " + operationId + " …"));
    try {
      const { showAction } = await import("./rescue-action.js");
      if (signal.aborted || serial !== actionSerial) return;
      await showAction(actionArea, { id: operationId, signal, onChanged: refresh });
    } catch (error) {
      if (!signal.aborted && serial === actionSerial)
        actionArea.replaceChildren(status(error.message, true));
    }
  }

  async function openCase(row) {
    const record = await get("case?id=" + row.id, { signal });
    if (signal.aborted) return;
    editorArea.replaceChildren(
      editor(record, casesRef.revision, casesRef.minute, sender.send, openAction),
    );
    editorArea.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  const casesRef = { revision: 0, minute: 0 };
  async function refresh() {
    const serial = ++version;
    const [cases, departments, actions] = await Promise.all([
      get("cases", { signal }),
      get("departments", { signal }),
      get("rescue-actions", { signal }),
    ]);
    if (signal.aborted || serial !== version) return;
    casesRef.revision = cases.revision;
    casesRef.minute = cases.minute;
    const department = departments.departments.find((row) => row.id === "rescue");
    metricsArea.replaceChildren(
      metrics([
        ["待核救援", cases.cases.filter((row) => row.stage === "dual" && !row.rescue).length],
        ["共享行动", actions.summary.shared],
        ["待分担金额", actions.summary.pendingShared],
        ["当前时点", minute(cases.minute)],
        ["岗位", department?.name ?? "救援核算"],
      ]),
    );
    listArea.replaceChildren(caseTable(cases.cases, openCase));
    actionsArea.replaceChildren(
      actions.operations.length
        ? actionTable(actions, openAction)
        : status("尚无救援行动：在案卷核算时填写行动编号即建立行动总账。"),
    );
  }

  root.replaceChildren(
    el("h1", {}, "救援核算"),
    el("p", { class: "muted" }, "同一救援行动可关联多个案卷：先分清单案费用与共用支出，份额确定后各案再推进整改。"),
    feedback,
    metricsArea,
    panel(el("h2", {}, "可选中的核算案卷"), listArea),
    panel(el("h2", {}, "共享行动与分账总账"), actionsArea),
    editorArea,
    actionArea,
  );
  await refresh();
}
