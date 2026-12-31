// This file is generated from polis.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `agent-placement.changed`.
 */
export interface AgentPlacementChanged {
  agentId: string;
  departmentId: string | null;
  teamIds: string[];
}

/**
 * Payload of `department.archived`.
 */
export interface DepartmentArchived {
  departmentId: string;
}

/**
 * Payload of `department.created`.
 */
export interface DepartmentCreated {
  departmentId: string;
  slug: string;
}

/**
 * Payload of `department.updated`.
 */
export interface DepartmentUpdated {
  departmentId: string;
}

/**
 * Payload of `membership.granted`.
 */
export interface MembershipGranted {
  membershipId: string;
  principal: {
    /**
     * The principal's Pistis `sub`.
     */
    sub: string;
    sub_type: 'user' | 'service_account';
  };
  scope: {
    type: 'organization';
    organizationId: string;
  };
  /**
   * Each role once, highest first.
   *
   * @minItems 1
   */
  roles: ('owner' | 'admin' | 'member' | 'viewer')[];
}

/**
 * Payload of `membership.revoked`.
 */
export interface MembershipRevoked {
  membershipId: string;
  principal: {
    /**
     * The principal's Pistis `sub`.
     */
    sub: string;
    sub_type: 'user' | 'service_account';
  };
  scope: {
    type: 'organization';
    organizationId: string;
  };
}

/**
 * Payload of `membership.role-changed`.
 */
export interface MembershipRoleChanged {
  membershipId: string;
  principal: {
    /**
     * The principal's Pistis `sub`.
     */
    sub: string;
    sub_type: 'user' | 'service_account';
  };
  scope: {
    type: 'organization';
    organizationId: string;
  };
  /**
   * Each role once, highest first.
   *
   * @minItems 1
   */
  from: ('owner' | 'admin' | 'member' | 'viewer')[];
  /**
   * Each role once, highest first.
   *
   * @minItems 1
   */
  to: ('owner' | 'admin' | 'member' | 'viewer')[];
}

/**
 * Payload of `organization-export.cancelled`.
 */
export interface OrganizationExportCancelled {
  exportId: string;
  organizationId: string;
}

/**
 * Payload of `organization-export.downloaded`.
 */
export interface OrganizationExportDownloaded {
  exportId: string;
  organizationId: string;
  downloadedBy: string;
}

/**
 * Payload of `organization-export.expired`.
 */
export interface OrganizationExportExpired {
  exportId: string;
  organizationId: string;
}

/**
 * Payload of `organization-export.failed`.
 */
export interface OrganizationExportFailed {
  exportId: string;
  organizationId: string;
  requestedBy: string;
  reason: 'part-failed' | 'timed-out';
  /**
   * The services that failed or didn't answer.
   */
  services: string[];
}

/**
 * Payload of `organization-export.ready`.
 */
export interface OrganizationExportReady {
  exportId: string;
  organizationId: string;
  requestedBy: string;
  sizeBytes: number;
  expiresAt: string;
}

/**
 * Payload of `organization-export.requested`.
 */
export interface OrganizationExportRequested {
  exportId: string;
  organizationId: string;
  /**
   * The owner's Pistis `sub`.
   */
  requestedBy: string;
}

/**
 * Payload of `organization-settings.updated`.
 */
export interface OrganizationSettingsUpdated {
  organizationId: string;
  changed: ('invitations.requireVerifiedEmail' | 'security.requireMfa')[];
  invitations: {
    requireVerifiedEmail: boolean;
  };
  /**
   * Since 0.10.0 (`docs/mfa.md`, Requiring it); events from before it have none.
   */
  security?: {
    requireMfa: 'none' | 'admins' | 'everyone';
  };
}

/**
 * Payload of `organization.created`.
 */
export interface OrganizationCreated {
  organizationId: string;
  slug: string;
}

/**
 * Payload of `organization.deleted`.
 */
export interface OrganizationDeleted {
  organizationId: string;
}

/**
 * Payload of `organization.deletion-cancelled`.
 */
export interface OrganizationDeletionCancelled {
  organizationId: string;
  reason: string | null;
}

/**
 * Payload of `organization.deletion-requested`.
 */
export interface OrganizationDeletionRequested {
  organizationId: string;
  deleteAfter: string;
}

/**
 * Payload of `organization.reactivated`.
 */
export interface OrganizationReactivated {
  organizationId: string;
  reason: string | null;
}

/**
 * Payload of `organization.suspended`.
 */
export interface OrganizationSuspended {
  organizationId: string;
  reason: string | null;
}

/**
 * Payload of `person-account.deleted`.
 */
export interface PersonAccountDeleted {
  personId: string;
  userId: string;
}

/**
 * Payload of `person-invitation.accepted`.
 */
export interface PersonInvitationAccepted {
  invitationId: string;
  personId: string;
  userId: string;
  role: 'admin' | 'member' | 'viewer';
  invitedBy: string;
  /**
   * The membership granted; null when the user was a member already.
   */
  membershipId: string | null;
}

/**
 * Payload of `person-invitation.created`.
 */
export interface PersonInvitationCreated {
  invitationId: string;
  personId: string;
  role: 'admin' | 'member' | 'viewer';
  /**
   * The inviter's `sub`.
   */
  invitedBy: string;
  expiresAt: string;
}

/**
 * Payload of `person-invitation.expired`.
 */
export interface PersonInvitationExpired {
  invitationId: string;
  personId: string;
  invitedBy: string;
}

/**
 * Payload of `person-invitation.revoked`.
 */
export interface PersonInvitationRevoked {
  invitationId: string;
  personId: string;
  invitedBy: string;
  reason: 'revoked' | 'inviter_lost_access' | 'person_deleted';
}

/**
 * Payload of `person.created`.
 */
export interface PersonCreated {
  personId: string;
  /**
   * The linked Pistis user, if any.
   */
  userId: string | null;
  departmentIds: string[];
}

/**
 * Payload of `person.deleted`.
 */
export interface PersonDeleted {
  personId: string;
}

/**
 * Payload of `person.updated`.
 */
export interface PersonUpdated {
  personId: string;
  /**
   * The linked Pistis user, if any.
   */
  userId: string | null;
  departmentIds: string[];
}

/**
 * Payload of `project-membership.granted`.
 */
export interface ProjectMembershipGranted {
  membershipId: string;
  principal: {
    /**
     * The principal's Pistis `sub`.
     */
    sub: string;
    sub_type: 'user' | 'service_account';
  };
  scope: {
    type: 'project';
    organizationId: string;
    projectId: string;
  };
  role: 'approver' | 'editor' | 'viewer';
}

/**
 * Payload of `project-membership.revoked`.
 */
export interface ProjectMembershipRevoked {
  membershipId: string;
  principal: {
    /**
     * The principal's Pistis `sub`.
     */
    sub: string;
    sub_type: 'user' | 'service_account';
  };
  scope: {
    type: 'project';
    organizationId: string;
    projectId: string;
  };
}

/**
 * Payload of `project-membership.role-changed`.
 */
export interface ProjectMembershipRoleChanged {
  membershipId: string;
  principal: {
    /**
     * The principal's Pistis `sub`.
     */
    sub: string;
    sub_type: 'user' | 'service_account';
  };
  scope: {
    type: 'project';
    organizationId: string;
    projectId: string;
  };
  from: 'approver' | 'editor' | 'viewer';
  to: 'approver' | 'editor' | 'viewer';
}

/**
 * Payload of `project.archived`.
 */
export interface ProjectArchived {
  projectId: string;
}

/**
 * Payload of `project.created`.
 */
export interface ProjectCreated {
  projectId: string;
  /**
   * The department it was created in, if any.
   */
  departmentId: string | null;
}

/**
 * Payload of `project.deleted`.
 */
export interface ProjectDeleted {
  organizationId: string;
  projectId: string;
}

/**
 * Payload of `project.department-changed`.
 */
export interface ProjectDepartmentChanged {
  projectId: string;
  /**
   * The department it was in, if any.
   */
  from: string | null;
  /**
   * The department it's in now, if any.
   */
  to: string | null;
}

/**
 * Payload of `team-member.added`.
 */
export interface TeamMemberAdded {
  teamId: string;
  personId: string;
}

/**
 * Payload of `team-member.removed`.
 */
export interface TeamMemberRemoved {
  teamId: string;
  personId: string;
}

/**
 * Payload of `team.archived`.
 */
export interface TeamArchived {
  teamId: string;
  departmentIds: string[];
}

/**
 * Payload of `team.created`.
 */
export interface TeamCreated {
  teamId: string;
  departmentIds: string[];
}

/**
 * Payload of `team.updated`.
 */
export interface TeamUpdated {
  teamId: string;
  departmentIds: string[];
}

/** Every Polis event type, mapped to its payload. */
export interface PolisEventPayloads {
  'agent-placement.changed': AgentPlacementChanged;
  'department.archived': DepartmentArchived;
  'department.created': DepartmentCreated;
  'department.updated': DepartmentUpdated;
  'membership.granted': MembershipGranted;
  'membership.revoked': MembershipRevoked;
  'membership.role-changed': MembershipRoleChanged;
  'organization-export.cancelled': OrganizationExportCancelled;
  'organization-export.downloaded': OrganizationExportDownloaded;
  'organization-export.expired': OrganizationExportExpired;
  'organization-export.failed': OrganizationExportFailed;
  'organization-export.ready': OrganizationExportReady;
  'organization-export.requested': OrganizationExportRequested;
  'organization-settings.updated': OrganizationSettingsUpdated;
  'organization.created': OrganizationCreated;
  'organization.deleted': OrganizationDeleted;
  'organization.deletion-cancelled': OrganizationDeletionCancelled;
  'organization.deletion-requested': OrganizationDeletionRequested;
  'organization.reactivated': OrganizationReactivated;
  'organization.suspended': OrganizationSuspended;
  'person-account.deleted': PersonAccountDeleted;
  'person-invitation.accepted': PersonInvitationAccepted;
  'person-invitation.created': PersonInvitationCreated;
  'person-invitation.expired': PersonInvitationExpired;
  'person-invitation.revoked': PersonInvitationRevoked;
  'person.created': PersonCreated;
  'person.deleted': PersonDeleted;
  'person.updated': PersonUpdated;
  'project-membership.granted': ProjectMembershipGranted;
  'project-membership.revoked': ProjectMembershipRevoked;
  'project-membership.role-changed': ProjectMembershipRoleChanged;
  'project.archived': ProjectArchived;
  'project.created': ProjectCreated;
  'project.deleted': ProjectDeleted;
  'project.department-changed': ProjectDepartmentChanged;
  'team-member.added': TeamMemberAdded;
  'team-member.removed': TeamMemberRemoved;
  'team.archived': TeamArchived;
  'team.created': TeamCreated;
  'team.updated': TeamUpdated;
}

export type PolisEventType = keyof PolisEventPayloads;

/** Every Polis event type in the spec. */
export const POLIS_EVENT_TYPES = [
  'agent-placement.changed',
  'department.archived',
  'department.created',
  'department.updated',
  'membership.granted',
  'membership.revoked',
  'membership.role-changed',
  'organization-export.cancelled',
  'organization-export.downloaded',
  'organization-export.expired',
  'organization-export.failed',
  'organization-export.ready',
  'organization-export.requested',
  'organization-settings.updated',
  'organization.created',
  'organization.deleted',
  'organization.deletion-cancelled',
  'organization.deletion-requested',
  'organization.reactivated',
  'organization.suspended',
  'person-account.deleted',
  'person-invitation.accepted',
  'person-invitation.created',
  'person-invitation.expired',
  'person-invitation.revoked',
  'person.created',
  'person.deleted',
  'person.updated',
  'project-membership.granted',
  'project-membership.revoked',
  'project-membership.role-changed',
  'project.archived',
  'project.created',
  'project.deleted',
  'project.department-changed',
  'team-member.added',
  'team-member.removed',
  'team.archived',
  'team.created',
  'team.updated',
] as const satisfies readonly PolisEventType[];
