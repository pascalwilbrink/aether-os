/**
 * An organization's settings, as stored (`organizations.settings`): keys an
 * owner changed; anything missing has its default.
 */
export interface OrganizationSettings {
  invitations?: {
    /**
     * Apply invitations only to users whose email address is verified
     * (`../docs/invitations.md`). On by default; only owners turn it off.
     */
    requireVerifiedEmail?: boolean;
  };
  security?: {
    /** Whose sign-ins need a second factor (`../docs/mfa.md`, Requiring it); `none` by default. */
    requireMfa?: RequireMfa;
  };
}

/** Whose sign-ins to the organization need a second factor. */
export type RequireMfa = 'none' | 'admins' | 'everyone';

/** The security settings with their defaults filled in. */
export function securitySettingsOf(settings: OrganizationSettings): {
  requireMfa: RequireMfa;
} {
  return { requireMfa: settings.security?.requireMfa ?? 'none' };
}

/** The invitation settings with their defaults filled in. */
export function invitationSettingsOf(settings: OrganizationSettings): {
  requireVerifiedEmail: boolean;
} {
  return {
    requireVerifiedEmail: settings.invitations?.requireVerifiedEmail ?? true,
  };
}
