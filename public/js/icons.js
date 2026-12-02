const NS = "http://www.w3.org/2000/svg";

// 16x16 line icons. A shape with class "fill" is filled with the current color.
const SHAPES = {
  inbox: [
    ["path", { d: "M2.5 9.5h3l1 1.5h3l1-1.5h3" }],
    ["path", { d: "M2.5 9.5V12a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5V9.5l-1.8-5a1 1 0 0 0-.94-.66H5.24a1 1 0 0 0-.94.66z" }],
  ],
  "to-read": [["circle", { cx: 8, cy: 8, r: 5.25 }]],
  reading: [
    ["circle", { cx: 8, cy: 8, r: 5.25 }],
    ["path", { class: "fill", d: "M8 4.75a3.25 3.25 0 0 1 0 6.5z" }],
  ],
  read: [
    ["circle", { class: "fill", cx: 8, cy: 8, r: 6 }],
    ["path", { class: "knockout", d: "M5.6 8.2l1.6 1.6 3.2-3.4" }],
  ],
  sun: [
    ["circle", { cx: 8, cy: 8, r: 2.75 }],
    ["path", { d: "M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.58 3.58l1.06 1.06M11.36 11.36l1.06 1.06M12.42 3.58l-1.06 1.06M4.64 11.36l-1.06 1.06" }],
  ],
  moon: [["path", { d: "M13.25 9.4A5.5 5.5 0 0 1 6.6 2.75a5.5 5.5 0 1 0 6.65 6.65z" }]],
  menu: [["path", { d: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11" }]],
  sort: [["path", { d: "M5 3.5v9M2.75 10.25 5 12.5l2.25-2.25M11 12.5v-9M8.75 5.75 11 3.5l2.25 2.25" }]],
  search: [
    ["circle", { cx: 7, cy: 7, r: 4.25 }],
    ["path", { d: "M10.25 10.25 13.5 13.5" }],
  ],
  x: [["path", { d: "M4.75 4.75l6.5 6.5M11.25 4.75l-6.5 6.5" }]],
  "arrow-left": [["path", { d: "M12.5 8h-9M7 4.5 3.5 8 7 11.5" }]],
  external: [["path", { d: "M9.5 2.75h3.75V6.5M13.25 2.75 7.5 8.5M11.5 9.5v3a.75.75 0 0 1-.75.75h-7.5a.75.75 0 0 1-.75-.75v-7.5a.75.75 0 0 1 .75-.75h3" }]],
  book: [
    ["path", { d: "M8 4.75C6.9 3.9 5.4 3.5 2.75 3.5v8.75c2.65 0 4.15.4 5.25 1.25 1.1-.85 2.6-1.25 5.25-1.25V3.5c-2.65 0-4.15.4-5.25 1.25z" }],
    ["path", { d: "M8 4.75v8.75" }],
  ],
  chevron: [["path", { d: "M4.5 6.25 8 9.75l3.5-3.5" }]],
  check: [["path", { d: "M3.5 8.5l3 3 6-7" }]],
  alert: [
    ["circle", { cx: 8, cy: 8, r: 5.75 }],
    ["path", { d: "M8 5v3.5" }],
    ["circle", { class: "fill", cx: 8, cy: 10.9, r: 0.8 }],
  ],
};

/**
 * Builds a decorative inline SVG icon.
 * @param {keyof typeof SHAPES} name
 * @param {string} [extraClass]
 */
export function icon(name, extraClass = "") {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", `icon ${extraClass}`.trim());
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const [tag, attrs] of SHAPES[name]) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
  }
  return svg;
}
