/** Pure helpers for the projects overview. */

/** Whether the overview shows archived projects too (`?show=all`). */
export function showArchived(show: string | string[] | undefined): boolean {
  return show === "all";
}
