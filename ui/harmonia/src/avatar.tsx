import type { ComponentType, SVGProps } from "react";

import { initials, tintOf } from "./lists.js";

type IconType = ComponentType<SVGProps<SVGSVGElement>>;

/** Someone's initials, in a colour of their own. */
export function Avatar({ id, name }: { id: string; name: string }) {
  return (
    <span
      aria-hidden
      className={`flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${tintOf(id)}`}
    >
      {initials(name)}
    </span>
  );
}

/** Something's icon, on a coloured tile (`tintOf` its ID). */
export function IconTile({
  Icon,
  tint,
  large = false,
}: {
  Icon: IconType;
  tint: string;
  /** On a card, rather than in a row. */
  large?: boolean;
}) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-xl ${tint} ${large ? "size-12" : "size-10"}`}
    >
      {large ? <Icon /> : <Icon width={18} height={18} />}
    </span>
  );
}

const circle =
  "flex size-9 items-center justify-center rounded-full border-2 border-white text-[11px] font-medium dark:border-panel";

/** A few people (or agents, with an `Icon`) overlapping, and how many more. */
export function AvatarStack({
  items,
  max = 4,
  empty,
  Icon,
}: {
  items: readonly { id: string; name: string; hint?: string }[];
  max?: number;
  empty: string;
  /** In place of initials. */
  Icon?: IconType;
}) {
  if (items.length === 0) {
    return <span className="text-sm text-zinc-500">{empty}</span>;
  }
  const extra = items.length - max;
  return (
    <div className="flex -space-x-2">
      {items.slice(0, max).map(({ id, name, hint }) => (
        <span
          key={id}
          title={hint ?? name}
          className={`${circle} bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200`}
        >
          {Icon ? <Icon width={15} height={15} /> : initials(name)}
        </span>
      ))}
      {extra > 0 ? (
        <span
          className={`${circle} bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300`}
        >
          +{extra}
        </span>
      ) : null}
    </div>
  );
}
