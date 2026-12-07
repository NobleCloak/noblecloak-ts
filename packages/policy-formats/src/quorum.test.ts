/**
 * Contract rev 19 `approvals_needed` in Cedar and AGT: neither dialect has an approval count, so the count is not
 * mapped to anything an engine enforces. A policy's count rides verbatim in `@noblecloak_approvals_needed` and a
 * rule's inside `@noblecloak_rules`, so an import restores the exact policy, and each is reported lossy (not
 * enforced). A count that is not an integer from 1 to 10 is unsupported.
 */
import { describe, expect, it } from 'vitest';

import { exportAgt } from './agt/export.js';
import { canonicalPolicy } from './canonical.js';
import { exportCedar } from './export.js';
import { asExportable, cedar } from './fixtures.test-support.js';
import { importAgt, importCedar } from './import.js';
import type { ExportablePolicy, ToolInvocationConfig } from './types.js';

const ORG = [{ type: 'organization' as const }];
const GT = { fact: 'amount', op: 'gt' as const, value: 100 };

function policy(config: ToolInvocationConfig, id = 'p'): ExportablePolicy {
  return { id, kind: 'tool_invocation', subjects: ORG, targets: { tools: ['t1'] }, config };
}

const counted = policy({
  mode: 'ask',
  approvers: [{ role: 'risk' }],
  approvals_needed: 2,
  rules: [
    {
      when: [GT],
      then: 'ask',
      approvers: [{ role: 'cfo' }, { user: 'usr_1' }],
      approvals_needed: 3,
    },
  ],
});

describe('approvals_needed in Cedar and AGT', () => {
  it('round-trips a policy count and a rule count exactly, in Cedar and in AGT', async () => {
    const cedarBack = await importCedar(exportCedar([counted]).text, { cedar });
    expect(cedarBack.unsupported).toEqual([]);
    expect(cedarBack.conflicts).toEqual([]);
    const [fromCedar] = cedarBack.policies.map(asExportable);
    expect(fromCedar?.config).toEqual(counted.config);
    expect(fromCedar && canonicalPolicy(fromCedar)).toBe(canonicalPolicy(counted));

    const agtBack = await importAgt(exportAgt([counted], []).text, { cedar });
    expect(agtBack.unsupported).toEqual([]);
    expect(agtBack.conflicts).toEqual([]);
    const [fromAgt] = agtBack.policies.map(asExportable);
    expect(fromAgt?.config).toEqual(counted.config);
  });

  it('writes a policy count as the annotation @noblecloak_approvals_needed and does not change the outcome', () => {
    const plain = exportCedar([policy({ mode: 'ask', approvers: [{ role: 'risk' }] })]).text;
    const withCount = exportCedar([
      policy({ mode: 'ask', approvers: [{ role: 'risk' }], approvals_needed: 2 }),
    ]).text;
    expect(withCount).toContain('@noblecloak_approvals_needed("2")');
    expect(withCount).not.toBe(plain);
    // The statement is the same fail-closed forbid: only the annotation (and its line of the header) differs.
    const statement = (text: string): string => text.replace(/^\/\/.*\n/gm, '');
    expect(statement(withCount).replace(/@noblecloak_approvals_needed\("2"\)\n?\s*/, '')).toBe(
      statement(plain)
    );
  });

  it('reports the policy count lossy by member, and a rule count with the rules', () => {
    const { lossy } = exportCedar([counted]);
    const reasons = Object.fromEntries(lossy.map((entry) => [entry.path, entry.reason]));
    expect(reasons['/0/config/approvals_needed']).toBe(
      'kept in @noblecloak_approvals_needed only; a Cedar engine does not enforce it'
    );
    expect(reasons['/0/config/rules']).toContain('@noblecloak_rules');
    // A policy without a count reports none.
    expect(
      exportCedar([policy({ mode: 'ask' })]).lossy.some((entry) =>
        entry.path.endsWith('approvals_needed')
      )
    ).toBe(false);
  });

  it('keeps a count on a policy that does not ask, as approvers is kept', async () => {
    const original = policy({ mode: 'deny', approvals_needed: 4 });
    expect(exportCedar([original]).unsupported).toEqual([]);
    const back = await importCedar(exportCedar([original]).text, { cedar });
    expect(back.policies.map(asExportable)[0]?.config).toEqual(original.config);
  });

  it('refuses a count that is not an integer from 1 to 10, on a policy and on a rule, as unsupported at its path', () => {
    for (const count of [0, 11, 1.5, '2', null]) {
      const onPolicy = exportCedar([policy({ mode: 'ask', approvals_needed: count as never })]);
      expect(
        onPolicy.unsupported.map((entry) => entry.path),
        String(count)
      ).toContain('/0/config/approvals_needed');
      const onRule = exportCedar([
        policy({
          mode: 'ask',
          rules: [
            {
              when: [GT],
              then: 'ask',
              approvers: [{ role: 'r' }],
              approvals_needed: count as never,
            },
          ],
        }),
      ]);
      expect(
        onRule.unsupported.map((entry) => entry.path),
        String(count)
      ).toContain('/0/config/rules/0/approvals_needed');
    }
  });

  it('refuses a rule count on a rule that does not ask, and accepts one with or without the rule approvers', () => {
    const paths = (rule: unknown): string[] =>
      exportCedar([policy({ mode: 'ask', rules: [rule as never] })]).unsupported.map(
        (entry) => entry.path
      );
    expect(paths({ when: [GT], then: 'ask', approvals_needed: 2 })).toEqual([]);
    expect(paths({ when: [GT], then: 'deny', approvals_needed: 2 }), 'deny').toContain(
      '/0/config/rules/0/approvals_needed'
    );
    expect(
      paths({ when: [GT], then: 'ask', approvers: [{ role: 'r' }], approvals_needed: 2 })
    ).toEqual([]);
  });

  it('an annotation that is not a valid count is unsupported on import', async () => {
    const text = exportCedar([policy({ mode: 'deny', approvals_needed: 2 })]).text;
    for (const [bad, reason] of [
      ['"nope"', '@noblecloak_approvals_needed is not JSON'],
      ['"11"', '@noblecloak_approvals_needed is not valid'],
    ] as const) {
      const imported = await importCedar(
        text.replace(/@noblecloak_approvals_needed\("2"\)/, `@noblecloak_approvals_needed(${bad})`),
        { cedar }
      );
      expect(imported.policies).toEqual([]);
      expect(imported.unsupported.map((entry) => entry.reason).join('\n'), bad).toContain(reason);
    }
  });
});
