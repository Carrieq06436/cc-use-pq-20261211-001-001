import { button, el, field, input, link, select, status, table, minute } from "./ui.js";
import { get, query } from "./api.js";

const stages = [
  ["", "全部环节"],
  ["signal", "待核线索"],
  ["investigating", "调查中"],
  ["dual", "双项责任待核"],
  ["remedy", "整改跟踪"],
  ["review", "监督复核"],
  ["closed", "已闭环"],
];
export async function openSearch(root, signal) {
  const stage = select("stage", stages),
    phrase = input("q", "", { maxlength: 60 }),
    point = input("point", "", { maxlength: 30 });
  const searchButton = button("筛选案卷"),
    rows = el("div"),
    summary = el("p", { class: "muted" }),
    more = button("下一页");
  let cursor = 0,
    total = 0,
    items = [],
    epoch = 0;
  async function load(reset) {
    const current = ++epoch;
    searchButton.disabled = true;
    more.disabled = true;
    try {
      const after = reset ? 0 : cursor,
        params = { size: 6, after };
      if (stage.value) params.stage = stage.value;
      if (phrase.value.trim()) params.q = phrase.value.trim();
      if (point.value.trim()) params.point = point.value.trim();
      const data = await get("search?" + query(params), { signal });
      if (signal.aborted || current !== epoch) return;
      items = reset ? data.rows : [...items, ...data.rows];
      cursor = data.next ?? cursor;
      total = data.total;
      rows.replaceChildren(
        items.length
          ? table(
              "筛选结果",
              ["案号", "风险点", "来源", "发现时点", "阶段", "链接"],
              items.map((row) => [row.id, row.point, row.source, minute(row.observed), row.status, link("查看案卷", "/case?id=" + row.id)]),
            )
          : status("没有匹配的案卷。"),
      );
      summary.textContent = "匹配 " + total + " 件 · 查询版次 " + data.revision;
      more.hidden = data.next === null;
    } catch (error) {
      if (!signal.aborted && current === epoch) rows.replaceChildren(status(error.message, true));
    } finally {
      if (current === epoch) {
        searchButton.disabled = false;
        more.disabled = false;
      }
    }
  }
  searchButton.addEventListener("click", () => load(true));
  more.addEventListener("click", () => load(false));
  root.replaceChildren(el("h2", {}, "治理案卷检索"), el("div", { class: "grid" }, field("案卷阶段", stage), field("风险点", point), field("线索关键词", phrase)), el("div", { class: "toolbar" }, searchButton, more), summary, rows);
  await load(true);
}
