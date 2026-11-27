import { h } from "../dom.js";
import { icon } from "../icons.js";

let closeOpenMenu = null;

/**
 * A button that opens a single-choice menu (WAI-ARIA menu button pattern).
 * Arrow keys, Home and End move between items; Escape closes and returns focus.
 *
 * @param {object} opts
 * @param {string} opts.label         accessible name of the button
 * @param {Node[]} opts.content       what the button shows
 * @param {{value: string, label: string, icon?: () => Node}[]} opts.items
 * @param {string} opts.value         the checked item
 * @param {(value: string) => void} opts.onSelect
 * @param {string} [opts.heading]     small label shown at the top of the menu
 * @param {string} [opts.className]
 * @param {string} [opts.testid]
 * @param {string} [opts.focusKey]    keeps focus on this button across re-renders
 */
export function menuButton({ label, content, items, value, onSelect, heading, className = "btn", testid, focusKey }) {
  const button = h(
    "button",
    {
      type: "button",
      class: className,
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      "aria-label": label,
      "data-testid": testid,
      dataset: focusKey ? { focusKey } : undefined,
    },
    content,
  );
  const anchor = h("div", { class: "menu-anchor" }, button);
  let menu = null;

  function open(focus = "checked") {
    closeOpenMenu?.();
    const options = items.map((item) =>
      h(
        "button",
        {
          type: "button",
          role: "menuitemradio",
          class: "menu-item",
          tabindex: "-1",
          "aria-checked": String(item.value === value),
          onClick: () => choose(item.value),
        },
        item.icon?.(),
        h("span", { text: item.label }),
        icon("check", "menu-item-check"),
      ),
    );
    menu = h(
      "div",
      { role: "menu", class: "menu", "aria-label": label, onKeydown: (e) => onMenuKey(e, options) },
      heading ? h("div", { class: "menu-label", "aria-hidden": "true", text: heading }) : null,
      options,
    );
    anchor.append(menu);
    button.setAttribute("aria-expanded", "true");
    const checked = options.findIndex((o) => o.getAttribute("aria-checked") === "true");
    const index = focus === "last" ? options.length - 1 : focus === "first" ? 0 : Math.max(checked, 0);
    options[index].focus();
    document.addEventListener("pointerdown", onOutside, true);
    closeOpenMenu = close;
  }

  function close(returnFocus = false) {
    if (!menu) return;
    menu.remove();
    menu = null;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (closeOpenMenu === close) closeOpenMenu = null;
    if (returnFocus) button.focus();
  }

  function choose(next) {
    close(true);
    if (next !== value) onSelect(next);
  }

  function onOutside(e) {
    if (!anchor.contains(e.target)) close(false);
  }

  function onMenuKey(e, options) {
    const i = options.indexOf(document.activeElement);
    const move = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: options.length - 1 }[e.key];
    if (move !== undefined) {
      e.preventDefault();
      options[(move + options.length) % options.length].focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") {
      close(false);
    }
  }

  button.addEventListener("click", () => (menu ? close(true) : open()));
  button.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      open(e.key === "ArrowDown" ? "first" : "last");
    }
  });

  return anchor;
}
