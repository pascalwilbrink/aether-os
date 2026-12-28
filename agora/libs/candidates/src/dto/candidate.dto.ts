import {
  createZodDto,
  zApproveSkillCandidateRequest,
  zGetSkillCandidatePath,
  zGetSkillCandidateRevisionPath,
  zGetSkillEvolutionSettingsPath,
  zListSkillCandidatesPath,
  zListSkillCandidatesQuery,
  zProposeSkillCandidateRequest,
  zRejectSkillCandidateRequest,
  zRequestSkillCandidateChangesRequest,
  zReviseSkillCandidateRequest,
  zSkillCandidatePage,
  zSkillCandidateResponse,
  zSkillCandidateRevision,
  zSkillCandidateRevisionList,
  zSkillEvolutionSettings,
  zSkillEvolutionSettingsRequest,
  zGetSkillExtractionPath,
  zListSkillExtractionsPath,
  zListSkillExtractionsQuery,
  zSkillExtraction,
  zSkillExtractionPage,
  zSkillExtractionRequest,
} from '@agora/core';

export class ProposeSkillCandidateRequest extends createZodDto(
  zProposeSkillCandidateRequest,
) {}
export class ReviseSkillCandidateRequest extends createZodDto(
  zReviseSkillCandidateRequest,
) {}
export class ApproveSkillCandidateRequest extends createZodDto(
  zApproveSkillCandidateRequest,
) {}
export class RejectSkillCandidateRequest extends createZodDto(
  zRejectSkillCandidateRequest,
) {}
export class RequestSkillCandidateChangesRequest extends createZodDto(
  zRequestSkillCandidateChangesRequest,
) {}
export class SkillCandidateResponse extends createZodDto(
  zSkillCandidateResponse,
) {}
export class SkillCandidatePage extends createZodDto(zSkillCandidatePage) {}
export class SkillCandidateRevision extends createZodDto(
  zSkillCandidateRevision,
) {}
export class SkillCandidateRevisionList extends createZodDto(
  zSkillCandidateRevisionList,
) {}
export class SkillEvolutionSettings extends createZodDto(
  zSkillEvolutionSettings,
) {}
export class SkillEvolutionSettingsRequest extends createZodDto(
  zSkillEvolutionSettingsRequest,
) {}

/** `:organizationId`. */
export class CandidatesParams extends createZodDto(zListSkillCandidatesPath) {}
/** `?status=&skillId=&agentId=&limit=&cursor=`. */
export class ListSkillCandidatesQuery extends createZodDto(
  zListSkillCandidatesQuery,
) {}
/** `:organizationId` and `:candidateId`. */
export class CandidateParams extends createZodDto(zGetSkillCandidatePath) {}
/** `:organizationId`, `:candidateId` and `:revision`. */
export class CandidateRevisionParams extends createZodDto(
  zGetSkillCandidateRevisionPath,
) {}
/** `:organizationId`. */
export class SettingsParams extends createZodDto(
  zGetSkillEvolutionSettingsPath,
) {}

export class ExtractionsParams extends createZodDto(
  zListSkillExtractionsPath,
) {}
export class ExtractionParams extends createZodDto(zGetSkillExtractionPath) {}
export class ListSkillExtractionsQuery extends createZodDto(
  zListSkillExtractionsQuery,
) {}
export class SkillExtractionRequest extends createZodDto(
  zSkillExtractionRequest,
) {}
export class SkillExtraction extends createZodDto(zSkillExtraction) {}
export class SkillExtractionPage extends createZodDto(zSkillExtractionPage) {}
