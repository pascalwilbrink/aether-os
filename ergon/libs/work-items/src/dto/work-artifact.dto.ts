import {
  createZodDto,
  zUnlinkWorkArtifactPath,
  zWorkArtifactLinkList,
  zWorkArtifactLinkRequest,
  zWorkArtifactLinkResponse,
} from '@ergon/core';

export class WorkArtifactLinkRequest extends createZodDto(
  zWorkArtifactLinkRequest,
) {}
export class WorkArtifactLinkResponse extends createZodDto(
  zWorkArtifactLinkResponse,
) {}
export class WorkArtifactLinkList extends createZodDto(zWorkArtifactLinkList) {}
export class ArtifactLinkParams extends createZodDto(zUnlinkWorkArtifactPath) {}
