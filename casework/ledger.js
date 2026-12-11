import { DatabaseSync } from "node:sqlite";
import { fresh } from "./state.js";
import { apply } from "./workflow.js";
import { hash } from "../intake/evidence.js";
import { assertThat, operation } from "../intake/guards.js";
const canonical = (x) =>
  Array.isArray(x)
    ? x.map(canonical)
    : x && typeof x === "object"
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, canonical(x[k])]),
        )
      : x;
export function openLedger(path) {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2500; CREATE TABLE IF NOT EXISTS snapshots(sequence INTEGER PRIMARY KEY,body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS receipts(key TEXT PRIMARY KEY,signature TEXT NOT NULL,result TEXT NOT NULL);",
  );
  db.prepare("INSERT OR IGNORE INTO snapshots VALUES(0,?)").run(JSON.stringify(fresh()));
  const latestRow = db.prepare("SELECT body FROM snapshots ORDER BY sequence DESC LIMIT 1"),
    versionRow = db.prepare("SELECT body FROM snapshots WHERE sequence=?"),
    append = db.prepare("INSERT INTO snapshots VALUES(?,?)"),
    find = db.prepare("SELECT signature,result FROM receipts WHERE key=?"),
    save = db.prepare("INSERT INTO receipts VALUES(?,?,?)");
  const current = () => JSON.parse(latestRow.get().body);
  const at = (sequence) => {
    const row = versionRow.get(sequence);
    assertThat(row, "version", "未保存该案卷版本", 404);
    return JSON.parse(row.body);
  };
  return {
    current,
    at,
    accept(key, raw) {
      operation(key);
      const signature = hash(JSON.stringify(canonical(raw)));
      db.exec("BEGIN IMMEDIATE");
      try {
        const prior = find.get(key);
        if (prior) {
          assertThat(prior.signature === signature, "replay", "编号已用于不同操作", 409);
          db.exec("COMMIT");
          return { replay: true, receipt: JSON.parse(prior.result) };
        }
        const result = apply(current(), raw);
        append.run(result.state.revision, JSON.stringify(result.state));
        save.run(key, signature, JSON.stringify(result.receipt));
        db.exec("COMMIT");
        return { replay: false, receipt: result.receipt };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close() {
      db.close();
    },
  };
}
