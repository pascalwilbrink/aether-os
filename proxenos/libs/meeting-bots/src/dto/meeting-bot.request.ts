import { createZodDto, zMeetingBotRequest } from '@proxenos/core';

export class MeetingBotRequestBody extends createZodDto(zMeetingBotRequest) {}
