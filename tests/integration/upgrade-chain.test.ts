// Upgrade of an installation in the real integration order of the pull requests, where a lower migration number can
// arrive after a higher one.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createConnection } from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { migrate, openDatabase, requireMigrations } from '../../packages/shared/src/database.ts';

const source = new URL('../../apps/nassij/migrations/', import.meta.url);
// main, then PR #7, #8, #9 and #10, the finance tariffs, the public site and the takeover of existing organisations.
const stages = [
  ['001', '002', '003', '004', '005', '006', '007', '008', '009', '010', '011'],
  ['012', '015', '019'], ['013', '016'], ['014', '017', '021'], ['018'], ['022'], ['023'], ['024'], ['025'], ['026'], ['028'], ['029'], ['030'], ['031'], ['032'], ['035'], ['033'], ['034'], ['036'], ['039'], ['037'], ['040'], ['042'], ['043'], ['044'], ['045'], ['046'], ['047'], ['048'], ['049'], ['050'], ['051'], ['052'], ['053'], ['054'], ['055'], ['056'], ['057'], ['058'], ['059'], ['060'], ['061'], ['062'], ['063'], ['064'], ['065'], ['066'], ['067'], ['068'], ['069'], ['070'], ['071'], ['072'], ['073'], ['074'], ['075'], ['076'], ['077'], ['078'],
];

async function schema(pool: Pool) {
  const read = async (sql: string) => (await pool.query<RowDataPacket[]>(sql))[0].map((row) => JSON.stringify(row)).sort();
  return {
    columns: await read(`SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COLUMN_DEFAULT,GENERATION_EXPRESSION,
      COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()`),
    indexes: await read(`SELECT TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME
      FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE()`),
    constraints: await read(`SELECT TABLE_NAME,CONSTRAINT_NAME,CONSTRAINT_TYPE
      FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE()`),
  };
}

async function history(pool: Pool) {
  const [rows] = await pool.query<(RowDataPacket & { filename: string; digest: string })[]>(
    'SELECT filename,digest FROM schema_migration ORDER BY filename');
  return rows.map((row) => row.filename + ':' + row.digest);
}

test('montée dans l’ordre d’intégration, interruptions et équivalence avec une installation vierge',
  { timeout: 240_000 }, async (t: TestContext) => {
    const password = process.env.NASSIJ_TEST_DB_PASSWORD;
    assert.ok(password, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
    const server = { host: process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1', port: Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306),
      user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password };
    const admin = await createConnection(server);
    const storage = await mkdtemp(join(tmpdir(), 'nassij-upgrade-'));
    const databases: { name: string; pool: Pool }[] = [];
    t.after(async () => {
      for (const { name, pool } of databases) {
        await pool.end();
        await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
      }
      await admin.end();
      await rm(storage, { recursive: true, force: true });
    });
    const database = async (label: string) => {
      const name = 'nassij_' + randomBytes(5).toString('hex') + '_' + label;
      await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
      const pool = openDatabase({ ...server, database: name });
      databases.push({ name, pool });
      return pool;
    };

    const files = (await readdir(source)).filter((name) => name.endsWith('.sql')).sort();
    assert.deepEqual(stages.flat().sort(), files.map((name) => name.slice(0, 3)), 'every migration belongs to a stage');
    const chain = await database('chain');
    const directory = await mkdtemp(join(storage, 'stage-'));
    const target = pathToFileURL(directory + '/');
    const present: string[] = [];
    for (const [index, stage] of stages.entries()) {
      for (const filename of files.filter((name) => stage.includes(name.slice(0, 3)))) {
        await copyFile(new URL(filename, source), new URL(filename, target));
        present.push(filename);
        // An interruption leaves the first statements applied and the file unrecorded: each prefix must be replayable.
        if (index > 0) {
          const statements = (await readFile(new URL(filename, source), 'utf8')).split(/;\s*(?:\n|$)/)
            .map((entry) => entry.trim()).filter(Boolean);
          for (let done = 1; done <= statements.length; done++) {
            for (const statement of statements.slice(0, done)) await chain.query(statement);
          }
        }
        const before = index > 0 ? await history(chain) : [];
        await migrate(chain, 'nassij', target);
        const after = await history(chain);
        assert.equal(after.length, present.length, filename);
        assert.ok(before.every((entry) => after.includes(entry)), 'recorded migrations are untouched by ' + filename);
      }
      // A second run applies nothing: the history and the schema stay as they are.
      const state = { history: await history(chain), schema: await schema(chain) };
      await migrate(chain, 'nassij', target);
      assert.deepEqual({ history: await history(chain), schema: await schema(chain) }, state);
      await requireMigrations(chain, 'nassij', target);
    }

    const fresh = await database('fresh');
    await migrate(fresh, 'nassij', source);
    assert.deepEqual(await schema(chain), await schema(fresh));
    assert.deepEqual(await history(chain), await history(fresh));
  });
