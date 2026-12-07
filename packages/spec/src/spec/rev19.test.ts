/**
 * What rev 19 of the document says, as assertions: `approvals_needed` on a policy (`ToolInvocationConfig`) and on a
 * rule (`PolicyRule`), the optional `ApprovalRequirement.eligible_count`, `ApprovalRequirement.needed` no longer
 * fixed at 1, and the feature `approvals.quorum`. Every addition is optional on the wire, so a rev 18 body still
 * validates.
 */
import { describe, expect, it } from 'vitest';

import { FEATURES } from './families.js';
import { loadSpec } from './load.js';
import type { JsonObject } from './load.js';
import { PUBLIC_SOURCE } from './paths.js';
import { obj, str } from './testing.js';
import { SpecIndex } from './validate.js';

const doc = loadSpec(PUBLIC_SOURCE());
const schemas = (doc.components as JsonObject).schemas as Record<string, JsonObject>;
const flat = (text: unknown): string => str(text as never).replace(/\s+/g, ' ');
const props = (name: string): Record<string, JsonObject> =>
  obj(schemas[name], name).properties as Record<string, JsonObject>;
const index = new SpecIndex(doc);

const when = [{ fact: 'amount', op: 'gt', value: 5000 }];

describe('approvals_needed on a policy (rev 19)', () => {
  const fits = index.schema('ToolInvocationConfig');

  it('takes an integer from 1 to 10, with or without approvers, with every mode', () => {
    for (const mode of ['always_allow', 'ask', 'escalate', 'deny', 'not_granted'])
      for (const n of [1, 2, 10]) {
        expect(fits({ mode, approvals_needed: n }), `${mode} ${String(n)}`).toBe(true);
        expect(fits({ mode, approvers: [{ role: 'risk' }], approvals_needed: n })).toBe(true);
      }
    for (const bad of [0, 11, -1, 1.5, '2', null])
      expect(fits({ mode: 'ask', approvals_needed: bad }), String(bad)).toBe(false);
    // A rev 18 config still validates.
    expect(fits({ mode: 'ask', approvers: [{ role: 'risk' }], exclude: ['requester'] })).toBe(true);
  });

  it('declares it with no default, so a generated type keeps it optional', () => {
    const member = props('ToolInvocationConfig').approvals_needed;
    expect(member).toMatchObject({ type: 'integer', minimum: 1, maximum: 10 });
    expect(member).not.toHaveProperty('default');
  });

  it('states where the count comes from, the write-time refusal, and the refusal of a deployment without the feature', () => {
    const text = flat(props('ToolInvocationConfig').approvals_needed?.description);
    expect(text).toContain('the `approvals_needed` of the matching `ask` rule when that rule');
    expect(text).toContain('and 1 when the requirement falls back to the organisation');
    expect(text).toContain('Valid without `approvers`');
    expect(text).toContain(
      'two requirements with the same approvers and `exclude` but different counts'
    );
    expect(text).toContain('400 `invalid_request`');
    expect(text).toContain('`config.rules[<i>].approvals_needed`');
    expect(text).toContain('422 `unsupported_policy_form`');
    expect(flat(schemas.ToolInvocationConfig?.description)).toContain(
      '(rev 19) one that does not list `approvals.quorum` refuses `approvals_needed`'
    );
  });
});

describe('approvals_needed on a rule (rev 19)', () => {
  const fits = index.schema('PolicyRule');
  const ask = { when, then: 'ask', approvers: [{ role: 'risk' }] };

  it('takes the count with or without the rule approvers, and only with then: ask', () => {
    expect(fits({ ...ask, approvals_needed: 2 })).toBe(true);
    expect(fits(ask)).toBe(true);
    for (const bad of [0, 11, 1.5]) expect(fits({ ...ask, approvals_needed: bad })).toBe(false);
    for (const then of ['deny', 'always_allow']) {
      expect(fits({ when, then, approvals_needed: 2 }), then).toBe(false);
      expect(fits({ when, then, approvers: [{ role: 'risk' }], approvals_needed: 2 })).toBe(false);
      expect(fits({ when, then })).toBe(true);
    }
    // A count without the rule's own approvers is valid and never used.
    expect(fits({ when, then: 'ask', approvals_needed: 2 })).toBe(true);
    expect(fits({ when, then: 'ask' })).toBe(true);
  });

  it('says so', () => {
    expect(flat(schemas.PolicyRule?.description)).toContain(
      "only together with the rule's own `approvers`"
    );
    const text = flat(props('PolicyRule').approvals_needed?.description);
    expect(text).toContain("The count goes with the rule's own `approvers`");
    expect(text).toContain('accepted and never used');
    expect(text).not.toContain('it requires them');
    expect(text).toContain("the count is 1, not the policy's");
  });
});

describe('ApprovalRequirement (rev 19)', () => {
  const requirement = {
    id: 'r1',
    policies: [{ id: 'pol_1', version: 2 }],
    approvers: [{ role: 'risk' }],
    exclude: [],
    needed: 2,
    met: false,
    approvals: [],
  };
  const fits = index.schema('ApprovalEnvelope');
  const approval = {
    id: 'apr_1',
    state: 'pending',
    tool_ref: 'ext:travel:book',
    obligation_kind: 'tool_invocation',
    action_digest: 'a'.repeat(64),
    scope_id: 'scope_1',
    side_effect_level: 'write',
    created_at: '2026-12-02T12:00:00Z',
  };
  const meta = { request_id: 'req_1', deployment: 'hosted' };
  const valid = (r: unknown): boolean => fits({ data: { ...approval, requirements: [r] }, meta });

  it('carries needed above 1 and an optional non-negative eligible_count', () => {
    expect(valid(requirement)).toBe(true);
    expect(valid({ ...requirement, eligible_count: 0 })).toBe(true);
    expect(valid({ ...requirement, eligible_count: 1 })).toBe(true);
    expect(valid({ ...requirement, eligible_count: -1 })).toBe(false);
    expect(valid({ ...requirement, eligible_count: 1.5 })).toBe(false);
    expect(valid({ ...requirement, needed: 0 })).toBe(false);
    expect(schemas.ApprovalRequirement?.required).not.toContain('eligible_count');
  });

  it('no longer says needed is always 1, and describes eligible_count and the answers', () => {
    const needed = flat(props('ApprovalRequirement').needed?.description);
    expect(needed).not.toContain('Always 1');
    expect(needed).toContain('`approvals_needed`');
    expect(needed).toContain('`break_glass` approve counts as one answer');
    const count = flat(props('ApprovalRequirement').eligible_count?.description);
    expect(count).toContain('and never refused');
    expect(count).toContain('while its approval is pending');
    expect(count).toContain('once the approval is no longer pending');
    expect(count).not.toContain('ignores it');
    expect(count).toContain('rejects a response that carries this member');
  });

  it('adds the quorum rules to the approve and joining text', () => {
    const member = flat(props('Approval').requirements?.description);
    expect(member).toContain(
      'A principal that has answered a requirement is not eligible for it again'
    );
    expect(member).toContain('and, rev 19, their `needed`');
    expect(member).toContain('is 403 `not_eligible`');
  });
});

describe('the feature approvals.quorum (rev 19)', () => {
  it('is named in Capabilities.features and policy_forms, and in the features a scenario may require', () => {
    expect(FEATURES).toContain('approvals.quorum');
    expect(flat(props('Capabilities').features?.description)).toContain(
      'Rev 19: `approvals.quorum` says the deployment enforces `ToolInvocationConfig.approvals_needed`'
    );
    expect(flat(props('Capabilities').policy_forms?.description)).toContain(
      'rev 19 adds `approvals_needed` under `approvals.quorum`'
    );
  });
});
