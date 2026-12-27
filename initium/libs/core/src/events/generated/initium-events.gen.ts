// This file is generated from initium.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `onboarding.abandoned`.
 */
export interface OnboardingAbandoned {
  onboardingId: string;
  userId: string;
  /**
   * Each step's status when it closed.
   */
  steps: {
    organization: 'pending' | 'in_progress' | 'done' | 'skipped';
    structure: 'pending' | 'in_progress' | 'done' | 'skipped';
    project: 'pending' | 'in_progress' | 'done' | 'skipped';
    modelKey: 'pending' | 'in_progress' | 'done' | 'skipped';
    github?: 'pending' | 'in_progress' | 'done' | 'skipped';
    invitations: 'pending' | 'in_progress' | 'done' | 'skipped';
  };
}

/**
 * Payload of `onboarding.completed`.
 */
export interface OnboardingCompleted {
  onboardingId: string;
  userId: string;
  /**
   * Each step's status when it closed.
   */
  steps: {
    organization: 'pending' | 'in_progress' | 'done' | 'skipped';
    structure: 'pending' | 'in_progress' | 'done' | 'skipped';
    project: 'pending' | 'in_progress' | 'done' | 'skipped';
    modelKey: 'pending' | 'in_progress' | 'done' | 'skipped';
    github?: 'pending' | 'in_progress' | 'done' | 'skipped';
    invitations: 'pending' | 'in_progress' | 'done' | 'skipped';
  };
}

/**
 * Payload of `onboarding.started`.
 */
export interface OnboardingStarted {
  onboardingId: string;
  /**
   * The person's Pistis `sub`.
   */
  userId: string;
}

/**
 * Payload of `onboarding.step-finished`.
 */
export interface OnboardingStepFinished {
  onboardingId: string;
  userId: string;
  step:
    | 'organization'
    | 'structure'
    | 'project'
    | 'modelKey'
    | 'github'
    | 'invitations';
  outcome: 'done' | 'skipped';
  /**
   * What the step created in Polis (organization, departments, teams, project, persons); empty for a skipped step, the model key or GitHub.
   */
  createdIds: string[];
}

/**
 * Payload of `plan-application.completed`.
 */
export interface PlanApplicationCompleted {
  applicationId: string;
  planId: string;
  userId: string;
  projectId: string | null;
  taskId: string | null;
  /**
   * The step it stopped at; null when completed.
   */
  stoppedAt: string | null;
  /**
   * Its error's code; null when completed.
   */
  code: string | null;
}

/**
 * Payload of `plan-application.stopped`.
 */
export interface PlanApplicationStopped {
  applicationId: string;
  planId: string;
  userId: string;
  projectId: string | null;
  taskId: string | null;
  /**
   * The step it stopped at; null when completed.
   */
  stoppedAt: string | null;
  /**
   * Its error's code; null when completed.
   */
  code: string | null;
}

/** Every Initium event type, mapped to its payload. */
export interface InitiumEventPayloads {
  'onboarding.abandoned': OnboardingAbandoned;
  'onboarding.completed': OnboardingCompleted;
  'onboarding.started': OnboardingStarted;
  'onboarding.step-finished': OnboardingStepFinished;
  'plan-application.completed': PlanApplicationCompleted;
  'plan-application.stopped': PlanApplicationStopped;
}

export type InitiumEventType = keyof InitiumEventPayloads;

/** Every Initium event type in the spec. */
export const INITIUM_EVENT_TYPES = [
  'onboarding.abandoned',
  'onboarding.completed',
  'onboarding.started',
  'onboarding.step-finished',
  'plan-application.completed',
  'plan-application.stopped',
] as const satisfies readonly InitiumEventType[];
