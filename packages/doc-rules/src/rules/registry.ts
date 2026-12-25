import type { RuleSet } from '../rule-set'
import { ADMINISTRATION_RULES } from './administration-ko'
import { OFFICIAL_STYLE_RULES } from './official-style-ko'
import { READABILITY_RULES } from './readability-ko'

export const RULE_SETS: readonly RuleSet[] = [
  ADMINISTRATION_RULES,
  READABILITY_RULES,
  OFFICIAL_STYLE_RULES,
]

export type BuiltinRuleSetId = 'administration-ko' | 'readability-ko' | 'official-style-ko'

export function getRuleSet(id: string): RuleSet | undefined {
  return RULE_SETS.find((set) => set.id === id)
}
