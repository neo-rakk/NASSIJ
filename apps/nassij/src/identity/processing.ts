// What the national identification number may be processed for, and the history of that decision. No number, fingerprint
// or key is ever read here. Qualification by the structure and a lawyer is not recorded: nothing is presented as cleared.
import type { RowDataPacket } from 'mysql2/promise';
import type { Database } from './access.ts';

// A closed list: no commercial, advertising or centralised use can be configured.
export const ninPurposes = ['identification', 'duplicates', 'registration-security', 'record-continuity',
  'conflict-of-interest'] as const;
export type NinPurpose = typeof ninPurposes[number];
export const ninPurposeLabels: Record<NinPurpose, [string, string]> = {
  identification: ['Identification fiable des personnes', 'التعريف الموثوق بالأشخاص'],
  duplicates: ['Prévention des doublons', 'منع تكرار البطاقات'],
  'registration-security': ['Sécurisation des inscriptions', 'تأمين التسجيلات'],
  'record-continuity': ['Continuité des dossiers', 'استمرارية الملفات'],
  'conflict-of-interest': ['Prévention des conflits d’intérêts', 'منع تضارب المصالح'],
};

type ProcessingVersion = {
  version: number; consentVersion: number; basis: 'consent' | 'legal'; purposes: NinPurpose[];
  recordedAt: string; retiredAt: string | null;
};

export async function ninProcessing(db: Database, organisation: string) {
  const [rows] = await db.execute<(RowDataPacket & {
    version: number; consent_version: number; basis: 'consent' | 'legal'; purposes: string;
    recorded_at: string; retired_at: string | null;
  })[]>(
    `SELECT version,consent_version,basis,purposes,recorded_at,retired_at FROM identity_nin_policy
     WHERE organisation_id=? ORDER BY version DESC`, [organisation]);
  const history: ProcessingVersion[] = rows.map((row) => ({ version: row.version, consentVersion: row.consent_version,
    basis: row.basis, purposes: row.purposes.split(',') as NinPurpose[], recordedAt: row.recorded_at,
    retiredAt: row.retired_at }));
  const active = history.find((entry) => entry.retiredAt === null);
  return { current: active ? { ...active, qualification: 'unqualified' as const } : null, history };
}
