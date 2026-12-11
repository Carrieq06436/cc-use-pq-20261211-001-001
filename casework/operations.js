import { assertThat, choose, number, text } from "../intake/guards.js";
import { stages } from "../intake/catalog.js";

export const SHARED_METHODS = {
  equal: "等额分担",
  duration: "按救援时长",
  manual: "双方约定",
};

export function ensureOperation(state, operationId, minute) {
  state.operations ??= {};
  if (!Object.hasOwn(state.operations, operationId)) {
    state.operations[operationId] = {
      id: operationId,
      minute,
      lines: [],
      minutes: {},
      shares: {},
    };
  }
  return state.operations[operationId];
}

export function getOperation(state, operationId) {
  return choose(state.operations ?? {}, operationId, "救援行动总账");
}

// 同一行动关联的全部案卷：逐案登记过编号、费用行指向、或已经确定份额。
export function linkedCaseIds(state, op) {
  const ids = new Set();
  for (const record of Object.values(state.cases))
    if (record.rescue?.operationId === op.id) ids.add(record.id);
  for (const line of op.lines) if (line.caseId) ids.add(line.caseId);
  for (const caseId of Object.keys(op.shares)) ids.add(caseId);
  return [...ids].sort();
}

export function isSharedOperation(state, op) {
  return linkedCaseIds(state, op).length > 1 || op.lines.some((line) => line.scope === "shared");
}

export function lineTotals(op) {
  const byCase = {};
  let direct = 0;
  let shared = 0;
  for (const line of op.lines) {
    if (line.scope === "shared") {
      shared += line.amount;
    } else {
      direct += line.amount;
      byCase[line.caseId] = (byCase[line.caseId] ?? 0) + line.amount;
    }
  }
  const allocatedShared = Object.values(op.shares).reduce((sum, share) => sum + share.shared, 0);
  const allocated = Object.values(op.shares).reduce((sum, share) => sum + share.amount, 0);
  return {
    direct,
    sharedPool: shared,
    actual: direct + shared,
    byCase,
    allocatedShared,
    allocated,
    pendingShared: shared - allocatedShared,
  };
}

function receiptSum(record) {
  return record?.rescue?.receipts.reduce((sum, row) => sum + row.amount, 0) ?? 0;
}

// 该案卷当前承担的救援责任：份额确定后等于最终份额，此前等于逐案核定金额。
function liabilityAmount(record) {
  return record?.rescue?.amount ?? 0;
}
function outstandingOf(record) {
  if (!record?.rescue) return 0;
  return Math.max(0, liabilityAmount(record) - receiptSum(record));
}

function participantView(state, op, caseId, totals) {
  const record = state.cases[caseId] ?? null;
  const share = op.shares[caseId] ?? null;
  const direct = totals.byCase[caseId] ?? 0;
  const received = receiptSum(record);
  const rescueAmount = record?.rescue?.amount ?? null;
  const shareAmount = share ? share.amount : rescueAmount;
  return {
    caseId,
    point: record?.point ?? null,
    stage: record?.stage ?? null,
    stageName: record ? stages[record.stage] ?? record.stage : null,
    outcome: record?.assessment?.outcome ?? null,
    assessmentSummary: record?.assessment?.summary ?? null,
    operationMinutes: op.minutes[caseId] ?? record?.rescue?.minutes ?? null,
    direct,
    sharedShare: share ? share.shared : null,
    shareAmount,
    settled: Boolean(share),
    method: share?.method ?? null,
    methodName: share ? SHARED_METHODS[share.method] ?? share.method : null,
    basis: share?.basis ?? null,
    shareMinute: share?.minute ?? null,
    rescueAssessed: rescueAmount,
    received,
    balance: shareAmount == null ? null : shareAmount - received,
    receipts: record?.rescue?.receipts ? [...record.rescue.receipts] : [],
  };
}

export function operationIssues(state, op, view) {
  const issues = [];
  const totals = view.totals;
  const assessedSum = view.participants.reduce((sum, participant) => sum + (participant.rescueAssessed ?? 0), 0);
  if (assessedSum > totals.actual)
    issues.push(
      op.id + "：逐案核定合计 " + assessedSum + " 超过行动实际总成本 " + totals.actual + "，同一段支出可能被重复计入",
    );
  for (const participant of view.participants) {
    const share = op.shares[participant.caseId];
    if (share) {
      const expected = (totals.byCase[participant.caseId] ?? 0) + share.shared;
      if (share.amount !== expected)
        issues.push(op.id + "：" + participant.caseId + " 份额与费用明细不符");
      if (state.cases[participant.caseId]?.rescue?.amount !== share.amount)
        issues.push(op.id + "：" + participant.caseId + " 案卷核定金额与最终份额不一致");
      if (participant.received > share.amount)
        issues.push(op.id + "：" + participant.caseId + " 到账超过最终份额");
    }
  }
  if (Object.keys(op.shares).length > 0 && totals.allocated !== totals.actual)
    issues.push(op.id + "：已确定份额合计 " + totals.allocated + " 与行动实际总成本 " + totals.actual + " 不平");
  return issues;
}

// 列表用轻量视图：不含任何案卷的完整收款凭据行，只有合计数。
export function listOperations(state) {
  const operations = Object.values(state.operations ?? {});
  const rows = operations.map((op) => {
    const ids = linkedCaseIds(state, op),
      totals = lineTotals(op),
      shared = isSharedOperation(state, op),
      received = ids.reduce((sum, id) => sum + receiptSum(state.cases[id]), 0),
      assessed = ids.reduce((sum, id) => sum + liabilityAmount(state.cases[id]), 0),
      outstanding = ids.reduce((sum, id) => sum + outstandingOf(state.cases[id]), 0),
      settled = ids.length > 0 && ids.every((id) => op.shares[id]);
    const status = !shared
      ? "independent"
      : settled && totals.pendingShared === 0
        ? "settled"
        : "coordinating";
    return {
      id: op.id,
      minute: op.minute,
      shared,
      status,
      statusName:
        status === "independent"
          ? "独立行动 · 已核定"
          : status === "settled"
            ? "共享行动 · 份额已确定"
            : "共享行动 · 待协调分担",
      caseIds: ids,
      caseCount: ids.length,
      lineCount: op.lines.length,
      actualTotal: totals.actual,
      directTotal: totals.direct,
      sharedPool: totals.sharedPool,
      assessed,
      allocatedTotal: totals.allocated,
      pendingShared: totals.pendingShared,
      received,
      outstanding,
    };
  });
  const issues = operations.flatMap((op) => {
    const view = operationDetail(state, op.id);
    return view.issues;
  });
  return {
    revision: state.revision,
    minute: state.minute,
    operations: rows.sort((a, b) => a.minute - b.minute || a.id.localeCompare(b.id)),
    summary: {
      count: rows.length,
      shared: rows.filter((row) => row.shared).length,
      actualTotal: rows.reduce((sum, row) => sum + row.actualTotal, 0),
      assessed: rows.reduce((sum, row) => sum + row.assessed, 0),
      allocated: rows.reduce((sum, row) => sum + row.allocatedTotal, 0),
      pendingShared: rows.reduce((sum, row) => sum + Math.max(0, row.pendingShared), 0),
      received: rows.reduce((sum, row) => sum + row.received, 0),
      outstanding: rows.reduce((sum, row) => sum + row.outstanding, 0),
    },
    issues,
  };
}

// 展开单个行动时才返回：费用明细、各关联案卷份额、核对依据与完整到账记录。
export function operationDetail(state, operationId) {
  const op = getOperation(state, operationId),
    totals = lineTotals(op),
    ids = linkedCaseIds(state, op);
  const view = {
    id: op.id,
    revision: state.revision,
    minute: state.minute,
    createdAt: op.minute,
    shared: isSharedOperation(state, op),
    lines: op.lines.map((line) => ({ ...line })),
    methods: SHARED_METHODS,
    totals: { ...totals },
    participants: ids.map((caseId) => participantView(state, op, caseId, totals)),
    events: state.events.filter((event) => event.operationId === op.id).map((event) => ({ ...event })),
  };
  view.issues = operationIssues(state, op, view);
  return view;
}

export function addLine(state, raw, department) {
  const operationId = text(raw.operationId, "救援行动编号", 60);
  const op = getOperation(state, operationId);
  const scope = choose({ direct: "direct", shared: "shared" }, raw.scope, "费用归属");
  const amount = number(raw.amount, 0, 5000000, "行动费用金额");
  const label = text(raw.label, "费用说明", 80);
  let caseId = null;
  if (scope === "direct") {
    caseId = text(raw.caseId, "归属案卷编号", 40);
    const record = choose(state.cases, caseId, "归属案卷");
    assertThat(record.assessment?.outcome === "substantiated", "assessment", "可归单案的费用须挂到已确认属实的案卷");
  }
  const line = {
    id: "OL" + String(state.nextLine++).padStart(4, "0"),
    scope,
    caseId,
    label,
    amount,
    minute: raw.minute,
    origin: raw.origin === "assessment" ? "assessment" : "material",
    department: department.name,
  };
  op.lines.push(line);
  return line;
}

export function allocate(state, raw, department) {
  const operationId = text(raw.operationId, "救援行动编号", 60);
  const op = getOperation(state, operationId);
  const rows = Array.isArray(raw.allocations) ? raw.allocations : null;
  assertThat(rows && rows.length > 0 && rows.length <= 20, "allocation", "需要逐案填写分担份额");
  const ids = linkedCaseIds(state, op);
  const seen = new Set();
  const parsed = rows.map((item) => {
    const caseId = text(item?.caseId, "案卷编号", 40);
    assertThat(ids.includes(caseId), "allocation", "份额只能分给本行动登记过的关联案卷");
    assertThat(!seen.has(caseId), "allocation", "同一案卷的份额只能确定一次");
    seen.add(caseId);
    const method = choose(SHARED_METHODS, item.method, "分摊方式");
    const basis = text(item.basis, "份额核对依据", 180);
    const sharedAmount = number(item.sharedAmount ?? 0, 0, 5000000, "分摊共用金额");
    return { caseId, method, basis, sharedAmount };
  });
  assertThat(seen.size === ids.length, "allocation", "必须为行动的每个关联案卷确定最终份额", 422, {
    linked: ids,
    missing: ids.filter((id) => !seen.has(id)),
  });
  const totals = lineTotals(op);
  const sharedSum = parsed.reduce((sum, row) => sum + row.sharedAmount, 0);
  assertThat(
    sharedSum === totals.sharedPool,
    "allocation",
    "各案分摊的共用费用合计 " + sharedSum + " 与待协调共用总额 " + totals.sharedPool + " 不一致，不能把同一笔支出重复或遗漏",
    422,
    { pool: totals.sharedPool, allocated: sharedSum },
  );
  for (const row of parsed) {
    const record = choose(state.cases, row.caseId, "案卷"),
      direct = totals.byCase[row.caseId] ?? 0,
      amount = direct + row.sharedAmount;
    if (record.rescue) {
      const received = record.rescue.receipts.reduce((sum, receipt) => sum + receipt.amount, 0);
      assertThat(received <= amount, "receipt", "该案卷已到账 " + received + " 元，超过协调后份额 " + amount + " 元");
      record.rescue.amount = amount;
      record.rescue.operationId = operationId;
      record.rescue.minutes = record.rescue.minutes || op.minutes[row.caseId] || 0;
      record.rescue.status = amount === 0 ? "not-invoiced" : "assessed";
    } else {
      record.rescue = {
        department: department.name,
        amount,
        operationId,
        minutes: op.minutes[row.caseId] ?? 0,
        minute: raw.minute,
        status: amount === 0 ? "not-invoiced" : "assessed",
        receipts: [],
      };
    }
    op.shares[row.caseId] = {
      caseId: row.caseId,
      amount,
      direct,
      shared: row.sharedAmount,
      method: row.method,
      basis: row.basis,
      minute: raw.minute,
      actor: department.name,
      revision: state.revision + 1,
    };
  }
  return parsed;
}
