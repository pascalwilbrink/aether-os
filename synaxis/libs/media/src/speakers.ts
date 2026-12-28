/** A participant a speaker may be mapped to. */
export interface SpeakerCandidate {
  id: string;
  displayName: string;
  email: string | null;
}

/**
 * The participant whose address is the speaker's, when exactly one has it
 * (docs/synaxis.md, Domain services: `SpeakerMapper`, mapped only where
 * certain); null otherwise.
 */
export function participantByEmail(
  email: string | null,
  candidates: SpeakerCandidate[],
): string | null {
  if (!email) return null;
  const matches = candidates.filter((c) => c.email?.toLowerCase() === email);
  return matches.length === 1 ? matches[0].id : null;
}

const normalized = (name: string) =>
  name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** A participant with the same name, suggested and never set by itself. */
export function suggestedParticipant(
  label: string,
  candidates: SpeakerCandidate[],
): string | null {
  const name = normalized(label);
  if (!name) return null;
  const matches = candidates.filter((c) => normalized(c.displayName) === name);
  return matches.length === 1 ? matches[0].id : null;
}

/** `mm:ss`, or `h:mm:ss` past an hour. */
export function clock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * A transcript in Markdown: who said what, with times; one paragraph per
 * segment. Names and words are as they are (untrusted text in a document).
 */
export function transcriptMarkdown(
  title: string,
  segments: { speakerKey: string | null; startMs: number; text: string }[],
  nameOf: (speakerKey: string | null) => string,
): string {
  const lines = [`# ${title.replace(/\n/g, ' ')}`, ''];
  for (const segment of segments) {
    lines.push(
      `**${nameOf(segment.speakerKey).replace(/\*/g, '')}** (${clock(segment.startMs)}): ${segment.text.replace(/\n+/g, ' ')}`,
      '',
    );
  }
  return lines.join('\n');
}
