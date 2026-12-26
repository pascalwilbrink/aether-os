import { Suspense } from "react";

import { listStarterKits, listTemplates } from "@/lib/api/archeion";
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
 * latest published version. Packages are written and published with
 * Archeion's API (or `pnpm seed` in archeion/).
 */
export default function Catalog({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const session = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/catalog"),
  );
  const token = session.accessToken;
  const [kits, templates] = await Promise.all([
    listStarterKits(token, organizationId),
    listTemplates(token, organizationId),
  ]);
  const version = (latest: { version: string } | null) =>
    latest ? `v${latest.version}` : "Nothing published";

  return (
    <div className="space-y-8">
      <PageHeader
        title="Templates & kits"
        description="Starter kits make a project and its first files; templates are their parts, and the scaffolds tasks start from."
      />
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
        {templates.length === 0 ? (
          <p className="text-sm text-zinc-500">No templates yet.</p>
        ) : (
          <Card>
            <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
              {templates.map((template) => (
                <li
                  key={template.id}
                  className="flex justify-between gap-4 py-2.5"
                >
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
        )}
      </Section>
    </div>
  );
}
