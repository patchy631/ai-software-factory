// Hash routes:
//   #/                     all papers
//   #/to-read, #/reading, #/read
//   any list route + ?tag=<name>
//   #/paper/<arxiv-id>     detail view
//   #/paper/<arxiv-id>/read  in-app reader (the arXiv PDF)

export const VIEWS = ["all", "to-read", "reading", "read"];

export const VIEW_TITLES = { all: "All papers", "to-read": "To read", reading: "Reading", read: "Read" };

export function parseRoute(hash) {
  const raw = hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const reader = path.match(/^paper\/(.+)\/read$/);
  if (reader) return { name: "reader", id: decodeURIComponent(reader[1]) };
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

export function readerHref(id) {
  return `${paperHref(id)}/read`;
}

export function currentRoute() {
  return parseRoute(location.hash);
}

export function onRouteChange(fn) {
  window.addEventListener("hashchange", () => fn(currentRoute()));
}
