import { button, el, field, form, input, metrics, panel, status, table, minute } from "./ui.js";
import { get, submitter } from "./api.js";

function reviewAction(record, revision, now, send) {
  const rows = [];
  if (record.stage === "dual" && record.fine && record.rescue) {
    rows.push(
      form(
        [
          field("整改要求", el("textarea", { name: "requirements", required: true }, "对合成风险点完成警示与巡查整改")),
          field(
            "截止时点",
            input("deadline", now + 60, {
              type: "number",
              min: now,
              max: 1440,
            }),
          ),
        ],
        "发出整改要求",
        (v) =>
          send({
            action: "recommend",
            actor: "oversight",
            revision,
            minute: now,
            id: record.id,
            requirements: v.requirements,
            deadline: Number(v.deadline),
          }),
      ),
    );
  }
  if (record.stage === "remedy" && record.remedy) {
    rows.push(
      panel(
        el("h3", {}, "整改跟踪 · " + record.remedy.requirements),
        table(
          "整改进展",
          ["部门", "时点", "比例", "说明"],
          record.remedy.progress.map((p) => [p.department, minute(p.minute), p.percent + "%", p.note]),
        ),
        form(
          [
            field("复查结论", input("summary", "合成风险点已完成现场整改", { required: true })),
            field(
              "确认整改通过",
              (() => {
                const i = input("passed", "yes", {
                  type: "checkbox",
                  value: "yes",
                });
                return i;
              })(),
            ),
          ],
          "复查整改",
          (v) =>
            send({
              action: "verify",
              actor: "oversight",
              revision,
              minute: now,
              id: record.id,
              passed: v.passed === "yes",
              summary: v.summary,
              evidenceIds: [],
            }),
        ),
      ),
    );
  }
  if (record.stage === "review") {
    rows.push(
      form([field("监督闭环结论", el("textarea", { name: "summary", required: true }, "双项责任与整改依据已核查"))], "确认闭环", (v) =>
        send({
          action: "close",
          actor: "oversight",
          revision,
          minute: now,
          id: record.id,
          summary: v.summary,
        }),
      ),
    );
  }
  if (record.stage === "closed") rows.push(status("已闭环 · " + record.review?.summary));
  return panel(el("h3", {}, record.id + " · " + record.status), el("p", {}, record.summary), ...rows);
}
function freezeForm(data, send) {
  return form(
    [
      field("发布批次名", input("name", "demo-shift-001", { required: true })),
      field(
        "冻结版次",
        input("version", data.revision, {
          type: "number",
          min: 0,
          max: data.revision,
        }),
      ),
    ],
    "冻结当班核对",
    (v) =>
      send({
        action: "publish",
        actor: "oversight",
        revision: data.revision,
        minute: data.minute,
        name: v.name,
        version: Number(v.version),
      }),
  );
}
function freezeArchive(published, signal) {
  const area = el("div");
  const open = (name) => async () => {
    area.replaceChildren(status("正在打开冻结报表 " + name + " …"));
    try {
      const { openFreeze } = await import("./freeze-report.js");
      await openFreeze(area, name, signal);
    } catch (error) {
      if (!signal.aborted) area.replaceChildren(status(error.message, true));
    }
  };
  return panel(
    el("h2", {}, "已冻结报表"),
    published.length
      ? table(
          "冻结批次列表",
          ["批次名", "打开"],
          published.map((name) => {
            const buttonOpen = button("打开冻结报表 " + name);
            buttonOpen.addEventListener("click", open(name));
            return [name, buttonOpen];
          }),
        )
      : el("p", { class: "muted" }, "尚未冻结批次；冻结后可在此打开当时的份额与到账快照。"),
    area,
  );
}
export async function show(root, signal) {
  const feedback = el("div", { "aria-live": "polite" }),
    content = el("div");
  let generation = 0;
  const sender = submitter({ feedback, signal, onSuccess: reload });
  async function reload() {
    const serial = ++generation;
    const [cases, dashboard] = await Promise.all([get("cases", { signal }), get("dashboard", { signal })]);
    if (signal.aborted || serial !== generation) return;
    const queue = cases.cases.filter((row) => ["dual", "remedy", "review", "closed"].includes(row.stage));
    content.replaceChildren(
      metrics([
        ["待监督", queue.filter((row) => row.stage !== "closed").length],
        ["已逾期", dashboard.overdue.length],
        ["行政处理合计", dashboard.dual.administrative],
        ["救援费用合计", dashboard.dual.rescue],
      ]),
      freezeForm(dashboard, sender.send),
      freezeArchive(dashboard.published ?? [], signal),
      ...queue.map((row) => reviewAction(row, cases.revision, cases.minute, sender.send)),
      table(
        "整改逾期",
        ["案号", "风险点", "截止", "进度"],
        dashboard.overdue.map((row) => [row.id, row.point, minute(row.deadline), (row.progress ?? 0) + "%"]),
      ),
    );
  }
  root.replaceChildren(el("h1", {}, "公益监督"), feedback, content);
  await reload();
}
