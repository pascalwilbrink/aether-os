"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { tabClass, tabsClass } from "@aether-os/harmonia";

import { PROJECT_TABS, projectTabOf } from "@/lib/project-tabs";

/** The project's tabs, on every page of it; the current page's is marked. */
export function ProjectTabs({ projectPath }: { projectPath: string }) {
  const pathname = usePathname();
  const current = projectTabOf(pathname, projectPath);
  return (
    <nav
      aria-label="Project"
      className={tabsClass}
    >
      {PROJECT_TABS.map(({ key, label, path }) => {
        const href = `${projectPath}${path}`;
        return (
          <Link
            key={key}
            href={href}
            // On a page under the tab (a task) it's the tab, not the page itself.
            aria-current={
              key !== current ? undefined : pathname === href ? "page" : "true"
            }
            className={tabClass(key === current)}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
