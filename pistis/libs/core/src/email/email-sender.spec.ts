import { createServer, type Server } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { SmtpEmailSender } from './email-sender.js';

/**
 * A minimal SMTP server: answers every command, keeps each message's
 * envelope and data. Enough for nodemailer without TLS or a login.
 */
function smtpServer(): Promise<{
  server: Server;
  port: number;
  received: { from: string; to: string[]; data: string }[];
}> {
  const received: { from: string; to: string[]; data: string }[] = [];
  const server = createServer((socket) => {
    let from = '';
    let to: string[] = [];
    let data: string | null = null;
    let buffer = '';
    socket.write('220 test ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let end: number;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line === '.') {
            received.push({ from, to, data });
            data = null;
            to = [];
            socket.write('250 queued\r\n');
          } else {
            data += `${line}\n`;
          }
          continue;
        }
        const command = line.slice(0, 4).toUpperCase();
        if (command === 'EHLO' || command === 'HELO') {
          socket.write('250 test\r\n');
        } else if (command === 'MAIL') {
          from = /<([^>]*)>/.exec(line)?.[1] ?? '';
          socket.write('250 ok\r\n');
        } else if (command === 'RCPT') {
          to.push(/<([^>]*)>/.exec(line)?.[1] ?? '');
          socket.write('250 ok\r\n');
        } else if (command === 'DATA') {
          data = '';
          socket.write('354 go on\r\n');
        } else if (command === 'QUIT') {
          socket.end('221 bye\r\n');
        } else {
          socket.write('250 ok\r\n');
        }
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        port: typeof address === 'object' && address ? address.port : 0,
        received,
      });
    }),
  );
}

describe('SmtpEmailSender', () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.close();
  });

  it('sends the email through the SMTP server, from EMAIL_FROM', async () => {
    const smtp = await smtpServer();
    server = smtp.server;
    const sender = new SmtpEmailSender(
      `smtp://127.0.0.1:${smtp.port}`,
      'Aether-os <no-reply@aether-os.local>',
    );

    await sender.verify();
    await sender.send({
      to: 'ada@example.com',
      subject: 'Reset your Aether-os password',
      text: 'Open this link:\n\nhttp://localhost:3003/account/reset-password?token=abc',
    });

    expect(smtp.received).toHaveLength(1);
    const [message] = smtp.received;
    expect(message.from).toBe('no-reply@aether-os.local');
    expect(message.to).toEqual(['ada@example.com']);
    expect(message.data).toContain('Subject: Reset your Aether-os password');
    expect(message.data).toContain('token=abc');
  });

  it('fails when the server is not there', async () => {
    const sender = new SmtpEmailSender(
      'smtp://127.0.0.1:1',
      'no-reply@aether-os.local',
    );
    await expect(
      sender.send({ to: 'ada@example.com', subject: 'Hi', text: 'Hi' }),
    ).rejects.toThrow();
  });
});
