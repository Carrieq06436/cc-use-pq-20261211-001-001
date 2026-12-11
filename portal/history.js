import { button, el, field, select, status, table, minute } from "./ui.js";
import { get, query } from "./api.js";
const labels = {
  observe: "线索登记",
  evidence: "证据补充",
  assess: "调查结论",
  fine: "行政处理",
  cost: "救援核算",
  recommend: "整改要求",
  remedy: "整改进度",
  verify: "整改复查",
  close: "监督闭环",
  publish: "冻结批次",
};
export async function showEvents(root, version, signal) {
  const pageSize = select("size", [
    ["6", "每页六项"],
    ["12", "每页十二项"],
    ["24", "每页二十四项"],
  ]);
  const area = el("div"),
    feedback = el("div", { "aria-live": "polite" }),
    more = button("继续读取原据");
  let cursor = 0,
    serial = 0,
    rows = [];
  async function load(reset) {
    const run = ++serial;
    more.disabled = true;
    try {
      const after = reset ? 0 : cursor;
      const page = await get("events", { signal });
      const events = page.events.filter((row) => row.sequence <= version && row.sequence > after).sort((a, b) => a.sequence - b.sequence);
      const shown = events.slice(0, Number(pageSize.value));
      if (signal.aborted || run !== serial) return;
      rows = reset ? shown : [...rows, ...shown];
      cursor = shown.at(-1)?.sequence ?? cursor;
      more.hidden = events.length <= shown.length;
      area.replaceChildren(
        rows.length
          ? table(
              "冻结范围内的办理事件",
              ["版次", "案号", "时点", "动作", "阶段", "部门"],
              rows.map((row) => [row.sequence, row.id, minute(row.minute), labels[row.action] ?? row.action, row.stage, row.actor]),
            )
          : status("当前版本没有办理事件。"),
      );
    } catch (error) {
      if (!signal.aborted && run === serial) feedback.replaceChildren(status(error.message, true));
    } finally {
      if (run === serial) more.disabled = false;
    }
  }
  pageSize.addEventListener("change", () => load(true));
  more.addEventListener("click", () => load(false));
  root.replaceChildren(el("h2", {}, "冻结原据"), field("页长", pageSize), feedback, area, more);
  await load(true);
}
