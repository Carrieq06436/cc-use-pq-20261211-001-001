import { button, el, field, form, input, metrics, panel, status, table, minute } from "./ui.js";
import { get, submitter } from "./api.js";

function editor(record, revision, now, send) {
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
  }
  return panel(el("h2", {}, record.id + " · 救援费用核对"), el("p", {}, record.assessment?.summary), ...forms);
}
export async function show(root, signal) {
  const feedback = el("div", { "aria-live": "polite" }),
    content = el("div");
  let version = 0;
  const sender = submitter({ feedback, signal, onSuccess: refresh });
  async function refresh() {
    const serial = ++version;
    const [cases, departments] = await Promise.all([get("cases", { signal }), get("departments", { signal })]);
    if (signal.aborted || serial !== version) return;
    content.replaceChildren(
      metrics([
        ["待核救援", cases.cases.filter((row) => row.stage === "dual" && !row.rescue).length],
        ["当前时点", minute(cases.minute)],
        ["岗位", departments.departments.find((row) => row.id === "rescue").name],
      ]),
      table(
        "待核算案卷",
        ["案号", "风险点", "调查结论", "行政金额", "救援状态", "操作"],
        cases.cases
          .filter((row) => row.stage === "dual" || row.rescue)
          .map((row) => {
            const open = button("核算 " + row.id);
            open.addEventListener("click", async () => {
              const record = await get("case?id=" + row.id, { signal });
              if (!signal.aborted) content.append(editor(record, cases.revision, cases.minute, sender.send));
            });
            return [row.id, row.point, row.assessment?.outcome, row.fine?.amount ?? "待核", row.rescue?.status ?? "待核", open];
          }),
      ),
    );
  }
  root.replaceChildren(el("h1", {}, "救援核算"), feedback, content);
  await refresh();
}
