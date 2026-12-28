import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ActionButton, RoleForm } from "@/app/components/action-forms";
import {
  getSkill,
  getSkillVersion,
  listSkillCandidates,
  listSkillVersions,
} from "@/lib/api/agora";
import { orUnavailable } from "@/lib/api/http";
import { listSuites, summarizeAgentOutcomes } from "@/lib/api/kriterion";
import { requireOrganization } from "@/lib/auth/current";
import { CANDIDATE_STATUS_LABELS } from "@/lib/skill-candidates";
import {
  percent,
  rateWithInterval,
  skillVersionRows,
  type SkillVersionRow,
} from "@/lib/outcomes";
import { formatBytes, provenanceLine } from "@/lib/skills";
import { formatTime } from "@/lib/tasks";

import {
  deprecateSkillVersionAction,
  setSkillSuiteAction,
} from "../../skill-candidates/actions";
import { archiveSkillAction, createSkillVersionAction } from "../actions";
import { SkillForm } from "../skill-form";

type Props = PageProps<"/orgs/[organizationId]/skills/[skillId]">;

/** One skill: its versions, a version's files (`?version=`, else the latest), and the next version. */
export default function SkillPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <SkillDetails {...props} />
    </Suspense>
  );
}

async function SkillDetails({ params, searchParams }: Props) {
  const { organizationId, skillId } = await params;
  const query = await searchParams;
  const path = `/orgs/${organizationId}/skills/${skillId}`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  const [skill, versions, candidates, suites] = await Promise.all([
    getSkill(token, organizationId, skillId),
    listSkillVersions(token, organizationId, skillId),
    orUnavailable(listSkillCandidates(token, organizationId, { skillId })),
    orUnavailable(listSuites(token, organizationId)),
  ]);
  // Quality per version: owners and admins (`org:insights:read`) only;
  // anyone else, or Kriterion not answering, sees no section.
  const quality = await summarizeAgentOutcomes(token, organizationId, {
    groupBy: "skill_version",
    skill: skill.name,
  })
    .then((summary) => skillVersionRows(summary.groups, skill.name))
    .catch((error: unknown) => {
      unstable_rethrow(error);
      return null;
    });
  const asked = Number(typeof query.version === "string" ? query.version : NaN);
  const shown =
    Number.isInteger(asked) && asked >= 1 && asked <= skill.latestVersion
      ? asked
      : skill.latestVersion;
  const [version, latest] = await Promise.all([
    getSkillVersion(token, organizationId, skillId, shown),
    shown === skill.latestVersion
      ? null
      : getSkillVersion(token, organizationId, skillId, skill.latestVersion),
  ]);
  const latestFiles = (latest ?? version).files ?? [];
  const latestSkillMd =
    latestFiles.find((file) => file.path === "SKILL.md")?.content ?? "";
  const ref = { organizationId, skillId };

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={`/orgs/${organizationId}/skills`} className="underline">
              Skills
            </Link>
          </p>
          <h1 className="font-mono text-2xl font-semibold">
            {skill.name}{" "}
            {skill.status === "archived" ? (
              <span className="align-middle font-sans text-sm font-normal text-zinc-500">
                (archived)
              </span>
            ) : null}
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {skill.description}
          </p>
        </div>
        {skill.status === "active" ? (
          <ActionButton
            action={archiveSkillAction.bind(null, ref)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmText={`Archive ${skill.name}? New agent versions can't choose it; versions that use it keep it.`}
          />
        ) : null}
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Versions</h2>
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
          {versions.items.map((item) => (
            <li key={item.id}>
              <Link
                href={`${path}?version=${item.version}`}
                className={`flex flex-wrap items-baseline gap-x-3 px-4 py-2 hover:bg-zinc-100 dark:hover:bg-zinc-900 ${item.version === shown ? "bg-zinc-100 dark:bg-zinc-900" : ""}`}
              >
                <span className="font-medium">Version {item.version}</span>
                <span className="text-zinc-500">
                  {item.fileCount} {item.fileCount === 1 ? "file" : "files"} ·{" "}
                  {formatBytes(item.sizeBytes)} · {provenanceLine(item)} on{" "}
                  {formatTime(item.createdAt)}
                </span>
                {item.status === "deprecated" ? (
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
                    deprecated
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {version.status === "published" && skill.status === "active" ? (
        <ActionButton
          action={deprecateSkillVersionAction.bind(null, ref, version.version)}
          label={`Deprecate version ${version.version}`}
          pendingLabel="Deprecating…"
          confirmText={`Deprecate version ${version.version}? New agent versions can't choose it; versions that pin it keep running.`}
        />
      ) : null}

      <section className="space-y-2">
        <h2 className="font-medium">Candidates</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Its next versions are proposed as{" "}
          <Link
            href={`/orgs/${organizationId}/skill-candidates`}
            className="underline"
          >
            candidates
          </Link>
          , and compared on this suite (Kriterion) when skill evolution is on.
        </p>
        {suites.unavailable ? (
          <p className="text-sm text-zinc-500">Kriterion is unavailable.</p>
        ) : (
          <RoleForm
            action={setSkillSuiteAction.bind(null, ref)}
            current={skill.evaluation.suiteId ?? ""}
            ariaLabel="Evaluation suite"
            roles={[
              {
                role: "",
                label: "No suite",
                hint: "Its candidates aren't compared on a suite of their own",
              },
              ...suites.items
                .filter((suite) => suite.status === "active")
                .map((suite) => ({
                  role: suite.id,
                  label: suite.name,
                  hint: suite.description,
                })),
            ]}
          />
        )}
        {candidates.items.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {candidates.items.slice(0, 10).map((candidate) => (
              <li key={candidate.id}>
                <Link
                  href={`/orgs/${organizationId}/skill-candidates/${candidate.id}`}
                  className="underline"
                >
                  After version {candidate.baseVersion}, revision{" "}
                  {candidate.latestRevision}
                </Link>{" "}
                <span className="text-zinc-500">
                  {CANDIDATE_STATUS_LABELS[candidate.status]} ·{" "}
                  {formatTime(candidate.updatedAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {quality && quality.length > 0 ? <Quality rows={quality} /> : null}

      <section className="space-y-3">
        <h2 className="font-medium">Version {version.version}&apos;s files</h2>
        {(version.files ?? []).map((file) => (
          <details
            key={file.path}
            open={file.path === "SKILL.md"}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800"
          >
            <summary className="cursor-pointer px-4 py-2 font-mono text-sm">
              {file.path}
            </summary>
            <pre className="overflow-x-auto whitespace-pre-wrap border-t border-zinc-200 p-4 text-sm dark:border-zinc-800">
              {file.content}
            </pre>
          </details>
        ))}
      </section>

      {skill.status === "active" ? (
        <section className="space-y-3">
          <h2 className="font-medium">
            New version, from version {skill.latestVersion}
          </h2>
          {/* Keyed: after a save, the form starts from the new latest version. */}
          <SkillForm
            key={skill.latestVersion}
            action={createSkillVersionAction.bind(null, ref)}
            skillMd={latestSkillMd}
            keptFiles={latestFiles
              .map((file) => file.path)
              .filter((path) => path !== "SKILL.md")}
          />
        </section>
      ) : null}
    </div>
  );
}

/** How the work went where each version was read, the last 12 weeks (observed, not caused). */
function Quality({ rows }: { rows: SkillVersionRow[] }) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className="font-medium">How the work went</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Finished tasks in the last 12 weeks that read each version, and the
          same agent versions&apos; tasks that read none. This is what was
          observed, not what the skill caused: the work a skill is read in may
          be harder.
        </p>
      </div>
      <table className="w-full max-w-3xl text-left text-sm">
        <thead className="text-zinc-600 dark:text-zinc-400">
          <tr>
            <th className="py-1 font-normal">Version</th>
            <th className="py-1 font-normal">Tasks</th>
            <th className="py-1 font-normal">Succeeded</th>
            <th className="py-1 font-normal">First round passed</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {rows.map((row) => (
            <tr key={row.key}>
              <td className="py-1">{row.label}</td>
              <td className="py-1">{row.measures.outcomes}</td>
              <td
                className="py-1"
                title={rateWithInterval(row.measures.successRate)}
              >
                {percent(row.measures.successRate)}
              </td>
              <td
                className="py-1"
                title={rateWithInterval(row.measures.firstRoundPassRate)}
              >
                {percent(row.measures.firstRoundPassRate)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
