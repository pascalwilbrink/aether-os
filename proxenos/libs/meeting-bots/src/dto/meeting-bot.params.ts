import { z } from 'zod';

import { createZodDto } from '@proxenos/core';

export class OrganizationParams extends createZodDto(
  z.object({ organizationId: z.uuid() }),
) {}

export class MeetingBotParams extends createZodDto(
  z.object({ organizationId: z.uuid(), botId: z.uuid() }),
) {}
