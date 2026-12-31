import { DomainError } from '@polis/core';

export class ExportInProgressError extends DomainError {
  constructor(organizationId: string) {
    super(
      `An export of organization ${organizationId} is already running.`,
      'EXPORT_IN_PROGRESS',
    );
  }
}

export class ExportNotReadyError extends DomainError {
  constructor(exportId: string) {
    super(`Export ${exportId} isn't ready to download.`, 'EXPORT_NOT_READY');
  }
}
