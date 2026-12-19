export interface PageSection {
  key: string;
  /** IDs of elements inside the section that links point at (`#activity`). */
  anchors?: readonly string[];
}

/** The section an address's `#` names, itself or something in it; `fallback` without one. */
export function sectionOfHash(
  hash: string,
  sections: readonly PageSection[],
  fallback: string,
): string {
  const id = hash.replace(/^#/, "");
  const section = sections.find(
    ({ key, anchors }) => key === id || anchors?.includes(id),
  );
  return section?.key ?? fallback;
}
