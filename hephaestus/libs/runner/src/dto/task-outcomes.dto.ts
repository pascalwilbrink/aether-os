import {
  createZodDto,
  zAnnounceTaskOutcomesQuery,
  zTaskOutcomeAnnouncementResponse,
} from '@hephaestus/core';

export class AnnounceTaskOutcomesQuery extends createZodDto(
  zAnnounceTaskOutcomesQuery,
) {}
export class TaskOutcomeAnnouncementResponse extends createZodDto(
  zTaskOutcomeAnnouncementResponse,
) {}
