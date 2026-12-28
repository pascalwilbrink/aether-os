import { createZodDto, zMeetingBotMedia } from '@proxenos/core';

export class MeetingBotMediaResponse extends createZodDto(zMeetingBotMedia) {}
