import { Suspense } from "react";

import {
  listSharedStarterKits,
  listSharedTemplates,
  listStarterKits,
  listTemplates,
  type Template,
} from "@/lib/api/archeion";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";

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
 * organization is set up and its project can start from a kit. Packages are written and published with
 * Archeion's API (or `pnpm seed` in archeion/).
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
  const [kits, templates, sharedKits, sharedTemplates] = await Promise.all([
    listStarterKits(token, organizationId),
    listTemplates(token, organizationId),
    listSharedStarterKits(token),
    listSharedTemplates(token),
  ]);
  const ownNames = new Set([...kits, ...templates].map((item) => item.name));
  const version = (latest: { version: string } | null) =>
    latest ? `v${latest.version}` : "Nothing published";

  return (
    <div className="space-y-8">
      <PageHeader
        title="Templates & kits"
        description="Starter kits make a project and its first files; templates are their parts, and the scaffolds tasks start from."
      />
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
          empty="No starter kits yet. Publish one with Archeion's API, or run pnpm seed in archeion/."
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
          empty="No templates yet."
        />
      </Section>
      <Section title="Shared starter kits">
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
      <Section title="Shared templates">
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
}: {
  templates: Template[];
  version: (latest: { version: string } | null) => string;
  empty: string;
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
              <span className="font-medium">{template.displayName}</span>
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
