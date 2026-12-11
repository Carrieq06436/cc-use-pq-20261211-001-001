import { stages } from "../intake/catalog.js";
import { number, text } from "../intake/guards.js";
import { detail } from "./projections.js";

function matches(record, filters) {
  if (filters.stage && record.stage !== filters.stage) return false;
  if (filters.point && record.point !== filters.point) return false;
  if (filters.outcome && record.assessment?.outcome !== filters.outcome) return false;
  if (filters.from !== undefined && record.created < filters.from) return false;
  if (filters.to !== undefined && record.created > filters.to) return false;
  if (filters.query) {
    const phrase = filters.query.toLocaleLowerCase();
    const haystack = [record.id, record.point, record.source, record.summary].join(" ").toLocaleLowerCase();
    if (!haystack.includes(phrase)) return false;
  }
  return true;
}
export function search(state, filters = {}) {
  const revision = number(filters.version ?? state.revision, 0, state.revision, "查询版次");
  const size = number(filters.size ?? 12, 1, 50, "页长");
  const cursor = number(filters.after ?? 0, 0, Number.MAX_SAFE_INTEGER, "游标");
  if (filters.stage && !Object.hasOwn(stages, filters.stage)) throw new Error("未知案卷阶段");
  if (filters.point) text(filters.point, "风险点", 30);
  const ordered = Object.values(state.cases)
    .filter((row) => matches(row, filters))
    .sort((a, b) => b.created - a.created || b.id.localeCompare(a.id));
  const rows = ordered.slice(cursor, cursor + size).map((row) => detail(state, row.id));
  return {
    revision,
    total: ordered.length,
    after: cursor,
    size,
    rows,
    next: cursor + rows.length < ordered.length ? cursor + rows.length : null,
  };
}
export function byDepartment(state) {
  return Object.entries(stages).map(([stage, name]) => ({
    stage,
    name,
    items: Object.values(state.cases)
      .filter((row) => row.stage === stage)
      .map((row) => row.id),
  }));
}
