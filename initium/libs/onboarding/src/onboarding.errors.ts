import { DomainError, type ApiTypes } from '@initium/core';

/** A rule of the onboarding (409, with its code). */
export class OnboardingError extends DomainError {
  constructor(
    message: string,
    code: Exclude<ApiTypes.DomainErrorCode, 'ORGANIZATION_TOKEN_REQUIRED'>,
  ) {
    super(message, code);
  }
}
