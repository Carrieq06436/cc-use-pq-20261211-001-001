let count = 0;
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== undefined && value !== null && value !== false) node.setAttribute(name, value === true ? "" : value);
  for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}
export const panel = (...items) => el("section", {}, items);
export const button = (text, type = "button") => el("button", { type }, text);
export const input = (name, value, attrs = {}) => el("input", { name, value, ...attrs });
export const link = (text, href) => el("a", { href }, text);
export const field = (text, node) => {
  const id = "field-" + ++count;
  node.setAttribute("aria-labelledby", id);
  return el("label", {}, el("span", { id }, text), node);
};
export const select = (name, options) =>
  el(
    "select",
    { name },
    options.map(([value, title]) => el("option", { value }, title)),
  );
export function form(fields, title, action) {
  const submit = button(title, "submit"),
    node = el("form", {}, fields, submit);
  node.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await action(Object.fromEntries(new FormData(node)));
    } finally {
      submit.disabled = false;
    }
  });
  return node;
}
export function table(title, headers, rows) {
  return el(
    "div",
    { class: "scroll", role: "region", tabindex: 0, "aria-label": title },
    el(
      "table",
      {},
      el("caption", {}, title),
      el(
        "thead",
        {},
        el(
          "tr",
          {},
          headers.map((item) => el("th", { scope: "col" }, item)),
        ),
      ),
      el(
        "tbody",
        {},
        rows.map((row) =>
          el(
            "tr",
            {},
            row.map((value) => el("td", {}, value ?? "—")),
          ),
        ),
      ),
    ),
  );
}
export function metrics(rows) {
  return el(
    "dl",
    { class: "stats" },
    rows.map(([title, value]) => el("div", {}, el("dt", {}, title), el("dd", {}, value ?? "—"))),
  );
}
export const status = (text, error = false) => el("p", { class: error ? "notice error" : "status", "aria-live": "polite" }, text);
export const minute = (value) => (value == null ? "—" : String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0"));
