// Mail leaves through the server's own sendmail-compatible command: no paid service and no SMTP library.
import { spawn } from 'node:child_process';

export type Mail = { command: string; from: string; envelopeFrom?: string };

const encoded = (value: string) => Buffer.from(value, 'utf8').toString('base64');

// The message goes to the command's standard input; nothing of it reaches a shell or the argument list.
export type MailSubmission = 'accepted' | 'failed' | 'uncertain';

export function deliverWithStatus(mail: Mail, to: string, subject: string, body: string) {
  return new Promise<MailSubmission>((resolve) => {
    const args = mail.envelopeFrom ? ['-t', '-i', '-f', mail.envelopeFrom] : ['-t', '-i'];
    const child = spawn(mail.command, args, { stdio: ['pipe', 'ignore', 'ignore'], timeout: 30_000 });
    let started = false;
    let inputFailed = false;
    child.on('spawn', () => { started = true; });
    // A killed or timed-out command may already have accepted the notice; never assert failure or delivery.
    child.on('error', () => resolve(started ? 'uncertain' : 'failed'));
    child.on('close', (status, signal) => resolve(signal || status === null || status === 0 && inputFailed
      ? 'uncertain' : status === 0 ? 'accepted' : 'failed'));
    child.stdin.on('error', () => { inputFailed = true; });
    child.stdin.end([
      'From: ' + mail.from, 'To: ' + to, 'Subject: =?UTF-8?B?' + encoded(subject) + '?=', 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
      encoded(body).replace(/.{76}/g, '$&\n'), '',
    ].join('\n'));
  });
}

// Compatibility for the licence server: true says only that its local mail command accepted the message.
export async function deliver(mail: Mail, to: string, subject: string, body: string) {
  return (await deliverWithStatus(mail, to, subject, body)) === 'accepted';
}
