import {
  createZodDto,
  zImageTextRequest,
  zImageTextResponse,
  zReadImageTextPath,
} from '@pylon/core';

/** `:organizationId` and `:projectId`. */
export class ImageTextParams extends createZodDto(zReadImageTextPath) {}

export class ImageTextRequest extends createZodDto(zImageTextRequest) {}

export class ImageTextResponse extends createZodDto(zImageTextResponse) {}
