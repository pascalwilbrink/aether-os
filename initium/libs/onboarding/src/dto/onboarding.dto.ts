import {
  createZodDto,
  zGetOnboardingPath,
  zGitHubStepRequest,
  zInvitationsStepRequest,
  zListOnboardingsQuery,
  zModelKeyStepRequest,
  zOnboardingPage,
  zOnboardingResponse,
  zOrganizationStepRequest,
  zProjectStepRequest,
  zSkipOnboardingStepPath,
  zStructureStepRequest,
} from '@initium/core';

export class OnboardingParams extends createZodDto(zGetOnboardingPath) {}
export class SkipParams extends createZodDto(zSkipOnboardingStepPath) {}
export class ListOnboardingsQuery extends createZodDto(zListOnboardingsQuery) {}

export class OrganizationStepRequest extends createZodDto(
  zOrganizationStepRequest,
) {}
export class StructureStepRequest extends createZodDto(zStructureStepRequest) {}
export class ProjectStepRequest extends createZodDto(zProjectStepRequest) {}
export class GitHubStepRequest extends createZodDto(zGitHubStepRequest) {}
export class ModelKeyStepRequest extends createZodDto(zModelKeyStepRequest) {}
export class InvitationsStepRequest extends createZodDto(
  zInvitationsStepRequest,
) {}

export class OnboardingResponse extends createZodDto(zOnboardingResponse) {}
export class OnboardingPage extends createZodDto(zOnboardingPage) {}
