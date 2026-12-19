"use client";

import Link from "next/link";
import {
  createContext,
  useContext,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  MenuIcon,
  MoreIcon,
} from "./icons.js";
import { initials } from "./lists.js";
import { storeValue, useStoredValue } from "./stored-value.js";
import { ThemeSwitch } from "./theme-switch.js";
import { useDismiss } from "./use-dismiss.js";

/**
 * An app's sidebar, in parts: `Sidebar` is the frame (collapsing to icons,
 * a drawer on small screens); what's in it (`SidebarGroup`, `SidebarLink`,
 * `OrganizationSwitcher`, `UserMenu`, …) asks `useSidebarCollapsed` how much
 * room it has.
 */

type IconType = ComponentType<SVGProps<SVGSVGElement>>;

const Collapsed = createContext(false);

/** Whether the sidebar shows only icons. */
export const useSidebarCollapsed = () => useContext(Collapsed);

const surface =
  "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#111114]";
const hover =
  "hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100";

/** A link's look in the sidebar, for one that isn't a plain `SidebarLink`. */
export const sidebarLinkClass = (current: boolean) =>
  `flex items-center gap-3 rounded-lg px-3 py-2 text-[15px] ${
    current
      ? "bg-violet-100/70 font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-200"
      : hover
  }`;

/** The sidebar's frame. Place it beside the page, in a flex row from `md` up. */
export function Sidebar({
  storageKey,
  home,
  logo,
  switcher,
  footer,
  children,
}: {
  /** Where this browser remembers that it's collapsed. */
  storageKey: string;
  home: { href: string; label: string };
  /** The app's logo; it shows only its mark when collapsed. */
  logo: ReactNode;
  switcher: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  const collapsed = useStoredValue(storageKey) === "true";
  const [mobileOpen, setMobileOpen] = useState(false);
  const panel = { home, logo, switcher, footer, children };

  return (
    <>
      {/* Small screens: a bar with the menu button. */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white/90 px-4 py-2 text-zinc-900 backdrop-blur md:hidden dark:border-zinc-800 dark:bg-[#111114]/90 dark:text-zinc-100">
        {logo}
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="rounded-md p-2 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          aria-label="Open the menu"
        >
          <MenuIcon />
        </button>
      </div>
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/50"
            aria-label="Close the menu"
            onClick={() => setMobileOpen(false)}
          />
          {/* A link followed in the drawer closes it. */}
          <div
            className="absolute inset-y-0 left-0 w-72 max-w-[85vw]"
            onClickCapture={(event) => {
              if ((event.target as Element).closest("a")) setMobileOpen(false);
            }}
          >
            <Panel {...panel} onCollapse={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div
        className={`sticky top-0 hidden h-screen shrink-0 transition-[width] duration-200 md:block ${
          collapsed ? "w-[76px]" : "w-72"
        }`}
      >
        <Collapsed value={collapsed}>
          <Panel
            {...panel}
            onCollapse={() => storeValue(storageKey, String(!collapsed))}
          />
        </Collapsed>
      </div>
    </>
  );
}

function Panel({
  home,
  logo,
  switcher,
  footer,
  children,
  onCollapse,
}: {
  home: { href: string; label: string };
  logo: ReactNode;
  switcher: ReactNode;
  footer: ReactNode;
  children: ReactNode;
  onCollapse: () => void;
}) {
  const collapsed = useSidebarCollapsed();
  return (
    <nav
      aria-label="Organization"
      className={`flex h-full flex-col border-r text-zinc-600 dark:text-zinc-400 ${surface}`}
    >
      <div
        className={`flex items-center border-b border-zinc-200 px-4 py-4 dark:border-zinc-800 ${
          collapsed ? "flex-col gap-3" : "justify-between"
        }`}
      >
        <Link
          href={home.href}
          aria-label={home.label}
          className="text-zinc-900 dark:text-zinc-100"
        >
          {logo}
        </Link>
        <button
          type="button"
          onClick={onCollapse}
          className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
          title={collapsed ? "Expand" : "Collapse"}
        >
          <ChevronLeftIcon
            width={18}
            height={18}
            className={collapsed ? "rotate-180" : ""}
          />
        </button>
      </div>
      <div className="border-b border-zinc-200 p-3 dark:border-zinc-800">
        {switcher}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">{children}</div>
      <div className="border-t border-zinc-200 px-3 pt-3 pb-2 dark:border-zinc-800">
        {footer}
      </div>
    </nav>
  );
}

/** The sidebar's place while it loads, so the page doesn't shift. */
export function SidebarPlaceholder() {
  return (
    <div
      className={`sticky top-0 hidden h-screen w-72 shrink-0 border-r md:block ${surface}`}
    />
  );
}

/** A titled list of links (`<li>`s); a line instead of the title when collapsed. */
export function SidebarGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="group/section mb-5 last:mb-0">
      {useSidebarCollapsed() ? (
        <div className="mx-3 mb-2 border-t border-zinc-200 group-first/section:hidden dark:border-zinc-800" />
      ) : (
        <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">
          {title}
        </p>
      )}
      <ul className="space-y-0.5">{children}</ul>
    </div>
  );
}

/** A page in the sidebar; without an `href` it isn't built yet, marked "Soon". */
export function SidebarLink({
  href,
  label,
  Icon,
  current = false,
  badge,
}: {
  href?: string;
  label: string;
  Icon: IconType;
  current?: boolean;
  /** A count ("3"), with what it counts for screen readers. */
  badge?: { text: string; label: string } | null;
}) {
  const collapsed = useSidebarCollapsed();
  const center = collapsed ? "justify-center" : "";

  if (href === undefined) {
    return (
      <span
        aria-disabled="true"
        title={`${label}: coming soon`}
        className={`flex cursor-default items-center gap-3 rounded-lg px-3 py-2 text-[15px] text-zinc-400 dark:text-zinc-600 ${center}`}
      >
        <Icon className="shrink-0" />
        {collapsed ? (
          <span className="sr-only">{label} (coming soon)</span>
        ) : (
          <>
            <span className="flex-1 truncate">{label}</span>
            <span className="rounded-md border border-zinc-200 px-1.5 text-[10px] font-medium tracking-wide text-zinc-400 uppercase dark:border-zinc-800 dark:text-zinc-500">
              Soon
            </span>
          </>
        )}
      </span>
    );
  }

  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      title={collapsed ? label : undefined}
      className={`${sidebarLinkClass(current)} ${center}`}
    >
      <span className="relative shrink-0">
        <Icon />
        {badge && collapsed ? (
          <span
            className="absolute -top-2 -right-2.5 rounded-md bg-violet-600 px-1 text-[10px] leading-4 font-semibold text-white"
            aria-label={badge.label}
          >
            {badge.text}
          </span>
        ) : null}
      </span>
      {collapsed ? (
        <span className="sr-only">{label}</span>
      ) : (
        <span className="flex-1 truncate">{label}</span>
      )}
      {badge && !collapsed ? (
        <span
          className="rounded-md bg-violet-100 px-1.5 py-0.5 text-xs font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-200"
          aria-label={badge.label}
        >
          {badge.text}
        </span>
      ) : null}
    </Link>
  );
}

/** A small link at the bottom of the sidebar; `external` opens a new tab. */
export function SidebarFooterLink({
  href,
  label,
  icon,
  external = false,
  title,
  arrow = false,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  external?: boolean;
  title?: string;
  /** An arrow at the end, for a link that takes the whole row. */
  arrow?: boolean;
}) {
  const collapsed = useSidebarCollapsed();
  const className = `flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${hover} ${
    collapsed ? "justify-center" : ""
  }`;
  const content = (
    <>
      <span className="flex size-[18px] shrink-0 items-center justify-center">
        {icon}
      </span>
      {collapsed ? (
        <span className="sr-only">{label}</span>
      ) : (
        <>
          <span className="flex-1">{label}</span>
          {arrow ? <ArrowUpRightIcon width={16} height={16} /> : null}
        </>
      )}
    </>
  );
  const hint = title ?? (collapsed ? label : undefined);
  return external ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={hint}
      className={className}
    >
      {content}
    </a>
  ) : (
    <Link href={href} title={hint} className={className}>
      {content}
    </Link>
  );
}

const CloseMenu = createContext<() => void>(() => undefined);

const menuItemClass =
  "block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800";

/** Something to do in a `UserMenu`; it closes the menu. */
export function MenuAction({
  onSelect,
  children,
}: {
  onSelect: () => void;
  children: ReactNode;
}) {
  const close = useContext(CloseMenu);
  return (
    <button
      type="button"
      role="menuitem"
      className={menuItemClass}
      onClick={() => {
        close();
        onSelect();
      }}
    >
      {children}
    </button>
  );
}

const MenuLine = () => (
  <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
);

/** A button with someone's or something's name, opening a menu. */
function MenuButton({
  name,
  detail,
  avatar,
  Chevron,
  boxed = false,
  above = false,
  children,
}: {
  name: string;
  detail: string | null;
  avatar: ReactNode;
  Chevron: IconType;
  /** With a border around it. */
  boxed?: boolean;
  /** The menu opens above the button. */
  above?: boolean;
  children: ReactNode;
}) {
  const collapsed = useSidebarCollapsed();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={collapsed ? name : undefined}
        className={`flex w-full items-center gap-3 rounded-xl text-left ${
          boxed
            ? collapsed
              ? "justify-center p-1"
              : "border border-zinc-200 bg-zinc-50 p-2.5 hover:border-zinc-300 dark:border-zinc-800 dark:bg-white/[0.03] dark:hover:border-zinc-700"
            : `p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 ${collapsed ? "justify-center" : ""}`
        }`}
      >
        {avatar}
        {collapsed ? (
          <span className="sr-only">{name}</span>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">
                {name}
              </span>
              {detail ? (
                <span className="block truncate text-sm text-zinc-500">
                  {detail}
                </span>
              ) : null}
            </span>
            <Chevron width={18} height={18} className="text-zinc-500" />
          </>
        )}
      </button>
      {open ? (
        <div
          role="menu"
          className={`absolute left-0 z-50 w-64 rounded-xl border border-zinc-200 bg-white p-1.5 text-sm text-zinc-700 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 ${
            above ? "bottom-full mb-2" : "top-full mt-2"
          }`}
        >
          <CloseMenu value={() => setOpen(false)}>{children}</CloseMenu>
        </div>
      ) : null}
    </div>
  );
}

/** The organization, and a menu to switch to another of the person's. */
export function OrganizationSwitcher({
  organization,
  detail = null,
  organizations,
}: {
  organization: { id: string; name: string };
  /** Under its name (its slug). */
  detail?: string | null;
  organizations: readonly { id: string; name: string }[];
}) {
  const others = organizations.filter(({ id }) => id !== organization.id);
  return (
    <MenuButton
      name={organization.name}
      detail={detail}
      boxed
      Chevron={ChevronDownIcon}
      avatar={
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-violet-100 text-sm font-bold text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200">
          {initials(organization.name)}
        </span>
      }
    >
      <p className="px-2.5 pt-1.5 pb-1 text-xs text-zinc-500">
        Switch organization
      </p>
      {others.length === 0 ? (
        <p className="px-2.5 py-1.5 text-zinc-500">No other organizations</p>
      ) : (
        others.map(({ id, name }) => (
          // A new sign-in for that organization (one per token).
          <a
            key={id}
            role="menuitem"
            href={`/auth/sign-in?organization=${id}`}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <span className="flex size-6 items-center justify-center rounded-md bg-zinc-200 text-[10px] font-semibold dark:bg-zinc-800">
              {initials(name)}
            </span>
            <span className="truncate">{name}</span>
          </a>
        ))
      )}
      <MenuLine />
      <Link href="/orgs" role="menuitem" className={menuItemClass}>
        All organizations…
      </Link>
    </MenuButton>
  );
}

/** The person: the theme, switching organization, signing out, and what the app adds (`MenuAction`s). */
export function UserMenu({
  name,
  role,
  themeKey,
  children,
}: {
  name: string;
  role: string | null;
  /** Where this browser remembers the theme. */
  themeKey: string;
  children?: ReactNode;
}) {
  return (
    <MenuButton
      name={name}
      detail={role}
      above
      Chevron={MoreIcon}
      avatar={
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-100 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
          {initials(name)}
        </span>
      }
    >
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <span className="text-zinc-500">Theme</span>
        <ThemeSwitch storageKey={themeKey} />
      </div>
      <MenuLine />
      {children}
      <Link href="/orgs" role="menuitem" className={menuItemClass}>
        Switch organization
      </Link>
      <form action="/auth/sign-out" method="post">
        <button type="submit" role="menuitem" className={menuItemClass}>
          Sign out
        </button>
      </form>
    </MenuButton>
  );
}
