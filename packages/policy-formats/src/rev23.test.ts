/**
 * Contract rev 23 in Cedar and AGT: an `availability` policy, a `call_limit` policy and a policy a person wrote for
 * their own calls (`authority: self`) have no form in either. Each is reported, and nothing of it reaches the file as
 * a statement.
 */
import { describe, expect, it } from 'vitest';

import { exportAgt } from './agt/export.js';
import { exportCedar } from './export.js';
import type { ExportablePolicy, ExportResult, Policy } from './types.js';

const organisation: Policy = {
  id: 'org-deny',
  version: 1,
  source: 'authored',
  kind: 'tool_invocation',
  authority: 'organization',
  subjects: [{ type: 'organization' }],
  targets: { tools: ['t1'] },
  config: { mode: 'deny' },
};
/** An agent subject, which both formats have a principal for, so only the authority keeps it out. */
const self: Policy = {
  ...organisation,
  id: 'mine',
  authority: 'self',
  subjects: [{ type: 'agent', id: 'a1' }],
  config: { mode: 'always_allow' },
};
const availability: Policy = {
  ...organisation,
  id: 'who-connects',
  kind: 'availability',
  targets: { tools: 'all' },
  config: { actions: ['connect'], only: [{ role: 'finance' }] },
};

const exporters: Readonly<Record<string, (policies: readonly ExportablePolicy[]) => ExportResult>> =
  {
    cedar: (policies) => exportCedar(policies),
    'agt 5.0': (policies) => exportAgt(policies, [{ tool_ref: 't1' }]),
    'agt main': (policies) => exportAgt(policies, [{ tool_ref: 't1' }], { agtVersion: 'main' }),
  };

/** The file without its leading report, which names what was not exported. */
const statements = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|#)/.test(line))
    .join('\n');

describe.each(Object.entries(exporters))('%s', (_name, run) => {
  it('reports a self policy and an availability policy, and exports the organisation’s alone', () => {
    const result = run([organisation, self, availability]);
    expect(result.unsupported).toEqual([
      {
        path: '/1/authority',
        policy: 'mine',
        reason: expect.stringContaining('one a person wrote for their own calls') as string,
      },
      {
        path: '/2/kind',
        policy: 'who-connects',
        reason: expect.stringContaining('who may connect to a provider or attach a tool') as string,
      },
    ]);
    expect(statements(result.text)).toContain('org-deny');
    expect(statements(result.text)).not.toContain('mine');
    expect(statements(result.text)).not.toContain('who-connects');
    // The report travels with the file.
    expect(result.text).toContain('Not exported: policy "mine" /authority');
  });

  it('exports a policy the same whether it says that it is the organisation’s or says nothing', () => {
    const unsaid: ExportablePolicy = Object.fromEntries(
      Object.entries(organisation).filter(([key]) => key !== 'authority')
    ) as unknown as ExportablePolicy;
    expect(run([organisation])).toEqual(run([unsaid]));
  });

  it('reports a call limit, and never writes it to the file', () => {
    const limit: Policy = {
      ...organisation,
      id: 'how-often',
      kind: 'call_limit',
      targets: { tools: ['t1'] },
      config: { calls: 20, per: 'hour' },
    };
    const result = run([organisation, limit]);
    expect(result.unsupported).toEqual([
      {
        path: '/1/kind',
        policy: 'how-often',
        reason: expect.stringContaining('no Cedar or AGT form') as string,
      },
    ]);
    expect(result.unsupported[0]?.reason).toContain('how often a caller may call');
    expect(statements(result.text)).toContain('org-deny');
    expect(statements(result.text)).not.toContain('how-often');
    expect(result.text).toContain('Not exported: policy "how-often" /kind');
  });

  it('reports a spending limit, and never writes it to the file', () => {
    const limit: Policy = {
      ...organisation,
      id: 'how-much',
      kind: 'spending',
      targets: { tools: ['t1'] },
      config: { limit: { amount: 5000, currency: 'USD' }, per: 'day', total: 'together' },
    };
    const result = run([organisation, limit]);
    expect(result.unsupported).toEqual([
      {
        path: '/1/kind',
        policy: 'how-much',
        reason: expect.stringContaining('how much may be spent') as string,
      },
    ]);
    expect(statements(result.text)).toContain('org-deny');
    expect(statements(result.text)).not.toContain('how-much');
  });

  it('exports the same whether or not a tool of the inventory says what it spends', () => {
    const spending = {
      tool_ref: 't1',
      spend: { amount: { path: '.amount', unit: 'minor' }, currency: { fixed: 'USD' } },
    };
    for (const agtVersion of ['5.0', 'main'] as const)
      expect(exportAgt([organisation], [spending], { agtVersion })).toEqual(
        exportAgt([organisation], [{ tool_ref: 't1' }], { agtVersion })
      );
  });

  it('does not export a policy of an authority it does not know', () => {
    const later = { ...self, authority: 'team' } as unknown as ExportablePolicy;
    const result = run([later]);
    expect(result.unsupported).toMatchObject([{ path: '/0/authority', policy: 'mine' }]);
    expect(statements(result.text)).not.toContain('mine');
  });
});
