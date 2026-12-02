// Pure helpers for the export page's category list.

// Flattens the categories into tree order (each parent followed by its
// children, alphabetical at every level) and records each one's depth, so the
// list can indent sub-categories. A category whose parent is missing from the
// list is treated as a root rather than dropped.
export function buildCategoryRows(categories) {
  const ids = new Set(categories.map((c) => c.id));
  const childrenOf = new Map();
  for (const category of categories) {
    const key = category.parentId && ids.has(category.parentId) ? category.parentId : null;
    if (!childrenOf.has(key)) childrenOf.set(key, []);
    childrenOf.get(key).push(category);
  }
  for (const list of childrenOf.values()) list.sort((a, b) => a.name.localeCompare(b.name));

  const rows = [];
  const seen = new Set();
  function walk(parentId, depth) {
    for (const category of childrenOf.get(parentId) || []) {
      if (seen.has(category.id)) continue;
      seen.add(category.id);
      rows.push({ ...category, depth });
      walk(category.id, depth + 1);
    }
  }
  walk(null, 0);
  return rows;
}

export function categoryLabel(category) {
  return category.parentPath ? `${category.parentPath} > ${category.name}` : category.name;
}

// A search matches on the full "Parent > Child" path, so typing a parent name
// also finds its sub-categories.
export function filterCategoryRows(rows, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) => categoryLabel(row).toLowerCase().includes(needle));
}
