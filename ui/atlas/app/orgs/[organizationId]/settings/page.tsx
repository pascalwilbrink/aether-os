import Link from "next/link";
import { randomUUID } from "node:crypto";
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

import {
  getOrganization,
  getOrganizationDeletion,
  getOrganizationSettings,
  listOrganizationExports,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { dayOf, deletionProgress, servicesByProgress } from "@/lib/organization-deletion";
import { canRequestExport, exportSummary, sizeOf } from "@/lib/organization-exports";
import { orgPath } from "@/lib/pages";
import { REQUIRE_MFA_CHOICES, requireMfaChoice } from "@/lib/security-settings";

import { ActionButton } from "../../../components/action-button";
import { DetailSkeleton, Panel } from "../../../components/detail";
import { PageTop } from "../../../components/oversight";
import { setRequireVerifiedEmailAction } from "../invitations/actions";
import {
  cancelOrganizationDeletionAction,
  deleteOrganizationAction,
  downloadExportAction,
  requestExportAction,
  setRequireMfaAction,
} from "./actions";
import { DeleteOrganizationForm } from "./delete-form";
import { DownloadExportForm, RequestExportForm } from "./export-forms";

type Props = PageProps<"/orgs/[organizationId]/settings">;
type IconType = ComponentType<SVGProps<SVGSVGElement>>;

/** Where the organization's other settings are managed, each a page of its own. */
const ELSEWHERE: { path: string; title: string; text: string; Icon: IconType }[] = [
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
 * owners change it), links to the pages where the rest is managed, and
 * exporting its data (owners; `docs/export.md`: the latest exports, their
 * parts while one is written, and downloading a ready one with a fresh
 * sign-in), and deleting the organization (owners; `docs/deletion.md`): while it's being
 * deleted, when it goes for good, keeping it, and each service's purge.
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
  const { accessToken: token } = await requireAdmin(organizationId, orgPath(organizationId, "/settings"));
  const [organization, settings] = await Promise.all([
    getOrganization(token, organizationId),
    getOrganizationSettings(token, organizationId),
  ]);
  const isOwner = organizationRoles(token).includes("owner");
  const requireVerified = settings.invitations.requireVerifiedEmail;
  const requireMfa = requireMfaChoice(settings.security?.requireMfa);
  const deleting = organization.status === "deleting";
  const deletion = deleting ? await getOrganizationDeletion(token, organizationId) : null;
  const progress = deletion ? deletionProgress(deletion, new Date()) : null;
  // Only owners read exports (`org:export`); admins are told so.
  const exports =
    isOwner && organization.status !== "deleted"
      ? (await listOrganizationExports(token, organizationId)).items
      : [];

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
          The organization is suspended: every service refuses changes until the platform&apos;s operators
          activate it again.
        </p>
      ) : null}

      {deleting && deletion && progress ? (
        <section
          role="alert"
          className="space-y-3 rounded-2xl border border-red-200 bg-red-50 px-6 py-5 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-medium">The organization is being deleted</h2>
              <p>
                Asked on {dayOf(deletion.requestedAt)}. {progress.summary} On {dayOf(deletion.deleteAfter)} every
                service purges what it keeps for it, and it can&apos;t be brought back. Until then it takes no
                changes, and only its owners can sign in to it.
              </p>
            </div>
            {isOwner && progress.cancellable ? (
              <ActionButton
                action={cancelOrganizationDeletionAction.bind(null, organizationId, organization.version)}
                label="Keep the organization"
                pendingLabel="Keeping it…"
              />
            ) : null}
          </div>
          {progress.purged > 0 ? (
            <details>
              <summary className="cursor-pointer">
                Purged by {progress.purged} of {progress.total} services
              </summary>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {servicesByProgress(deletion.services).map((service) => (
                  <li key={service.service} className="flex justify-between gap-4">
                    <span className="font-mono">{service.service}</span>
                    <span>{service.purgedAt ? dayOf(service.purgedAt) : "not yet"}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      <Panel
        title="Organization"
        description="What the API and the command line know it by."
      >
        <dl className="grid gap-x-6 gap-y-3 border-t border-zinc-200 px-6 py-5 text-sm sm:grid-cols-[10rem_1fr] dark:border-zinc-800">
          <dt className="text-zinc-500">Name</dt>
          <dd className="text-zinc-900 dark:text-zinc-100">{organization.name}</dd>
          <dt className="text-zinc-500">Slug</dt>
          <dd className="font-mono text-zinc-900 dark:text-zinc-100">{organization.slug}</dd>
          <dt className="text-zinc-500">ID</dt>
          <dd className="font-mono break-all text-zinc-900 dark:text-zinc-100">{organization.id}</dd>
        </dl>
      </Panel>

      <Panel
        title={`Two-step sign-in required: ${requireMfa.label.toLowerCase()}`}
        description="Whose sign-ins to the organization need a second step after their password or identity provider."
      >
        <div className="space-y-3 border-t border-zinc-200 px-6 py-5 text-sm text-zinc-500 dark:border-zinc-800">
          <p>
            {requireMfa.text}
            {isOwner ? null : " Only owners change this."}
          </p>
          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              {REQUIRE_MFA_CHOICES.filter((choice) => choice.value !== requireMfa.value).map((choice) => (
                <ActionButton
                  key={choice.value}
                  action={setRequireMfaAction.bind(null, organizationId, choice.value, settings.version)}
                  label={`Require: ${choice.label.toLowerCase()}`}
                  pendingLabel="Saving…"
                  confirm={
                    choice.value === "none"
                      ? undefined
                      : `Require two-step sign-in of ${choice.label.toLowerCase()}? Those without a second factor set one up the next time they sign in, and their current sessions are asked again within ten minutes.`
                  }
                />
              ))}
            </div>
          ) : null}
        </div>
      </Panel>

      <Panel
        title={`Verified email address required: ${requireVerified ? "on" : "off"}`}
        description="For invitations: whether someone gets their invitation's role only once their email address is verified."
        aside={
          isOwner ? (
            <ActionButton
              action={setRequireVerifiedEmailAction.bind(null, organizationId, !requireVerified, settings.version)}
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
        <h2 className="font-medium text-zinc-900 dark:text-zinc-100">Elsewhere</h2>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {ELSEWHERE.map(({ path, title, text, Icon }) => (
            <li key={path}>
              <Link
                href={orgPath(organizationId, path)}
                className="flex h-full gap-4 rounded-2xl border border-zinc-200 bg-white px-5 py-4 hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-zinc-700"
              >
                <Icon width={20} height={20} className="mt-0.5 shrink-0 text-violet-500" />
                <span>
                  <span className="block font-medium text-zinc-900 dark:text-zinc-100">{title}</span>
                  <span className="mt-1 block text-sm text-zinc-500">{text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <Panel
        id="export"
        title="Export the organization's data"
        description="Everything Aether-os keeps for it, from every service, in zips you download: its own copy, not a backup."
      >
        <div className="space-y-4 border-t border-zinc-200 px-6 py-5 text-sm dark:border-zinc-800">
          {isOwner ? (
            <>
              <p className="text-zinc-500">
                Every service writes its part (its rows as JSON Lines, and Loculus the files&apos; bytes), then a
                manifest lists them all with their checksums. Secrets (keys, tokens, passwords) are never in it. You
                can download it for 7 days, signing in again first; you&apos;re told when it&apos;s ready.
              </p>
              {exports.length > 0 ? (
                <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {exports.map((item) => (
                    <li key={item.id} className="space-y-2 px-4 py-3">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="text-zinc-900 dark:text-zinc-100">Asked on {dayOf(item.requestedAt)}</span>
                        <span className="text-zinc-500">
                          {exportSummary(item)}
                          {item.status === "ready" && item.expiresAt
                            ? `: ${sizeOf(item.sizeBytes)}, until ${dayOf(item.expiresAt)}.`
                            : ""}
                        </span>
                      </div>
                      {item.status === "requested" ? (
                        <ul className="grid gap-1 text-xs text-zinc-500 sm:grid-cols-3">
                          {item.parts.map((part) => (
                            <li key={part.service} className="flex justify-between gap-2">
                              <span className="font-mono">{part.service}</span>
                              <span>{part.status === "completed" ? "written" : part.status}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {item.status === "ready" ? (
                        <DownloadExportForm action={downloadExportAction.bind(null, organizationId, item.id)} />
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {organization.status !== "deleted" ? (
                <RequestExportForm
                  action={requestExportAction.bind(null, organizationId, randomUUID())}
                  disabled={!canRequestExport(exports)}
                />
              ) : null}
            </>
          ) : (
            <p className="text-zinc-500">Only the organization&apos;s owners export its data.</p>
          )}
        </div>
      </Panel>

      {organization.status === "active" ? (
        <Panel
          title="Delete this organization"
          description="For good, after a grace period in which an owner can still keep it."
        >
          <div className="border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
            {isOwner ? (
              <DeleteOrganizationForm
                action={deleteOrganizationAction.bind(null, organizationId, organization.slug, organization.version)}
                slug={organization.slug}
              />
            ) : (
              <p className="text-sm text-zinc-500">Only the organization&apos;s owners delete it.</p>
            )}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
