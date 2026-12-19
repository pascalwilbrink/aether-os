"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { PROJECT_TABS, projectTabOf } from "@/lib/project-tabs";

/** The project's tabs, on every page of it; the current page's is marked. */
export function ProjectTabs({ projectPath }: { projectPath: string }) {
  const pathname = usePathname();
  const current = projectTabOf(pathname, projectPath);
  return (
    <nav
      aria-label="Project"
      className="flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800"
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
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm ${
              key === current
                ? "border-indigo-500 font-medium text-zinc-900 dark:text-zinc-100"
                : "border-transparent text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
