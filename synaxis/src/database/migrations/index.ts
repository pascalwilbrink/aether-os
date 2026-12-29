import { Initial1798484042706 } from './1798484042706-Initial.js';
import { MeetingBots1798492273530 } from './1798492273530-MeetingBots.js';
import { MeetingConversations1798501100000 } from './1798501100000-MeetingConversations.js';
import { LiveTranscripts1798535700000 } from './1798535700000-LiveTranscripts.js';
import { MeetingRooms1798535800000 } from './1798535800000-MeetingRooms.js';
import { RoomRecordings1798550300000 } from './1798550300000-RoomRecordings.js';
import { RoomTranscriptions1798560000000 } from './1798560000000-RoomTranscriptions.js';

/** Every migration, in order (the CLI and the tests run them). */
export const migrations = [
  Initial1798484042706,
  MeetingBots1798492273530,
  MeetingConversations1798501100000,
  LiveTranscripts1798535700000,
  MeetingRooms1798535800000,
  RoomRecordings1798550300000,
  RoomTranscriptions1798560000000,
];
