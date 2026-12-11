import assert from "node:assert/strict";
import { apply } from "../casework/workflow.js";
import { fresh } from "../casework/state.js";

export function harness() {
  let state = fresh();
  function step(action, fields = {}) {
    const result = apply(state, {
      action,
      revision: state.revision,
      minute: state.minute,
      ...fields,
    });
    state = result.state;
    return result.receipt;
  }
  function reject(action, fields, code) {
    const before = state;
    assert.throws(
      () => step(action, fields),
      (error) => error.code === code,
    );
    assert.equal(state, before);
  }
  function observe(fields = {}) {
    return step("observe", {
      actor: "ranger",
      minute: Math.max(490, state.minute),
      source: "synthetic-patrol",
      point: "M-A",
      observed: Math.max(480, state.minute),
      summary: "合成保护区线索",
      evidence: {
        name: "入口踏痕记录",
        kind: "field-note",
        body: "中性合成记录说明",
      },
      ...fields,
    });
  }
  function assess(id, outcome = "substantiated", fields = {}) {
    const record = state.cases[id];
    return step("assess", {
      actor: "county",
      id,
      outcome,
      summary: "核对原始合成记录",
      evidenceIds: record.evidence.map((row) => row.id),
      ...fields,
    });
  }
  function fine(id, amount = 800) {
    return step("fine", {
      actor: "county",
      id,
      amount,
      reference: "SYN-RULE-1",
    });
  }
  function cost(id, amount = 9200) {
    return step("cost", {
      actor: "rescue",
      id,
      amount,
      operationId: "RES-" + id,
      minutes: 90,
    });
  }
  function recommend(id, fields = {}) {
    return step("recommend", {
      actor: "oversight",
      id,
      deadline: 600,
      requirements: "设置虚构风险标记并完成巡查复核",
      ...fields,
    });
  }
  function remedy(id, percent = 100) {
    return step("remedy", {
      actor: "county",
      id,
      percent,
      note: "合成整改现场记录",
    });
  }
  function verify(id, passed = true) {
    return step("verify", {
      actor: "oversight",
      id,
      passed,
      summary: "现场整改复核记录",
    });
  }
  function close(id) {
    return step("close", { actor: "oversight", id, summary: "案卷完成核对" });
  }
  return {
    state: () => state,
    step,
    reject,
    observe,
    assess,
    fine,
    cost,
    recommend,
    remedy,
    verify,
    close,
  };
}
