import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLedger } from "../casework/ledger.js";
import { dashboard } from "../casework/report.js";

function location(t) {
  const dir = mkdtempSync(join(tmpdir(), "mountain-ledger-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "cases.sqlite");
}
function opening() {
  return {
    action: "observe",
    actor: "ranger",
    revision: 0,
    minute: 490,
    source: "合成来源",
    point: "M-C",
    observed: 480,
    summary: "合成坡面线索",
    evidence: {
      name: "首条记录",
      kind: "field-note",
      body: "本地合成证据内容",
    },
  };
}

test("案卷快照与请求回执在关闭重开后仍可按相同内容重放", (t) => {
  const file = location(t);
  let receipt;
  {
    const ledger = openLedger(file);
    try {
      receipt = ledger.accept("storage-operation-0001", opening()).receipt;
      ledger.accept("storage-operation-0002", {
        action: "assess",
        actor: "county",
        id: receipt.id,
        revision: 1,
        minute: 491,
        outcome: "substantiated",
        summary: "已查证",
        evidenceIds: ["E0001"],
      });
    } finally {
      ledger.close();
    }
  }
  const ledger = openLedger(file);
  try {
    const reordered = Object.fromEntries(Object.entries(opening()).reverse());
    assert.deepEqual(ledger.accept("storage-operation-0001", reordered), {
      replay: true,
      receipt,
    });
    assert.throws(
      () =>
        ledger.accept("storage-operation-0001", {
          ...opening(),
          summary: "不同内容",
        }),
      { code: "replay" },
    );
    assert.equal(ledger.current().cases[receipt.id].stage, "dual");
    assert.equal(ledger.current().revision, 2);
    assert.equal(ledger.current().events.length, 2);
    assert.equal(dashboard(ledger.current()).total, 1);
  } finally {
    ledger.close();
  }
});

test("双连接竞争同一版次时胜者原子提交，失败编号能够修正后重用", (t) => {
  const file = location(t),
    first = openLedger(file),
    second = openLedger(file);
  try {
    const created = first.accept("storage-operation-0001", opening()).receipt;
    const wrong = {
      action: "fine",
      actor: "county",
      id: created.id,
      revision: 1,
      minute: 491,
      amount: 300,
      reference: "R",
    };
    assert.throws(() => second.accept("storage-operation-0002", wrong), {
      code: "stage",
    });
    const investigation = {
      action: "assess",
      actor: "county",
      id: created.id,
      revision: 1,
      minute: 491,
      outcome: "substantiated",
      summary: "调查",
      evidenceIds: ["E0001"],
    };
    assert.equal(
      second.accept("storage-operation-0002", investigation).receipt.revision,
      2,
    );
    assert.throws(
      () =>
        first.accept("storage-operation-0003", {
          ...investigation,
          revision: 1,
          summary: "旧状态",
        }),
      { code: "stale" },
    );
    first.accept("storage-operation-0003", {
      action: "fine",
      actor: "county",
      id: created.id,
      revision: 2,
      minute: 492,
      amount: 300,
      reference: "R",
    });
    assert.equal(second.current().cases[created.id].fine.amount, 300);
    assert.equal(first.current().revision, 3);
  } finally {
    first.close();
    second.close();
  }
});

test("事件按事务序号递增且同一摘要冲突不能污染账本", (t) => {
  const store = openLedger(location(t));
  try {
    const row = store.accept("storage-operation-0001", opening()).receipt;
    const update = {
      action: "evidence",
      actor: "ranger",
      id: row.id,
      revision: 1,
      minute: 491,
      evidence: { name: "追加", kind: "witness-note", body: "新证据" },
    };
    store.accept("storage-operation-0002", update);
    assert.deepEqual(
      store.current().events.map((event) => event.sequence),
      [1, 2],
    );
    assert.equal(store.current().cases[row.id].evidence.length, 2);
    assert.throws(
      () => store.accept("storage-operation-0002", { ...update, minute: 492 }),
      { code: "replay" },
    );
    assert.equal(store.current().cases[row.id].evidence.length, 2);
  } finally {
    store.close();
  }
});
