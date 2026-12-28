// A new convocation must use a composition compatible with the applicable statutory framework.
// This is a consistency check, not a decision on someone's mandate or a new statutory rule.
import type { FrameworkRules } from './framework.ts';

type Rule = FrameworkRules['organs'][number];
type Member = { category: string; voting: number | boolean; ended_at: string | null };
export type CompositionIssue = {
  category: string; reason: 'unknown-category' | 'voting-mismatch' | 'capacity-exceeded';
  count: number; maximum?: number;
};

export function compositionIssues(rule: Rule, members: readonly Member[]): CompositionIssue[] {
  const active = members.filter(member => member.ended_at === null);
  const recorded = new Map<string, { count: number; voting: number }>();
  for (const member of active) {
    const item = recorded.get(member.category) ?? { count: 0, voting: 0 };
    item.count++;
    if (member.voting) item.voting++;
    recorded.set(member.category, item);
  }
  const issues: CompositionIssue[] = [];
  for (const [category, item] of recorded) {
    const definition = rule.categories.find(entry => entry.code === category);
    if (!definition) {
      issues.push({ category, reason: 'unknown-category', count: item.count });
      continue;
    }
    const incompatible = definition.voting ? item.count - item.voting : item.voting;
    if (incompatible) issues.push({ category, reason: 'voting-mismatch', count: incompatible });
    if (definition.voting && definition.maxVoting !== undefined && item.count > definition.maxVoting) {
      issues.push({ category, reason: 'capacity-exceeded', count: item.count, maximum: definition.maxVoting });
    }
  }
  return issues;
}
