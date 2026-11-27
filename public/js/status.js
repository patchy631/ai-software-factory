import { icon } from "./icons.js";

export const STATUSES = ["to-read", "reading", "read"];

export const STATUS_LABELS = { "to-read": "To read", reading: "Reading", read: "Read" };

/** The status icon: a different shape per status, so color is never the only signal. */
export function statusIcon(status) {
  return icon(status, `status-icon-${status}`);
}
