import {
  createZodDto,
  zBot,
  zBotList,
  zBotRequest,
  zLeaveMeetingBotPath,
  zListMeetingBotsPath,
} from '@synaxis/core';

export class BotRequest extends createZodDto(zBotRequest) {}
export class BotResponse extends createZodDto(zBot) {}
export class BotListResponse extends createZodDto(zBotList) {}
export class MeetingBotsParams extends createZodDto(zListMeetingBotsPath) {}
export class BotParams extends createZodDto(zLeaveMeetingBotPath) {}
