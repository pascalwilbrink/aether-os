"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import type { ActionState } from "@/app/components/action-forms";
import {
  approveSkillCandidate,
  deprecateSkillVersion,
  getSkillCandidate,
  proposeSkillCandidate,
  rejectSkillCandidate,
  requestSkillCandidateChanges,
  reviseSkillCandidate,
  setSkillEvaluation,
  withdrawSkillCandidate,
} from "@/lib/api/agora";
import { messageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";
import { candidateFromForm, commentsFromText } from "@/lib/skill-candidates";
import { skillFilesFromForm } from "@/lib/skills";

import type { SkillFormState } from "../skills/actions";

export interface CandidateRef {
  organizationId: string;
  candidateId: string;
}

const listPath = (organizationId: string) =>
  `/orgs/${organizationId}/skill-candidates`;
const candidatePath = ({ organizationId, candidateId }: CandidateRef) =>
  `${listPath(organizationId)}/${candidateId}`;

const candidateMessageOf = (error: unknown) =>
  messageOf(error, {
    FORBIDDEN:
      "You aren't allowed to do this (proposing needs agent:write, deciding agent:publish).",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    SKILL_CANDIDATE_INVALID:
      "Agora refused it: the skill or the agent can't take a candidate (the agent needs a published version).",
    SKILL_CANDIDATE_INVALID_TRANSITION:
      "Its status changed since this page was read: reload it.",
    SKILL_CANDIDATE_UNEVALUATED:
      "Its evaluation didn't complete: tick the acknowledgement to approve it anyway.",
    SKILL_CANDIDATE_REVISIONS_EXHAUSTED:
      "It has had every revision the organization allows: approve or reject it.",
    SKILL_INVALID: "Agora refused the skill's files.",
  });

/** Proposes a candidate (`agent:write`), then opens it. */
export async function proposeCandidateAction(
  organizationId: string,
  _state: SkillFormState,
  form: FormData,
): Promise<SkillFormState> {
  const session = await requireOrganization(
    organizationId,
    listPath(organizationId),
  );
  const fields = valuesOf(form);
  const result = candidateFromForm(fields);
  if ("error" in result) return { error: result.error, values: fields };
  let candidateId: string;
  try {
    candidateId = (
      await proposeSkillCandidate(
        session.accessToken,
        organizationId,
        result.request,
      )
    ).id;
  } catch (error) {
    return { error: candidateMessageOf(error), values: fields };
  }
  redirect(candidatePath({ organizationId, candidateId }));
}

/** The next revision after changes were requested, keeping the last one's other files unless a folder is uploaded. */
export async function reviseCandidateAction(
  ref: CandidateRef,
  _state: SkillFormState,
  form: FormData,
): Promise<SkillFormState> {
  const session = await requireOrganization(
    ref.organizationId,
    candidatePath(ref),
  );
  const fields = valuesOf(form);
  const rationale = (fields.rationale ?? "").trim();
  if (!rationale) return { error: "Say what changed.", values: fields };
  try {
    const candidate = await getSkillCandidate(
      session.accessToken,
      ref.organizationId,
      ref.candidateId,
    );
    const files = skillFilesFromForm(
      { ...fields, name: candidate.name },
      candidate.revision.files ?? [],
    );
    if ("error" in files) return { error: files.error, values: fields };
    await reviseSkillCandidate(
      session.accessToken,
      ref.organizationId,
      ref.candidateId,
      { files: files.files, rationale },
    );
  } catch (error) {
    return { error: candidateMessageOf(error), values: fields };
  }
  refresh();
  return {
    notice: "The new revision is checked, and evaluated when that's on.",
  };
}

type Decision = "approve" | "reject" | "request-changes" | "withdraw";

/** A decision on the candidate's latest revision. */
export async function decideCandidateAction(
  ref: CandidateRef,
  decision: Decision,
  _state: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireOrganization(
    ref.organizationId,
    candidatePath(ref),
  );
  const fields = valuesOf(form);
  const comment = (fields.comment ?? "").trim();
  const args = [
    session.accessToken,
    ref.organizationId,
    ref.candidateId,
  ] as const;
  try {
    switch (decision) {
      case "approve":
        await approveSkillCandidate(...args, {
          acknowledgeUnevaluated: fields.acknowledgeUnevaluated === "on",
          ...(comment ? { comment } : {}),
        });
        break;
      case "reject":
        await rejectSkillCandidate(...args, comment ? { comment } : {});
        break;
      case "request-changes": {
        const comments = commentsFromText(fields.comments ?? "");
        if (comments.length === 0) return { error: "Say what should change." };
        await requestSkillCandidateChanges(...args, { comments });
        break;
      }
      case "withdraw":
        await withdrawSkillCandidate(...args);
        break;
    }
  } catch (error) {
    return { error: candidateMessageOf(error) };
  }
  refresh();
  return {};
}

export interface SkillRef {
  organizationId: string;
  skillId: string;
}

const skillPath = ({ organizationId, skillId }: SkillRef) =>
  `/orgs/${organizationId}/skills/${skillId}`;

/** Deprecates a skill version (`agent:publish`). */
export async function deprecateSkillVersionAction(
  ref: SkillRef,
  version: number,
): Promise<ActionState> {
  const session = await requireOrganization(ref.organizationId, skillPath(ref));
  try {
    await deprecateSkillVersion(
      session.accessToken,
      ref.organizationId,
      ref.skillId,
      version,
    );
  } catch (error) {
    return { error: candidateMessageOf(error) };
  }
  refresh();
  return {};
}

/** The Kriterion suite the skill's candidates are compared on (`agent:write`). */
export async function setSkillSuiteAction(
  ref: SkillRef,
  _state: ActionState,
  form: FormData,
): Promise<ActionState> {
  const session = await requireOrganization(ref.organizationId, skillPath(ref));
  const suiteId = (valuesOf(form).role ?? "").trim();
  try {
    await setSkillEvaluation(
      session.accessToken,
      ref.organizationId,
      ref.skillId,
      {
        suiteId: suiteId || null,
      },
    );
  } catch (error) {
    return { error: candidateMessageOf(error) };
  }
  refresh();
  return {};
}
