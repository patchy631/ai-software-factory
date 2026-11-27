import { absUrl } from "../arxiv.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";
import { VIEW_TITLES, listHref, readerHref } from "../router.js";
import { tagChip } from "./list.js";
import { statusMenu } from "./status-menu.js";

const DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });

export function findPaper(state) {
  return state.papers.find((p) => p.id === state.route.id);
}

export function detailTitle(state) {
  return findPaper(state)?.title ?? (state.load === "ready" ? "Paper not found" : "Paper");
}

function backLabel(list) {
  return list.tag ? `${VIEW_TITLES[list.view]} · ${list.tag}` : VIEW_TITLES[list.view];
}

export function renderDetailHeader(state) {
  const paper = findPaper(state);
  return [
    h(
      "nav",
      { class: "breadcrumb", "aria-label": "Breadcrumb" },
      h(
        "a",
        {
          class: "btn breadcrumb-back",
          href: listHref(state.lastList),
          "data-testid": "back-link",
          "aria-label": `Back to ${backLabel(state.lastList)}`,
          dataset: { focusKey: "back-link" },
        },
        icon("arrow-left"),
        h("span", { text: backLabel(state.lastList) }),
      ),
      paper ? h("span", { class: "breadcrumb-sep", "aria-hidden": "true", text: "/" }) : null,
      paper ? h("span", { class: "breadcrumb-current", "aria-current": "page", text: paper.title }) : null,
    ),
  ];
}

export function renderDetail(state) {
  if (state.load !== "ready") return null;
  const paper = findPaper(state);
  if (!paper) return notFound(state);

  return h(
    "article",
    { class: "detail", "data-testid": "paper-detail", "aria-labelledby": "paper-heading" },
    h(
      "p",
      { class: "detail-eyebrow" },
      h("span", { class: "mono", text: `arXiv:${paper.id}` }),
      paper.category ? h("span", { text: paper.category }) : null,
      h("span", { class: "num", text: String(paper.year) }),
    ),
    h("h1", { class: "detail-title", id: "paper-heading", tabindex: "-1", dataset: { focusKey: "detail-heading" }, text: paper.title }),
    h("p", { class: "detail-authors", "data-testid": "detail-authors", text: paper.authors }),
    h(
      "div",
      { class: "detail-actions" },
      statusMenu(paper),
      h(
        "a",
        { class: "btn btn-primary", href: readerHref(paper.id), "data-testid": "read-here", dataset: { focusKey: "read-here" } },
        icon("book"),
        h("span", { text: "Read it here" }),
      ),
      arxivLink(paper),
    ),
    h(
      "section",
      { class: "detail-section", "aria-labelledby": "summary-heading" },
      h("h2", { class: "detail-section-title", id: "summary-heading", text: "Summary" }),
      h("p", { class: "detail-summary", "data-testid": "detail-summary", text: paper.summary }),
    ),
    h(
      "dl",
      { class: "detail-facts" },
      fact("Tags", h("div", { class: "detail-tags" }, paper.tags.map((tag) => tagChip(tag, { view: "all" })))),
      fact("Category", paper.category || "Unknown"),
      fact("Published", String(paper.year)),
      fact("arXiv ID", h("span", { class: "mono", text: paper.id })),
      paper.added_at ? fact("Added", DATE.format(new Date(paper.added_at))) : null,
      paper.read_at ? fact("Read", DATE.format(new Date(paper.read_at))) : null,
    ),
  );
}

export function arxivLink(paper) {
  return h(
    "a",
    {
      class: "btn btn-outline arxiv-link",
      href: absUrl(paper.id),
      target: "_blank",
      rel: "noopener noreferrer",
      "aria-label": "Open on arXiv (opens in a new tab)",
      "data-testid": "arxiv-link",
    },
    h("span", { text: "Open on arXiv" }),
    icon("external"),
  );
}

function fact(label, value) {
  return h("div", { class: "detail-fact" }, h("dt", { text: label }), h("dd", {}, value));
}

export function notFound(state) {
  return h(
    "div",
    { class: "state", "data-testid": "not-found" },
    h("h1", { class: "state-title", text: "Paper not found" }),
    h("p", { class: "state-text" }, "There is no paper with the id ", h("span", { class: "mono", text: state.route.id }), " in your library."),
    h("a", { class: "btn btn-outline", href: listHref(state.lastList) }, icon("arrow-left"), h("span", { text: `Back to ${backLabel(state.lastList)}` })),
  );
}
