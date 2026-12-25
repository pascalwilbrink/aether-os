import type { EmailMessage } from './email-sender.js';
import type { NotificationEntity } from './notification.entities.js';

const escape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Where the recipient changes how they're emailed, in Iris. */
export const preferencesUrl = (organizationId: string, irisUrl: string) =>
  new URL(
    `/orgs/${organizationId}/notifications/preferences`,
    irisUrl,
  ).toString();

const footerFor = (organizationId: string, irisUrl: string) => {
  const text =
    'You get this because of your role in Aether-os. Your inbox in Aether-os shows everything that concerns you.';
  const url = preferencesUrl(organizationId, irisUrl);
  return {
    text: `${text}\nChoose which emails you get, and when: ${url}`,
    html: `<hr><p style="color:#71717a;font-size:12px">${escape(text)} <a href="${escape(url)}">Choose which emails you get, and when</a>.</p>`,
  };
};

/**
 * A notification as an email (docs/notifications.md, Content): its title
 * and text, one link to Iris, and one to the recipient's preferences.
 * Nothing in it acts by being opened.
 */
export function emailFor(
  notification: Pick<
    NotificationEntity,
    'organizationId' | 'title' | 'body' | 'link'
  >,
  to: string,
  irisUrl: string,
): EmailMessage {
  const url = new URL(notification.link, irisUrl).toString();
  const footer = footerFor(notification.organizationId, irisUrl);
  return {
    to,
    subject: `[Aether-os] ${notification.title}`,
    text: `${notification.body}\n\nOpen in Aether-os: ${url}\n\n--\n${footer.text}\n`,
    html:
      `<p>${escape(notification.body)}</p>` +
      `<p><a href="${escape(url)}">Open in Aether-os</a></p>` +
      footer.html,
  };
}

/**
 * A recipient's daily digest (docs/notifications.md, Preferences): the
 * notifications gathered since the last, oldest first, each its title and
 * link, as in their inbox; the organization's name when Polis gave it.
 */
export function digestEmailFor(
  organizationId: string,
  organizationName: string | null,
  notifications: Pick<NotificationEntity, 'title' | 'body' | 'link'>[],
  to: string,
  irisUrl: string,
): EmailMessage {
  const where = organizationName ?? 'your organization';
  const count = notifications.length;
  const intro = `${count} ${count === 1 ? 'notification' : 'notifications'} in ${where} since your last digest.`;
  const items = notifications.map((notification) => ({
    title: notification.title,
    body: notification.body,
    url: new URL(notification.link, irisUrl).toString(),
  }));
  const footer = footerFor(organizationId, irisUrl);
  return {
    to,
    subject: `[Aether-os] Your daily digest: ${count} in ${where}`,
    text:
      `${intro}\n\n` +
      items
        .map((item) => `- ${item.title}\n  ${item.body}\n  ${item.url}`)
        .join('\n\n') +
      `\n\n--\n${footer.text}\n`,
    html:
      `<p>${escape(intro)}</p><ul>` +
      items
        .map(
          (item) =>
            `<li><a href="${escape(item.url)}">${escape(item.title)}</a><br>${escape(item.body)}</li>`,
        )
        .join('') +
      '</ul>' +
      footer.html,
  };
}

const ROLE_WORDS: Record<string, string> = {
  admin: 'an admin',
  member: 'a member',
  viewer: 'a viewer',
};

/**
 * The email inviting a person into an organization (`../docs/invitations.md`):
 * the organization's name, the role, how to join and until when, and one
 * link, to Iris. Nothing in it acts by being opened, and it names no one.
 */
export function invitationEmailFor(
  invitation: { role: string; expiresAt: Date },
  to: string,
  organizationName: string | null,
  irisUrl: string,
): EmailMessage {
  const organization = organizationName ?? 'an organization';
  const role = ROLE_WORDS[invitation.role] ?? invitation.role;
  const url = new URL('/', irisUrl).toString();
  const expires = invitation.expiresAt.toISOString().slice(0, 10);
  const lines = [
    `You've been invited to join ${organization} on Aether-os as ${role}.`,
    `To join, sign in to Aether-os with this email address (${to}), through a sign-in that has verified it. The invitation expires on ${expires}.`,
  ];
  const footer =
    "If you didn't expect this invitation, you can ignore this email.";
  return {
    to,
    subject: `[Aether-os] You're invited to join ${organization}`,
    text: `${lines.join('\n\n')}\n\nSign in to Aether-os: ${url}\n\n--\n${footer}\n`,
    html:
      lines.map((line) => `<p>${escape(line)}</p>`).join('') +
      `<p><a href="${escape(url)}">Sign in to Aether-os</a></p>` +
      `<hr><p style="color:#71717a;font-size:12px">${escape(footer)}</p>`,
  };
}
