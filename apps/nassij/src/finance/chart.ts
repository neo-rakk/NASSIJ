// ED-034. A provisional starting chart following the classes of the financial accounting system (arrêté du
// 26 juillet 2008). It is a model to be confirmed by the organisation's accountant, never a required plan.
import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import type { Operation } from './ledger.ts';

export const chartModel = 'SCF-ASSOCIATION-PROVISOIRE-1';
const accounts: [code: string, kind: string, label: string][] = [
  ['10', 'other', 'Fonds associatifs et réserves'], ['11', 'other', 'Report à nouveau'], ['13', 'other', 'Subventions d’équipement'],
  ['15', 'other', 'Provisions pour charges'], ['16', 'other', 'Emprunts et dettes assimilées'], ['20', 'other', 'Immobilisations incorporelles'],
  ['21', 'other', 'Immobilisations corporelles'], ['28', 'other', 'Amortissements des immobilisations'], ['30', 'other', 'Stocks'],
  ['40', 'other', 'Fournisseurs'], ['41', 'receivable', 'Adhérents et usagers'], ['42', 'other', 'Personnel'],
  ['43', 'other', 'Organismes sociaux'], ['44', 'other', 'État et collectivités publiques'], ['46', 'other', 'Débiteurs et créditeurs divers'],
  ['51', 'bank', 'Banque et CCP'], ['60', 'expense', 'Achats consommés'], ['61', 'expense', 'Services extérieurs'],
  ['62', 'expense', 'Autres services extérieurs'], ['63', 'expense', 'Charges de personnel'], ['64', 'expense', 'Impôts et taxes'],
  ['65', 'expense', 'Autres charges opérationnelles'], ['66', 'expense', 'Charges financières'],
  ['68', 'expense', 'Dotations aux amortissements et provisions'], ['70', 'revenue', 'Ventes et prestations'],
  ['74', 'revenue', 'Subventions d’exploitation'], ['75', 'revenue', 'Cotisations, dons et autres produits'],
  ['76', 'revenue', 'Produits financiers'],
];

// Only the missing numbers are added: an account already opened keeps its label and use.
export async function loadChart(operation: Operation, proof: string) {
  const [existing] = await operation.db.execute<(RowDataPacket & { code: string })[]>(
    'SELECT code FROM finance_account WHERE organisation_id=?', [operation.context.organisationId]);
  const taken = new Set(existing.map((row) => row.code.slice(0, 2)));
  for (const [code, kind, label] of accounts) {
    if (taken.has(code)) continue;
    await operation.db.execute('INSERT INTO finance_account VALUES (?,?,?,?,?,?)',
      [randomUUID(), operation.context.organisationId, code, label, kind, proof]);
  }
  return operation.context.organisationId;
}
