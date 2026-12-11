import { stages } from "../intake/catalog.js";
import { choose, number } from "../intake/guards.js";
import { classifySignal } from "../intake/triage.js";

function summary(record, full = true) {
  const fine = record.fine?.amount ?? null,
    rescue = record.rescue?.amount ?? null;
  const rescueView = record.rescue
    ? full
      ? { ...record.rescue, receipts: [...record.rescue.receipts] }
      : (() => {
          const received = record.rescue.receipts.reduce((sum, row) => sum + row.amount, 0);
          const { receipts, ...light } = record.rescue;
          return { ...light, received, receiptCount: record.rescue.receipts.length };
        })()
    : null;
  const fineView = record.fine
    ? full
      ? { ...record.fine, receipts: [...record.fine.receipts] }
      : (() => {
          const received = record.fine.receipts.reduce((sum, row) => sum + row.amount, 0);
          const { receipts, ...light } = record.fine;
          return { ...light, received, receiptCount: record.fine.receipts.length };
        })()
    : null;
  return {
    id: record.id,
    source: record.source,
    point: record.point,
    observed: record.observed,
    created: record.created,
    reporter: record.reporter,
    summary: record.summary,
    stage: record.stage,
    status: stages[record.stage],
    concerns: classifySignal(record),
    evidenceCount: record.evidence.length,
    evidenceSeal: record.evidenceSeal,
    assessment: record.assessment ? { ...record.assessment } : null,
    investigation: record.investigation ? { ...record.investigation } : null,
    fine: fineView,
    rescue: rescueView,
    remedy: record.remedy ? { ...record.remedy, progress: [...record.remedy.progress] } : null,
    review: record.review ? { ...record.review } : null,
  };
}
export function list(state) {
  return {
    revision: state.revision,
    minute: state.minute,
    cases: Object.values(state.cases)
      .map((record) => summary(record, false))
      .sort((a, b) => b.created - a.created || b.id.localeCompare(a.id)),
  };
}
export function detail(state, id) {
  const record = choose(state.cases, id, "案卷");
  return {
    ...summary(record, true),
    revision: state.revision,
    evidence: record.evidence.map(({ body, ...meta }) => meta),
    events: state.events.filter((row) => row.id === id),
  };
}
export function evidencePage(state, id, options) {
  const record = choose(state.cases, id, "案卷"),
    version = number(options.version ?? state.revision, 0, state.revision, "证据版本");
  const after = number(options.after ?? 0, 0, version, "证据起点"),
    size = number(options.size ?? 8, 1, 30, "页长");
  const available = new Set(state.events.filter((event) => event.id === id && event.sequence <= version).flatMap((event) => event.evidenceIds ?? []));
  const rows = record.evidence.filter((row) => available.has(row.id));
  const items = rows.slice(after, after + size).map(({body, ...metadata}) => metadata);
  return {
    id,
    version,
    items,
    next: after + items.length < rows.length ? after + items.length : null,
    total: rows.length,
  };
}
export function attachmentBody(state, id, evidenceId) {
  const record = choose(state.cases, id, "案卷"),
    file = record.evidence.find((row) => row.id === evidenceId);
  return file
    ? {
        id: file.id,
        name: file.name,
        kind: file.kind,
        body: file.body,
        digest: file.digest,
      }
    : null;
}
