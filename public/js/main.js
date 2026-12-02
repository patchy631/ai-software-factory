import { fetchPapers } from "./api.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { listHref, onRouteChange, paperHref } from "./router.js";
import { state, subscribe, update } from "./state.js";
import { detailTitle, renderDetail, renderDetailHeader } from "./views/detail.js";
import { listTitle, renderList, renderListHeader } from "./views/list.js";
import { renderReader, renderReaderHeader } from "./views/reader.js";
import { renderSidebar } from "./views/sidebar.js";
import { themeToggle } from "./theme.js";
import { errorState, loadingDetail, loadingList } from "./views/states.js";

const sidebar = document.querySelector("[data-testid=sidebar]");
const main = document.querySelector("[data-testid=main]");
const scrim = document.querySelector("[data-testid=scrim]");
const narrow = window.matchMedia("(max-width: 899px)");

// Where focus should go after the next render that can honor it (route changes).
let pendingFocus = null;
// Whether the detail view was opened from the list, and the reader from the detail
// view, so Escape can use history.back() instead of adding a history entry.
let openedFromList = false;
let openedFromDetail = false;

const HEADERS = { list: renderListHeader, paper: renderDetailHeader, reader: renderReaderHeader };
const VIEW_CLASSES = { list: "view", paper: "view view-detail", reader: "view view-reader" };

function render() {
  // Re-rendering replaces nodes; keep keyboard focus on the same control.
  const focusKey = pendingFocus ?? document.activeElement?.dataset?.focusKey;
  const active = document.activeElement;
  const caret = active?.dataset?.focusKey === "search" ? [active.selectionStart, active.selectionEnd] : null;
  const { name } = state.route;

  renderSidebar(sidebar, state);
  renderDrawer();
  main.replaceChildren(
    h("header", { class: "main-header" }, sidebarToggle(), HEADERS[name](state), themeToggle(state)),
    h("div", { class: VIEW_CLASSES[name] }, viewBody(name)),
  );
  document.title = `${pageTitle(name)} · Paper Tracker`;

  const target = focusKey && document.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
  if (target) {
    target.focus({ preventScroll: focusKey === "detail-heading" || focusKey === "reader-heading" });
    if (caret && focusKey === "search") target.setSelectionRange(...caret);
    if (focusKey === pendingFocus) pendingFocus = null;
  }
}

function viewBody(name) {
  if (state.load === "error") return errorState(load);
  if (state.load === "loading") return name === "list" ? loadingList() : loadingDetail();
  if (name === "reader") return renderReader(state);
  return name === "paper" ? renderDetail(state) : renderList(state);
}

function pageTitle(name) {
  if (name === "list") return listTitle(state.route);
  return name === "reader" ? `${detailTitle(state)} (PDF)` : detailTitle(state);
}

// ---------- sidebar drawer (narrow screens) ----------

function sidebarToggle() {
  return h(
    "button",
    {
      type: "button",
      class: "btn btn-icon sidebar-toggle",
      "aria-label": "Open sidebar",
      "aria-controls": "sidebar",
      "aria-expanded": String(state.drawerOpen),
      "data-testid": "sidebar-toggle",
      dataset: { focusKey: "sidebar-toggle" },
      onClick: () => setDrawer(true),
    },
    icon("menu"),
  );
}

function renderDrawer() {
  const open = narrow.matches && state.drawerOpen;
  document.body.classList.toggle("drawer-open", open);
  scrim.hidden = !open;
  // Off-canvas and closed: keep the sidebar out of the tab order.
  sidebar.inert = narrow.matches && !open;
  // Open: the drawer is modal, so the page behind it is inert.
  main.inert = open;
  if (open) sidebar.setAttribute("aria-modal", "true");
  else sidebar.removeAttribute("aria-modal");
}

function setDrawer(open, { returnFocus = false } = {}) {
  if (open === state.drawerOpen) return;
  if (!open && returnFocus) pendingFocus = "sidebar-toggle";
  update({ drawerOpen: open });
  if (open) sidebar.querySelector("[aria-current=page], .nav-item")?.focus();
}

scrim.addEventListener("click", () => setDrawer(false, { returnFocus: true }));
narrow.addEventListener("change", () => update({ drawerOpen: false }));

// ---------- data and routing ----------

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
  if (route.name === "reader") {
    openedFromDetail = previous.name === "paper" && previous.id === route.id;
    pendingFocus = "reader-heading";
    window.scrollTo(0, 0);
  } else if (route.name === "paper" && previous.name === "reader" && previous.id === route.id) {
    // Back from the reader: keep how the detail view was opened, and focus "Read it here".
    pendingFocus = "read-here";
  } else if (route.name === "paper") {
    openedFromList = previous.name === "list";
    pendingFocus = "detail-heading";
    window.scrollTo(0, 0);
  } else if (previous.name === "paper") {
    // Back on the list: return focus (and scroll) to the paper that was open.
    pendingFocus = `title:${previous.id}`;
  } else {
    pendingFocus = null;
  }
  update({ route, drawerOpen: false, ...(route.name === "list" ? { lastList: route } : {}) });
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if (state.drawerOpen) {
    setDrawer(false, { returnFocus: true });
  } else if (state.route.name === "reader") {
    if (openedFromDetail) history.back();
    else location.hash = paperHref(state.route.id);
  } else if (state.route.name === "paper") {
    if (openedFromList) history.back();
    else location.hash = listHref(state.lastList);
  }
});

subscribe(render);
if (state.route.name === "paper") pendingFocus = "detail-heading";
if (state.route.name === "reader") pendingFocus = "reader-heading";
render();
load();
