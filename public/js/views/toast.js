import { h } from "../dom.js";
import { icon } from "../icons.js";

const MAX_TOASTS = 3;
const VISIBLE_MS = 2800;

/**
 * Shows a short message at the bottom of the screen. The region is aria-live,
 * so screen readers announce it too.
 * @param {string} message
 * @param {{ tone?: "default" | "error" }} [opts]
 */
export function toast(message, { tone = "default" } = {}) {
  const region = document.querySelector("[data-testid=toasts]");
  const el = h(
    "div",
    { class: `toast${tone === "error" ? " toast-error" : ""}`, "data-testid": "toast" },
    icon(tone === "error" ? "alert" : "check"),
    h("span", { text: message }),
  );
  region.append(el);
  while (region.children.length > MAX_TOASTS) region.firstElementChild.remove();
  setTimeout(() => {
    el.classList.add("toast-leaving");
    setTimeout(() => el.remove(), 200);
  }, VISIBLE_MS);
}
