import { createZodDto, zGetPersonInvitationPath } from '@polis/core';

export class PersonInvitationParams extends createZodDto(
  zGetPersonInvitationPath,
) {}
