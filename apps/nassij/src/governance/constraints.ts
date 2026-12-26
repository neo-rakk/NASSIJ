// Mandatory limits come only from the authenticated publication; a local declaration never creates or lifts one.
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import type { GovernanceConstraint } from '../regulatory.ts';
import { attributionsOf } from './framework.ts';
import type { FrameworkRules } from './framework.ts';

export type Violation = { constraint: string; organ: string };
type Organ = FrameworkRules['organs'][number];
type Fraction = { num: number; den: number };

export function qualifiedConstraints(
  config: AssociationConfig, context: { profile: string; version: number },
): readonly GovernanceConstraint[] {
  if (config.mode !== 'production') return config.recetteConstraints ?? [];
  const governance = config.publication?.profiles.find((item) =>
    item.code === context.profile && item.version === context.version)?.governance;
  if (!governance) throw new RequestError(409, 'GOVERNANCE_QUALIFICATION_REQUIRED');
  return governance.constraints;
}

// Recording what happened or ending a right never depends on a qualification: known ceilings still apply.
export function knownConstraints(
  config: AssociationConfig, context: { profile: string; version: number },
): readonly GovernanceConstraint[] {
  if (config.mode !== 'production') return config.recetteConstraints ?? [];
  return config.publication?.profiles.find((item) =>
    item.code === context.profile && item.version === context.version)?.governance?.constraints ?? [];
}

const below = (value: Fraction, floor: Fraction) => value.num * floor.den < floor.num * value.den;
const outside = (value: number, limits: { min?: number; max?: number }) =>
  limits.min !== undefined && value < limits.min || limits.max !== undefined && value > limits.max;

function satisfies(rules: FrameworkRules, organ: Organ, constraint: GovernanceConstraint): boolean {
  const meetings = organ.meetings;
  switch (constraint.parameter) {
    case 'notice-ordinary-days': return meetings.ordinaryNoticeDays >= constraint.min;
    case 'notice-extraordinary-days': return meetings.extraordinaryNoticeDays >= constraint.min;
    case 'quorum':
      return !below(meetings.quorum, constraint.min) &&
        !(meetings.secondCall?.quorum && below(meetings.secondCall.quorum, constraint.min) && !meetings.secondCall.quorumWaived);
    case 'second-call-days': return !meetings.secondCall || meetings.secondCall.maxDays <= constraint.max;
    case 'second-call-quorum-waiver': return !meetings.secondCall?.quorumWaived;
    case 'proxies': return meetings.maxProxiesPerHolder <= constraint.max;
    case 'casting-vote': return !meetings.castingVote;
    case 'secret-ballot': return meetings.secretKinds.includes(constraint.required);
    case 'meetings':
      return Boolean(meetings.cadence &&
        meetings.cadence.count * constraint.min.months >= constraint.min.count * meetings.cadence.months);
    case 'category-seats': {
      const category = organ.categories.find((item) => item.code === constraint.category);
      return !category?.voting || category.maxVoting !== undefined && category.maxVoting <= constraint.max;
    }
    case 'obligation': {
      const found = rules.obligations.find((item) => item.code === constraint.obligation && item.organ === organ.code);
      return Boolean(found && found.delayDays <= constraint.maxDelayDays);
    }
    default: {
      const rule = organ.functions.find((item) => item.code === constraint.function);
      // Renaming or removing a mandatory function does not escape its constraints.
      if (!rule) return false;
      if (constraint.parameter === 'function') return true;
      if (constraint.parameter === 'term-months') return !outside(rule.termMonths, constraint);
      if (constraint.parameter === 'seats') return !outside(rule.seats, constraint);
      if (constraint.parameter === 'interim-days') return !rule.interimMaxDays || rule.interimMaxDays <= constraint.max;
      const ways = attributionsOf(rule);
      return ways.length > 0 && ways.every((way) => way.mode === constraint.required);
    }
  }
}

export function violations(rules: FrameworkRules, constraints: readonly GovernanceConstraint[]): Violation[] {
  return constraints.flatMap((constraint) => {
    const organs = rules.organs.filter((organ) => organ.kind === constraint.organ);
    // A missing assembly or executive is refused by the schema; optional organs are only bound when they exist.
    return organs.filter((organ) => !satisfies(rules, organ, constraint))
      .map((organ) => ({ constraint: constraint.code, organ: organ.code }));
  });
}

// The legal ceiling in force applies to every new deadline, whatever the version of the procedure.
export function cappedDelay(constraints: readonly GovernanceConstraint[], kind: string, code: string, delayDays: number) {
  return constraints.reduce((value, item) =>
    item.parameter === 'obligation' && item.organ === kind && item.obligation === code
      ? Math.min(value, item.maxDelayDays) : value, delayDays);
}
