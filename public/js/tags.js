// Must match the number of .tag-cN classes in public/css/tokens.css.
const TAG_COLORS = 16;

/** The same tag name always maps to the same color class (FNV-1a hash of the name). */
export function tagColorClass(tag) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < tag.length; i++) {
    hash ^= tag.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `tag-c${hash % TAG_COLORS}`;
}

/** Every tag in the library with its paper count, most used first. */
export function tagCounts(papers) {
  const counts = new Map();
  for (const paper of papers) for (const tag of paper.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => ({ tag, count }));
}
