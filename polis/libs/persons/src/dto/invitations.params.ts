import { createZodDto, zListInvitationsPath } from '@polis/core';

export class InvitationsParams extends createZodDto(zListInvitationsPath) {}
