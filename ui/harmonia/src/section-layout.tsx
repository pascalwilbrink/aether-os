import type { ReactNode } from "react";

import { sideNavClass } from "./styles.js";

/** A list of a page's sections beside what's shown; a scrolling row above it on small screens. */
export function SectionLayout({
  label,
  nav,
  children,
}: {
  label: string;
  /** The links, each with `sideLinkClass`. */
  nav: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-8 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
      <nav aria-label={label} className={sideNavClass}>
        {nav}
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
