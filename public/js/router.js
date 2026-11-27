// Hash routes:
//   #/                     all papers
//   #/to-read, #/reading, #/read
//   any list route + ?tag=<name>
//   #/paper/<arxiv-id>     detail view

export const VIEWS = ["all", "to-read", "reading", "read"];

export const VIEW_TITLES = { all: "All papers", "to-read": "To read", reading: "Reading", read: "Read" };

export function parseRoute(hash) {
  const raw = hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const paper = path.match(/^paper\/(.+)$/);
  if (paper) return { name: "paper", id: decodeURIComponent(paper[1]) };
  const view = VIEWS.includes(path) ? path : "all";
  return { name: "list", view, tag: new URLSearchParams(query).get("tag") || null };
}

export function listHref({ view = "all", tag = null } = {}) {
  const base = view === "all" ? "#/" : `#/${view}`;
  return tag ? `${base}?tag=${encodeURIComponent(tag)}` : base;
}

export function paperHref(id) {
  return `#/paper/${encodeURIComponent(id)}`;
}

export function currentRoute() {
  return parseRoute(location.hash);
}

export function onRouteChange(fn) {
  window.addEventListener("hashchange", () => fn(currentRoute()));
}
