"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import {
  AgentIcon,
  BriefcaseIcon,
  ChevronDownIcon,
  FolderIcon,
  HomeIcon,
  InboxIcon,
  LayersIcon,
  LifebuoyIcon,
  LogoIcon,
  MenuAction,
  OrganizationSwitcher,
  SettingsIcon,
  Sidebar,
  SidebarFooterLink,
  SidebarGroup,
  SidebarLink,
  sidebarLinkClass,
  UserMenu,
  UsersIcon,
  useSidebarCollapsed,
} from "@aether-os/harmonia";

import { THEME_KEY } from "@/lib/theme";
import { unreadBadge } from "@/lib/notifications";
import { projectColor, projectOf, sectionOf } from "@/lib/sidebar";

import { startTour, Tour } from "./tour";

export interface SidebarData {
  organization: { id: string; name: string };
  /** The person's organizations, to switch to. */
  organizations: { id: string; name: string }[];
  /** Active projects the person can read; `attention`: unread notifications about it. */
  projects: { id: string; name: string; attention: boolean }[];
  /** Unread notifications; null when Kerykes didn't answer. */
  unread: number | null;
  user: { name: string; role: string | null };
  status: { ok: boolean; text: string; down: string[] };
}

const HELP_URL = "https://github.com/pascalwilbrink/aether-os/tree/main/docs";
const COLLAPSED_KEY = "iris-sidebar-collapsed";

/** The sections after the projects, under `/orgs/<id>`. */
const SECTIONS = [
  { key: "agents", label: "Agents", Icon: AgentIcon },
  { key: "templates", label: "Templates", Icon: LayersIcon },
  { key: "members", label: "Members", Icon: UsersIcon },
  { key: "settings", label: "Settings", Icon: SettingsIcon },
] as const;

/**
 * The organization's sidebar, from Harmonia's parts: Iris's logo, its
 * sections and projects, the services' status and help. `data-tour` marks
 * what the tour points at.
 */
export function SidebarView({ data }: { data: SidebarData }) {
  const base = `/orgs/${data.organization.id}`;
  const section = sectionOf(usePathname(), data.organization.id);
  const unread = data.unread === null ? null : unreadBadge(data.unread);

  return (
    <>
      <Tour base={base} />
      <Sidebar
        storageKey={COLLAPSED_KEY}
        home={{ href: base, label: "Home" }}
        logo={<Logo />}
        switcher={
          <div data-tour="organization">
            <OrganizationSwitcher
              organization={data.organization}
              detail="Organization"
              organizations={data.organizations}
            />
          </div>
        }
        footer={<Footer data={data} base={base} />}
      >
        <SidebarGroup title="Organization">
          <li data-tour="home">
            <SidebarLink
              href={base}
              label="Home"
              Icon={HomeIcon}
              current={section === "home"}
            />
          </li>
          <li data-tour="inbox">
            <SidebarLink
              href={`${base}/notifications`}
              label="Inbox"
              Icon={InboxIcon}
              current={section === "inbox"}
              badge={
                unread ? { text: unread, label: `${unread} unread` } : null
              }
            />
          </li>
          <li data-tour="work">
            <SidebarLink
              href={`${base}/work`}
              label="Work"
              Icon={BriefcaseIcon}
              current={section === "work"}
            />
          </li>
          <li data-tour="projects">
            <Projects
              data={data}
              base={base}
              inProjects={section === "projects"}
            />
          </li>
          {SECTIONS.map(({ key, label, Icon }) => (
            <li key={key} data-tour={key}>
              <SidebarLink
                href={`${base}/${key}`}
                label={label}
                Icon={Icon}
                current={section === key}
              />
            </li>
          ))}
        </SidebarGroup>
      </Sidebar>
    </>
  );
}

/** The overview of projects, with the projects themselves under it, to show or hide. */
function Projects({
  data,
  base,
  inProjects,
}: {
  data: SidebarData;
  base: string;
  inProjects: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(true);
  const href = `${base}/projects`;
  const currentProject = projectOf(pathname, data.organization.id);

  if (useSidebarCollapsed()) {
    return (
      <SidebarLink
        href={href}
        label="Projects"
        Icon={FolderIcon}
        current={inProjects}
      />
    );
  }
  return (
    <>
      <div className="relative">
        <Link
          href={href}
          aria-current={pathname === href ? "page" : undefined}
          className={`${sidebarLinkClass(pathname === href)} pr-10`}
        >
          <FolderIcon className="shrink-0" />
          <span className="flex-1">Projects</span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label={open ? "Hide the projects" : "Show the projects"}
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-1.5 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
        >
          <ChevronDownIcon
            width={16}
            height={16}
            className={`transition-transform ${open ? "" : "-rotate-90"}`}
          />
        </button>
      </div>
      {open ? (
        <ul className="mt-1 ml-[21px] space-y-0.5 border-l border-zinc-200 pl-3 dark:border-zinc-800">
          {data.projects.length === 0 ? (
            <li className="px-3 py-1.5 text-sm text-zinc-500">
              No projects yet
            </li>
          ) : (
            data.projects.map((project) => (
              <li key={project.id}>
                <Link
                  href={`${base}/projects/${project.id}`}
                  aria-current={
                    currentProject === project.id ? "page" : undefined
                  }
                  className={`flex items-center gap-3 rounded-md px-3 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800/60 ${
                    currentProject === project.id
                      ? "bg-zinc-100 font-medium text-zinc-900 dark:bg-zinc-800/70 dark:text-zinc-100"
                      : ""
                  }`}
                >
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${projectColor(project.id)}`}
                  />
                  <span className="flex-1 truncate">{project.name}</span>
                  {project.attention ? (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
                      title="Unread notifications"
                    />
                  ) : null}
                </Link>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </>
  );
}

function Footer({ data, base }: { data: SidebarData; base: string }) {
  const { ok, text, down } = data.status;
  return (
    <>
      <div data-tour="user">
        <UserMenu
          name={data.user.name}
          role={data.user.role}
          themeKey={THEME_KEY}
        >
          <MenuAction onSelect={startTour}>Take the tour</MenuAction>
        </UserMenu>
      </div>
      <div className="mt-1">
        <SidebarFooterLink
          href={`${base}/settings#status`}
          label={text}
          title={
            down.length > 0 ? `Unreachable: ${down.join(", ")}` : undefined
          }
          icon={
            <span
              className={`size-2 rounded-full ${
                ok
                  ? "bg-emerald-600 dark:bg-emerald-400"
                  : "bg-amber-500 dark:bg-amber-400"
              }`}
            />
          }
          arrow
        />
        <SidebarFooterLink
          href={HELP_URL}
          label="Help & resources"
          icon={<LifebuoyIcon width={18} height={18} />}
          external
          arrow
        />
      </div>
    </>
  );
}

function Logo() {
  const compact = useSidebarCollapsed();
  return (
    <span className="flex items-center gap-2.5">
      <LogoIcon
        className="shrink-0 text-violet-500 dark:text-violet-400"
        width={28}
        height={28}
      />
      {compact ? null : (
        <>
          <span className="text-2xl font-bold tracking-tight">iris</span>
          <span className="w-12 text-[9px] leading-tight font-medium tracking-[0.25em] text-zinc-500">
            AETHER-OS
          </span>
        </>
      )}
    </span>
  );
}
