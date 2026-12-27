import type { ReactNode } from "react";

/** A small coloured label (a status, a state), its colours given. */
export function Chip({
  classes,
  children,
}: {
  classes: string;
  children: ReactNode;
}) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${classes}`}>
      {children}
    </span>
  );
}
