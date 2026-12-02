import { h } from "../dom.js";
import { icon } from "../icons.js";
import { VIEW_TITLES, listHref } from "../router.js";

const EMPTY = {
  all: { title: "No papers yet", text: "Your library is empty." },
  "to-read": { title: "Nothing to read", text: "Papers you mark To read will show up here." },
  reading: { title: "Nothing in progress", text: "Set a paper to Reading and it will show up here." },
  read: { title: "No papers read yet", text: "Papers you mark Read will show up here." },
};

export function loadingList() {
  return h(
    "div",
    { class: "skeleton-list", "data-testid": "loading", "aria-busy": "true" },
    h("span", { class: "visually-hidden", role: "status", text: "Loading papers" }),
    Array.from({ length: 9 }, (_, i) =>
      h(
        "div",
        { class: "skeleton-row", "aria-hidden": "true" },
        h("div", { class: "skeleton-lines" }, h("span", { class: `skeleton skeleton-title w${i % 3}` }), h("span", { class: "skeleton skeleton-meta" })),
        h("span", { class: "skeleton skeleton-pill" }),
      ),
    ),
  );
}

export function loadingDetail() {
  return h(
    "div",
    { class: "detail", "data-testid": "loading", "aria-busy": "true" },
    h("span", { class: "visually-hidden", role: "status", text: "Loading paper" }),
    h(
      "div",
      { class: "skeleton-detail", "aria-hidden": "true" },
      h("span", { class: "skeleton skeleton-meta" }),
      h("span", { class: "skeleton skeleton-heading" }),
      h("span", { class: "skeleton skeleton-title w1" }),
      h("span", { class: "skeleton skeleton-block" }),
    ),
  );
}

export function errorState(onRetry) {
  return h(
    "div",
    { class: "state", role: "alert", "data-testid": "error-state" },
    icon("alert", "state-icon state-icon-error"),
    h("h2", { class: "state-title", text: "Couldn't load your papers" }),
    h("p", { class: "state-text", text: "The server didn't respond as expected. Check that it's running, then try again." }),
    h("button", { type: "button", class: "btn btn-primary", "data-testid": "retry", onClick: onRetry, text: "Try again" }),
  );
}

export function emptyState(route, query = null, onClear = null) {
  if (query) {
    return h(
      "div",
      { class: "state", "data-testid": "empty-state" },
      icon("search", "state-icon"),
      h("h2", { class: "state-title", text: `No papers match "${query}"` }),
      h("p", { class: "state-text", text: "Check the spelling, or try a shorter search." }),
      h("button", { type: "button", class: "btn btn-outline", "data-testid": "clear-search", onClick: onClear, text: "Clear search" }),
    );
  }
  const copy = EMPTY[route.view];
  const filtered = Boolean(route.tag);
  return h(
    "div",
    { class: "state", "data-testid": "empty-state" },
    icon(route.view === "all" ? "inbox" : route.view, "state-icon"),
    h("h2", { class: "state-title", text: filtered ? `No ${VIEW_TITLES[route.view].toLowerCase()} papers tagged ${route.tag}` : copy.title }),
    h("p", { class: "state-text", text: filtered ? "Try another view, or clear the tag filter." : copy.text }),
    filtered ? h("a", { class: "btn btn-outline", href: listHref({ view: route.view }), text: "Clear filter" }) : null,
  );
}
