import type { components } from "./api/generated/kerykes-api";

type Notification = components["schemas"]["NotificationResponse"];
type NotificationType = components["schemas"]["NotificationType"];

/** What each kind is about, in a word or two (the inbox's label). */
export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  review_requested: "Review",
  task_failed: "Failed",
  task_succeeded: "Finished",
  task_paused: "Paused",
  budget_threshold: "Budget",
  membership_granted: "Access",
  plan_review_requested: "Plan",
  work_assigned: "Work",
  work_review_requested: "Review",
  workflow_approval_requested: "Approval",
  invitation_accepted: "Invitation",
  invitation_expired: "Invitation",
  knowledge_review_due: "Knowledge",
  knowledge_expired: "Knowledge",
  knowledge_indexing_failed: "Knowledge",
  plan_application_stopped: "Plan",
  catalog_share_offered: "Catalog",
  person_account_deleted: "People",
  organization_deletion_requested: "Organization",
  agent_regression: "Agent",
  skill_candidate_ready: "Skill",
  skill_signal_declined: "Skill",
  meeting_bot_failed: "Meeting",
  organization_export_ready: "Organization",
  organization_export_failed: "Organization",
};

const SAFE_PATH = /^\/orgs\/[0-9a-f-]{36}(\/[A-Za-z0-9-]+)*(#[a-z-]+)?$/;

/**
 * Where opening a notification goes: its link when it's a page of this
 * organization in Iris, else the organization's home. Never anywhere else,
 * so a stored link can't send anyone off-site.
 */
export function notificationHref(
  notification: Pick<Notification, "link">,
  organizationId: string,
): string {
  const { link } = notification;
  return SAFE_PATH.test(link) &&
    (link === `/orgs/${organizationId}` ||
      link.startsWith(`/orgs/${organizationId}/`) ||
      link.startsWith(`/orgs/${organizationId}#`))
    ? link
    : `/orgs/${organizationId}`;
}

/** The count on the inbox link: none at zero, `99+` past 99. */
export function unreadBadge(count: number): string | null {
  if (count <= 0) return null;
  return count > 99 ? "99+" : String(count);
}

/** The inbox's filter from `?show=`: only unread ones unless `all`. */
export function inboxFilter(
  show: string | string[] | undefined,
): "unread" | "all" {
  return show === "all" ? "all" : "unread";
}

type EmailDelivery = components["schemas"]["EmailDelivery"];
type PushDelivery = components["schemas"]["PushDelivery"];
type SetPreferences =
  components["schemas"]["SetNotificationPreferencesRequest"];

/** Each type, in a sentence, for the preferences page. */
export const NOTIFICATION_TYPE_DESCRIPTIONS: Record<NotificationType, string> =
  {
    review_requested: "A task's drafts wait for your review",
    task_failed: "A task you started failed",
    task_succeeded: "A task you started finished",
    task_paused: "A task paused because a budget ran out",
    budget_threshold: "A budget is nearly used",
    membership_granted:
      "You were given access to the organization or a project",
    plan_review_requested: "A council's plan waits for you",
    work_assigned: "You were assigned work",
    work_review_requested: "Work waits for your review",
    workflow_approval_requested: "A workflow waits for an approval",
    invitation_accepted: "Someone you invited joined",
    invitation_expired: "An invitation of yours expired",
    knowledge_review_due: "Knowledge you own is due for review",
    knowledge_expired: "Knowledge you own expired",
    knowledge_indexing_failed: "Knowledge you own couldn't be indexed",
    plan_application_stopped: "A provisioning plan you applied stopped",
    catalog_share_offered:
      "A template or starter kit another organization offered yours",
    person_account_deleted:
      "Someone in your organization deleted their account",
    organization_deletion_requested: "Your organization is being deleted",
    agent_regression: "An agent's new version doing worse than the one before",
    skill_candidate_ready: "A skill candidate waiting for your decision",
    skill_signal_declined:
      "A signal from outcomes your skill evolution settings left alone",
    meeting_bot_failed: "Your meeting's notes bot didn't make it in",
    organization_export_ready:
      "An export of the organization you asked for is ready",
    organization_export_failed:
      "An export of the organization you asked for failed",
  };

/** Every type, in the contract's order. */
export const NOTIFICATION_TYPES = Object.keys(
  NOTIFICATION_TYPE_DESCRIPTIONS,
) as NotificationType[];

export const EMAIL_DELIVERIES: { value: EmailDelivery; label: string }[] = [
  { value: "default", label: "As Aether-os decides" },
  { value: "immediate", label: "Email at once" },
  { value: "digest", label: "In the daily digest" },
  { value: "off", label: "Inbox only" },
];

export const PUSH_DELIVERIES: { value: PushDelivery; label: string }[] = [
  { value: "default", label: "As Aether-os decides" },
  { value: "immediate", label: "Push at once" },
  { value: "off", label: "Don't push" },
];

/**
 * The preferences form as Kerykes's request: `email:<type>` and
 * `push:<type>` for each type (anything unknown is `default`), `digestHour`
 * and `timeZone`.
 */
export function preferencesFromForm(
  form: FormData,
  types: readonly NotificationType[],
): SetPreferences {
  const deliveries = new Set(EMAIL_DELIVERIES.map((entry) => entry.value));
  const pushes = new Set(PUSH_DELIVERIES.map((entry) => entry.value));
  const rawHour = form.get("digestHour");
  const hour = rawHour === null || rawHour === "" ? NaN : Number(rawHour);
  const timeZone = String(form.get("timeZone") ?? "").trim();
  return {
    email: types.map((type) => {
      const value = String(form.get(`email:${type}`) ?? "default");
      return {
        type,
        delivery: deliveries.has(value as EmailDelivery)
          ? (value as EmailDelivery)
          : "default",
      };
    }),
    push: types.map((type) => {
      const value = String(form.get(`push:${type}`) ?? "default");
      return {
        type,
        delivery: pushes.has(value as PushDelivery)
          ? (value as PushDelivery)
          : "default",
      };
    }),
    digestHour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 8,
    timeZone: timeZone || "UTC",
  };
}
