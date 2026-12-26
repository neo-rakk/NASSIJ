// 017 — debts and expenses of the first finance slice keep their meaning, even after an interrupted upgrade.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { migrate } from '../../packages/shared/src/database.ts';

const migrations = new URL('../../apps/nassij/migrations/', import.meta.url);

export async function financeUpgrade(database: { pool: Pool }, storage: string) {
  const { pool } = database;
  const directory = join(storage, 'finance-upgrade');
  await mkdir(directory);
  const target = pathToFileURL(directory + '/');
  const names = (await readdir(migrations)).filter((name) => name.endsWith('.sql'));
  for (const filename of names.filter((name) => Number(name.slice(0, 3)) <= 16)) {
    await copyFile(new URL(filename, migrations), new URL(filename, target));
  }
  await migrate(pool, 'nassij', target);
  const connection = await pool.getConnection();
  try {
    await connection.query('SET FOREIGN_KEY_CHECKS=0');
    await connection.execute(
      `INSERT INTO finance_receivable (id,person_id,kind,label,amount,due_on,entry_id,reference)
       VALUES (?,?,'contribution','Cotisation fictive',1000,CURRENT_DATE,?,'RECETTE')`,
      [randomUUID(), randomUUID(), randomUUID()]);
    await connection.execute(
      `INSERT INTO finance_expense (id,organisation_id,label,payee,amount,expense_id,proof_reference,state,requested_account,
         reference) VALUES (?,?,'Dépense fictive','Fournisseur fictif',500,?,'PIECE','paid',?,'RECETTE')`,
      [randomUUID(), randomUUID(), randomUUID(), randomUUID()]);
  } finally {
    await connection.query('SET FOREIGN_KEY_CHECKS=1');
    connection.release();
  }
  // Interrupted after every statement but before the migration is recorded.
  const source = await readFile(new URL('017-finance-controls.sql', migrations), 'utf8');
  for (const statement of source.split(/;\s*(?:\n|$)/).map((entry) => entry.trim()).filter(Boolean)) {
    await pool.query(statement);
  }
  await migrate(pool, 'nassij', migrations);
  await migrate(pool, 'nassij', migrations);
  const [debts] = await pool.query<RowDataPacket[]>('SELECT kind,amount,credited,application_id FROM finance_receivable');
  const [expenses] = await pool.query<RowDataPacket[]>('SELECT state,amount,receivable_id FROM finance_expense');
  assert.deepEqual(JSON.parse(JSON.stringify({ debts, expenses })), {
    debts: [{ kind: 'contribution', amount: 1000, credited: 0, application_id: null }],
    expenses: [{ state: 'paid', amount: 500, receivable_id: null }],
  });
}
