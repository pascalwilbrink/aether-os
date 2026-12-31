import type { ApiTypes } from '@polis/core';

export type OrganizationExportView = ApiTypes.OrganizationExportResponse;

/** A file of a ready export, before its signed URL is asked for. */
export interface OrganizationExportFileView {
  /** Null for the manifest. */
  service: string | null;
  fileId: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
}
