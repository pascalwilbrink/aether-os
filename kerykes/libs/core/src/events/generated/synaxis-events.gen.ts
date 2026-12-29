// This file is generated from synaxis.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `bot.failed`.
 */
export interface BotFailed {
  meetingId: string;
  botId: string;
  channelId: string;
  /**
   * The meeting's organizer (a `sub`), who is told when it fails.
   */
  organizerId: string;
  status:
    | 'requested'
    | 'dispatching'
    | 'joining'
    | 'waiting_room'
    | 'in_call'
    | 'left'
    | 'failed'
    | 'cancelled';
  provider: string | null;
  failureReason:
    | 'not_admitted'
    | 'meeting_not_found'
    | 'provider_refused'
    | 'provider_unavailable'
    | 'timeout'
    | 'removed'
    | null;
  capabilities: (
    'record_audio' | 'record_video' | 'transcribe' | 'live_transcript'
  )[];
}

/**
 * Payload of `bot.joined`.
 */
export interface BotJoined {
  meetingId: string;
  botId: string;
  channelId: string;
  /**
   * The meeting's organizer (a `sub`), who is told when it fails.
   */
  organizerId: string;
  status:
    | 'requested'
    | 'dispatching'
    | 'joining'
    | 'waiting_room'
    | 'in_call'
    | 'left'
    | 'failed'
    | 'cancelled';
  provider: string | null;
  failureReason:
    | 'not_admitted'
    | 'meeting_not_found'
    | 'provider_refused'
    | 'provider_unavailable'
    | 'timeout'
    | 'removed'
    | null;
  capabilities: (
    'record_audio' | 'record_video' | 'transcribe' | 'live_transcript'
  )[];
}

/**
 * Payload of `bot.left`.
 */
export interface BotLeft {
  meetingId: string;
  botId: string;
  channelId: string;
  /**
   * The meeting's organizer (a `sub`), who is told when it fails.
   */
  organizerId: string;
  status:
    | 'requested'
    | 'dispatching'
    | 'joining'
    | 'waiting_room'
    | 'in_call'
    | 'left'
    | 'failed'
    | 'cancelled';
  provider: string | null;
  failureReason:
    | 'not_admitted'
    | 'meeting_not_found'
    | 'provider_refused'
    | 'provider_unavailable'
    | 'timeout'
    | 'removed'
    | null;
  capabilities: (
    'record_audio' | 'record_video' | 'transcribe' | 'live_transcript'
  )[];
}

/**
 * Payload of `bot.requested`.
 */
export interface BotRequested {
  meetingId: string;
  botId: string;
  channelId: string;
  /**
   * The meeting's organizer (a `sub`), who is told when it fails.
   */
  organizerId: string;
  status:
    | 'requested'
    | 'dispatching'
    | 'joining'
    | 'waiting_room'
    | 'in_call'
    | 'left'
    | 'failed'
    | 'cancelled';
  provider: string | null;
  failureReason:
    | 'not_admitted'
    | 'meeting_not_found'
    | 'provider_refused'
    | 'provider_unavailable'
    | 'timeout'
    | 'removed'
    | null;
  capabilities: (
    'record_audio' | 'record_video' | 'transcribe' | 'live_transcript'
  )[];
}

/**
 * Payload of `meeting-settings.changed`.
 */
export interface MeetingSettingsChanged {
  maxRetention: 'transcript' | 'audio' | 'video';
  externalParticipants: boolean;
}

/**
 * Payload of `meeting.cancelled`.
 */
export interface MeetingCancelled {
  meetingId: string;
  projectId: string | null;
  departmentId: string | null;
  teamId: string | null;
  title: string;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  scheduledStart: string | null;
  scheduledEnd: string | null;
  startedAt: string | null;
  endedAt: string | null;
  retention: 'transcript' | 'audio' | 'video';
  /**
   * How many participants (not removed).
   */
  participants: number;
  /**
   * How many channels.
   */
  channels: number;
}

/**
 * Payload of `meeting.changed`.
 */
export interface MeetingChanged {
  meetingId: string;
  projectId: string | null;
  departmentId: string | null;
  teamId: string | null;
  title: string;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  scheduledStart: string | null;
  scheduledEnd: string | null;
  startedAt: string | null;
  endedAt: string | null;
  retention: 'transcript' | 'audio' | 'video';
  /**
   * How many participants (not removed).
   */
  participants: number;
  /**
   * How many channels.
   */
  channels: number;
}

/**
 * Payload of `meeting.created`.
 */
export interface MeetingCreated {
  meetingId: string;
  projectId: string | null;
  departmentId: string | null;
  teamId: string | null;
  title: string;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  scheduledStart: string | null;
  scheduledEnd: string | null;
  startedAt: string | null;
  endedAt: string | null;
  retention: 'transcript' | 'audio' | 'video';
  /**
   * How many participants (not removed).
   */
  participants: number;
  /**
   * How many channels.
   */
  channels: number;
}

/**
 * Payload of `meeting.ended`.
 */
export interface MeetingEnded {
  meetingId: string;
  projectId: string | null;
  departmentId: string | null;
  teamId: string | null;
  title: string;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  scheduledStart: string | null;
  scheduledEnd: string | null;
  startedAt: string | null;
  endedAt: string | null;
  retention: 'transcript' | 'audio' | 'video';
  /**
   * How many participants (not removed).
   */
  participants: number;
  /**
   * How many channels.
   */
  channels: number;
}

/**
 * Payload of `meeting.participant-added`.
 */
export interface MeetingParticipantAdded {
  meetingId: string;
  participantId: string;
  kind: 'person' | 'guest' | 'agent' | 'council';
  role: 'organizer' | 'attendee' | 'observer' | 'assistant' | 'notetaker';
  personId: string | null;
  /**
   * A person's Pistis `sub`, when linked.
   */
  subject: string | null;
  agentId: string | null;
  councilId: string | null;
}

/**
 * Payload of `meeting.participant-removed`.
 */
export interface MeetingParticipantRemoved {
  meetingId: string;
  participantId: string;
  kind: 'person' | 'guest' | 'agent' | 'council';
  role: 'organizer' | 'attendee' | 'observer' | 'assistant' | 'notetaker';
  personId: string | null;
  /**
   * A person's Pistis `sub`, when linked.
   */
  subject: string | null;
  agentId: string | null;
  councilId: string | null;
}

/**
 * Payload of `meeting.started`.
 */
export interface MeetingStarted {
  meetingId: string;
  projectId: string | null;
  departmentId: string | null;
  teamId: string | null;
  title: string;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  scheduledStart: string | null;
  scheduledEnd: string | null;
  startedAt: string | null;
  endedAt: string | null;
  retention: 'transcript' | 'audio' | 'video';
  /**
   * How many participants (not removed).
   */
  participants: number;
  /**
   * How many channels.
   */
  channels: number;
}

/**
 * Payload of `recording.available`.
 */
export interface RecordingAvailable {
  meetingId: string;
  recordingId: string;
  channelId: string;
  botId: string | null;
  medium: 'audio' | 'video';
  status: 'processing' | 'available' | 'failed' | 'deleted';
  fileId: string | null;
  sizeBytes: number | null;
}

/**
 * Payload of `recording.deleted`.
 */
export interface RecordingDeleted {
  meetingId: string;
  recordingId: string;
  channelId: string;
  botId: string | null;
  medium: 'audio' | 'video';
  status: 'processing' | 'available' | 'failed' | 'deleted';
  fileId: string | null;
  sizeBytes: number | null;
}

/**
 * Payload of `transcript.finalized`.
 */
export interface TranscriptFinalized {
  meetingId: string;
  transcriptId: string;
  channelId: string;
  medium: 'external_call' | 'aether_room' | 'aether_text';
  councilTookPart: boolean;
  language: string | null;
  speakers: number;
  speakersMapped: number;
  segments: number;
}

/** Every Synaxis event type, mapped to its payload. */
export interface SynaxisEventPayloads {
  'bot.failed': BotFailed;
  'bot.joined': BotJoined;
  'bot.left': BotLeft;
  'bot.requested': BotRequested;
  'meeting-settings.changed': MeetingSettingsChanged;
  'meeting.cancelled': MeetingCancelled;
  'meeting.changed': MeetingChanged;
  'meeting.created': MeetingCreated;
  'meeting.ended': MeetingEnded;
  'meeting.participant-added': MeetingParticipantAdded;
  'meeting.participant-removed': MeetingParticipantRemoved;
  'meeting.started': MeetingStarted;
  'recording.available': RecordingAvailable;
  'recording.deleted': RecordingDeleted;
  'transcript.finalized': TranscriptFinalized;
}

export type SynaxisEventType = keyof SynaxisEventPayloads;

/** Every Synaxis event type in the spec. */
export const SYNAXIS_EVENT_TYPES = [
  'bot.failed',
  'bot.joined',
  'bot.left',
  'bot.requested',
  'meeting-settings.changed',
  'meeting.cancelled',
  'meeting.changed',
  'meeting.created',
  'meeting.ended',
  'meeting.participant-added',
  'meeting.participant-removed',
  'meeting.started',
  'recording.available',
  'recording.deleted',
  'transcript.finalized',
] as const satisfies readonly SynaxisEventType[];
