import { assertThat, number, text } from "../intake/guards.js";

export function liability(record, stream) {
  const item = stream === "fine" ? record.fine : record.rescue;
  assertThat(item, "liability", "该追偿项目尚未核定");
  return item;
}
export function outstanding(record, stream) {
  const item = liability(record, stream);
  const received = item.receipts.reduce((sum, row) => sum + row.amount, 0);
  return { assessed: item.amount, received, balance: item.amount - received };
}
export function postReceipt(record, stream, raw, department) {
  const item = liability(record, stream),
    ledger = outstanding(record, stream);
  assertThat(["dual", "remedy", "review", "closed"].includes(record.stage), "stage", "此阶段不能登记追偿到账");
  const amount = number(raw.amount, 1, ledger.balance, "到账金额");
  const reference = text(raw.reference, "到账凭据编号", 70);
  assertThat(!item.receipts.some((row) => row.reference === reference), "receipt", "到账凭据编号重复", 409);
  const receipt = { amount, reference, department, minute: raw.minute };
  item.receipts.push(receipt);
  return receipt;
}
export function totals(records) {
  const rows = records.flatMap((record) => [
    ...(record.fine ? [{ caseId: record.id, kind: "fine", ...outstanding(record, "fine") }] : []),
    ...(record.rescue
      ? [
          {
            caseId: record.id,
            kind: "rescue",
            ...outstanding(record, "rescue"),
          },
        ]
      : []),
  ]);
  return {
    rows,
    assessed: rows.reduce((sum, row) => sum + row.assessed, 0),
    received: rows.reduce((sum, row) => sum + row.received, 0),
    balance: rows.reduce((sum, row) => sum + row.balance, 0),
  };
}
