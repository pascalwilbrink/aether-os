import Link from "next/link";
import { Suspense, type ComponentType, type SVGProps } from "react";

import {
  ChipIcon,
  PlugIcon,
  PuzzleIcon,
  ShieldIcon,
  FilterIcon,
  KeyIcon,
} from "@aether-os/design";
import { organizationRoles } from "@aether-os/sign-in";

import { getOrganization, getOrganizationSettings } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";

import { ActionButton } from "../../../components/action-button";
import { DetailSkeleton, Panel } from "../../../components/detail";
import { PageTop } from "../../../components/oversight";
import { setRequireVerifiedEmailAction } from "../invitations/actions";

type Props = PageProps<"/orgs/[organizationId]/settings">;
type IconType = ComponentType<SVGProps<SVGSVGElement>>;

/** Where the organization's other settings are managed, each a page of its own. */
const ELSEWHERE: {
  path: string;
  title: string;
  text: string;
  Icon: IconType;
}[] = [
  {
    path: "/models",
    title: "Models & providers",
    text: "The monthly budget for model calls and the organization's keys for model providers.",
    Icon: ChipIcon,
  },
  {
    path: "/capabilities",
    title: "Capabilities",
    text: "Tool servers (MCP) agents take tools from, and their credentials.",
    Icon: PuzzleIcon,
  },
  {
    path: "/integrations",
    title: "Integrations",
    text: "The GitHub App and the repositories it covers.",
    Icon: PlugIcon,
  },
  {
    path: "/policies",
    title: "Policies",
    text: "The policy sets that check agents' runs, written in Iris.",
    Icon: ShieldIcon,
  },
  {
    path: "/roles",
    title: "Roles & permissions",
    text: "What each organization and project role may do.",
    Icon: KeyIcon,
  },
  {
    path: "/audit",
    title: "Audit log",
    text: "Every change in the organization, kept 400 days.",
    Icon: FilterIcon,
  },
];

/**
 * The organization's settings (Polis): its identifiers for the API and
 * the command line, the invitations setting (`requireVerifiedEmail`, only
 * owners change it), and links to the pages where the rest is managed.
 */
export default function SettingsPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the settings" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/settings"),
  );
  const [organization, settings] = await Promise.all([
    getOrganization(token, organizationId),
    getOrganizationSettings(token, organizationId),
  ]);
  const isOwner = organizationRoles(token).includes("owner");
  const requireVerified = settings.invitations.requireVerifiedEmail;

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="Administration"
        title="Settings"
        description="How the organization works with Aether-os. Most settings live with what they're about: the pages below."
      />

      {organization.status === "suspended" ? (
        <p
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-6 py-4 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        >
          The organization is suspended: every service refuses changes until the
          platform&apos;s operators activate it again.
        </p>
      ) : null}

      <Panel
        title="Organization"
        description="What the API and the command line know it by."
      >
        <dl className="grid gap-x-6 gap-y-3 border-t border-zinc-200 px-6 py-5 text-sm sm:grid-cols-[10rem_1fr] dark:border-zinc-800">
          <dt className="text-zinc-500">Name</dt>
          <dd className="text-zinc-900 dark:text-zinc-100">
            {organization.name}
          </dd>
          <dt className="text-zinc-500">Slug</dt>
          <dd className="font-mono text-zinc-900 dark:text-zinc-100">
            {organization.slug}
          </dd>
          <dt className="text-zinc-500">ID</dt>
          <dd className="font-mono break-all text-zinc-900 dark:text-zinc-100">
            {organization.id}
          </dd>
        </dl>
      </Panel>

      <Panel
        title={`Verified email address required: ${requireVerified ? "on" : "off"}`}
        description="For invitations: whether someone gets their invitation's role only once their email address is verified."
        aside={
          isOwner ? (
            <ActionButton
              action={setRequireVerifiedEmailAction.bind(
                null,
                organizationId,
                !requireVerified,
                settings.version,
              )}
              label={requireVerified ? "Turn off" : "Turn on"}
              pendingLabel="Saving…"
              confirm={
                requireVerified
                  ? "Turn off the verified email requirement? Pending invitations of people who have already signed up are granted at once, verified or not."
                  : undefined
              }
              danger={requireVerified}
            />
          ) : null
        }
      >
        <p className="border-t border-zinc-200 px-6 py-5 text-sm text-zinc-500 dark:border-zinc-800">
          {requireVerified
            ? "Someone gets their invitation's role only once their email address is verified (through their identity provider, or the link Pistis emails to people who sign up with a password). This keeps a role from going to whoever signs up with an address that isn't theirs."
            : "Someone gets their invitation's role as soon as they sign up with its email address, verified or not. Only do this if you trust every address you invite."}
          {isOwner ? null : " Only owners change this."}{" "}
          <Link
            href={orgPath(organizationId, "/invitations")}
            className="text-zinc-900 underline underline-offset-2 dark:text-zinc-100"
          >
            The invitations
          </Link>
        </p>
      </Panel>

      <section className="space-y-3">
        <h2 className="font-medium text-zinc-900 dark:text-zinc-100">
          Elsewhere
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {ELSEWHERE.map(({ path, title, text, Icon }) => (
            <li key={path}>
              <Link
                href={orgPath(organizationId, path)}
                className="flex h-full gap-4 rounded-2xl border border-zinc-200 bg-white px-5 py-4 hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-zinc-700"
              >
                <Icon
                  width={20}
                  height={20}
                  className="mt-0.5 shrink-0 text-violet-500"
                />
                <span>
                  <span className="block font-medium text-zinc-900 dark:text-zinc-100">
                    {title}
                  </span>
                  <span className="mt-1 block text-sm text-zinc-500">
                    {text}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
