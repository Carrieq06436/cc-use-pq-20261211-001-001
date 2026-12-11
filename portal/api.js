export const query = (values) => new URLSearchParams(values).toString();
export async function get(path, options = {}) {
  const response = await fetch("/api/" + path, options);
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(data.message), {
      code: data.code,
      details: data.details,
    });
  return data;
}
export function operate(payload) {
  return get("action", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Operation-Id": crypto.randomUUID(),
    },
    body: JSON.stringify(payload),
  });
}
export function submitter({ feedback, onSuccess, signal }) {
  let pending = null,
    busy = false;
  async function send() {
    if (!pending || busy) return;
    busy = true;
    try {
      const result = await get("action", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Operation-Id": pending.key,
        },
        body: JSON.stringify(pending.body),
      });
      pending = null;
      if (signal.aborted) return;
      feedback.replaceChildren(status("已确认 · 第 " + result.revision + " 版"));
      await onSuccess(result);
    } catch (error) {
      if (signal.aborted) return;
      if (!(error instanceof TypeError)) pending = null;
      feedback.replaceChildren(status(pending ? "连接中断，保留原操作，可重试。" : error.message, true));
      if (pending) {
        const retry = button("重试原操作");
        retry.addEventListener("click", send);
        feedback.append(retry);
      }
    } finally {
      busy = false;
    }
  }
  return {
    send(payload) {
      if (busy || pending) return;
      pending = { key: crypto.randomUUID(), body: payload };
      return send();
    },
    busy: () => busy || !!pending,
  };
}
import { button, status } from "./ui.js";
