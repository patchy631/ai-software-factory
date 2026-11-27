const STATUSES = ["to-read", "reading", "read"];
const STATUS_LABELS = { "to-read": "To read", reading: "Reading", read: "Read" };

const list = document.querySelector("[data-testid=paper-list]");
const counts = document.querySelector("[data-testid=counts]");

let papers = [];

async function load() {
  const res = await fetch("/api/papers");
  papers = await res.json();
  render();
}

function render() {
  list.replaceChildren(...papers.map(renderPaper));
  const read = papers.filter((p) => p.status === "read").length;
  counts.textContent = `${papers.length} papers · ${read} read`;
}

function renderPaper(paper) {
  const item = document.createElement("li");
  item.className = "paper";
  item.dataset.testid = "paper";
  item.dataset.id = paper.id;

  const title = document.createElement("h2");
  title.className = "paper-title";
  title.textContent = paper.title;

  const meta = document.createElement("p");
  meta.className = "paper-meta";
  meta.textContent = `${paper.authors} · ${paper.year}`;

  const summary = document.createElement("p");
  summary.className = "paper-summary";
  summary.textContent = paper.summary;

  const tags = document.createElement("p");
  tags.className = "paper-tags";
  tags.textContent = paper.tags.join(", ");

  const select = document.createElement("select");
  select.className = "status";
  select.setAttribute("aria-label", `Status for ${paper.title}`);
  for (const status of STATUSES) {
    const option = document.createElement("option");
    option.value = status;
    option.textContent = STATUS_LABELS[status];
    option.selected = status === paper.status;
    select.append(option);
  }
  select.addEventListener("change", () => updateStatus(paper.id, select.value));

  item.append(title, meta, summary, tags, select);
  return item;
}

async function updateStatus(id, status) {
  const res = await fetch(`/api/papers/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) return;
  const updated = await res.json();
  papers = papers.map((p) => (p.id === id ? updated : p));
  render();
}

load();
