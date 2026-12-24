/**
 * The outcome a rev 16 policy is exported as. A Cedar or AGT engine has no per-call facts, so a
 * rule-bearing policy is written as one statement that is never looser than NobleCloak's own evaluation:
 * the tightest outcome the policy can reach for any call.
 */
import type { Mode } from './validate.js';

/**
 * How tight an outcome is, as the contract composes policies (`policies.tightest_wins`): `deny` and
 * `not_granted` over `ask` and `escalate` over `always_allow`.
 */
const RANK: Readonly<Record<Mode, number>> = {
  always_allow: 0,
  ask: 1,
  escalate: 1,
  deny: 2,
  not_granted: 2,
};

interface RuleLike {
  readonly then: 'always_allow' | 'ask' | 'deny';
}

/**
 * The tightest outcome of a policy with `mode` and `rules`: the strictly tightest of `mode`, every rule's
 * `then`, and `ask` when there is any rule, since a condition that cannot be evaluated stops the walk with
 * `ask`. That goes for `exists` too: the tool may bind its fact to a path with `[*]` (rev 22), which an export
 * cannot see, and an ambiguous fact makes `exists` unevaluable. Among equally tight outcomes the earliest wins,
 * `mode` first, so the result is `mode` itself whenever nothing is tighter. Expects valid rules, each of which
 * has a condition.
 */
export function tightestOutcome(mode: Mode, rules: readonly RuleLike[] | undefined): Mode {
  let outcome = mode;
  const consider = (candidate: Mode): void => {
    if (RANK[candidate] > RANK[outcome]) outcome = candidate;
  };
  for (const rule of rules ?? []) consider(rule.then);
  if (rules !== undefined) consider('ask');
  return outcome;
}
