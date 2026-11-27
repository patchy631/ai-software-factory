import { updateStatus } from "../api.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";
import { replacePaper, state } from "../state.js";
import { STATUSES, STATUS_LABELS, statusIcon } from "../status.js";
import { menuButton } from "./menu.js";
import { toast } from "./toast.js";

/** The status pill: a menu button that changes a paper's status. */
export function statusMenu(paper, { className = "status-pill" } = {}) {
  return menuButton({
    label: `Status for ${paper.title}: ${STATUS_LABELS[paper.status]}`,
    heading: "Set status",
    content: [statusIcon(paper.status), h("span", { text: STATUS_LABELS[paper.status] }), icon("chevron", "chevron")],
    items: STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status], icon: () => statusIcon(status) })),
    value: paper.status,
    onSelect: (status) => changeStatus(paper.id, status),
    className,
    testid: "status-pill",
    focusKey: `status:${paper.id}`,
  });
}

/** Updates the list right away, then saves; puts the old status back if saving fails. */
async function changeStatus(id, status) {
  const before = state.papers.find((p) => p.id === id);
  if (!before) return;
  const keepReadAt = before.status === "read" && status === "read";
  replacePaper({ ...before, status, read_at: status === "read" ? (keepReadAt ? before.read_at : new Date().toISOString()) : null });
  toast(`Marked as ${STATUS_LABELS[status]}`);
  try {
    replacePaper(await updateStatus(id, status));
  } catch {
    replacePaper(before);
    toast(`Couldn't save the status of "${before.title}". It's back to ${STATUS_LABELS[before.status]}.`, { tone: "error" });
  }
}
