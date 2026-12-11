import { assertThat, text } from "./guards.js";

export const concerns = {
  access: { label: "受限区域进入", signals: ["边界", "入口", "通行", "跨越"] },
  ecological: { label: "生态扰动", signals: ["植被", "踩踏", "垃圾", "湿地"] },
  safety: {
    label: "现场安全",
    signals: ["滑坠", "失联", "受伤", "天气", "救援"],
  },
  governance: { label: "监管流程", signals: ["警示", "巡护", "登记", "整改"] },
};
export function classifySignal(record) {
  const textValue = [record.summary, ...record.evidence.map((row) => row.body)].join(" ");
  const labels = Object.entries(concerns)
    .filter(([, item]) => item.signals.some((signal) => textValue.includes(signal)))
    .map(([key, item]) => ({ id: key, label: item.label }));
  return labels.length ? labels : [{ id: "governance", label: concerns.governance.label }];
}
export function sourceReview(record, selected) {
  assertThat(Array.isArray(selected) && selected.length > 0, "evidence", "至少需要一项明确证据");
  const evidence = new Map(record.evidence.map((item) => [item.id, item]));
  const used = selected.map((id) => {
    const row = evidence.get(id);
    assertThat(row, "evidence", "引用证据不属于当前案卷");
    return row;
  });
  const byKind = new Map();
  for (const item of used) byKind.set(item.kind, (byKind.get(item.kind) ?? 0) + 1);
  const digestCount = new Map();
  for (const item of used) digestCount.set(item.digest, (digestCount.get(item.digest) ?? 0) + 1);
  return {
    selected: [...new Set(selected)],
    kinds: [...byKind.keys()],
    duplicates: [...digestCount].filter(([, count]) => count > 1).map(([digest]) => digest),
    independentKinds: byKind.size,
    hasField: byKind.has("field-note"),
    hasRescue: byKind.has("rescue-record"),
    advisories: [...(byKind.size === 1 ? ["调查材料目前仅含一种证据类型"] : []), ...([...digestCount.values()].some((count) => count > 1) ? ["存在重复内容摘要"] : [])],
  };
}
export function normalizedSource(value) {
  return text(value, "线索来源", 50).toLocaleLowerCase().normalize("NFKC");
}
