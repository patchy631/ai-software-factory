import { h } from "./dom.js";
import { icon } from "./icons.js";
import { update } from "./state.js";

const THEME_KEY = "paper-tracker.theme";

function osTheme() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

/** The saved choice if valid, otherwise the OS setting. Also applies it to the page. */
export function initialTheme() {
  let theme = null;
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") theme = saved;
  } catch {
    // Fall through to the OS setting.
  }
  theme ??= osTheme();
  applyTheme(theme);
  return theme;
}

function setTheme(theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The choice still applies to this page.
  }
  update({ theme });
}

export function themeToggle(state) {
  const dark = state.theme === "dark";
  const label = dark ? "Switch to light theme" : "Switch to dark theme";
  return h(
    "button",
    {
      type: "button",
      class: "btn btn-icon theme-toggle",
      "aria-label": label,
      "aria-pressed": String(dark),
      title: label,
      "data-testid": "theme-toggle",
      dataset: { focusKey: "theme-toggle" },
      onClick: () => setTheme(dark ? "light" : "dark"),
    },
    icon(dark ? "moon" : "sun"),
  );
}
