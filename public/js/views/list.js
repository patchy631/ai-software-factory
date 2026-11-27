import { h } from "../dom.js";
import { icon } from "../icons.js";
import { VIEW_TITLES, paperHref } from "../router.js";
import { SORTS, setSort, visiblePapers } from "../state.js";
import { STATUS_LABELS, statusIcon } from "../status.js";
import { tagColorClass } from "../tags.js";
import { menuButton } from "./menu.js";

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

export function renderList(state) {
  const papers = visiblePapers(state, state.route);
  return h("ul", { class: "paper-list", "data-testid": "paper-list", "aria-label": "Papers" }, papers.map(renderRow));
}

function renderRow(paper) {
  return h(
    "li",
    { class: "paper-row", "data-testid": "paper", dataset: { id: paper.id } },
    h(
      "div",
      { class: "paper-main" },
      h("a", { class: "paper-title", href: paperHref(paper.id), "data-testid": "paper-title", text: paper.title }),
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
          paper.tags.map((tag) => h("span", { class: `chip chip-tag ${tagColorClass(tag)}`, "data-testid": "tag-chip", text: tag })),
        ),
      ),
    ),
    h(
      "div",
      { class: "paper-side" },
      h("span", { class: "status-pill", "data-testid": "status-pill" }, statusIcon(paper.status), h("span", { text: STATUS_LABELS[paper.status] })),
    ),
  );
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
