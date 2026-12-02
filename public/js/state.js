import { currentRoute } from "./router.js";
import { initialTheme } from "./theme.js";

export const SORTS = [
  { value: "recent", label: "Recently added" },
  { value: "newest", label: "Newest" },
  { value: "title", label: "Title A to Z" },
];

const SORT_KEY = "paper-tracker.sort";

const initialRoute = currentRoute();

export const state = {
  load: "loading", // loading | ready | error
  error: null,
  papers: [],
  sort: readSort(),
  theme: initialTheme(),
  query: "", // the search text; kept in memory only
  drawerOpen: false, // the sidebar drawer on narrow screens
  route: initialRoute,
  // The last list route, so the detail view can go back to it.
  lastList: initialRoute.name === "list" ? initialRoute : { name: "list", view: "all", tag: null },
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
}

export function update(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(state);
}

export function replacePaper(paper) {
  update({ papers: state.papers.map((p) => (p.id === paper.id ? paper : p)) });
}

export function setSort(sort) {
  try {
    localStorage.setItem(SORT_KEY, sort);
  } catch {
    // Storage can be unavailable (private mode); the choice just isn't remembered.
  }
  update({ sort });
}

function readSort() {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    if (SORTS.some((s) => s.value === saved)) return saved;
  } catch {
    // Fall through to the default.
  }
  return "recent";
}

// ---------- selectors ----------

export function countByStatus(papers) {
  const counts = { all: papers.length, "to-read": 0, reading: 0, read: 0 };
  for (const p of papers) counts[p.status] += 1;
  return counts;
}

export function visiblePapers({ papers, sort, query = "" }, { view, tag }) {
  const needle = query.trim().toLowerCase();
  const matches = (p) => !needle || p.title.toLowerCase().includes(needle) || (p.authors ?? "").toLowerCase().includes(needle);
  const filtered = papers.filter((p) => (view === "all" || p.status === view) && (!tag || p.tags.includes(tag)) && matches(p));
  return filtered.sort(COMPARE[sort] ?? COMPARE.recent);
}

const byTitle = (a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" });
const byAdded = (a, b) => (b.added_at ?? "").localeCompare(a.added_at ?? "");

const COMPARE = {
  recent: (a, b) => byAdded(a, b) || byTitle(a, b),
  newest: (a, b) => b.year - a.year || byAdded(a, b) || byTitle(a, b),
  title: byTitle,
};
