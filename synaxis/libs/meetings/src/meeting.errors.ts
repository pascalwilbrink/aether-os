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

export class MeetingProviderUnavailableError extends DomainError {
  constructor(detail: string) {
    super(detail, 'MEETING_PROVIDER_UNAVAILABLE');
  }
}

export class BotAlreadyActiveError extends DomainError {
  constructor(channelId: string) {
    super(
      `A notes bot is already on its way to, or in, call ${channelId}.`,
      'BOT_ALREADY_ACTIVE',
    );
  }
}

export class RecordingNotAvailableError extends DomainError {
  constructor(recordingId: string) {
    super(
      `Recording ${recordingId} has no file to download.`,
      'RECORDING_NOT_AVAILABLE',
    );
  }
}

export class SpeakerParticipantInvalidError extends DomainError {
  constructor(participantId: string) {
    super(
      `${participantId} is not one of the meeting's participants.`,
      'SPEAKER_PARTICIPANT_INVALID',
    );
  }
}

export class MeetingConversationInvalidError extends DomainError {
  constructor(detail: string) {
    super(detail, 'MEETING_CONVERSATION_INVALID');
  }
}

export class MeetingLiveTranscriptUnavailableError extends DomainError {
  constructor() {
    super(
      "Live transcripts need Synaxis's public address for the provider to send them to (SYNAXIS_PUBLIC_URL); ask whoever runs Aether-os.",
      'MEETING_LIVE_TRANSCRIPT_UNAVAILABLE',
    );
  }
}

export class MeetingNotParticipantError extends DomainError {
  constructor() {
    super(
      'Only a person taking part in the meeting joins its room, with their own sign-in.',
      'MEETING_NOT_PARTICIPANT',
    );
  }
}
