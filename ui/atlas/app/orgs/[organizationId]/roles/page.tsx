import Link from "next/link";
import { Suspense } from "react";

import { CheckCircleIcon } from "@aether-os/design";

import {
  listMemberships,
  listRoles,
  type PermissionDescription,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";
import { permissionCounts, permissionGroups, roleHolders } from "@/lib/roles";

import { Badge, DetailSkeleton, Panel } from "../../../components/detail";
import { Cell, PageTop, Table } from "../../../components/oversight";

type Props = PageProps<"/orgs/[organizationId]/roles">;

/**
 * The platform's fixed roles and what each may do (Polis's `GET /v1/roles`,
 * Krepis's one table, docs/identity.md), with how many of the
 * organization's members hold each. Read only: roles are given on the
 * Members, People and Projects pages, and can't be changed or added.
 */
export default function RolesPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the roles" />}>
      <Content params={params} />
    </Suspense>
  );
}

const capitalized = (role: string) =>
  role.charAt(0).toUpperCase() + role.slice(1);
const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/roles"),
  );
  const [roles, memberships] = await Promise.all([
    listRoles(token),
    listMemberships(token, organizationId),
  ]);
  const organizationRoles = roles.organizationRoles.map((r) => r.role);
  const projectRoles = roles.projectRoles.map((r) => r.role);
  const holders = roleHolders(memberships, organizationRoles);
  const organizationCounts = permissionCounts(
    roles.permissions,
    "organization",
    organizationRoles,
  );
  const projectCounts = permissionCounts(
    roles.permissions,
    "project",
    projectRoles,
  );
  const caps = new Map<string, string>(
    roles.projectRoleCaps.map((c) => [
      c.organizationRole,
      c.highestProjectRole,
    ]),
  );

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="Access"
        title="Roles & permissions"
        description="Aether-os has fixed roles, the same in every organization: each person and service account has an organization role, and in a project a project role up to what their organization role allows. Every service checks the same table. Roles can't be changed or added here; they're given on the Members, People and Projects pages."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Organization roles"
          description="Held across the organization, on the Members page."
        >
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {roles.organizationRoles.map(({ role, description }) => (
              <li key={role} className="px-6 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    {capitalized(role)}
                  </span>
                  <Badge>
                    {count(
                      organizationCounts[role],
                      "permission",
                      "permissions",
                    )}
                  </Badge>
                  <Badge>In projects: at most {caps.get(role)}</Badge>
                </div>
                <p className="mt-1 text-sm text-zinc-500">{description}</p>
                <p className="mt-1 text-xs text-zinc-500">
                  <Link
                    href={orgPath(organizationId, "/members")}
                    className="hover:text-zinc-900 hover:underline dark:hover:text-zinc-100"
                  >
                    {count(holders[role].people, "person", "people")}
                    {holders[role].accounts
                      ? `, ${count(holders[role].accounts, "service account", "service accounts")}`
                      : ""}
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          title="Project roles"
          description="Held in one project, on the Projects page. Owners and admins are admins of every project."
        >
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {roles.projectRoles.map(({ role, description }) => (
              <li key={role} className="px-6 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    {capitalized(role)}
                  </span>
                  <Badge>
                    {count(projectCounts[role], "permission", "permissions")}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-zinc-500">{description}</p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Matrix
        title="In the organization"
        description="What each organization role may do anywhere in the organization."
        roles={organizationRoles}
        permissions={roles.permissions}
        scope="organization"
      />
      <Matrix
        title="In a project"
        description="What each project role may do in its project."
        roles={projectRoles}
        permissions={roles.permissions}
        scope="project"
      />

      <p className="text-sm text-zinc-500">
        <strong className="font-medium text-zinc-700 dark:text-zinc-300">
          People only:
        </strong>{" "}
        never held by a service account, whatever its role, so an automation or
        agent can&apos;t approve its own work.{" "}
        <strong className="font-medium text-zinc-700 dark:text-zinc-300">
          In sessions:
        </strong>{" "}
        the agent in someone&apos;s session may do it too, as far as that
        person&apos;s role allows; a session does nothing else.
      </p>
    </div>
  );
}

function Matrix({
  title,
  description,
  roles,
  permissions,
  scope,
}: {
  title: string;
  description: string;
  roles: string[];
  permissions: PermissionDescription[];
  scope: "organization" | "project";
}) {
  return (
    <Panel title={title} description={description}>
      <Table headings={["Permission", ...roles.map(capitalized)]}>
        {permissionGroups(permissions, scope).flatMap((group) => [
          <tr
            key={`group:${group.area}`}
            className="bg-zinc-50 dark:bg-zinc-900/60"
          >
            <th
              scope="colgroup"
              colSpan={roles.length + 1}
              className="px-6 py-2 text-xs font-medium tracking-wide text-zinc-500 uppercase"
            >
              {group.label}
            </th>
          </tr>,
          ...group.permissions.map((permission) => (
            <tr key={permission.name}>
              <Cell>
                <span className="block text-zinc-900 dark:text-zinc-100">
                  {permission.description}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-2">
                  <code className="text-xs text-zinc-500">
                    {permission.name}
                  </code>
                  {permission.peopleOnly ? <Badge>People only</Badge> : null}
                  {permission.inSessions ? <Badge>In sessions</Badge> : null}
                </span>
              </Cell>
              {roles.map((role) => (
                <Cell key={role}>
                  {permission.roles.includes(role) ? (
                    <CheckCircleIcon
                      width={18}
                      height={18}
                      className="text-emerald-600 dark:text-emerald-400"
                      aria-label={`${capitalized(role)} may`}
                    />
                  ) : (
                    <span
                      className="text-zinc-300 dark:text-zinc-700"
                      aria-label={`${capitalized(role)} may not`}
                    >
                      —
                    </span>
                  )}
                </Cell>
              ))}
            </tr>
          )),
        ])}
      </Table>
    </Panel>
  );
}
