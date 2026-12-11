import { createHash } from "node:crypto";
import { assertThat, text } from "./guards.js";

export const hash = (value) => createHash("sha256").update(value).digest("hex");
export function attachment(raw, sequence) {
  const name = text(raw.name, "证据名称", 80);
  const kind = text(raw.kind, "证据类型", 30);
  const body = text(raw.body, "证据内容", 1500);
  assertThat(["field-note", "photo-note", "witness-note", "rescue-record"].includes(kind), "kind", "请选择可登记的合成证据类型");
  return {
    id: "E" + String(sequence).padStart(4, "0"),
    name,
    kind,
    body,
    digest: hash(name + "\n" + kind + "\n" + body),
    created: raw.minute,
    author: raw.actor,
    source: raw.source ?? "现场记录",
  };
}
export function seal(record) {
  return hash(
    JSON.stringify({
      id: record.id,
      source: record.source,
      point: record.point,
      observed: record.observed,
      created: record.created,
      evidence: record.evidence.map((row) => row.digest),
    }),
  );
}
