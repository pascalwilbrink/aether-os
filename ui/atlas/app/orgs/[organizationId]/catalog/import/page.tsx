import { Suspense } from "react";

import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";

import { Card, Loading, PageHeader } from "../../../../components/ui";
import { checkPackageAction, importPackageAction } from "../actions";
import { ImportForm } from "./import-form";

type Props = PageProps<"/orgs/[organizationId]/catalog/import">;

/**
 * Importing a package into the organization's catalog: a template or
 * starter kit's folder (`archeion.yaml`, its schema, templates, partials,
 * assets), checked by Archeion, then added as a new version of the item
 * with its name (made when it's new), and published when asked.
 */
export default function ImportPage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  await requireAdmin(
    organizationId,
    orgPath(organizationId, "/catalog/import"),
  );
  return (
    <div className="space-y-8">
      <PageHeader
        title="Import a package"
        description="A template or starter kit from its folder or a zip of it: checked by Archeion, then a new version of the one with its name, made if it's new. A starter kit's templates are imported first."
        back={{
          href: orgPath(organizationId, "/catalog"),
          label: "Templates & kits",
        }}
      />
      <Card>
        <ImportForm
          check={checkPackageAction.bind(null, organizationId)}
          importPackage={importPackageAction.bind(null, organizationId)}
        />
      </Card>
    </div>
  );
}
