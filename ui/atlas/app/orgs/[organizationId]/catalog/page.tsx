import { Suspense } from "react";

import {
  listIncomingShares,
  listSharedStarterKits,
  listSharedTemplates,
  listStarterKits,
  listTemplates,
  type CatalogShare,
  type Template,
} from "@/lib/api/archeion";
import Link from "next/link";

import { buttonClass } from "@aether-os/design";

import { requireAdmin } from "@/lib/auth/current";
import { shareStatusLabel } from "@/lib/kits";
import { orgPath } from "@/lib/pages";

import { ActionButton } from "../../../components/action-button";
import { decideShareAction } from "./actions";

import {
  Card,
  LinkList,
  Loading,
  PageHeader,
  Section,
} from "../../../components/ui";

type Props = PageProps<"/orgs/[organizationId]/catalog">;

/**
 * The organization's catalog in Archeion: its starter kits (each opening
 * to start a new project from it) and its templates, active ones with their
 * latest published version, then the shared catalog's (the platform's own,
 * every organization's to use; a reference finds the organization's own
 * item of a name first). `?welcome=1` (after the onboarding) says the
 * organization is set up and its project can start from a kit. **Import a
 * package** adds a template or kit (`/catalog/import`); the organization's
 * templates open to their versions, published and deprecated there. Items
 * other organizations shared with this one come first among the shared
 * (`Offers`).
 */
export default function Catalog({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId } = await params;
  // Just set up (the onboarding's last step comes here).
  const welcome = (await searchParams).welcome === "1";
  const session = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/catalog"),
  );
  const token = session.accessToken;
  const [kits, templates, sharedKits, sharedTemplates, offers] =
    await Promise.all([
      listStarterKits(token, organizationId),
      listTemplates(token, organizationId),
      listSharedStarterKits(token),
      listSharedTemplates(token),
      listIncomingShares(token, organizationId),
    ]);
  const ownNames = new Set([...kits, ...templates].map((item) => item.name));
  const version = (latest: { version: string } | null) =>
    latest ? `v${latest.version}` : "Nothing published";

  return (
    <div className="space-y-8">
      <PageHeader
        title="Templates & kits"
        description="Starter kits make a project and its first files; templates are their parts, and the scaffolds tasks start from."
      >
        <Link
          href={orgPath(organizationId, "/catalog/import")}
          className={buttonClass}
        >
          Import a package
        </Link>
      </PageHeader>
      {welcome ? (
        <Card>
          <p className="text-sm">
            <span className="font-medium">Your organization is set up.</span>{" "}
            Start a project from a starter kit: choose one below, yours or a
            shared one, fill in its parameters, and see the plan before anything
            is made.
          </p>
        </Card>
      ) : null}
      <Section title="Starter kits">
        <LinkList
          empty="No starter kits of your own yet. Import one, or start from a shared kit below."
          items={kits.map((kit) => ({
            id: kit.id,
            href: orgPath(organizationId, `/catalog/kits/${kit.id}`),
            label: kit.displayName,
            detail: [kit.name, kit.category, version(kit.latestVersion)]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
      </Section>
      <Section title="Templates">
        <TemplateList
          templates={templates}
          version={version}
          empty="No templates of your own yet. Import one."
          href={(template) =>
            orgPath(organizationId, `/catalog/templates/${template.id}`)
          }
        />
      </Section>
      {offers.length > 0 ? (
        <Section title="Shared with this organization">
          <p className="mb-3 text-sm text-zinc-500">
            Other organizations&apos; kits and templates, offered to this one.
            Accepted, their published versions are yours to use; one of yours
            with the same name takes its place in references.
          </p>
          <Offers organizationId={organizationId} offers={offers} />
        </Section>
      ) : null}
      <Section title="The platform's starter kits">
        <p className="mb-3 text-sm text-zinc-500">
          The platform&apos;s own kits, every organization&apos;s to use. One of
          yours with the same name takes its place in references.
        </p>
        <LinkList
          empty="No shared starter kits."
          items={sharedKits.map((kit) => ({
            id: kit.id,
            href: orgPath(organizationId, `/catalog/kits/${kit.id}`),
            label: kit.displayName,
            detail: [
              kit.name,
              kit.category,
              version(kit.latestVersion),
              ownNames.has(kit.name) ? "yours takes its place" : null,
            ]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
      </Section>
      <Section title="The platform's templates">
        <TemplateList
          templates={sharedTemplates}
          version={version}
          empty="No shared templates."
        />
      </Section>
    </div>
  );
}

function TemplateList({
  templates,
  version,
  empty,
  href,
}: {
  templates: Template[];
  version: (latest: { version: string } | null) => string;
  empty: string;
  /** Where a template opens; the shared catalog's open nowhere. */
  href?: (template: Template) => string;
}) {
  if (templates.length === 0) {
    return <p className="text-sm text-zinc-500">{empty}</p>;
  }
  return (
    <Card>
      <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
        {templates.map((template) => (
          <li key={template.id} className="flex justify-between gap-4 py-2.5">
            <span>
              {href ? (
                <Link
                  href={href(template)}
                  className="font-medium text-violet-600 hover:text-violet-500 dark:text-violet-400"
                >
                  {template.displayName}
                </Link>
              ) : (
                <span className="font-medium">{template.displayName}</span>
              )}
              <span className="ml-2 text-zinc-500">{template.name}</span>
              {template.description ? (
                <span className="block text-zinc-500">
                  {template.description}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-right text-zinc-500">
              {template.type === "resource" ? "A resource" : "Files"} ·{" "}
              {version(template.latestVersion)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * Items other organizations offered: offered ones with **Accept** and
 * **Decline** here, each opening to its page (`/catalog/shares/{id}`).
 */
function Offers({
  organizationId,
  offers,
}: {
  organizationId: string;
  offers: CatalogShare[];
}) {
  return (
    <Card>
      <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
        {offers.map((share) => (
          <li
            key={share.id}
            className="flex flex-wrap items-center justify-between gap-4 py-2.5"
          >
            <span>
              <Link
                href={orgPath(organizationId, `/catalog/shares/${share.id}`)}
                className="font-medium text-violet-600 hover:text-violet-500 dark:text-violet-400"
              >
                {share.item.displayName}
              </Link>
              <span className="ml-2 text-zinc-500">
                {share.kind === "starter-kit" ? "Starter kit" : "Template"}{" "}
                {share.name}
                {share.item.latestVersion
                  ? ` · v${share.item.latestVersion.version}`
                  : ""}
              </span>
              <span className="block text-zinc-500">
                From {share.ownerOrganizationName} ·{" "}
                {share.status === "offered"
                  ? "waiting for your answer"
                  : shareStatusLabel(share.status)}
              </span>
            </span>
            {share.status === "offered" ? (
              <span className="flex gap-2">
                <ActionButton
                  label="Accept"
                  pendingLabel="Accepting…"
                  action={decideShareAction.bind(
                    null,
                    organizationId,
                    share.id,
                    "accept",
                  )}
                />
                <ActionButton
                  label="Decline"
                  pendingLabel="Declining…"
                  action={decideShareAction.bind(
                    null,
                    organizationId,
                    share.id,
                    "decline",
                  )}
                />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
