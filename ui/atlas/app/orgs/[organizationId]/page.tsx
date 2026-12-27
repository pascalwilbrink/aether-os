import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import {
  Suspense,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";

import {
  AgentIcon,
  AlertIcon,
  ArrowRightIcon,
  BriefcaseIcon,
  ChevronRightIcon,
  CouncilIcon,
  HierarchyIcon,
  IdBadgeIcon,
  PlusIcon,
  PulseIcon,
  RocketIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "@aether-os/design";

import { listAgents, listCouncils } from "@/lib/api/agora";
import { serviceHealth, type ServiceHealth } from "@/lib/api/health";
import {
  getOrganization,
  listDepartments,
  listPersons,
  listProjects,
  listTeams,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  activity,
  attention,
  stats,
  structure,
  timeAgo,
  type ActivityItem,
  type AttentionItem,
  type DepartmentSummary,
  type Stats,
  type Tone,
} from "@/lib/dashboard";
import { orgPath } from "@/lib/pages";

import { Today } from "./today";

type IconType = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * The organization at a glance: its people, departments, teams and projects
 * (Polis), its AI workforce (Agora's agents and councils), how it's
 * structured, what needs an admin, the latest changes and whether the
 * services Atlas calls answer.
 */
export default function Dashboard({
  params,
}: PageProps<"/orgs/[organizationId]">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent params={params} />
    </Suspense>
  );
}

/** A call's value, or null when the service doesn't answer (Agora is optional here). */
async function optional<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

async function DashboardContent({
  params,
}: Pick<PageProps<"/orgs/[organizationId]">, "params">) {
  const { organizationId } = await params;
  const session = await requireAdmin(organizationId, orgPath(organizationId));
  const token = session.accessToken;
  const [
    organization,
    departments,
    teams,
    persons,
    projects,
    agents,
    councils,
    health,
  ] = await Promise.all([
    getOrganization(token, organizationId),
    listDepartments(token, organizationId),
    listTeams(token, organizationId),
    listPersons(token, organizationId),
    listProjects(token, organizationId),
    optional(listAgents(token, organizationId)),
    optional(listCouncils(token, organizationId)),
    serviceHealth(),
  ]);

  const input = { departments, teams, persons, projects, agents, councils };
  const now = new Date();
  const href = (path: string) =>
    path.startsWith("iris:")
      ? `${config.irisUrl}/orgs/${organizationId}${path.slice("iris:".length)}`
      : orgPath(organizationId, path);
  const numbers = stats(input, now);

  return (
    <div className="space-y-6">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-sm text-zinc-500"
      >
        <span>{organization.name}</span>
        <ChevronRightIcon width={14} height={14} />
        <span className="text-zinc-900 dark:text-zinc-100">Dashboard</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6 pb-2">
        <div>
          <Today name={session.name} />
          <p className="mt-2 text-zinc-500">
            Here&apos;s what&apos;s happening across {organization.name} today.
          </p>
        </div>
        <a
          href={href("/agents?create=1")}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-medium text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500"
        >
          <PlusIcon width={18} height={18} />
          Create agent
        </a>
      </header>

      <StatCards numbers={numbers} href={href} />
      <Workforce numbers={numbers} href={href} />

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Structure
            name={organization.name}
            people={numbers.people.count}
            agents={numbers.agents?.count ?? null}
            departments={structure(input)}
            href={href}
          />
        </div>
        <div className="lg:col-span-2">
          <Attention items={attention(input)} href={href} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Activity items={activity(input)} now={now} href={href} />
        </div>
        <div className="lg:col-span-2">
          <Pulse services={health} />
        </div>
      </div>
    </div>
  );
}

// --- Building blocks ---

function Panel({
  title,
  description,
  aside,
  children,
}: {
  title: ReactNode;
  description: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="h-full overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#141418]">
      <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-6 py-5 dark:border-zinc-800">
        <div>
          <h2 className="font-medium text-zinc-900 dark:text-zinc-100">
            {title}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">{description}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function PanelLink({ href, children }: { href: string; children: ReactNode }) {
  const external = href.startsWith("http");
  const className =
    "inline-flex shrink-0 items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100";
  const content = (
    <>
      {children}
      <ArrowRightIcon width={14} height={14} />
    </>
  );
  return external ? (
    <a href={href} className={className}>
      {content}
    </a>
  ) : (
    <Link href={href} className={className}>
      {content}
    </Link>
  );
}

/** A link inside Atlas, or to Iris (a full URL). */
function AnyLink({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  return href.startsWith("http") ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

// --- Stat cards ---

function StatCards({
  numbers,
  href,
}: {
  numbers: Stats;
  href: (path: string) => string;
}) {
  const cards: {
    label: string;
    value: number;
    detail: string;
    path: string;
    Icon: IconType;
    tint: string;
  }[] = [
    {
      label: "People",
      value: numbers.people.count,
      detail:
        numbers.people.newThisMonth > 0
          ? `+${numbers.people.newThisMonth} this month`
          : `${numbers.people.signedUp} signed up`,
      path: "/people",
      Icon: IdBadgeIcon,
      tint: "text-zinc-500 dark:text-zinc-300",
    },
    {
      label: "Departments",
      value: numbers.departments.count,
      detail:
        numbers.departments.archived > 0
          ? `${numbers.departments.archived} archived`
          : "all active",
      path: "/departments",
      Icon: HierarchyIcon,
      tint: "text-zinc-500 dark:text-zinc-300",
    },
    {
      label: "Teams",
      value: numbers.teams.count,
      detail:
        numbers.teams.withoutDepartment > 0
          ? `${numbers.teams.withoutDepartment} without a department`
          : "all in departments",
      path: "/teams",
      Icon: UsersIcon,
      tint: "text-zinc-500 dark:text-zinc-300",
    },
    {
      label: "Active projects",
      value: numbers.projects.count,
      detail: `${numbers.projects.inDepartments} in departments`,
      path: "/projects",
      Icon: BriefcaseIcon,
      tint: "text-emerald-600 dark:text-emerald-400",
    },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(({ label, value, detail, path, Icon, tint }) => (
        <Link
          key={label}
          href={href(path)}
          className="group rounded-2xl border border-zinc-200 bg-white p-6 transition-colors hover:border-violet-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-violet-500/40"
        >
          <div className="flex items-start justify-between">
            <span className="text-sm text-zinc-500">{label}</span>
            <Icon className={tint} />
          </div>
          <p className="mt-5 flex items-baseline gap-3">
            <span className="text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {value}
            </span>
            <span className="text-sm text-zinc-500">{detail}</span>
          </p>
        </Link>
      ))}
    </div>
  );
}

// --- AI workforce ---

function Workforce({
  numbers,
  href,
}: {
  numbers: Stats;
  href: (path: string) => string;
}) {
  const unavailable = "Agora can't be reached";
  const tiles: {
    label: string;
    value: string;
    detail: string;
    Icon: IconType;
    tint: string;
    soon?: boolean;
  }[] = [
    {
      label: "Agents",
      value: numbers.agents ? String(numbers.agents.count) : "—",
      detail: numbers.agents
        ? `${numbers.agents.published} published`
        : unavailable,
      Icon: AgentIcon,
      tint: "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
    },
    {
      label: "Deployed",
      value: "—",
      detail: "Deployments are coming soon",
      Icon: RocketIcon,
      tint: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
      soon: true,
    },
    {
      label: "Councils",
      value: numbers.councils ? String(numbers.councils.count) : "—",
      detail: numbers.councils
        ? `${numbers.councils.published} published`
        : unavailable,
      Icon: CouncilIcon,
      tint: "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300",
    },
    {
      label: "Evaluations",
      value: "—",
      detail: "Quality scores come with Kriterion",
      Icon: ShieldCheckIcon,
      tint: "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
      soon: true,
    },
  ];
  return (
    <Panel
      title={
        <span className="flex items-center gap-3">
          AI workforce
          <span className="rounded-md border border-violet-300 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300">
            FIRST-CLASS
          </span>
        </span>
      }
      description="Agents as organizational participants"
      aside={<PanelLink href={href("/agents")}>View workforce</PanelLink>}
    >
      <div className="grid divide-zinc-200 sm:grid-cols-2 sm:divide-x xl:grid-cols-4 dark:divide-zinc-800">
        {tiles.map(({ label, value, detail, Icon, tint, soon }) => (
          <div
            key={label}
            className={`flex items-center gap-4 border-zinc-200 px-6 py-5 dark:border-zinc-800 ${soon ? "opacity-60" : ""}`}
          >
            <span
              className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${tint}`}
            >
              <Icon />
            </span>
            <div className="min-w-0">
              <p className="flex items-baseline gap-2">
                <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">
                  {value}
                </span>
                <span className="text-zinc-500">{label}</span>
                {soon ? (
                  <span className="rounded border border-zinc-200 px-1 text-[10px] font-medium tracking-wide text-zinc-400 uppercase dark:border-zinc-700">
                    Soon
                  </span>
                ) : null}
              </p>
              <p className="mt-0.5 truncate text-sm text-zinc-500">{detail}</p>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// --- Organization structure ---

function Structure({
  name,
  people,
  agents,
  departments,
  href,
}: {
  name: string;
  people: number;
  agents: number | null;
  departments: DepartmentSummary[];
  href: (path: string) => string;
}) {
  const shown = departments.slice(0, 6);
  return (
    <Panel
      title="Organization structure"
      description="Departments, their people, teams and projects"
      aside={
        <PanelLink href={href("/departments")}>Explore structure</PanelLink>
      }
    >
      <div className="p-6">
        <Link
          href={href("/departments")}
          className="mx-auto flex max-w-md items-center gap-3 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 hover:border-violet-300 dark:border-violet-500/25 dark:bg-violet-500/10 dark:hover:border-violet-500/40"
        >
          <span className="flex size-10 items-center justify-center rounded-lg bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300">
            <HierarchyIcon />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">
              {name}
            </span>
            <span className="block text-sm text-zinc-500">
              Organization · {people} {people === 1 ? "person" : "people"}
              {agents === null
                ? ""
                : ` · ${agents} ${agents === 1 ? "agent" : "agents"}`}
            </span>
          </span>
          <ChevronRightIcon width={16} height={16} className="text-zinc-400" />
        </Link>

        {shown.length === 0 ? (
          <p className="mt-6 text-center text-sm text-zinc-500">
            No departments yet.{" "}
            <Link
              href={href("/departments")}
              className="text-violet-600 underline dark:text-violet-400"
            >
              Create one
            </Link>
          </p>
        ) : (
          <>
            <div className="mx-auto h-5 w-px bg-zinc-300 dark:bg-zinc-700" />
            <div className="grid gap-3 border-t border-zinc-200 pt-5 sm:grid-cols-2 md:grid-cols-3 dark:border-zinc-800">
              {shown.map((department) => (
                <Link
                  key={department.id}
                  href={href(`/departments/${department.id}`)}
                  className="rounded-xl border border-zinc-200 px-4 py-3 hover:border-violet-300 dark:border-zinc-800 dark:hover:border-violet-500/40"
                >
                  <span className="block truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {department.name}
                  </span>
                  <span className="mt-2 flex items-center gap-3 text-xs text-zinc-500">
                    <span className="flex items-center gap-1" title="People">
                      <IdBadgeIcon width={14} height={14} />
                      {department.people}
                    </span>
                    <span className="flex items-center gap-1" title="Teams">
                      <UsersIcon width={14} height={14} />
                      {department.teams}
                    </span>
                    <span className="flex items-center gap-1" title="Projects">
                      <BriefcaseIcon width={14} height={14} />
                      {department.projects}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
            {departments.length > shown.length ? (
              <p className="mt-3 text-center text-sm text-zinc-500">
                and {departments.length - shown.length} more
              </p>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  );
}

// --- Needs attention ---

const TONES: Record<Tone, string> = {
  danger: "bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400",
  warning:
    "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
  info: "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
};

function Attention({
  items,
  href,
}: {
  items: AttentionItem[];
  href: (path: string) => string;
}) {
  return (
    <Panel
      title="Needs attention"
      description="Items that may need a decision"
      aside={
        items.length > 0 ? (
          <span className="flex size-7 items-center justify-center rounded-full bg-rose-100 text-xs font-semibold text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
            {items.length}
          </span>
        ) : null
      }
    >
      {items.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-zinc-500">
          Nothing needs you right now.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {items.map((item) => (
            <li key={item.key}>
              <AnyLink
                href={href(item.href)}
                className="flex items-center gap-4 px-6 py-4 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
              >
                <span
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${TONES[item.tone]}`}
                >
                  <AlertIcon width={18} height={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-zinc-500">
                    {item.source} · {item.detail}
                  </span>
                </span>
                <span className="text-sm text-violet-600 dark:text-violet-400">
                  {item.action}
                </span>
                <ChevronRightIcon
                  width={16}
                  height={16}
                  className="text-zinc-400"
                />
              </AnyLink>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// --- Activity ---

const KIND_ICONS: Record<ActivityItem["kind"], IconType> = {
  agent: AgentIcon,
  council: CouncilIcon,
  department: HierarchyIcon,
  team: UsersIcon,
  person: IdBadgeIcon,
  project: BriefcaseIcon,
};

function Activity({
  items,
  now,
  href,
}: {
  items: ActivityItem[];
  now: Date;
  href: (path: string) => string;
}) {
  return (
    <Panel
      title="Recent activity"
      description="The latest changes across the organization and its AI workforce"
    >
      {items.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-zinc-500">
          No changes yet.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {items.map((item) => {
            const Icon = KIND_ICONS[item.kind];
            const agentLike = item.kind === "agent" || item.kind === "council";
            return (
              <li key={item.key}>
                <AnyLink
                  href={href(item.href)}
                  className="flex items-center gap-4 px-6 py-3.5 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
                >
                  <span
                    className={`flex size-9 shrink-0 items-center justify-center rounded-full ${
                      agentLike
                        ? "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"
                        : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    <Icon width={16} height={16} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-zinc-900 dark:text-zinc-100">
                    {item.title}
                  </span>
                  <time
                    dateTime={item.at}
                    className="shrink-0 text-xs text-zinc-500"
                  >
                    {timeAgo(item.at, now)}
                  </time>
                </AnyLink>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// --- Platform pulse ---

function Pulse({ services }: { services: ServiceHealth[] }) {
  const down = services.filter((service) => !service.up).length;
  return (
    <Panel
      title="Platform pulse"
      description="The services Atlas relies on"
      aside={
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
            down === 0
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
              : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
          }`}
        >
          <PulseIcon width={14} height={14} />
          {down === 0 ? "All systems up" : `${down} unreachable`}
        </span>
      }
    >
      <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {services.map((service) => (
          <li
            key={service.name}
            className="flex items-center gap-4 px-6 py-3.5"
          >
            <span
              className={`size-2.5 shrink-0 rounded-full ${
                service.up
                  ? "bg-emerald-500 shadow-[0_0_0_4px] shadow-emerald-500/15"
                  : "bg-rose-500 shadow-[0_0_0_4px] shadow-rose-500/15"
              }`}
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {service.name}
              </span>
              <span className="block truncate text-xs text-zinc-500">
                {service.role}
              </span>
            </span>
            <span className="text-xs text-zinc-500">
              {service.up ? `${service.latencyMs} ms` : "No answer"}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// --- Loading ---

function DashboardSkeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div
      className="space-y-6"
      aria-busy="true"
      aria-label="Loading the dashboard"
    >
      <div className={`h-24 w-80 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-36 ${block}`} />
        ))}
      </div>
      <div className={`h-44 ${block}`} />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className={`h-80 lg:col-span-3 ${block}`} />
        <div className={`h-80 lg:col-span-2 ${block}`} />
      </div>
    </div>
  );
}
