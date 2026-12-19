"use client";

import { usePathname } from "next/navigation";
import type { ComponentType, SVGProps } from "react";

import {
  AgentIcon,
  BookIcon,
  BriefcaseIcon,
  BuildingIcon,
  ChipIcon,
  ClipboardCheckIcon,
  CouncilIcon,
  DashboardIcon,
  FilterIcon,
  FlaskIcon,
  HelpIcon,
  HierarchyIcon,
  IdBadgeIcon,
  InboxIcon,
  KeyIcon,
  LifebuoyIcon,
  OrganizationSwitcher,
  PlugIcon,
  PulseIcon,
  PuzzleIcon,
  RocketIcon,
  ShieldIcon,
  Sidebar,
  SidebarFooterLink,
  SidebarGroup,
  SidebarLink,
  SlidersIcon,
  TagIcon,
  UserCogIcon,
  UserMenu,
  UsersIcon,
  useSidebarCollapsed,
  WindowIcon,
  WorkflowIcon,
  ZapIcon,
} from "@aether-os/harmonia";

import { isCurrent, SIDEBAR, type SidebarIconName } from "@/lib/sidebar";
import { THEME_KEY } from "@/lib/theme";

export interface SidebarData {
  organization: { id: string; name: string; slug: string | null };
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
  building: BuildingIcon,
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
  rocket: RocketIcon,
  book: BookIcon,
  tag: TagIcon,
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
 * The organization's sidebar, from Harmonia's parts: Atlas's logo, its
 * sections in groups (one not built yet is marked "Soon"), help and support.
 */
export function SidebarView({ data }: { data: SidebarData }) {
  const pathname = usePathname();
  const base = `/orgs/${data.organization.id}`;

  return (
    <Sidebar
      storageKey={COLLAPSED_KEY}
      home={{ href: base, label: "Dashboard" }}
      logo={<Logo />}
      switcher={
        <OrganizationSwitcher
          organization={data.organization}
          detail={data.organization.slug}
          organizations={data.organizations}
        />
      }
      footer={<Footer data={data} />}
    >
      {SIDEBAR.map((group) => (
        <SidebarGroup key={group.title} title={group.title}>
          {group.items.map(({ label, icon, path }) => (
            <li key={label}>
              <SidebarLink
                label={label}
                Icon={ICONS[icon]}
                href={path === undefined ? undefined : base + path}
                current={
                  path !== undefined &&
                  isCurrent(pathname, data.organization.id, path)
                }
              />
            </li>
          ))}
        </SidebarGroup>
      ))}
    </Sidebar>
  );
}

function Footer({ data }: { data: SidebarData }) {
  return (
    <>
      <UserMenu
        name={data.user.name}
        role={data.user.role}
        themeKey={THEME_KEY}
      />
      <div
        className={`mt-1 flex items-center gap-1 ${useSidebarCollapsed() ? "flex-col" : ""}`}
      >
        <SidebarFooterLink
          href={HELP_URL}
          label="Help center"
          icon={<HelpIcon width={18} height={18} />}
          external
        />
        <SidebarFooterLink
          href={SUPPORT_URL}
          label="Support"
          icon={<LifebuoyIcon width={18} height={18} />}
          external
        />
      </div>
    </>
  );
}

function Logo() {
  const compact = useSidebarCollapsed();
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
