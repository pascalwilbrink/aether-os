import { createZodDto, zInvitationRequest } from '@polis/core';

export class InvitationRequest extends createZodDto(zInvitationRequest) {}
