import {
  createZodDto,
  zComposeVersionPath,
  zCompositionResponse,
  zRenderRequest,
  zRenderVersionQuery,
} from '@archeion/core';

/** `:organizationId`. */
export class CompositionParams extends createZodDto(zComposeVersionPath) {}
export class RenderQuery extends createZodDto(zRenderVersionQuery) {}
export class RenderRequest extends createZodDto(zRenderRequest) {}
export class CompositionResponse extends createZodDto(zCompositionResponse) {}
