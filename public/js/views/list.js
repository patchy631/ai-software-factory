import { h } from "../dom.js";
import { icon } from "../icons.js";
import { VIEW_TITLES, listHref, paperHref } from "../router.js";
import { SORTS, setSort, update, visiblePapers } from "../state.js";
import { tagColorClass } from "../tags.js";
import { menuButton } from "./menu.js";
import { emptyState } from "./states.js";
import { statusMenu } from "./status-menu.js";

export function listTitle(route) {
  return VIEW_TITLES[route.view];
}

export function renderListHeader(state) {
  const route = state.route;
  const count = visiblePapers(state, route).length;
  const sortLabel = SORTS.find((s) => s.value === state.sort).label;
  return [
    h(
      "div",
      { class: "header-title" },
      h("h1", { "data-testid": "view-title", text: listTitle(route) }),
      state.load === "ready"
        ? h("span", { class: "header-count", "data-testid": "paper-count", text: plural(count, "paper") })
        : null,
    ),
    route.tag ? activeFilter(route) : null,
    h("div", { class: "main-header-spacer" }),
    menuButton({
      label: `Sort papers, currently ${sortLabel}`,
      heading: "Sort by",
      content: [icon("sort"), h("span", { text: sortLabel })],
      items: SORTS,
      value: state.sort,
      onSelect: setSort,
      testid: "sort-menu",
      focusKey: "sort",
    }),
  ];
}

function activeFilter(route) {
  return h(
    "a",
    {
      class: `filter-chip ${tagColorClass(route.tag)}`,
      href: listHref({ view: route.view, tag: null }),
      "aria-label": `Remove filter: ${route.tag}`,
      "data-testid": "active-filter",
      dataset: { focusKey: "active-filter" },
    },
    h("span", { class: "tag-dot", "aria-hidden": "true" }),
    h("span", { text: route.tag }),
    icon("x"),
  );
}

export function renderList(state) {
  const papers = visiblePapers(state, state.route);
  const query = state.query.trim();
  let body;
  if (papers.length === 0) body = emptyState(state.route, query || null, clearSearch);
  else {
    body = h(
      "ul",
      { class: "paper-list", "data-testid": "paper-list", "aria-label": "Papers" },
      papers.map((paper) => renderRow(paper, state.route)),
    );
  }
  return [searchBox(state.query), body];
}

function clearSearch() {
  update({ query: "" });
  document.querySelector("[data-testid=search-input]")?.focus();
}

function searchBox(query) {
  return h(
    "div",
    { class: "search" },
    icon("search", "search-icon"),
    h("input", {
      type: "text",
      class: "search-input",
      value: query,
      placeholder: "Search title or author",
      autocomplete: "off",
      spellcheck: "false",
      "aria-label": "Search papers",
      "data-testid": "search-input",
      dataset: { focusKey: "search" },
      onInput: (e) => update({ query: e.target.value }),
      onKeydown: (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        clearSearch();
      },
    }),
  );
}

export function tagChip(tag, route) {
  return h("a", {
    class: `chip chip-tag ${tagColorClass(tag)}`,
    href: listHref({ view: route.view, tag }),
    "aria-label": `Show papers tagged ${tag}`,
    "data-testid": "tag-chip",
    text: tag,
  });
}

function renderRow(paper, route) {
  return h(
    "li",
    { class: "paper-row", "data-testid": "paper", dataset: { id: paper.id } },
    h(
      "div",
      { class: "paper-main" },
      h("a", {
        class: "paper-title",
        href: paperHref(paper.id),
        "data-testid": "paper-title",
        dataset: { focusKey: `title:${paper.id}` },
        text: paper.title,
      }),
      h(
        "div",
        { class: "paper-sub" },
        h(
          "p",
          { class: "paper-meta" },
          h("span", { class: "paper-authors", text: paper.authors }),
          h("span", { class: "num", text: String(paper.year) }),
          paper.category ? h("span", { text: paper.category }) : null,
          h("span", { class: "paper-id mono", text: paper.id }),
        ),
        h(
          "div",
          { class: "paper-tags" },
          paper.tags.map((tag) => tagChip(tag, route)),
        ),
      ),
    ),
    h(
      "div",
      { class: "paper-side" },
      statusMenu(paper),
    ),
  );
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
