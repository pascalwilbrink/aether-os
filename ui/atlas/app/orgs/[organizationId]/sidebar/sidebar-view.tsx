"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import {
  AgentIcon,
  BookIcon,
  BriefcaseIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChipIcon,
  ClipboardCheckIcon,
  CouncilIcon,
  DashboardIcon,
  FilterIcon,
  FlaskIcon,
  TargetIcon,
  HelpIcon,
  HierarchyIcon,
  IdBadgeIcon,
  InboxIcon,
  KeyIcon,
  LayersIcon,
  LifebuoyIcon,
  MenuIcon,
  MoreIcon,
  PlugIcon,
  PulseIcon,
  PuzzleIcon,
  RocketIcon,
  ShieldIcon,
  SlidersIcon,
  TagIcon,
  ThemeSwitch,
  UserCogIcon,
  UsersIcon,
  WindowIcon,
  WorkflowIcon,
  ZapIcon,
  storeValue,
  useStoredValue,
} from "@aether-os/design";

import {
  initials,
  isCurrent,
  SIDEBAR,
  type SidebarIconName,
  type SidebarItem,
} from "@/lib/sidebar";
import { THEME_KEY } from "@/lib/theme";

import { useDismiss } from "../../../components/use-dismiss";

export interface SidebarData {
  organization: {
    id: string;
    name: string;
    slug: string | null;
    deleting?: boolean;
  };
  /** The organizations the person manages, to switch to. */
  organizations: { id: string; name: string }[];
  user: { name: string; role: string | null };
}

const HELP_URL = "https://github.com/pascalwilbrink/aether-os/tree/main/docs";
const SUPPORT_URL = "https://github.com/pascalwilbrink/aether-os/issues";
const COLLAPSED_KEY = "atlas-sidebar-collapsed";

type IconType = ComponentType<SVGProps<SVGSVGElement>>;

const ICONS: Record<SidebarIconName, IconType> = {
  dashboard: DashboardIcon,
  hierarchy: HierarchyIcon,
  users: UsersIcon,
  "id-badge": IdBadgeIcon,
  inbox: InboxIcon,
  key: KeyIcon,
  briefcase: BriefcaseIcon,
  window: WindowIcon,
  agent: AgentIcon,
  council: CouncilIcon,
  puzzle: PuzzleIcon,
  flask: FlaskIcon,
  target: TargetIcon,
  rocket: RocketIcon,
  book: BookIcon,
  tag: TagIcon,
  layers: LayersIcon,
  "clipboard-check": ClipboardCheckIcon,
  zap: ZapIcon,
  workflow: WorkflowIcon,
  pulse: PulseIcon,
  plug: PlugIcon,
  chip: ChipIcon,
  shield: ShieldIcon,
  filter: FilterIcon,
  "user-cog": UserCogIcon,
  sliders: SlidersIcon,
};

/**
 * The organization's sidebar: the logo, the organization (switch to another
 * one the person manages), the sections in groups, the person (theme, switch
 * organization, sign out), help and support. Collapses to icons (remembered
 * in this browser); on small screens it's a drawer behind a menu button.
 * Sections not built yet are shown, marked "Soon", without a link.
 */
export function SidebarView({ data }: { data: SidebarData }) {
  const pathname = usePathname();
  const collapsed = useStoredValue(COLLAPSED_KEY) === "true";
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      {/* Small screens: a bar with the menu button. */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white/90 px-4 py-2 backdrop-blur md:hidden dark:border-zinc-800 dark:bg-[#111114]/90">
        <Logo />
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
            <Panel
              data={data}
              pathname={pathname}
              collapsed={false}
              onCollapse={() => setMobileOpen(false)}
            />
          </div>
        </div>
      ) : null}

      <div
        className={`sticky top-0 hidden h-screen shrink-0 transition-[width] duration-200 md:block ${
          collapsed ? "w-[76px]" : "w-72"
        }`}
      >
        <Panel
          data={data}
          pathname={pathname}
          collapsed={collapsed}
          onCollapse={() => storeValue(COLLAPSED_KEY, String(!collapsed))}
        />
      </div>
    </>
  );
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-lg font-semibold text-white shadow-sm shadow-violet-500/30">
        A
        <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#111114]" />
      </span>
      {compact ? null : (
        <span className="flex items-baseline gap-1.5">
          <span className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            atlas
          </span>
          <span className="text-[11px] font-medium tracking-wide text-zinc-500">
            AETHER OS
          </span>
        </span>
      )}
    </span>
  );
}

function Panel({
  data,
  pathname,
  collapsed,
  onCollapse,
}: {
  data: SidebarData;
  pathname: string;
  collapsed: boolean;
  onCollapse: () => void;
}) {
  const organizationId = data.organization.id;

  return (
    <nav
      aria-label="Organization"
      className="flex h-full flex-col border-r border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-[#111114] dark:text-zinc-400"
    >
      <div
        className={`flex items-center border-b border-zinc-200 px-4 py-4 dark:border-zinc-800 ${
          collapsed ? "flex-col gap-3" : "justify-between"
        }`}
      >
        <Link href={`/orgs/${organizationId}`} aria-label="Dashboard">
          <Logo compact={collapsed} />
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
        <OrganizationSwitcher data={data} collapsed={collapsed} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {SIDEBAR.map((group) => (
          <div key={group.title} className="mb-5 last:mb-0">
            {collapsed ? (
              <div className="mx-3 mb-2 border-t border-zinc-200 first:hidden dark:border-zinc-800" />
            ) : (
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.label}>
                  <NavItem
                    item={item}
                    organizationId={organizationId}
                    pathname={pathname}
                    collapsed={collapsed}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-zinc-200 px-3 pt-3 pb-2 dark:border-zinc-800">
        <UserMenu data={data} collapsed={collapsed} />
        <div
          className={`mt-1 flex ${collapsed ? "flex-col items-center gap-1" : "items-center gap-1"}`}
        >
          <FooterLink
            href={HELP_URL}
            label="Help center"
            Icon={HelpIcon}
            collapsed={collapsed}
          />
          <FooterLink
            href={SUPPORT_URL}
            label="Support"
            Icon={LifebuoyIcon}
            collapsed={collapsed}
          />
        </div>
      </div>
    </nav>
  );
}

function NavItem({
  item,
  organizationId,
  pathname,
  collapsed,
}: {
  item: SidebarItem;
  organizationId: string;
  pathname: string;
  collapsed: boolean;
}) {
  const Icon = ICONS[item.icon];
  const layout = `flex items-center gap-3 rounded-lg px-3 py-2 text-[15px] ${
    collapsed ? "justify-center" : ""
  }`;

  if (item.path === undefined) {
    return (
      <span
        aria-disabled="true"
        title={`${item.label}: coming soon`}
        className={`${layout} cursor-default text-zinc-400 dark:text-zinc-600`}
      >
        <Icon className="shrink-0" />
        {collapsed ? (
          <span className="sr-only">{item.label} (coming soon)</span>
        ) : (
          <>
            <span className="flex-1 truncate">{item.label}</span>
            <span className="rounded-md border border-zinc-200 px-1.5 text-[10px] font-medium tracking-wide text-zinc-400 uppercase dark:border-zinc-800 dark:text-zinc-500">
              Soon
            </span>
          </>
        )}
      </span>
    );
  }

  const current = isCurrent(pathname, organizationId, item.path);
  return (
    <Link
      href={`/orgs/${organizationId}${item.path}`}
      aria-current={current ? "page" : undefined}
      title={collapsed ? item.label : undefined}
      className={`${layout} ${
        current
          ? "bg-violet-100/70 font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-200"
          : "hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
      }`}
    >
      <Icon className="shrink-0" />
      {collapsed ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <span className="flex-1 truncate">{item.label}</span>
      )}
    </Link>
  );
}

function FooterLink({
  href,
  label,
  Icon,
  collapsed,
}: {
  href: string;
  label: string;
  Icon: IconType;
  collapsed: boolean;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={collapsed ? label : undefined}
      className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
    >
      <Icon width={18} height={18} className="shrink-0" />
      {collapsed ? <span className="sr-only">{label}</span> : label}
    </a>
  );
}

function Popover({
  children,
  align = "bottom",
}: {
  children: ReactNode;
  align?: "bottom" | "top";
}) {
  return (
    <div
      role="menu"
      className={`absolute left-0 z-50 w-64 rounded-xl border border-zinc-200 bg-white p-1.5 text-sm text-zinc-700 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 ${
        align === "bottom" ? "top-full mt-2" : "bottom-full mb-2"
      }`}
    >
      {children}
    </div>
  );
}

const MENU_ITEM =
  "block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800";

function OrganizationSwitcher({
  data,
  collapsed,
}: {
  data: SidebarData;
  collapsed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const others = data.organizations.filter(
    (organization) => organization.id !== data.organization.id,
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={collapsed ? data.organization.name : undefined}
        className={`flex w-full items-center gap-3 rounded-xl text-left ${
          collapsed
            ? "justify-center p-1"
            : "border border-zinc-200 bg-zinc-50 p-2.5 hover:border-zinc-300 dark:border-zinc-800 dark:bg-white/[0.03] dark:hover:border-zinc-700"
        }`}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-violet-100 text-sm font-bold text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200">
          {initials(data.organization.name)}
        </span>
        {collapsed ? null : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">
                {data.organization.name}
              </span>
              {data.organization.deleting ? (
                <span className="block truncate text-sm text-red-600 dark:text-red-400">
                  Being deleted
                </span>
              ) : data.organization.slug ? (
                <span className="block truncate text-sm text-zinc-500">
                  {data.organization.slug}
                </span>
              ) : null}
            </span>
            <ChevronDownIcon width={18} height={18} className="text-zinc-500" />
          </>
        )}
      </button>
      {open ? (
        <Popover>
          <p className="px-2.5 pt-1.5 pb-1 text-xs text-zinc-500">
            Switch organization
          </p>
          {others.length === 0 ? (
            <p className="px-2.5 py-1.5 text-zinc-500">
              No other organizations
            </p>
          ) : (
            others.map((organization) => (
              // A new sign-in for that organization (one per token).
              <a
                key={organization.id}
                role="menuitem"
                href={`/auth/sign-in?organization=${organization.id}`}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <span className="flex size-6 items-center justify-center rounded-md bg-zinc-200 text-[10px] font-semibold dark:bg-zinc-800">
                  {initials(organization.name)}
                </span>
                <span className="truncate">{organization.name}</span>
              </a>
            ))
          )}
          <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
          <Link href="/orgs" role="menuitem" className={MENU_ITEM}>
            All organizations…
          </Link>
        </Popover>
      ) : null}
    </div>
  );
}

function UserMenu({
  data,
  collapsed,
}: {
  data: SidebarData;
  collapsed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={collapsed ? data.user.name : undefined}
        className={`flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800/60 ${
          collapsed ? "justify-center" : ""
        }`}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-100 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
          {initials(data.user.name)}
        </span>
        {collapsed ? null : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">
                {data.user.name}
              </span>
              {data.user.role ? (
                <span className="block truncate text-sm text-zinc-500">
                  {data.user.role}
                </span>
              ) : null}
            </span>
            <MoreIcon className="text-zinc-500" />
          </>
        )}
      </button>
      {open ? (
        <Popover align="top">
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <span className="text-zinc-500">Theme</span>
            <ThemeSwitch storageKey={THEME_KEY} />
          </div>
          <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
          <Link href="/orgs" role="menuitem" className={MENU_ITEM}>
            Switch organization
          </Link>
          <form action="/auth/sign-out" method="post">
            <button type="submit" role="menuitem" className={MENU_ITEM}>
              Sign out
            </button>
          </form>
        </Popover>
      ) : null}
    </div>
  );
}
