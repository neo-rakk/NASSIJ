// N2-14 — upgrading a database that already holds mandates recorded ahead of their date, with scheduled grants.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { seedRecetteProfiles } from '../../apps/nassij/src/recette-profiles.ts';
import { migrate } from '../../packages/shared/src/database.ts';

const migrations = new URL('../../apps/nassij/migrations/', import.meta.url);

export async function deferredOfficeUpgrade(database: { pool: Pool }, storage: string, version: number) {
  const { pool } = database;
  const directory = join(storage, 'deferred-' + version);
  await mkdir(directory);
  const target = pathToFileURL(directory + '/');
  for (const filename of (await readdir(migrations)).filter((name) => Number(name.slice(0, 3)) <= version)) {
    await copyFile(new URL(filename, migrations), new URL(filename, target));
  }
  await migrate(pool, 'nassij', target);
  await seedRecetteProfiles(pool, 'recette');

  const [installation, organisation, person, organ, account] = [1, 2, 3, 4, 5].map(() => randomUUID()) as
    [string, string, string, string, string];
  await pool.execute("INSERT INTO installation (singleton,id,mode,licence_id,licence_token) VALUES (1,?,'recette',?,'fictive')",
    [installation, randomUUID()]);
  await pool.execute(
    `INSERT INTO organisation (id,installation_id,profile_code,profile_version,statutory_object,object_category,territory)
     VALUES (?,?,'association-commune',1,'RECETTE','culture','commune')`, [organisation, installation]);
  await pool.execute('INSERT INTO identity_person VALUES (?,?,?)', [person, organisation, 'RECETTE']);
  await pool.execute(
    `INSERT INTO account (id,installation_id,display_name,email,password_hash,role)
     VALUES (?,?,'Fictif','deferred@example.invalid','synthetic-password-hash','technical-admin')`, [account, installation]);
  await pool.execute("INSERT INTO governance_organ (id,organisation_id,code,label,reference) VALUES (?,?,'ag','AG','RECETTE')",
    [organ, organisation]);

  // startsIn and recorded are day offsets from now; grants are what the earlier code issued at the recording.
  const office = async (startsIn: number, recorded: number, grants: { permission: string; organ?: true; revoked?: true }[],
    ended = false) => {
    const id = randomUUID();
    await pool.execute(
      `INSERT INTO governance_office
        (id,organ_id,person_id,function_code,basis,framework_version,starts_at,ends_at,ended_at,end_reason,reference)
       VALUES (?,?,?,'president','election',1,UTC_TIMESTAMP(3)+INTERVAL ? DAY,UTC_TIMESTAMP(3)+INTERVAL 300 DAY,
        IF(?,UTC_TIMESTAMP(3),NULL),IF(?,'error',NULL),'RECETTE')`,
      [id, organ, person, startsIn, ended, ended]);
    await pool.execute(
      `INSERT INTO identity_event (action,subject_id,profile_code,profile_version,occurred_at)
       VALUES ('governance.office-recorded',?,'association-commune',1,UTC_TIMESTAMP(3)+INTERVAL ? DAY)`, [id, recorded]);
    for (const entry of grants) {
      const grant = randomUUID();
      await pool.execute(
        `INSERT INTO identity_grant (id,person_id,function_label,permission,organ_id,starts_at,ends_at,revoked_at,reference)
         VALUES (?,?,'Président',?,?,UTC_TIMESTAMP(3)+INTERVAL ? DAY,UTC_TIMESTAMP(3)+INTERVAL 300 DAY,
          IF(?,UTC_TIMESTAMP(3)-INTERVAL 1 DAY,NULL),'RECETTE')`,
        [grant, person, entry.permission, entry.organ ? organ : null, startsIn, Boolean(entry.revoked)]);
      await pool.execute('INSERT INTO governance_office_grant VALUES (?,?)', [id, grant]);
    }
    return id;
  };
  const deferred = await office(30, -5, [{ permission: 'governance.manage' }, { permission: 'meeting.manage', organ: true },
    { permission: 'meeting.certify', revoked: true }]);
  const bare = await office(40, -5, []);
  const active = await office(-100, -100, [{ permission: 'governance.read' }]);
  const enteredUnverified = await office(-3, -20, [{ permission: 'meeting.record' }]);
  const historical = await office(20, -5, [{ permission: 'governance.read', revoked: true }], true);

  // Ran its course without verification: history, left as it is.
  const lapsed = await office(-200, -250, [{ permission: 'governance.read' }]);
  await pool.execute('UPDATE governance_office SET ends_at=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE id=?', [lapsed]);
  const delegate = randomUUID();
  await pool.execute('INSERT INTO identity_person VALUES (?,?,?)', [delegate, organisation, 'DELEGUE']);
  await pool.execute(
    `INSERT INTO identity_grant (id,person_id,parent_id,kind,function_label,permission,starts_at,ends_at,reference)
     SELECT UUID(),?,g.id,'delegation','Délégation',g.permission,g.starts_at,g.ends_at,'DELEGATION' FROM identity_grant g
     JOIN governance_office_grant l ON l.grant_id=g.id WHERE l.office_id=?`, [delegate, enteredUnverified]);
  await pool.execute(
    `INSERT INTO identity_grant (id,person_id,function_label,permission,starts_at,ends_at,reference)
     VALUES (UUID(),?,'Mandat','meeting.record',UTC_TIMESTAMP(3)-INTERVAL 1 DAY,UTC_TIMESTAMP(3)+INTERVAL 9 DAY,'INDEPENDANT')`,
    [delegate]);

  const snapshot = async (id: string) => {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT g.id,g.permission,g.starts_at,g.ends_at,g.revoked_at,g.reference FROM identity_grant g
       JOIN governance_office_grant l ON l.grant_id=g.id WHERE l.office_id=? ORDER BY g.permission`, [id]);
    return rows.map((row) => ({ ...row }) as { permission: string; revoked_at: string | null });
  };
  const before = new Map(await Promise.all([deferred, active, enteredUnverified, historical, lapsed]
    .map(async (id) => [id, await snapshot(id)] as const)));

  // Interrupted after its first statement: the upgrade starts again from the beginning and loses nothing.
  if (version >= 7) {
    await pool.query('ALTER TABLE governance_office ADD COLUMN IF NOT EXISTS effect_pending BOOLEAN NOT NULL DEFAULT FALSE');
  }
  for (const filename of (await readdir(migrations)).filter((name) => /^0(0[789])/.test(name))) {
    await copyFile(new URL(filename, migrations), new URL(filename, target));
  }
  await migrate(pool, 'nassij', target);
  const requeue = await readFile(new URL('010-deferred-office-requeue.sql', migrations), 'utf8');
  await pool.query(requeue.split(/;\s*\n/)[0]!);
  // 011 interrupted after its update of the mandates: it starts again and finishes the withdrawal and the trace.
  await copyFile(new URL('010-deferred-office-requeue.sql', migrations), new URL('010-deferred-office-requeue.sql', target));
  await migrate(pool, 'nassij', target);
  const statements = async (name: string) => (await readFile(new URL(name, migrations), 'utf8'))
    .split(/;\s*(?:\n|$)/).map((item) => item.trim()).filter(Boolean);
  for (const statement of await statements('010-deferred-office-requeue.sql')) await pool.query(statement);
  const neutralise = await statements('011-started-office-neutralisation.sql');
  const interrupted = neutralise.findIndex((statement) => statement.includes('UPDATE governance_office f SET'));
  for (const statement of neutralise.slice(0, interrupted + 1)) await pool.query(statement);
  await migrate(pool, 'nassij', migrations);
  await migrate(pool, 'nassij', migrations);
  for (const statement of neutralise) await pool.query(statement);

  const state = async (id: string) => {
    const [rows] = await pool.execute<(RowDataPacket & { effect_pending: number; effect_permissions: unknown })[]>(
      'SELECT effect_pending,effect_permissions,effect_checked_at FROM governance_office WHERE id=?', [id]);
    const value = rows[0]!.effect_permissions;
    return { pending: rows[0]!.effect_pending, checked: rows[0]!['effect_checked_at'] as string | null,
      requested: typeof value === 'string' ? JSON.parse(value) as unknown : value };
  };
  assert.deepEqual(await state(deferred), { pending: 1, checked: null, requested: [
    { permission: 'governance.manage', organ: false }, { permission: 'meeting.manage', organ: true }] });
  assert.deepEqual(await state(bare), { pending: 1, checked: null, requested: [] });
  const after = await snapshot(deferred);
  assert.equal(after.length, 3);
  assert.ok(after.every((grant) => grant.revoked_at));
  const revoked = (grants: { permission: string }[]) => grants.find((grant) => grant.permission === 'meeting.certify');
  assert.deepEqual(revoked(after), revoked(before.get(deferred)!));
  // N2-15 — started without ever being verified: closed by 011, the delegation with it, other rights untouched.
  assert.ok((await snapshot(enteredUnverified)).every((grant) => grant.revoked_at));
  assert.deepEqual(await state(enteredUnverified), { pending: 1, checked: null,
    requested: [{ permission: 'meeting.record', organ: false }] });
  const [others] = await pool.execute<RowDataPacket[]>(
    'SELECT reference,revoked_at IS NULL AS live FROM identity_grant WHERE person_id=? ORDER BY reference', [delegate]);
  assert.deepEqual(others.map((row) => ({ ...row })),
    [{ reference: 'DELEGATION', live: 0 }, { reference: 'INDEPENDANT', live: 1 }]);
  assert.deepEqual(await state(lapsed), { pending: 0, checked: null, requested: null });
  assert.deepEqual(await snapshot(lapsed), before.get(lapsed));
  const [listed] = await pool.query<(RowDataPacket & { subject_id: string })[]>(
    "SELECT subject_id FROM governance_dependency WHERE subject_type='mandate' ORDER BY subject_id");
  assert.deepEqual(listed.map((row) => row.subject_id), [enteredUnverified, lapsed].sort());
  for (const id of [active, historical]) {
    assert.deepEqual(await snapshot(id), before.get(id));
    assert.deepEqual(await state(id), { pending: 0, checked: null, requested: null });
  }
  const [due] = await pool.query<RowDataPacket[]>(
    'SELECT id FROM identity_grant WHERE revoked_at IS NULL AND starts_at>UTC_TIMESTAMP(3)');
  assert.equal(due.length, 0);
  const evidence = async (action: string) => {
    const [rows] = await pool.execute<(RowDataPacket & { subject_id: string })[]>(
      'SELECT subject_id FROM governance_evidence WHERE action=?', [action]);
    return rows.map((row) => row.subject_id);
  };
  assert.deepEqual(await evidence('governance.office-effect-requeued'), [deferred]);
  assert.deepEqual(await evidence('governance.office-effect-unverified'), [enteredUnverified]);
  assert.deepEqual(await evidence('governance.office-effect-neutralised'), [enteredUnverified]);
  // No decision, dossier or approval is made up for what the earlier schema did not keep.
  const [proofs] = await pool.query<RowDataPacket[]>(
    'SELECT (SELECT COUNT(*) FROM governance_resolution)+(SELECT COUNT(*) FROM governance_dossier) AS total');
  assert.equal(proofs[0]!['total'], 0);
}
