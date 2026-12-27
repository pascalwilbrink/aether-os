import { unstable_rethrow } from "next/navigation";

import { organizationRoles } from "@aether-os/sign-in";

import { isAdmin } from "@/lib/admin";
import { getOrganization, myMemberships } from "@/lib/api/polis";
import { currentSession } from "@/lib/auth/current";
import { highestRole, isOrganizationRole, roleLabel } from "@/lib/members";

import { SidebarView, type SidebarData } from "./sidebar-view";

/** A call's value, or the fallback when Polis doesn't answer: the sidebar never fails a page. */
function settled<T>(result: PromiseSettledResult<T>, fallback: T): T {
  if (result.status === "fulfilled") return result.value;
  unstable_rethrow(result.reason);
  return fallback;
}

/**
 * What the sidebar shows: the organization (Polis), the person's other
 * organizations they manage, to switch to, and the person with their role
 * (their token). Without a session for this organization it renders nothing:
 * the page itself signs in again (`requireAdmin`).
 */
export async function Sidebar({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const session = await currentSession();
  if (session?.organizationId !== organizationId) return null;

  const token = session.accessToken;
  const [organization, memberships] = await Promise.allSettled([
    getOrganization(token, organizationId),
    myMemberships(token, session.sub),
  ]);
  const org = settled(organization, null);
  const roles = organizationRoles(token).filter(isOrganizationRole);

  const data: SidebarData = {
    organization: {
      id: organizationId,
      name: org?.name ?? "Organization",
      slug: org?.slug ?? null,
      deleting: org?.status === "deleting",
    },
    organizations: settled(memberships, [])
      .filter((membership) => isAdmin(membership.roles))
      .map((membership) => ({
        id: membership.organizationId,
        name: membership.organization.name,
      })),
    user: {
      name: session.name,
      role: roles.length > 0 ? `Organization ${roleLabel(highestRole(roles)).toLowerCase()}` : null,
    },
  };
  return <SidebarView data={data} />;
}
