"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import { SectionLayout } from "./section-layout.js";
import { sectionOfHash, type PageSection } from "./section-nav-state.js";
import { sideLinkClass } from "./styles.js";

/** Told to every `SectionNav` when one changes the address itself. */
const CHANGED = "harmonia:section";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

/**
 * A long page's sections, listed beside the one shown. Every section is on the page (what's
 * hidden keeps its state and stays live); the address's `#` picks the one
 * shown, so links to a section (`#budget`), or to something in one
 * (`anchors`), open it.
 */
export function SectionNav({
  label,
  sections,
  initial = sections[0]?.key ?? "",
}: {
  label: string;
  sections: (PageSection & { label: string; content: ReactNode })[];
  /** The section shown when the address names none; the first by default. */
  initial?: string;
}) {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
  const current = sectionOfHash(hash, sections, initial);

  // A link to something inside a section: it was hidden when the browser looked.
  useEffect(() => {
    const id = hash.replace(/^#/, "");
    if (id && id !== current) document.getElementById(id)?.scrollIntoView();
  }, [hash, current]);

  return (
    <SectionLayout
      label={label}
      nav={sections.map((section) => (
        <a
          key={section.key}
          href={`#${section.key}`}
          aria-current={section.key === current ? "true" : undefined}
          className={sideLinkClass(section.key === current)}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            // The section without the browser jumping to it. `null`, not the
            // current state: so Next's router learns the address, and a save
            // on the page doesn't put back the one without the section.
            event.preventDefault();
            window.history.replaceState(null, "", `#${section.key}`);
            window.dispatchEvent(new Event(CHANGED));
          }}
        >
          {section.label}
        </a>
      ))}
    >
      {sections.map((section) => (
        <div
          key={section.key}
          hidden={section.key !== current}
          className={section.key === current ? "space-y-10" : undefined}
        >
          {section.content}
        </div>
      ))}
    </SectionLayout>
  );
}
