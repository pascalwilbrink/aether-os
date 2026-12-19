import Link from "next/link";
import { Suspense } from "react";

import { ArchivedBadge, buttonClass, CardGrid, PageHeader } from "@aether-os/harmonia";
import { listSkills } from "@/lib/api/agora";
import { requireOrganization } from "@/lib/auth/current";

type Props = PageProps<"/orgs/[organizationId]/skills">;

/** The organization's skills, which agent versions pin. */
export default function SkillsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Skills {...props} />
    </Suspense>
  );
}

async function Skills({ params }: Props) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/skills`,
  );
  const skills = await listSkills(session.accessToken, organizationId);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Skills"
        count={skills.items.length}
        back={{ href: `/orgs/${organizationId}/agents`, label: "Agents" }}
        description={
          <>
            Know-how agents read when a task calls for it: a SKILL.md with
          instructions, and any files it refers to. Choose skills on an
          agent&apos;s version; each version pins the skill version it was made
          with. In a sandbox, a skill&apos;s files are at
          /workspace/skills/&lt;name&gt;, so its scripts can run.
          </>
        }
      >
        <Link
          href={`/orgs/${organizationId}/skills/new`}
          className={buttonClass}
        >
          New skill
        </Link>
      </PageHeader>
      <CardGrid
        empty="No skills yet."
        items={skills.items.map((skill) => ({
          key: skill.id,
          href: `/orgs/${organizationId}/skills/${skill.id}`,
          title: skill.name,
          mono: true,
          description: skill.description,
          badge: <ArchivedBadge status={skill.status} />,
          meta: `Version ${skill.latestVersion}`,
        }))}
      />
    </div>
  );
}
