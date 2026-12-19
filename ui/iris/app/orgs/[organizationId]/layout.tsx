import { Suspense } from "react";

import { SidebarPlaceholder } from "@aether-os/harmonia";

import { Sidebar } from "./sidebar/sidebar";

/** Every page of an organization: the sidebar (`sidebar/`) beside the page. */
export default function OrganizationLayout({
  children,
  params,
}: LayoutProps<"/orgs/[organizationId]">) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Suspense fallback={<SidebarPlaceholder />}>
        <Sidebar params={params} />
      </Suspense>
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10">{children}</div>
      </main>
    </div>
  );
}
