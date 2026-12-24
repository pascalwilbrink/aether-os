import { Logger } from '@nestjs/common';

/** One email to one person. */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Sends Pistis's own emails: verifying an address, resetting a password
 * (CLAUDE.md, Verifying addresses and resetting passwords). These carry
 * single-use links, so Pistis sends them itself rather than handing the
 * link to Kerykes through an event (it would sit in the outbox, RabbitMQ
 * and Kerykes's database). An interface, so a real sender (SMTP, Resend,
 * SES) comes in one place, and tests capture what was sent.
 */
export abstract class EmailSender {
  abstract send(message: EmailMessage): Promise<void>;
}

/**
 * The mock sender (`EMAIL_DRIVER=log`, the only one for now): writes each
 * email to the log instead of sending it, so locally the link is in
 * Pistis's output. The address is redacted there like any email address
 * (Krepis's logger); the link is not, so in production this hands password
 * resets to whoever reads the logs: Pistis warns when it starts so.
 */
export class LogEmailSender extends EmailSender {
  private readonly logger = new Logger('Email');

  constructor(private readonly from: string) {
    super();
  }

  send(message: EmailMessage): Promise<void> {
    this.logger.log(
      [
        'Email (not sent, EMAIL_DRIVER=log)',
        `From: ${this.from}`,
        `To: ${message.to}`,
        `Subject: ${message.subject}`,
        '',
        message.text,
      ].join('\n'),
    );
    return Promise.resolve();
  }
}
