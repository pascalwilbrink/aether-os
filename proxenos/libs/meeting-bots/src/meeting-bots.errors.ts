import { DomainError } from '@proxenos/core';

export class MeetingProviderNotConnectedError extends DomainError {
  constructor(organizationId: string) {
    super(
      `Organization ${organizationId} hasn't connected Recall.ai.`,
      'MEETING_PROVIDER_NOT_CONNECTED',
    );
  }
}

export class MeetingProviderRefusedError extends DomainError {
  constructor(detail: string) {
    super(detail, 'MEETING_PROVIDER_REFUSED');
  }
}

export class RecallKeyRefusedError extends DomainError {
  constructor() {
    super(
      "Recall.ai refused the key: check it and the region it's for.",
      'RECALL_KEY_REFUSED',
    );
  }
}
