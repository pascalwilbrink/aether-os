import Link from "next/link";
import type { ReactNode } from "react";

import { LogoIcon } from "./icons.js";
import { ThemeSwitch } from "./theme-switch.js";

/** An app's pages outside an organization: signing in, choosing one. */
export function PublicShell({
  app,
  storageKey,
  children,
}: {
  /** The app's name, beside the logo. */
  app: string;
  /** Where the app remembers its theme. */
  storageKey: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col px-4 sm:px-6">
      <header className="flex items-center justify-between py-6">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <LogoIcon className="size-6 text-violet-600 dark:text-violet-400" />
          {app}
        </Link>
        <ThemeSwitch storageKey={storageKey} />
      </header>
      <main className="flex-1 py-12">{children}</main>
    </div>
  );
}
