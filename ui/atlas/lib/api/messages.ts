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
  ORGANIZATION_SUSPENDED:
    "The organization is suspended, or being deleted: it takes no changes.",
  ORGANIZATION_DELETED:
    "The organization is deleted: it can't be brought back.",
  CONFIRMATION_MISMATCH: "That isn't the organization's slug.",
  LAST_OWNER:
    "The organization needs an owner: make someone else an owner first.",
  MEMBERSHIP_EXISTS: "They're a member already.",
  PROJECT_MEMBERSHIP_EXISTS: "They have a role in the project already.",
  PROJECT_MEMBER_NOT_IN_ORGANIZATION:
    "Only the organization's members get a role in its projects.",
  PROJECT_ROLE_EXCEEDS_CAP:
    "Their organization role doesn't allow that much in a project.",
  PROJECT_ARCHIVED: "The project is archived.",
  PROJECT_NOT_ARCHIVED: "Archive the project before deleting it.",
  INVITATION_PENDING: "They have a pending invitation already.",
  INVITATION_NOT_PENDING:
    "The invitation isn't pending any more: it was accepted or has expired.",
  PERSON_HAS_ACCESS: "They have access already.",
  VERSION_MISMATCH:
    "Someone changed this at the same time. Reload and try again.",
};

/** Messages for Agora's problem codes (`contracts/agora.openapi.yaml`). */
export const AGORA_MESSAGES: Record<string, string> = {
  AGENT_ARCHIVED: "This agent is archived: it can't get new versions.",
  AGENT_VERSION_CONFLICT:
    "Someone changed this agent at the same time. Try again.",
  AGENT_VERSION_INVALID_TRANSITION: "Only a draft can be published.",
  MODEL_NOT_AVAILABLE:
    "That model isn't available in Pylon's catalogue any more.",
  TOOL_SERVER_INVALID: "One of the tool servers doesn't exist (any more).",
  SKILL_INVALID:
    "One of the skills or its version doesn't exist, or is archived.",
  SKILL_ARCHIVED: "One of the skills is archived.",
  SKILL_ALREADY_EXISTS:
    "The organization already has a skill with that name, made by someone else.",
  COUNCIL_ALREADY_EXISTS:
    "The organization already has a council with that key.",
  COUNCIL_ARCHIVED: "This council is archived: it can't get new versions.",
  COUNCIL_VERSION_CONFLICT:
    "Someone changed this council at the same time. Try again.",
  COUNCIL_VERSION_INVALID:
    "Agora refused the version: its agents have to be the organization's, active and published.",
  COUNCIL_VERSION_INVALID_TRANSITION: "Only a draft can be published.",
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
  APPLICATION_INVALID:
    "The plan can't be applied like this: check what it needs.",
  APPLICATION_RUNNING:
    "The plan is being applied right now. Reload the page in a moment.",
  // Archeion's, for plans.
  PLAN_INVALID: "The kit can't make a plan like this: see what's wrong below.",
  PARAMETERS_INVALID: "Some parameters aren't valid for this kit.",
  DEPENDENCY_UNRESOLVED:
    "A template or kit this kit needs has no published version that fits.",
  RENDER_FAILED:
    "The kit's templates couldn't be rendered with these parameters.",
};

/**
 * A message for people from an API error: Polis's, Agora's or Initium's code, then common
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
