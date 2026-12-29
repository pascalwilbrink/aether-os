import {
  createZodDto,
  zAddMeetingChannelPath,
  zAddMeetingParticipantPath,
  zChannelRequest,
  zGetMeetingPath,
  zJoinMeetingRoomPath,
  zRoomJoin,
  zGetMeetingSettingsPath,
  zListMeetingsPath,
  zListMeetingsQuery,
  zMeeting,
  zMeetingPage,
  zMeetingRequest,
  zMeetingSettings,
  zMeetingSettingsRequest,
  zMeetingTransitionRequest,
  zMeetingUpdate,
  zParticipantRequest,
  zParticipantUpdate,
  zRemoveMeetingChannelPath,
  zRemoveMeetingParticipantPath,
} from '@synaxis/core';

export class MeetingRequest extends createZodDto(zMeetingRequest) {}
export class MeetingUpdate extends createZodDto(zMeetingUpdate) {}
export class MeetingTransitionRequest extends createZodDto(
  zMeetingTransitionRequest,
) {}
export class MeetingResponse extends createZodDto(zMeeting) {}
export class MeetingPage extends createZodDto(zMeetingPage) {}
export class OrganizationParams extends createZodDto(zListMeetingsPath) {}
export class ListMeetingsQuery extends createZodDto(zListMeetingsQuery) {}
export class MeetingParams extends createZodDto(zGetMeetingPath) {}
export class ParticipantRequest extends createZodDto(zParticipantRequest) {}
export class ParticipantUpdate extends createZodDto(zParticipantUpdate) {}
export class MeetingParticipantsParams extends createZodDto(
  zAddMeetingParticipantPath,
) {}
export class ParticipantParams extends createZodDto(
  zRemoveMeetingParticipantPath,
) {}
export class ChannelRequest extends createZodDto(zChannelRequest) {}
export class MeetingChannelsParams extends createZodDto(
  zAddMeetingChannelPath,
) {}
export class ChannelParams extends createZodDto(zRemoveMeetingChannelPath) {}
export class SettingsParams extends createZodDto(zGetMeetingSettingsPath) {}
export class MeetingSettingsRequest extends createZodDto(
  zMeetingSettingsRequest,
) {}
export class MeetingSettingsResponse extends createZodDto(zMeetingSettings) {}

export class JoinRoomParams extends createZodDto(zJoinMeetingRoomPath) {}
export class RoomJoinResponse extends createZodDto(zRoomJoin) {}
