import type {
  PushMessage,
  PushResult,
  PushSender,
} from '@kerykes/notifications';

/**
 * Keeps what would have been pushed; `answers` maps a token to what FCM
 * says for it (sent by default).
 */
export class FakePushSender implements PushSender {
  readonly sent: PushMessage[] = [];
  readonly answers = new Map<string, PushResult>();

  send(message: PushMessage): Promise<PushResult> {
    const answer = this.answers.get(message.token) ?? { kind: 'sent' };
    if (answer.kind === 'sent') this.sent.push(message);
    return Promise.resolve(answer);
  }
}
