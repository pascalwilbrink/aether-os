import { Suspense } from "react";

import { Sidebar } from "./sidebar/sidebar";

/**
 * An organization's pages, beside its sidebar (the sections, switching
 * organization, the theme and signing out). Each page checks the person
 * itself (`requireAdmin`).
 */
export default function OrganizationLayout({
  children,
  params,
}: LayoutProps<"/orgs/[organizationId]">) {
  return (
    <div className="min-h-screen md:flex">
      <Suspense fallback={<SidebarPlaceholder />}>
        <Sidebar params={params} />
      </Suspense>
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10">
          {children}
        </div>
      </main>
    </div>
  );
}

/** The sidebar's room while it loads, so the page doesn't shift. */
function SidebarPlaceholder() {
  return (
    <div className="sticky top-0 hidden h-screen w-72 shrink-0 border-r border-zinc-200 bg-white md:block dark:border-zinc-800 dark:bg-[#111114]" />
  );
}
