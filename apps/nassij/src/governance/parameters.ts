// The statutory parameters an organisation may ask to change. Everything else stays with the operator and publications.
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { GovernanceConstraint } from '../regulatory.ts';
import type { FrameworkRules } from './framework.ts';

export const parameters = ['notice-ordinary-days', 'notice-extraordinary-days', 'quorum', 'proxies', 'second-call-days',
  'term-months', 'seats'] as const;
export type Parameter = (typeof parameters)[number];
export const officeParameters: readonly Parameter[] = ['term-months', 'seats'];

const wholes = {
  'notice-ordinary-days': 'ordinaryNoticeDays', 'notice-extraordinary-days': 'extraordinaryNoticeDays',
  proxies: 'maxProxiesPerHolder',
} as const;

function targets(rules: FrameworkRules, organCode: string, functionCode: string | null, parameter: Parameter) {
  const organ = rules.organs.find((item) => item.code === organCode);
  const office = organ?.functions.find((item) => item.code === functionCode);
  if (!organ || officeParameters.includes(parameter) !== Boolean(office)) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  return { organ, office };
}

export function readParameter(rules: FrameworkRules, organCode: string, functionCode: string | null, parameter: Parameter) {
  const { organ, office } = targets(rules, organCode, functionCode, parameter);
  if (parameter === 'term-months') return String(office!.termMonths);
  if (parameter === 'seats') return String(office!.seats);
  if (parameter === 'quorum') return organ.meetings.quorum.num + '/' + organ.meetings.quorum.den;
  if (parameter === 'second-call-days') return organ.meetings.secondCall ? String(organ.meetings.secondCall.maxDays) : undefined;
  return String(organ.meetings[wholes[parameter]]);
}

// Returns a copy; the framework schema and the published limits still judge the result.
export function withParameter(
  rules: FrameworkRules, organCode: string, functionCode: string | null, parameter: Parameter, value: string,
) {
  const next = structuredClone(rules);
  const { organ, office } = targets(next, organCode, functionCode, parameter);
  if (parameter === 'quorum') {
    const match = /^(\d{1,3})\/(\d{1,3})$/.exec(value);
    if (!match) throw new RequestError(422, 'INVALID_INPUT');
    organ.meetings.quorum = { num: Number(match[1]), den: Number(match[2]) };
    return next;
  }
  if (!/^\d{1,3}$/.test(value)) throw new RequestError(422, 'INVALID_INPUT');
  const whole = Number(value);
  if (parameter === 'term-months') office!.termMonths = whole;
  else if (parameter === 'seats') office!.seats = whole;
  else if (parameter !== 'second-call-days') organ.meetings[wholes[parameter]] = whole;
  else if (organ.meetings.secondCall) organ.meetings.secondCall.maxDays = whole;
  else throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  return next;
}

export function boundsOf(
  constraints: readonly GovernanceConstraint[], kind: string, functionCode: string | null, parameter: Parameter,
) {
  return constraints.filter((item) => item.parameter === parameter && item.organ === kind &&
    (!('function' in item) || item.function === functionCode));
}
