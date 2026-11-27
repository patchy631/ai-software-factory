import { fetchPapers } from "./api.js";
import { h } from "./dom.js";
import { onRouteChange } from "./router.js";
import { state, subscribe, update } from "./state.js";
import { listTitle, renderList, renderListHeader } from "./views/list.js";
import { renderSidebar } from "./views/sidebar.js";

const sidebar = document.querySelector("[data-testid=sidebar]");
const main = document.querySelector("[data-testid=main]");

function render() {
  // Re-rendering replaces nodes; keep keyboard focus on the same control.
  const focusKey = document.activeElement?.dataset?.focusKey;

  renderSidebar(sidebar, state);
  main.replaceChildren(
    h("header", { class: "main-header" }, renderListHeader(state)),
    h("div", { class: "view" }, state.load === "ready" ? renderList(state) : null),
  );
  document.title = `${listTitle(state.route)} · Paper Tracker`;

  if (focusKey) document.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`)?.focus();
}

async function load() {
  update({ load: "loading", error: null });
  try {
    update({ load: "ready", papers: await fetchPapers() });
  } catch (error) {
    update({ load: "error", error });
  }
}

subscribe(render);
onRouteChange((route) => update({ route, ...(route.name === "list" ? { lastList: route } : {}) }));
render();
load();
