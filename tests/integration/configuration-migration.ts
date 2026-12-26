// 016 — a version recorded ahead of its date by the earlier code must stop applying by itself, even after an interruption.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { migrate } from '../../packages/shared/src/database.ts';

const migrations = new URL('../../apps/nassij/migrations/', import.meta.url);

export async function scheduledRuleUpgrade(database: { pool: Pool }, storage: string) {
  const { pool } = database;
  const directory = join(storage, 'scheduled-rule');
  await mkdir(directory);
  const target = pathToFileURL(directory + '/');
  const names = (await readdir(migrations)).filter((name) => name.endsWith('.sql'));
  for (const filename of names.filter((name) => Number(name.slice(0, 3)) <= 15)) {
    await copyFile(new URL(filename, migrations), new URL(filename, target));
  }
  await migrate(pool, 'nassij', target);
  const organisation = randomUUID();
  const proposal = randomUUID();
  const connection = await pool.getConnection();
  try {
    // Only the two tables the upgrade rewrites are filled.
    await connection.query('SET FOREIGN_KEY_CHECKS=0');
    for (const [version, offset] of [[1, -30], [2, 30]]) {
      await connection.execute(
        `INSERT INTO governance_framework (organisation_id,version,reference,effective_from,rules,digest,profile_code,
           profile_version) VALUES (?,?,'RECETTE',CURRENT_DATE+INTERVAL ? DAY,'{}',REPEAT('0',64),'association-commune',1)`,
        [organisation, version!, offset!]);
    }
    await connection.execute(
      `INSERT INTO governance_proposal (id,organisation_id,base_version,organ_code,parameter,previous_value,value,
         justification,resolution_id,effective_from,state,reference,applied_version)
       VALUES (?,?,1,'ag','proxies','1','2','RECETTE',?,CURRENT_DATE+INTERVAL 30 DAY,'applied','RECETTE',2)`,
      [proposal, organisation, randomUUID()]);
  } finally {
    await connection.query('SET FOREIGN_KEY_CHECKS=1');
    connection.release();
  }
  const state = async () => {
    const [versions] = await pool.query<RowDataPacket[]>(
      'SELECT version,effect_state FROM governance_framework ORDER BY version');
    const [proposals] = await pool.query<RowDataPacket[]>('SELECT state,applied_version FROM governance_proposal');
    return JSON.parse(JSON.stringify({ versions, proposals })) as unknown;
  };
  // Interrupted after every statement but before the migration is recorded: running it again changes nothing.
  const source = await readFile(new URL('016-configuration.sql', migrations), 'utf8');
  for (const statement of source.split(/;\s*(?:\n|$)/).map((entry) => entry.trim()).filter(Boolean)) {
    await pool.query(statement);
  }
  await migrate(pool, 'nassij', migrations);
  await migrate(pool, 'nassij', migrations);
  assert.deepEqual(await state(), {
    versions: [{ version: 1, effect_state: 'effective' }, { version: 2, effect_state: 'cancelled' }],
    proposals: [{ state: 'scheduled', applied_version: null }],
  });
}
