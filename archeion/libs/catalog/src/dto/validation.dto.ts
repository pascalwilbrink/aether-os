import {
  createZodDto,
  zPackageDownload,
  zPackageRequest,
  zValidatePackagePath,
  zValidationResponse,
} from '@archeion/core';

/** `:organizationId`. */
export class ValidationParams extends createZodDto(zValidatePackagePath) {}
export class ValidationRequest extends createZodDto(zPackageRequest) {}
export class ValidationResponse extends createZodDto(zValidationResponse) {}
export class PackageDownloadResponse extends createZodDto(zPackageDownload) {}
