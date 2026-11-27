import { readerPdfUrl } from "../arxiv.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";
import { paperHref } from "../router.js";
import { arxivLink, findPaper, notFound } from "./detail.js";
import { statusMenu } from "./status-menu.js";

export function renderReaderHeader(state) {
  const paper = findPaper(state);
  return [
    h(
      "a",
      {
        class: "btn reader-back",
        href: paperHref(state.route.id),
        "aria-label": "Back to paper details",
        "data-testid": "back-link",
        dataset: { focusKey: "back-link" },
      },
      icon("arrow-left"),
      h("span", { text: paper?.title ?? "Paper" }),
    ),
    h("div", { class: "main-header-spacer" }),
    paper ? statusMenu(paper) : null,
    paper ? arxivLink(paper) : null,
  ];
}

/** The paper's PDF from arXiv, embedded in the main pane. */
export function renderReader(state) {
  const paper = findPaper(state);
  if (!paper) return notFound(state);
  return h(
    "section",
    { class: "reader", "data-testid": "reader", "aria-labelledby": "reader-heading" },
    h("h1", { class: "visually-hidden", id: "reader-heading", tabindex: "-1", dataset: { focusKey: "reader-heading" }, text: paper.title }),
    h("iframe", { class: "reader-frame", src: readerPdfUrl(paper.id), title: `PDF of ${paper.title}`, "data-testid": "reader-frame" }),
  );
}
