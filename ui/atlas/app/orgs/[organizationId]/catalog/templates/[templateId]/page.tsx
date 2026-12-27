import { Suspense } from "react";

import {
  getTemplate,
  listItemShares,
  listTemplateVersions,
} from "@/lib/api/archeion";
import { requireAdmin } from "@/lib/auth/current";
import { parameterFields } from "@/lib/kits";
import { orgPath, orNotFound } from "@/lib/pages";

import {
  ArchivedBadge,
  Card,
  Loading,
  PageHeader,
  Section,
} from "../../../../../components/ui";
import { ArchiveButton, Sharing } from "../../sharing";
import { Versions } from "../../versions";

type Props = PageProps<"/orgs/[organizationId]/catalog/templates/[templateId]">;

/**
 * One of the organization's templates: what it makes (a resource in its
 * owner, or files), its versions with **Publish**, **Deprecate** and
 * **Download**, and the chosen version's parameters and files (`?version=`,
 * its latest published by default, else its newest); **Archive**, and who
 * it's shared with (`Sharing`).
 */
export default function TemplatePage({ params, searchParams }: Props) {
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
  const { organizationId, templateId } = await params;
  const { version: chosen } = await searchParams;
  const base = orgPath(organizationId, `/catalog/templates/${templateId}`);
  const { accessToken: token } = await requireAdmin(organizationId, base);
  const [template, versions, shares] = await orNotFound(
    Promise.all([
      getTemplate(token, organizationId, templateId),
      listTemplateVersions(token, organizationId, templateId),
      listItemShares(token, organizationId, "templates", templateId),
    ]),
  );
  const version =
    versions.find((v) => v.id === chosen) ??
    versions.find((v) => v.id === template.latestVersion?.id) ??
    versions[0] ??
    null;
  const resource = version?.manifest.spec.resource ?? null;
  const fields = version ? parameterFields(version.parametersSchema) : [];

  return (
    <div className="space-y-8">
      <PageHeader
        title={template.displayName}
        description={
          [
            template.type === "resource"
              ? "A resource template: one resource, made in the service that owns it."
              : "A files template: files a project or a task starts from.",
            template.description || null,
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        back={{
          href: orgPath(organizationId, "/catalog"),
          label: "Templates & kits",
        }}
      >
        <ArchivedBadge status={template.status} />
        {template.status === "active" ? (
          <ArchiveButton
            organizationId={organizationId}
            kind="templates"
            itemId={template.id}
            name={template.name}
          />
        ) : null}
      </PageHeader>
      <Section title="Versions">
        <Versions
          organizationId={organizationId}
          kind="templates"
          itemId={template.id}
          versions={versions}
          chosenId={version?.id ?? null}
          own={template.status === "active"}
          base={base}
          chosenLabel="Shown below"
        />
      </Section>
      <Section title="Shared with other organizations">
        <Sharing
          organizationId={organizationId}
          kind="templates"
          itemId={template.id}
          active={template.status === "active"}
          shares={shares}
        />
      </Section>
      {version ? (
        <Section title={`v${version.version}`}>
          <Card>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-zinc-500">Name</dt>
              <dd className="font-mono">{template.name}</dd>
              {resource ? (
                <>
                  <dt className="text-zinc-500">Makes</dt>
                  <dd>
                    {resource.service} {resource.type} (step {resource.key})
                  </dd>
                </>
              ) : null}
              <dt className="text-zinc-500">Parameters</dt>
              <dd>
                {fields.length === 0
                  ? "None"
                  : fields
                      .map((field) =>
                        field.required
                          ? `${field.name} (required)`
                          : field.name,
                      )
                      .join(", ")}
              </dd>
              <dt className="text-zinc-500">Files</dt>
              <dd>
                <ul className="space-y-0.5">
                  {version.files.map((file) => (
                    <li key={file.path}>
                      <span className="font-mono">{file.path}</span>
                      <span className="ml-2 text-zinc-500">{file.role}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </dl>
          </Card>
        </Section>
      ) : null}
    </div>
  );
}
