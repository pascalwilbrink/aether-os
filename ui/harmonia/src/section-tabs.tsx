"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import { tabOfHash, type SectionTab } from "./section-tabs-state.js";
import { tabClass, tabsClass } from "./styles.js";

/** Told to every `SectionTabs` when one changes the address itself. */
const CHANGED = "harmonia:section-tab";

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
 * A long page's sections as tabs. Every section is on the page (what's
 * hidden keeps its state and stays live); the address's `#` picks the one
 * shown, so links to a section (`#budget`), or to something in one
 * (`anchors`), open its tab.
 */
export function SectionTabs({
  label,
  tabs,
  initial = tabs[0]?.key ?? "",
}: {
  label: string;
  tabs: (SectionTab & { label: string; content: ReactNode })[];
  /** The tab shown when the address names none; the first by default. */
  initial?: string;
}) {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
  const current = tabOfHash(hash, tabs, initial);

  // A link to something inside a tab: it was hidden when the browser looked.
  useEffect(() => {
    const id = hash.replace(/^#/, "");
    if (id && id !== current) document.getElementById(id)?.scrollIntoView();
  }, [hash, current]);

  return (
    <div className="space-y-8">
      <nav aria-label={label} className={tabsClass}>
        {tabs.map((tab) => (
          <a
            key={tab.key}
            href={`#${tab.key}`}
            aria-current={tab.key === current ? "true" : undefined}
            className={tabClass(tab.key === current)}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              // The tab without the browser jumping to the section.
              event.preventDefault();
              window.history.replaceState(
                window.history.state,
                "",
                `#${tab.key}`,
              );
              window.dispatchEvent(new Event(CHANGED));
            }}
          >
            {tab.label}
          </a>
        ))}
      </nav>
      {tabs.map((tab) => (
        <div
          key={tab.key}
          hidden={tab.key !== current}
          className={tab.key === current ? "space-y-10" : undefined}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
