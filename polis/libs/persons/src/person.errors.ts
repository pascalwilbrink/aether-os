import { DomainError } from '@polis/core';

export class PersonEmailTakenError extends DomainError {
  constructor(email: string) {
    super(
      `A person with the email address ${email} is already in this organization.`,
      'PERSON_EMAIL_TAKEN',
    );
  }
}

export class InvitationPendingError extends DomainError {
  constructor(personId: string) {
    super(
      `Person ${personId} has a pending invitation already.`,
      'INVITATION_PENDING',
    );
  }
}

export class InvitationNotPendingError extends DomainError {
  constructor(invitationId: string, status: string) {
    super(
      `Invitation ${invitationId} is ${status}, no longer pending.`,
      'INVITATION_NOT_PENDING',
    );
  }
}

export class PersonHasAccessError extends DomainError {
  constructor(personId: string) {
    super(
      `Person ${personId} is linked to a user who is a member already.`,
      'PERSON_HAS_ACCESS',
    );
  }
}
