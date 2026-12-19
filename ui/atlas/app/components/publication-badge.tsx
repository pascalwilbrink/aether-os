import { Pill, type Tone } from "@aether-os/harmonia";

import type { Publication } from "@/lib/agents";

const STYLE: Record<Publication, { label: string; tone: Tone; hint: string }> =
  {
    published: {
      label: "Published",
      tone: "good",
      hint: "A version is published: it can run",
    },
    draft: {
      label: "Draft only",
      tone: "waiting",
      hint: "Only drafts: publish one so it can run",
    },
    none: {
      label: "No versions",
      tone: "bad",
      hint: "No version yet: write one so it can run",
    },
  };

/** Whether an agent or council has a published version (it can run), only drafts, or none. */
export function PublicationBadge({
  publication,
}: {
  publication: Publication;
}) {
  const { label, tone, hint } = STYLE[publication];
  return (
    <Pill tone={tone} hint={hint}>
      {label}
    </Pill>
  );
}
