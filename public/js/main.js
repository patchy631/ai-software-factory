import { fetchPapers } from "./api.js";
import { h } from "./dom.js";
import { listHref, onRouteChange } from "./router.js";
import { state, subscribe, update } from "./state.js";
import { detailTitle, renderDetail, renderDetailHeader } from "./views/detail.js";
import { listTitle, renderList, renderListHeader } from "./views/list.js";
import { renderSidebar } from "./views/sidebar.js";

const sidebar = document.querySelector("[data-testid=sidebar]");
const main = document.querySelector("[data-testid=main]");

// Where focus should go after the next render that can honor it (route changes).
let pendingFocus = null;
// True when the detail view was opened from inside the app, so Escape can use history.back().
let openedFromList = false;

function render() {
  // Re-rendering replaces nodes; keep keyboard focus on the same control.
  const focusKey = pendingFocus ?? document.activeElement?.dataset?.focusKey;
  const onPaper = state.route.name === "paper";

  renderSidebar(sidebar, state);
  main.replaceChildren(
    h("header", { class: "main-header" }, onPaper ? renderDetailHeader(state) : renderListHeader(state)),
    h("div", { class: onPaper ? "view view-detail" : "view" }, onPaper ? renderDetail(state) : state.load === "ready" ? renderList(state) : null),
  );
  document.title = `${onPaper ? detailTitle(state) : listTitle(state.route)} · Paper Tracker`;

  const target = focusKey && document.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
  if (target) {
    target.focus({ preventScroll: focusKey === "detail-heading" });
    if (focusKey === pendingFocus) pendingFocus = null;
  }
}

async function load() {
  update({ load: "loading", error: null });
  try {
    update({ load: "ready", papers: await fetchPapers() });
  } catch (error) {
    update({ load: "error", error });
  }
}

onRouteChange((route) => {
  const previous = state.route;
  if (route.name === "paper") {
    openedFromList = previous.name === "list";
    pendingFocus = "detail-heading";
    window.scrollTo(0, 0);
  } else if (previous.name === "paper") {
    // Back on the list: return focus (and scroll) to the paper that was open.
    pendingFocus = `title:${previous.id}`;
  } else {
    pendingFocus = null;
  }
  update({ route, ...(route.name === "list" ? { lastList: route } : {}) });
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || state.route.name !== "paper") return;
  if (openedFromList) history.back();
  else location.hash = listHref(state.lastList);
});

subscribe(render);
if (state.route.name === "paper") pendingFocus = "detail-heading";
render();
load();
