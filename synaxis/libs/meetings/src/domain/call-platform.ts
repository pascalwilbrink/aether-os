/** The platforms whose calls bots reach (docs/synaxis.md, Channels). */
export type CallPlatform = 'zoom' | 'google_meet' | 'microsoft_teams' | 'other';

const HOSTS: [RegExp, CallPlatform][] = [
  [/(^|\.)zoom\.us$/, 'zoom'],
  [/(^|\.)zoom\.com$/, 'zoom'],
  [/^meet\.google\.com$/, 'google_meet'],
  [/^teams\.microsoft\.com$/, 'microsoft_teams'],
  [/^teams\.live\.com$/, 'microsoft_teams'],
];

/**
 * A call's link, checked and normalized: `https` only, no credentials in it,
 * the platform read from its host. Null for a link that isn't one.
 */
export function callLink(
  url: string,
): { url: string; platform: CallPlatform } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const platform = HOSTS.find(([pattern]) => pattern.test(host))?.[1];
  return { url: parsed.toString(), platform: platform ?? 'other' };
}
