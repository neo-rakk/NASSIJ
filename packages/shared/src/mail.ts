// Mail leaves through the server's own sendmail-compatible command: no paid service and no SMTP library.
import { spawn } from 'node:child_process';

export type Mail = { command: string; from: string };

const encoded = (value: string) => Buffer.from(value, 'utf8').toString('base64');

// The message goes to the command's standard input; nothing of it reaches a shell or the argument list.
export function deliver(mail: Mail, to: string, subject: string, body: string) {
  return new Promise<boolean>((resolve) => {
    const child = spawn(mail.command, ['-t', '-i'], { stdio: ['pipe', 'ignore', 'ignore'], timeout: 30_000 });
    child.on('error', () => resolve(false));
    child.on('close', (status) => resolve(status === 0));
    child.stdin.on('error', () => undefined);
    child.stdin.end([
      'From: ' + mail.from, 'To: ' + to, 'Subject: =?UTF-8?B?' + encoded(subject) + '?=', 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
      encoded(body).replace(/.{76}/g, '$&\n'), '',
    ].join('\n'));
  });
}
