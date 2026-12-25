import {
  createZodDto,
  zComposeVersionPath,
  zCompositionResponse,
  zRenderRequest,
} from '@archeion/core';

/** `:organizationId`. */
export class CompositionParams extends createZodDto(zComposeVersionPath) {}
export class RenderRequest extends createZodDto(zRenderRequest) {}
export class CompositionResponse extends createZodDto(zCompositionResponse) {}
