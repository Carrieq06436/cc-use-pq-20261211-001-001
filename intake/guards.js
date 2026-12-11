export class Rejection extends Error {
  constructor(code, message, status = 422, details) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
export function assertThat(value, code, message, status = 422, details) {
  if (!value) throw new Rejection(code, message, status, details);
}
export function number(value, min, max, label) {
  assertThat(Number.isSafeInteger(value) && value >= min && value <= max, "number", label + " 超出范围");
  return value;
}
export function text(value, label, max = 180) {
  assertThat(typeof value === "string" && value.trim() && value.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(value), "text", label + " 无效");
  return value.trim();
}
export function choose(values, key, label) {
  assertThat(typeof key === "string" && Object.hasOwn(values, key), "missing", "找不到" + label, 404);
  return values[key];
}
export function operation(value) {
  assertThat(typeof value === "string" && /^[\w-]{12,90}$/.test(value), "operation", "需要有效操作编号");
  return value;
}
