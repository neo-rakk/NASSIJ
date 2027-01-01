import { createHmac } from 'node:crypto';
import { readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { deliverWithStatus } from '../../../packages/shared/src/mail.ts';
import type { MailSubmission } from '../../../packages/shared/src/mail.ts';
import { verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';

const recipient = 'contact@nassij.org';
const sender = 'noreply@nassij.org';
const subject = '[NASSIJ] Nouvelle pré-inscription';
type Notify = (to: string, subject: string, body: string) => Promise<MailSubmission>;
export type Preinscription = { db: DatabaseSync; rateKey: string; notify: Notify };

export async function openPreinscription(directory: string, command: string, appRoot: string): Promise<Preinscription> {
  await verifyPrivateStorage(directory, appRoot);
  const keyFile = join(directory, '.hmac_secret');
  const file = join(directory, 'preinscriptions.sqlite');
  for (const path of [keyFile, file]) {
    const info = await lstat(path);
    if (!info.isFile() || (info.mode & 0o077) !== 0) throw new Error('PREINSCRIPTION_STORAGE_NOT_PRIVATE');
  }
  const rateKey = (await readFile(keyFile, 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/i.test(rateKey)) throw new Error('PREINSCRIPTION_RATE_KEY_INVALID');
  return {
    db: new DatabaseSync(file, { allowExtension: false }), rateKey,
    notify: (to, title, body) => deliverWithStatus({ command, from: sender, envelopeFrom: sender }, to, title, body),
  };
}

const required = (max: number) => z.string().trim().min(2).max(max).refine((value) => !/[\p{Cc}]/u.test(value));
const input = z.object({
  full_name: required(120),
  email: z.string().trim().max(190).pipe(z.email()).transform((value) => value.toLowerCase()),
  organization: required(160),
  wilaya: z.string().trim().max(80).refine((value) => !/[\p{Cc}]/u.test(value)).default(''),
  consent: z.literal('1'),
});

export function registerPreinscription(app: FastifyInstance, origin: () => string, config: Preinscription) {
  const { db, rateKey, notify } = config;
  db.exec(`PRAGMA busy_timeout=1500;
    CREATE TABLE IF NOT EXISTS preinscription_notice (
      signup_id INTEGER PRIMARY KEY REFERENCES preinscriptions(id),
      state TEXT NOT NULL CHECK(state IN ('queued','sending','accepted','failed','uncertain'))
    );`);
  const check = db.prepare('SELECT COUNT(*) AS total FROM rate_limits WHERE ip_hash=? AND attempted_at>=?');
  const prune = db.prepare('DELETE FROM rate_limits WHERE attempted_at<?');
  const tick = db.prepare('INSERT INTO rate_limits (ip_hash,attempted_at) VALUES (?,?)');
  const insert = db.prepare(`INSERT INTO preinscriptions (full_name,email,organization,wilaya,lang,consent,ip_hash,created_at)
    VALUES (?,?,?,?,?,1,?,?) ON CONFLICT(email) DO NOTHING`);
  const queue = db.prepare("INSERT INTO preinscription_notice VALUES (?,'queued')");
  const next = db.prepare(`SELECT p.id, p.full_name, p.email, p.organization, p.wilaya, p.lang
    FROM preinscription_notice n JOIN preinscriptions p ON p.id=n.signup_id
    WHERE n.state='queued' ORDER BY n.signup_id LIMIT 10`);
  const claim = db.prepare("UPDATE preinscription_notice SET state='sending' WHERE signup_id=? AND state='queued'");
  const finish = db.prepare("UPDATE preinscription_notice SET state=? WHERE signup_id=? AND state='sending'");
  let sending: Promise<void> | undefined;
  const dispatch = () => {
    sending ??= (async () => {
      for (const row of next.all()) {
        if (!claim.run(row.id!).changes) continue;
        const result = await notify(recipient, subject, [
          'Nouvelle pré-inscription enregistrée sur nassij.org',
          'Nom : ' + String(row.full_name), 'Courriel : ' + String(row.email),
          'Organisation : ' + String(row.organization), 'Wilaya : ' + String(row.wilaya || '—'),
          'Langue : ' + String(row.lang),
        ].join('\n')).catch(() => 'uncertain' as const);
        finish.run(result, row.id!);
      }
    })().catch(() => app.log.error('PREINSCRIPTION_NOTICE_FAILED')).finally(() => { sending = undefined; });
    return sending;
  };
  const timer = setInterval(() => { void dispatch(); }, 60_000);
  timer.unref();
  app.addHook('onResponse', async (request) => {
    if (request.method === 'POST' && request.routeOptions.url === '/preinscription') void dispatch();
  });
  app.addHook('onClose', async () => { clearInterval(timer); await sending; db.close(); });

  app.post('/preinscription', { bodyLimit: 4096, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      if (request.headers.origin !== origin()) return reply.code(403).send({ error: 'ORIGIN_DENIED' });
      const body = z.object({ lang: z.string().optional(), website: z.string().optional() }).safeParse(request.body);
      const lang = body.success && body.data.lang === 'ar' ? 'ar' : 'fr';
      const redirect = (status: string) => reply.redirect('/?preinscription=' + status +
        (lang === 'ar' ? '&lang=ar' : '') + '#preinscription', 303);
      if (body.success && body.data.website?.trim()) return redirect('ok');
      const data = input.safeParse(request.body);
      const now = Math.floor(Date.now() / 1000);
      const digest = createHmac('sha256', rateKey).update(request.ip).digest('hex');
      let started = false;
      try {
        db.exec('BEGIN IMMEDIATE');
        started = true;
        prune.run(now - 900);
        if (Number(check.get(digest, now - 900)?.total) >= 5) {
          db.exec('COMMIT');
          return redirect('limite');
        }
        tick.run(digest, now);
        if (data.success) {
          const { full_name, email, organization, wilaya } = data.data;
          const stored = insert.run(full_name, email, organization, wilaya, lang, digest, new Date().toISOString());
          if (stored.changes) queue.run(stored.lastInsertRowid);
        }
        db.exec('COMMIT');
      } catch {
        if (started) db.exec('ROLLBACK');
        app.log.error('PREINSCRIPTION_STORAGE_UNAVAILABLE');
        return redirect('indisponible');
      }
      return redirect(data.success ? 'ok' : 'invalide');
    });
}
