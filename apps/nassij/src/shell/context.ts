// Who is looking at the page being rendered. Read once per request, then used by page() to draw the frame.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { Frame } from '../../../../packages/ui/src/shell.ts';
import type { AssociationConfig } from '../config.ts';
import { rightOver, settingCodes } from '../configuration/settings.ts';
import { liveGrants } from '../identity/access.ts';
import { isSportsClub } from '../activities/rules.ts';
import { requireSession } from '../session.ts';
import { navigationFor } from './navigation.ts';

const storage = new AsyncLocalStorage<(Frame & { path: string }) | undefined>();
export const currentFrame = () => storage.getStore();

async function load(pool: Pool, config: AssociationConfig, token: string): Promise<Frame | undefined> {
  const account = await requireSession(pool, token);
  // Plain reads on the pool: no transaction, so a page pays no extra round trips to open and close one.
  const rows = async (sql: string, values: string[] = []) => (await pool.execute<RowDataPacket[]>(sql, values))[0];
  const [organisation] = await rows(
    'SELECT o.profile_code,i.legal_name FROM organisation o JOIN administrative_identity i ON i.organisation_id=o.id');
  if (!organisation) return undefined;
  if (account.role === 'scanner') {
    const [scanner] = await rows("SELECT display_name FROM account WHERE id=? AND role='scanner'", [account.id]);
    if (!scanner) return undefined;
    return {
      home: '/scan', organisation: String(organisation.legal_name), user: String(scanner.display_name), logout: '/logout',
      navigation: [{ label: ['Contrôle', 'التحقق'], items: [{ href: '/scan', label: ['Scanner', 'المسح'], icon: 'person' }] }],
    };
  }
  const technical = account.role === 'technical-admin';
  const [linked] = technical ? [] : await rows(
    'SELECT p.id,p.name FROM account_person a JOIN identity_person p ON p.id=a.person_id WHERE a.account_id=?', [account.id]);
  if (!technical && !linked) return undefined;
  const person = String(linked?.id ?? '');
  const [takeover] = await rows("SELECT 1 AS existing FROM takeover WHERE mode='existing'");
  const grants = technical ? [] : await liveGrants(pool, person);
  const broad = new Set<string>(grants.filter((item) => item.family_id === null && item.organ_id === null).map((item) => item.permission));
  const [own] = technical ? [] : await rows(
    `SELECT EXISTS(SELECT 1 FROM activity_assignment WHERE person_id=? AND role='coach' AND ended_at IS NULL) AS coach,
       (SELECT COUNT(*) FROM communication_delivery WHERE account_id=? AND read_at IS NULL) AS unread`, [person, account.id]);
  return {
    home: technical ? '/private' : '/dashboard',
    organisation: String(organisation.legal_name),
    user: technical ? (config.mode === 'recette' ? 'Administrateur technique' : 'Administration') : String(linked!.name),
    unread: Number(own?.unread ?? 0),
    notifications: technical ? undefined : '/notifications',
    logout: '/logout',
    navigation: navigationFor({
      technical, takeover: Boolean(takeover), broad, any: new Set<string>(grants.map((item) => item.permission)), coach: Boolean(own?.coach),
      club: isSportsClub(String(organisation.profile_code)),
      settings: broad.has('governance.read') || broad.has('people.manage') ||
        settingCodes.some((code) => broad.has(rightOver(code))),
    }),
  };
}

export function registerFrame(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
) {
  app.addHook('preHandler', (request, _reply, done) => {
    const token = session(request);
    // The root address is the public site or a redirect: neither is drawn in the frame.
    if (!token || /^\/(\?|$)/.test(request.url) || request.url.startsWith('/api/') || request.url.startsWith('/ui/') || /\.(css|js|csv)(\?|$)/.test(request.url)) {
      done();
      return;
    }
    // An ended session, or a page refused for another reason, is simply drawn without the frame.
    load(pool, config, token).then((frame) => storage.run(frame && { ...frame, path: request.url.split('?')[0]! }, done), (error: unknown) => {
      if (error instanceof RequestError) done();
      else done(error as Error);
    });
  });
}
