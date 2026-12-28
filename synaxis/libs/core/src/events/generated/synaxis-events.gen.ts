// This file is generated from synaxis.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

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

/** Every Synaxis event type, mapped to its payload. */
export interface SynaxisEventPayloads {
  'meeting-settings.changed': MeetingSettingsChanged;
  'meeting.cancelled': MeetingCancelled;
  'meeting.changed': MeetingChanged;
  'meeting.created': MeetingCreated;
  'meeting.ended': MeetingEnded;
  'meeting.participant-added': MeetingParticipantAdded;
  'meeting.participant-removed': MeetingParticipantRemoved;
  'meeting.started': MeetingStarted;
}

export type SynaxisEventType = keyof SynaxisEventPayloads;

/** Every Synaxis event type in the spec. */
export const SYNAXIS_EVENT_TYPES = [
  'meeting-settings.changed',
  'meeting.cancelled',
  'meeting.changed',
  'meeting.created',
  'meeting.ended',
  'meeting.participant-added',
  'meeting.participant-removed',
  'meeting.started',
] as const satisfies readonly SynaxisEventType[];
