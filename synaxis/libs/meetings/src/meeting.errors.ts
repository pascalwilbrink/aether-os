import { DomainError } from '@synaxis/core';

export class MeetingInvalidTransitionError extends DomainError {
  constructor(status: string, action: string) {
    super(
      `A meeting that is ${status} can't be moved with ${action}.`,
      'MEETING_INVALID_TRANSITION',
    );
  }
}

export class MeetingClosedError extends DomainError {
  constructor(meetingId: string) {
    super(
      `Meeting ${meetingId} has ended or was cancelled: it changes no more.`,
      'MEETING_CLOSED',
    );
  }
}

export class MeetingRetentionExceededError extends DomainError {
  constructor(wanted: string, allowed: string) {
    super(
      `The organization keeps at most the ${allowed} of a meeting, not its ${wanted}.`,
      'MEETING_RETENTION_EXCEEDED',
    );
  }
}

export class MeetingExternalNotAllowedError extends DomainError {
  constructor() {
    super(
      "The organization's settings don't allow guests from outside it.",
      'MEETING_EXTERNAL_NOT_ALLOWED',
    );
  }
}

export class MeetingParticipantInvalidError extends DomainError {
  constructor(detail: string) {
    super(detail, 'MEETING_PARTICIPANT_INVALID');
  }
}

export class MeetingChannelInvalidError extends DomainError {
  constructor(detail: string) {
    super(detail, 'MEETING_CHANNEL_INVALID');
  }
}

export class MeetingLimitError extends DomainError {
  constructor(what: string, limit: number) {
    super(`A meeting has at most ${limit} ${what}.`, 'MEETING_LIMIT');
  }
}
