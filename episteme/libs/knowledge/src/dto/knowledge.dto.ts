import {
  createZodDto,
  zCommentRequest,
  zConceptGraph,
  zConceptImportRequest,
  zConceptImportResponse,
  zConceptMissList,
  zConceptPage,
  zConceptResponse,
  zExportConceptsQuery,
  zGetConceptGraphQuery,
  zListConceptMissesQuery,
  zGetConceptPath,
  zListConceptsQuery,
  zDiffKnowledgeVersionsQuery,
  zGetKnowledgeResourcePath,
  zGetKnowledgeVersionPath,
  zKnowledgeAuditPage,
  zKnowledgeDecisionRequest,
  zKnowledgeResourceCreateRequest,
  zKnowledgeResourcePage,
  zKnowledgeResourceResponse,
  zKnowledgeResourceUpdateRequest,
  zKnowledgeReviewPage,
  zKnowledgeScopesRequest,
  zKnowledgeStewardsRequest,
  zKnowledgeVersionCreateRequest,
  zKnowledgeVersionDiff,
  zKnowledgeVersionPage,
  zKnowledgeVersionResponse,
  zKnowledgeVersionUpdateRequest,
  zListKnowledgeAuditQuery,
  zListKnowledgeResourcesPath,
  zListKnowledgeResourcesQuery,
  zReasonRequest,
  zKnowledgeReviewScheduleRequest,
  zKnowledgeSupersedeRequest,
  zKnowledgeRelationshipRequest,
  zKnowledgeRelationship,
  zKnowledgeRelationshipList,
  zKnowledgeDependents,
  zListKnowledgeRelationshipsQuery,
  zListKnowledgeDependentsQuery,
  zRemoveKnowledgeRelationshipPath,
  zKnowledgeAttachmentRequest,
  zKnowledgeAttachment,
  zKnowledgeAttachmentCreated,
  zKnowledgeAttachmentDownload,
  zDeleteKnowledgeAttachmentPath,
  zKnowledgeReindexRequest,
  zKnowledgeReindexResponse,
  zKnowledgeIndexingPage,
  zListKnowledgeIndexingQuery,
  zKnowledgeCategoryRequest,
  zKnowledgeCategory,
  zKnowledgeCategoryList,
  zUpdateKnowledgeCategoryPath,
  zKnowledgeTypeSchemaRequest,
  zKnowledgeTypeSchema,
  zKnowledgeTypeSchemaList,
  zSetKnowledgeTypeSchemaPath,
  zKnowledgeConvertRequest,
  zKnowledgeResourceAccess,
  zKnowledgeReadableRequest,
  zKnowledgeReadableResponse,
  zKnowledgeReviewRulesRequest,
  zKnowledgeReviewRules,
  zKnowledgeReviewRulesList,
  zSetKnowledgeReviewRulesPath,
} from '@episteme/core';

export class OrganizationParams extends createZodDto(
  zListKnowledgeResourcesPath,
) {}
export class ResourceParams extends createZodDto(zGetKnowledgeResourcePath) {}
export class VersionParams extends createZodDto(zGetKnowledgeVersionPath) {}
export class ListResourcesQuery extends createZodDto(
  zListKnowledgeResourcesQuery,
) {}
export class PageQuery extends createZodDto(zListKnowledgeAuditQuery) {}
export class DiffQuery extends createZodDto(zDiffKnowledgeVersionsQuery) {}

export class ResourceCreateRequest extends createZodDto(
  zKnowledgeResourceCreateRequest,
) {}
export class ResourceUpdateRequest extends createZodDto(
  zKnowledgeResourceUpdateRequest,
) {}
export class ScopesRequest extends createZodDto(zKnowledgeScopesRequest) {}
export class StewardsRequest extends createZodDto(zKnowledgeStewardsRequest) {}
export class ReasonRequest extends createZodDto(zReasonRequest) {}
export class CommentRequest extends createZodDto(zCommentRequest) {}
export class VersionCreateRequest extends createZodDto(
  zKnowledgeVersionCreateRequest,
) {}
export class VersionUpdateRequest extends createZodDto(
  zKnowledgeVersionUpdateRequest,
) {}
export class DecisionRequest extends createZodDto(zKnowledgeDecisionRequest) {}

export class ResourceResponse extends createZodDto(
  zKnowledgeResourceResponse,
) {}
export class ResourcePage extends createZodDto(zKnowledgeResourcePage) {}
export class VersionResponse extends createZodDto(zKnowledgeVersionResponse) {}
export class VersionPage extends createZodDto(zKnowledgeVersionPage) {}
export class VersionDiff extends createZodDto(zKnowledgeVersionDiff) {}
export class ReviewPage extends createZodDto(zKnowledgeReviewPage) {}
export class AuditPage extends createZodDto(zKnowledgeAuditPage) {}

export class ListConceptsQuery extends createZodDto(zListConceptsQuery) {}
export class ConceptParams extends createZodDto(zGetConceptPath) {}
export class ConceptPage extends createZodDto(zConceptPage) {}
export class ConceptResponse extends createZodDto(zConceptResponse) {}
export class ConceptGraphQuery extends createZodDto(zGetConceptGraphQuery) {}
export class ConceptGraph extends createZodDto(zConceptGraph) {}
export class ExportConceptsQuery extends createZodDto(zExportConceptsQuery) {}
export class ConceptImportRequest extends createZodDto(zConceptImportRequest) {}
export class ConceptImportResponse extends createZodDto(
  zConceptImportResponse,
) {}
export class ConceptMissesQuery extends createZodDto(zListConceptMissesQuery) {}
export class ConceptMissList extends createZodDto(zConceptMissList) {}

export class ReviewScheduleRequest extends createZodDto(
  zKnowledgeReviewScheduleRequest,
) {}
export class SupersedeRequest extends createZodDto(
  zKnowledgeSupersedeRequest,
) {}
export class RelationshipRequest extends createZodDto(
  zKnowledgeRelationshipRequest,
) {}
export class RelationshipResponse extends createZodDto(
  zKnowledgeRelationship,
) {}
export class RelationshipList extends createZodDto(
  zKnowledgeRelationshipList,
) {}
export class RelationshipsQuery extends createZodDto(
  zListKnowledgeRelationshipsQuery,
) {}
export class RelationshipParams extends createZodDto(
  zRemoveKnowledgeRelationshipPath,
) {}
export class DependentsQuery extends createZodDto(
  zListKnowledgeDependentsQuery,
) {}
export class Dependents extends createZodDto(zKnowledgeDependents) {}

export class AttachmentRequest extends createZodDto(
  zKnowledgeAttachmentRequest,
) {}
export class AttachmentParams extends createZodDto(
  zDeleteKnowledgeAttachmentPath,
) {}
export class AttachmentResponse extends createZodDto(zKnowledgeAttachment) {}
export class AttachmentCreated extends createZodDto(
  zKnowledgeAttachmentCreated,
) {}
export class AttachmentDownload extends createZodDto(
  zKnowledgeAttachmentDownload,
) {}

export class ReindexRequest extends createZodDto(zKnowledgeReindexRequest) {}
export class ReindexResponse extends createZodDto(zKnowledgeReindexResponse) {}
export class IndexingQuery extends createZodDto(zListKnowledgeIndexingQuery) {}
export class IndexingPage extends createZodDto(zKnowledgeIndexingPage) {}
export class CategoryRequest extends createZodDto(zKnowledgeCategoryRequest) {}
export class CategoryResponse extends createZodDto(zKnowledgeCategory) {}
export class CategoryList extends createZodDto(zKnowledgeCategoryList) {}
export class CategoryParams extends createZodDto(
  zUpdateKnowledgeCategoryPath,
) {}
export class TypeSchemaRequest extends createZodDto(
  zKnowledgeTypeSchemaRequest,
) {}
export class TypeSchemaResponse extends createZodDto(zKnowledgeTypeSchema) {}
export class TypeSchemaList extends createZodDto(zKnowledgeTypeSchemaList) {}
export class TypeSchemaParams extends createZodDto(
  zSetKnowledgeTypeSchemaPath,
) {}
export class ConvertRequest extends createZodDto(zKnowledgeConvertRequest) {}
export class AccessRequest extends createZodDto(zKnowledgeResourceAccess) {}
export class ReadableRequest extends createZodDto(zKnowledgeReadableRequest) {}
export class ReadableResponse extends createZodDto(
  zKnowledgeReadableResponse,
) {}
export class ReviewRulesRequest extends createZodDto(
  zKnowledgeReviewRulesRequest,
) {}
export class ReviewRulesResponse extends createZodDto(zKnowledgeReviewRules) {}
export class ReviewRulesList extends createZodDto(zKnowledgeReviewRulesList) {}
export class ReviewRulesParams extends createZodDto(
  zSetKnowledgeReviewRulesPath,
) {}
