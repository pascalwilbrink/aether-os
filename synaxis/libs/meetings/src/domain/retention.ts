/** What's kept of a meeting; each includes the one before (docs/synaxis.md). */
export type Retention = 'transcript' | 'audio' | 'video';

const ORDER: Retention[] = ['transcript', 'audio', 'video'];

/** Whether `wanted` keeps no more than `allowed` does. */
export function withinRetention(
  wanted: Retention,
  allowed: Retention,
): boolean {
  return ORDER.indexOf(wanted) <= ORDER.indexOf(allowed);
}
