// Successive versions of the statutory framework: what changed, on what decision and under which publication.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { coversOrgan, individualActor, liveGrants } from '../identity/access.ts';
import { frameworkRules, json } from './framework.ts';
import type { FrameworkRules } from './framework.ts';
import { officeParameters, parameters, readParameter } from './parameters.ts';
import type { Parameter } from './parameters.ts';

export type Change = {
  organ: { fr: string; ar: string }; office: { fr: string; ar: string } | null; parameter: Parameter;
  before: string; after: string;
};

export function frameworkChanges(before: FrameworkRules, after: FrameworkRules): Change[] {
  return after.organs.flatMap((organ) => {
    const old = before.organs.find((item) => item.code === organ.code);
    if (!old) return [];
    const offices = [null, ...organ.functions.filter((item) => old.functions.some((entry) => entry.code === item.code))];
    return offices.flatMap((office) => parameters
      .filter((parameter) => officeParameters.includes(parameter) === (office !== null))
      .flatMap((parameter) => {
        const from = readParameter(before, organ.code, office?.code ?? null, parameter);
        const to = readParameter(after, organ.code, office?.code ?? null, parameter);
        return from === to ? [] : [{ organ: organ.label, office: office?.label ?? null, parameter,
          before: from ?? '—', after: to ?? '—' }];
      }));
  });
}

export async function frameworkHistory(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    if (!coversOrgan(grants, 'governance.read') && !coversOrgan(grants, 'governance.manage')) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    const [rows] = await db.query<(RowDataPacket & {
      version: number; reference: string; effective_from: string; recorded_at: string; rules: unknown; digest: string;
      effect_state: string; profile_code: string; profile_version: number; publication_sequence: number | null;
      constraints_snapshot: unknown;
    })[]>(
      `SELECT f.version,f.reference,f.effective_from,f.recorded_at,f.rules,f.digest,f.effect_state,f.profile_code,
         f.profile_version,f.publication_sequence,f.constraints_snapshot
       FROM governance_framework f JOIN organisation o ON o.id=f.organisation_id ORDER BY f.version`);
    const [decisions] = await db.query<(RowDataPacket & {
      applied_version: number; justification: string; decision: string; proposed_at: string; decided_at: string | null;
    })[]>(
      `SELECT p.applied_version,p.justification,p.proposed_at,p.decided_at,r.text AS decision FROM governance_proposal p
       JOIN governance_resolution r ON r.id=p.resolution_id WHERE p.applied_version IS NOT NULL`);
    let previous: FrameworkRules | undefined;
    const versions = rows.map((row) => {
      const rules = frameworkRules.parse(json(row.rules));
      const cancelled = row.effect_state === 'cancelled';
      const changes = previous ? frameworkChanges(previous, rules) : [];
      const rewritten = previous !== undefined && !changes.length && JSON.stringify(previous) !== JSON.stringify(rules);
      if (!cancelled) previous = rules;
      return {
        version: row.version, reference: row.reference, effectiveFrom: row.effective_from, recordedAt: row.recorded_at,
        digest: row.digest, cancelled, profile: row.profile_code + ' v' + row.profile_version,
        publication: row.publication_sequence,
        limits: (json(row.constraints_snapshot) as unknown[] | null)?.length ?? 0,
        changes, rewritten, decision: decisions.find((item) => item.applied_version === row.version) ?? null,
      };
    });
    return { versions: versions.reverse() };
  });
}
