import { createZodDto, zInvitationSettings } from '@polis/core';

export class InvitationSettingsRequest extends createZodDto(
  zInvitationSettings,
) {}
