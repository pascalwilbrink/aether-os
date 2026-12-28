import Link from "next/link";
import { Suspense } from "react";

import { listAgents, listSkillCandidates, listSkills } from "@/lib/api/agora";
import { requireOrganization } from "@/lib/auth/current";
import {
  CANDIDATE_STATUS_LABELS,
  CANDIDATE_STATUSES,
  evaluationSentence,
  type CandidateStatus,
} from "@/lib/skill-candidates";
import { formatTime } from "@/lib/tasks";

import { inputClass } from "@aether-os/design";
import { SkillForm } from "../skills/skill-form";
import { proposeCandidateAction } from "./actions";

type Props = PageProps<"/orgs/[organizationId]/skill-candidates">;

/** Skill candidates (docs/skill-evolution.md): proposed skills and skill versions, their evaluation and review. */
export default function SkillCandidatesPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Candidates {...props} />
    </Suspense>
  );
}

async function Candidates({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await searchParams;
  const path = `/orgs/${organizationId}/skill-candidates`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  const status = CANDIDATE_STATUSES.find((value) => value === query.status) as
    | CandidateStatus
    | undefined;
  const [candidates, skills, agents] = await Promise.all([
    listSkillCandidates(token, organizationId, { status }),
    listSkills(token, organizationId, "active"),
    listAgents(token, organizationId),
  ]);
  const agentName = new Map(
    agents.items.map((agent) => [agent.id, agent.name]),
  );
  const published = agents.items.filter(
    (agent) => agent.status === "active" && agent.latestVersionId,
  );

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={`/orgs/${organizationId}/skills`} className="underline">
            Skills
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Skill candidates</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          A new skill, or a skill&apos;s next version, proposed for one agent:
          checked, evaluated against the agent&apos;s published version when the
          organization has that on (Atlas&apos;s Skill evolution), and decided
          by a person.
        </p>
      </div>

      <nav className="flex flex-wrap gap-2 text-sm">
        <Link href={path} className={status ? "underline" : "font-medium"}>
          All
        </Link>
        {CANDIDATE_STATUSES.map((value) => (
          <Link
            key={value}
            href={`${path}?status=${value}`}
            className={status === value ? "font-medium" : "underline"}
          >
            {CANDIDATE_STATUS_LABELS[value]}
          </Link>
        ))}
      </nav>

      {candidates.items.length === 0 ? (
        <p className="text-sm text-zinc-500">No candidates.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
          {candidates.items.map((candidate) => (
            <li key={candidate.id}>
              <Link
                href={`${path}/${candidate.id}`}
                className="block px-4 py-2 hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <span className="font-mono font-medium">{candidate.name}</span>{" "}
                <span className="text-zinc-500">
                  {candidate.baseVersion
                    ? `after version ${candidate.baseVersion}`
                    : "a new skill"}{" "}
                  · for {agentName.get(candidate.agentId) ?? "an agent"} ·
                  revision {candidate.latestRevision} ·{" "}
                  {formatTime(candidate.updatedAt)}
                </span>
                <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
                  {CANDIDATE_STATUS_LABELS[candidate.status]}
                </span>
                <span className="block text-zinc-600 dark:text-zinc-400">
                  {candidate.revision.description} —{" "}
                  {evaluationSentence(candidate.revision.evaluation)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">Propose a candidate</h2>
        {published.length === 0 ? (
          <p className="text-sm text-zinc-500">
            A candidate is for an agent with a published version: publish one
            first.
          </p>
        ) : (
          <SkillForm
            action={proposeCandidateAction.bind(null, organizationId)}
            showName={false}
            submitLabel="Propose it"
          >
            <label className="block max-w-sm text-sm">
              Skill
              <select name="skillId" defaultValue="" className={inputClass}>
                <option value="">A new skill (named by its SKILL.md)</option>
                {skills.items.map((skill) => (
                  <option key={skill.id} value={skill.id}>
                    The next version of {skill.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block max-w-sm text-sm">
              For the agent
              <select name="agentId" required className={inputClass}>
                {published.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              Why{" "}
              <span className="text-zinc-500">
                (what it changes, and for which work; Markdown)
              </span>
              <textarea
                name="rationale"
                required
                rows={4}
                className={inputClass}
              />
            </label>
          </SkillForm>
        )}
      </section>
    </div>
  );
}
