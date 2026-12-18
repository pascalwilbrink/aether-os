import type { EmailMessage } from './email-sender.js';
import type { NotificationEntity } from './notification.entities.js';

const escape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * A notification as an email (docs/notifications.md, Content): its title
 * and text, and one link, to Iris. Nothing in it acts by being opened.
 */
export function emailFor(
  notification: Pick<NotificationEntity, 'title' | 'body' | 'link'>,
  to: string,
  irisUrl: string,
): EmailMessage {
  const url = new URL(notification.link, irisUrl).toString();
  const footer =
    'You get this because of your role in Aether-os. Your inbox in Aether-os shows everything that concerns you.';
  return {
    to,
    subject: `[Aether-os] ${notification.title}`,
    text: `${notification.body}\n\nOpen in Aether-os: ${url}\n\n--\n${footer}\n`,
    html:
      `<p>${escape(notification.body)}</p>` +
      `<p><a href="${escape(url)}">Open in Aether-os</a></p>` +
      `<hr><p style="color:#71717a;font-size:12px">${escape(footer)}</p>`,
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
