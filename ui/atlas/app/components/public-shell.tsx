import type { ReactNode } from "react";

import { PublicShell as Shell } from "@aether-os/harmonia";

import { THEME_KEY } from "@/lib/theme";

/** Atlas's pages outside an organization: signing in, choosing one. */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <Shell app="Atlas" storageKey={THEME_KEY}>
      {children}
    </Shell>
  );
}
