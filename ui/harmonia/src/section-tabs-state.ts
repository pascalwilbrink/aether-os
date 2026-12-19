export interface SectionTab {
  key: string;
  /** IDs of elements inside the tab that links point at (`#activity`). */
  anchors?: readonly string[];
}

/** The tab an address's `#` names, itself or something in it; `fallback` without one. */
export function tabOfHash(
  hash: string,
  tabs: readonly SectionTab[],
  fallback: string,
): string {
  const id = hash.replace(/^#/, "");
  const tab = tabs.find(
    ({ key, anchors }) => key === id || anchors?.includes(id),
  );
  return tab?.key ?? fallback;
}
