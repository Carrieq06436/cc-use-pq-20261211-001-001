import { el, link, status } from "./ui.js";
import { show as fieldPage } from "./field.js";
const main = document.querySelector("#main"),
  nav = document.querySelector("#nav");
const lifetime = new AbortController();
addEventListener("pagehide", () => lifetime.abort(), { once: true });
addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
nav.replaceChildren(link("山域治理联办台", "/"), el("nav", { "aria-label": "治理入口" }, link("巡护线索", "/field"), link("属地执法", "/county"), link("救援核算", "/rescue"), link("公益监督", "/oversight")));
async function open() {
  const path = location.pathname;
  if (path === "/field") return fieldPage(main, lifetime.signal);
  if (path === "/case") return (await import("./case-detail.js")).detail(main, lifetime.signal);
  if (path === "/county") return (await import("./county.js")).show(main, lifetime.signal);
  if (path === "/rescue") return (await import("./rescue.js")).show(main, lifetime.signal);
  if (path === "/oversight") return (await import("./oversight.js")).show(main, lifetime.signal);
  return (await import("./dashboard.js")).show(main, lifetime.signal);
}
open().catch((error) => {
  if (!lifetime.signal.aborted) main.replaceChildren(status(error.message, true));
});
