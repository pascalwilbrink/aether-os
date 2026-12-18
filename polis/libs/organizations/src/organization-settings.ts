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
}

/** The invitation settings with their defaults filled in. */
export function invitationSettingsOf(settings: OrganizationSettings): {
  requireVerifiedEmail: boolean;
} {
  return {
    requireVerifiedEmail: settings.invitations?.requireVerifiedEmail ?? true,
  };
}
