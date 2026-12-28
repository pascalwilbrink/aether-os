import { createZodDto, zMeetingBot } from '@proxenos/core';

export class MeetingBotResponse extends createZodDto(zMeetingBot) {}
