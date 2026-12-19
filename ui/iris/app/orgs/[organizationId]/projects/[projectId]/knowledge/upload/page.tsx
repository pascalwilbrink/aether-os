import { Suspense } from "react";

import { FormPage } from "@aether-os/harmonia";
import { requireOrganization } from "@/lib/auth/current";

import { UploadDocumentForm } from "../knowledge-forms";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/knowledge/upload">;

/** Uploading a document. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, projectId } = await params;
  const path = `/orgs/${organizationId}/projects/${projectId}/knowledge`;
  await requireOrganization(organizationId, `${path}/upload`);
  return (
    <FormPage
      title="Add a document"
      back={{ href: path, label: "Knowledge" }}
      description="Markdown, text, CSV, JSON, HTML, PDF and Word (.docx) are searchable by their text; other files by their title. Scanned PDFs have no text to read yet."
    >
      <UploadDocumentForm project={{ organizationId, projectId }} />
    </FormPage>
  );
}
