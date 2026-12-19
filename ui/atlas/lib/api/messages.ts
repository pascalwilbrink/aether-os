import "server-only";

import { ApiError } from "./http";

/** Messages for Polis's problem codes (`contracts/polis.openapi.yaml`). */
export const POLIS_MESSAGES: Record<string, string> = {
  DEPARTMENT_SLUG_TAKEN: "Another department has that slug.",
  DEPARTMENT_ARCHIVED: "That department is archived.",
  DEPARTMENT_HAS_PROJECTS:
    "The department still has active projects: move or archive them first.",
  TEAM_SLUG_TAKEN: "Another team has that slug.",
  TEAM_ARCHIVED: "That team is archived.",
  TEAM_MEMBER_EXISTS: "They're in the team already.",
  PERSON_EMAIL_TAKEN: "Another person has that email address.",
  ORGANIZATION_SUSPENDED: "The organization is suspended.",
  LAST_OWNER:
    "The organization needs an owner: make someone else an owner first.",
  MEMBERSHIP_EXISTS: "They're a member already.",
  PROJECT_MEMBERSHIP_EXISTS: "They have a role in the project already.",
  PROJECT_MEMBER_NOT_IN_ORGANIZATION:
    "Only the organization's members get a role in its projects.",
  PROJECT_ROLE_EXCEEDS_CAP:
    "Their organization role doesn't allow that much in a project.",
  PROJECT_ARCHIVED: "The project is archived.",
  INVITATION_PENDING: "They have a pending invitation already.",
  INVITATION_NOT_PENDING:
    "The invitation isn't pending any more: it was accepted or has expired.",
  PERSON_HAS_ACCESS: "They have access already.",
  VERSION_MISMATCH: "Someone changed this at the same time. Reload and try again.",
};

/** Messages for Agora's problem codes (`contracts/agora.openapi.yaml`). */
export const AGORA_MESSAGES: Record<string, string> = {
  AGENT_ARCHIVED: "This agent is archived: it can't get new versions.",
  AGENT_VERSION_CONFLICT: "Someone changed this agent at the same time. Try again.",
  AGENT_VERSION_INVALID_TRANSITION: "Only a draft can be published.",
  MODEL_NOT_AVAILABLE: "That model isn't available in Pylon's catalogue any more.",
  TOOL_SERVER_INVALID: "One of the tool servers doesn't exist (any more).",
  SKILL_INVALID: "One of the skills or its version doesn't exist, or is archived.",
  SKILL_ARCHIVED: "One of the skills is archived.",
};

/** Messages for Initium's problem codes, and those it passes on from Polis and Pylon (`contracts/initium.openapi.yaml`). */
export const INITIUM_MESSAGES: Record<string, string> = {
  ORGANIZATION_SLUG_TAKEN: "Another organization has that slug.",
  PROJECT_SLUG_TAKEN: "Another project has that slug.",
  MODEL_KEY_INVALID: "The provider doesn't accept that key.",
  ONBOARDING_CLOSED: "This onboarding is finished already.",
  ORGANIZATION_REQUIRED: "Create the organization first.",
  STEP_DONE: "This step is done already. Reload the page to go on.",
  STEP_IN_PROGRESS: "A step is half done: finish it first.",
  STEP_PLAN_CHANGED:
    "Part of this step exists already and can't be changed here. Reload the page to see what.",
  ORGANIZATION_TOKEN_REQUIRED:
    "You're signed in to another organization. Reload the page to go on.",
};

/** Messages for Episteme's problem codes (`contracts/episteme.openapi.yaml`). */
export const EPISTEME_MESSAGES: Record<string, string> = {
  INVALID_TRANSITION:
    "Its status changed in the meantime. Reload the page to see what's possible now.",
  DRAFT_EXISTS:
    "There's a version being written or reviewed already: finish that one first.",
  NOT_A_DRAFT: "Only a draft can be changed. Reload the page.",
  NOT_IN_REVIEW: "It isn't in review any more. Reload the page.",
  NOT_APPROVED: "Only an approved version can be published.",
  RESOURCE_ARCHIVED: "This resource is archived: it can't change any more.",
  RESOURCE_PUBLISHED: "It was published before: archive it instead.",
  OWNER_REQUIRED: "It needs at least one owner.",
  UNKNOWN_PERSON: "One of those people isn't in the organization any more.",
  UNKNOWN_VERSION: "That version doesn't exist.",
};

/**
 * A message for people from an API error: Polis's, Agora's, Initium's or Episteme's code, then common
 * statuses. Anything that isn't an API error (a redirect) is thrown on.
 */
export function messageOf(error: unknown): string {
  if (!(error instanceof ApiError)) {
    throw error;
  }
  if (error.code && POLIS_MESSAGES[error.code]) {
    return POLIS_MESSAGES[error.code];
  }
  if (error.code && AGORA_MESSAGES[error.code]) {
    return AGORA_MESSAGES[error.code];
  }
  if (error.code && INITIUM_MESSAGES[error.code]) {
    return INITIUM_MESSAGES[error.code];
  }
  if (error.code && EPISTEME_MESSAGES[error.code]) {
    return EPISTEME_MESSAGES[error.code];
  }
  if (error.status === 403) {
    return "You aren't allowed to do that.";
  }
  if (error.status === 404) {
    return "That doesn't exist (any more).";
  }
  if (error.status === 400) {
    return "Some fields aren't valid. Check them and try again.";
  }
  return error.message;
}
