import { button, el, field, form, input, metrics, panel, status, table, minute } from "./ui.js";
import { get, submitter } from "./api.js";

function chooseEvidence(record) {
  const wrap = el("fieldset");
  wrap.append(el("legend", {}, "调查采用的证据"));
  for (const item of record.evidence) {
    const control = input("evidenceIds", item.id, {
      type: "checkbox",
      value: item.id,
    });
    control.value = item.id;
    wrap.append(field(item.name, control));
  }
  return wrap;
}
function work(record, revision, now, send) {
  const actions = [];
  if (["signal", "investigating"].includes(record.stage))
    actions.push(
      form(
        [
          field(
            "调查结论",
            (() => {
              const s = document.createElement("select");
              s.name = "outcome";
              for (const [v, t] of [
                ["substantiated", "属实"],
                ["unsubstantiated", "不属实"],
                ["inconclusive", "待补证"],
              ]) {
                const o = document.createElement("option");
                o.value = v;
                o.textContent = t;
                s.append(o);
              }
              return s;
            })(),
          ),
          field(
            "结论说明",
            el("textarea", { name: "summary", required: true }, "核对合成证据后填写"),
          ),
          chooseEvidence(record),
        ],
        "确认调查",
        (v) =>
          send({
            action: "assess",
            actor: "county",
            revision,
            minute: now,
            id: record.id,
            outcome: v.outcome,
            summary: v.summary,
            evidenceIds: [...document.querySelectorAll('input[name="evidenceIds"]:checked')].map(
              (x) => x.value,
            ),
          }),
      ),
    );
  if (record.stage === "signal")
    actions.push(
      form(
        [field("调查分派说明", input("summary", "属地部门开始合成调查", { required: true }))],
        "启动调查",
        (v) =>
          send({
            action: "investigate",
            actor: "county",
            revision,
            minute: now,
            id: record.id,
            summary: v.summary,
          }),
      ),
    );
  if (record.stage === "dual") {
    if (!record.fine)
      actions.push(
        form(
          [
            field("行政处理金额", input("amount", 0, { type: "number", min: 0, max: 1000000 })),
            field("处理依据", input("reference", "合成规则 R-1", { required: true })),
          ],
          "核定行政处理",
          (v) =>
            send({
              action: "fine",
              actor: "county",
              revision,
              minute: now,
              id: record.id,
              amount: Number(v.amount),
              reference: v.reference,
            }),
        ),
      );
  }
  if (record.stage === "remedy" && record.remedy)
    actions.push(
      form(
        [
          field("完成比例", input("percent", 50, { type: "number", min: 0, max: 100 })),
          field("进度说明", input("note", "合成整改已启动", { required: true })),
        ],
        "登记整改进度",
        (v) =>
          send({
            action: "remedy",
            actor: "county",
            revision,
            minute: now,
            id: record.id,
            percent: Number(v.percent),
            note: v.note,
          }),
      ),
    );
  if (record.fine) {
    const received = record.fine.receipts.reduce((sum, row) => sum + row.amount, 0),
      balance = record.fine.amount - received;
    if (balance > 0)
      actions.push(
        form(
          [
            field("行政到账凭据", input("reference", "FINE-PAY-" + record.id, { required: true })),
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
          "登记行政处理到账",
          (v) =>
            send({
              action: "collectFine",
              actor: "county",
              revision,
              minute: now,
              id: record.id,
              reference: v.reference,
              amount: Number(v.amount),
            }),
        ),
      );
    actions.push(
      table(
        "行政处理到账",
        ["凭据", "金额", "时点"],
        record.fine.receipts.map((row) => [row.reference, row.amount, minute(row.minute)]),
      ),
    );
  }
  return panel(
    el("h3", {}, record.id + " · " + record.point + " · " + record.status),
    el("p", {}, record.summary),
    record.assessment &&
      el("p", {}, "调查：" + record.assessment.outcome + " · " + record.assessment.summary),
    ...actions,
  );
}
export async function show(root, signal) {
  const feedback = el("div", { "aria-live": "polite" }),
    content = el("div");
  const refresh = button("刷新联办案卷");
  let sequence = 0;
  const sender = submitter({ feedback, signal, onSuccess: reload });
  async function reload() {
    const n = ++sequence;
    const [cases, raw] = await Promise.all([
      get("cases", { signal }),
      get("departments", { signal }),
    ]);
    if (signal.aborted || n !== sequence) return;
    content.dataset.revision = cases.revision;
    const county = raw.departments.find((row) => row.id === "county");
    content.replaceChildren(
      metrics([
        ["未闭环案卷", cases.cases.filter((row) => row.stage !== "closed").length],
        ["当前时点", minute(cases.minute)],
        ["部门", county.name],
      ]),
      table(
        "联办案卷",
        ["案号", "风险点", "阶段", "调查结果", "行政处理", "救援核算", "操作"],
        cases.cases.map((row) => {
          const open = button("办理 " + row.id);
          open.addEventListener("click", async () => {
            const full = await get("case?id=" + row.id, { signal });
            if (!signal.aborted)
              content.append(work(full, cases.revision, cases.minute, sender.send));
          });
          return [
            row.id,
            row.point,
            row.status,
            row.assessment?.outcome ?? "—",
            row.fine?.status ?? "待核",
            row.rescue?.status ?? "待核",
            open,
          ];
        }),
      ),
    );
  }
  refresh.addEventListener("click", () => reload());
  root.replaceChildren(el("h1", {}, "属地执法"), feedback, refresh, content);
  await reload();
}
