"use client";

import { useSyncExternalStore } from "react";

import { firstName, greeting } from "@/lib/dashboard";

const subscribe = () => () => {};

/** Today's date and a greeting, in the person's own time zone (so drawn in the browser). */
export function Today({ name }: { name: string }) {
  const date = useSyncExternalStore(
    subscribe,
    () =>
      new Date().toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    () => null,
  );
  const hello = useSyncExternalStore(
    subscribe,
    () => greeting(new Date().getHours()),
    () => "Hello",
  );
  return (
    <>
      <p className="flex items-center gap-2 text-sm text-zinc-500">
        <span className="size-2 rounded-full bg-emerald-500" />
        {date ? (
          <>
            <span>{date}</span>
            <span className="text-zinc-300 dark:text-zinc-700">/</span>
          </>
        ) : null}
        <span>Organization overview</span>
      </p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
        {hello}, {firstName(name)}
      </h1>
    </>
  );
}
