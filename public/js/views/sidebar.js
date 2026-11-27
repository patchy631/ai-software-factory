import { h } from "../dom.js";
import { icon } from "../icons.js";
import { VIEWS, VIEW_TITLES, listHref } from "../router.js";
import { countByStatus } from "../state.js";
import { statusIcon } from "../status.js";
import { tagColorClass, tagCounts } from "../tags.js";

export function renderSidebar(root, state) {
  const { papers, route, lastList, load } = state;
  const list = route.name === "list" ? route : lastList;
  const onList = route.name === "list";
  const counts = countByStatus(papers);
  const ready = load === "ready";

  root.querySelector("[data-region=library]").replaceChildren(
    ...VIEWS.map((view) =>
      h(
        "li",
        {},
        h(
          "a",
          {
            class: "nav-item",
            href: listHref({ view, tag: list.tag }),
            "aria-current": onList && list.view === view ? "page" : null,
            "data-testid": "view-link",
            dataset: { view, focusKey: `view:${view}` },
          },
          view === "all" ? icon("inbox") : statusIcon(view),
          h("span", { class: "nav-label", text: VIEW_TITLES[view] }),
          ready ? h("span", { class: "nav-count", "data-testid": "view-count", text: String(counts[view]) }) : null,
        ),
      ),
    ),
  );

  root.querySelector("[data-region=tags]").replaceChildren(
    ...tagCounts(papers).map(({ tag, count }) => {
      const active = list.tag === tag;
      return h(
        "li",
        {},
        h(
          "a",
          {
            class: `nav-item ${tagColorClass(tag)}`,
            href: listHref({ view: list.view, tag: active ? null : tag }),
            "aria-current": onList && active ? "page" : null,
            "aria-label": `${tag}, ${count} ${count === 1 ? "paper" : "papers"}`,
            "data-testid": "tag-link",
            dataset: { tag, focusKey: `tag-link:${tag}` },
          },
          h("span", { class: "tag-dot", "aria-hidden": "true" }),
          h("span", { class: "nav-label", text: tag }),
          h("span", { class: "nav-count", "aria-hidden": "true", text: String(count) }),
        ),
      );
    }),
  );

  root.querySelector("[data-region=footer]").replaceChildren(ready ? progress(papers, counts) : "");
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function progress(papers, counts) {
  const since = Date.now() - WEEK_MS;
  const thisWeek = papers.filter((p) => p.read_at && Date.parse(p.read_at) >= since).length;
  return h(
    "section",
    { class: "progress", "data-testid": "reading-progress", "aria-labelledby": "progress-heading" },
    h(
      "div",
      { class: "progress-head" },
      h("h2", { class: "progress-title", id: "progress-heading", text: "Progress" }),
      h("span", { class: "progress-total num", "data-testid": "read-total" }, h("strong", { text: String(counts.read) }), ` of ${counts.all} read`),
    ),
    h("progress", { class: "progress-bar", max: String(counts.all), value: String(counts.read), "aria-label": "Papers read" }),
    h("p", { class: "progress-week num", "data-testid": "read-this-week", text: `${thisWeek} read in the last 7 days` }),
  );
}
