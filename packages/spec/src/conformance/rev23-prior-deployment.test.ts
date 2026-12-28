/**
 * The rev 23 scenarios against the mock, against it started as a rev 22 deployment (one that lists none of the six
 * features and no `service` rows, and sets none of the members no feature gates, still passes the whole corpus, on
 * hosted and on edge), and against it as a rev 23 deployment without call limits, and one without spending limits and
 * built-in tools.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { runAgainstMock } from './against-mock.js';
import type { MockRun } from './against-mock.js';
import { loadScenarios } from './scenarios.js';

const REV23 = loadScenarios().filter((s) => s.id.startsWith('rev23-'));
const idsOf = (keep: (s: (typeof REV23)[number]) => boolean): string[] =>
  REV23.filter(keep).map((s) => s.id);

const FEATURES: readonly string[] = [
  'approvals.arguments_kept',
  'policies.self_tightening',
  'policies.availability',
  'policies.call_limits',
  'policies.spending_limits',
  'tools.built_in',
];
/** A rev 22 deployment: none of the features, none of the members that need none, and no `service` rows. */
const REV22_DEPLOYMENT = {
  argumentsKept: false,
  selfTightening: false,
  availability: false,
  callLimits: false,
  spendingLimits: false,
  builtInTools: false,
  rev23Members: false,
  proposals: {
    row_kinds: ['baseline', 'tightening', 'role'],
    members: ['tool_grants', 'approval_view'],
  },
} as const;

const TOO_LARGE = 'rev23-too-large-to-keep-gives-a-stand-in-digest';
const EDGE_LINKS = 'rev23-edge-serves-its-callers-own-links';
/** Runs only where `policies.call_limits` is not listed. */
const WITHOUT_LIMITS = 'rev23-call-limit-is-refused-without-the-feature';
/** Runs only where `policies.spending_limits` is not listed. */
const WITHOUT_SPENDING = 'rev23-spending-is-refused-without-the-feature';

const outcomes = async (
  run: MockRun
): Promise<readonly (readonly [string, string, readonly string[]])[]> =>
  (await runAgainstMock({ spec: loadCommittedDocument(), ...run })).results.map(
    (r) => [r.id, r.outcome, r.failures] as const
  );

describe('the rev 23 scenarios', () => {
  it('all pass on a hosted mock, but for the ones that need a bound on arguments, an edge or no call limits', async () => {
    const only = idsOf(
      (s) => ![TOO_LARGE, EDGE_LINKS, WITHOUT_LIMITS, WITHOUT_SPENDING].includes(s.id)
    );
    expect(await outcomes({ deployment: 'hosted', only })).toEqual(
      only.map((id) => [id, 'passed', []])
    );
    expect(REV23).toHaveLength(66);
  });

  it('all pass on a rev 23 deployment without call limits, which skips only the scenarios that need them', async () => {
    const limited = idsOf((s) => (s.features ?? []).includes('policies.call_limits'));
    expect(limited).toHaveLength(10);
    const only = idsOf((s) => ![TOO_LARGE, EDGE_LINKS, WITHOUT_SPENDING].includes(s.id));
    expect(
      await outcomes({ deployment: 'hosted', only, restrictions: { callLimits: false } })
    ).toEqual(only.map((id) => [id, limited.includes(id) ? 'skipped' : 'passed', []]));
  });

  it('all pass on one without spending limits and built-in tools, which skips only the scenarios that need them', async () => {
    const needing = idsOf((s) =>
      (s.features ?? []).some((f) => ['policies.spending_limits', 'tools.built_in'].includes(f))
    );
    expect(needing).toHaveLength(19);
    const only = idsOf((s) => ![TOO_LARGE, EDGE_LINKS, WITHOUT_LIMITS].includes(s.id));
    expect(
      await outcomes({
        deployment: 'hosted',
        only,
        restrictions: { spendingLimits: false, builtInTools: false },
      })
    ).toEqual(only.map((id) => [id, needing.includes(id) ? 'skipped' : 'passed', []]));
  });

  it('pass on a mock that bounds the arguments it keeps, and on an edge one that serves links', async () => {
    expect(
      await outcomes({
        deployment: 'hosted',
        only: [TOO_LARGE],
        restrictions: { approvalArgumentsMaxBytes: 512 },
      })
    ).toEqual([[TOO_LARGE, 'passed', []]]);
    expect(
      await outcomes({
        deployment: 'edge',
        only: [EDGE_LINKS],
        restrictions: { edgeUserLinks: true },
      })
    ).toEqual([[EDGE_LINKS, 'passed', []]]);
  });

  it('are capability skips on a rev 22 deployment where they declare a rev 23 feature or service rows, and never fail', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: REV23.map((s) => s.id),
      restrictions: REV22_DEPLOYMENT,
    });
    const rows = idsOf((s) => s.serves_row_kind === 'service');
    expect(rows).toHaveLength(9);
    const gated = [...idsOf((s) => (s.features ?? []).some((f) => FEATURES.includes(f))), ...rows];
    expect(gated).toHaveLength(56);
    for (const result of run.results) {
      if (gated.includes(result.id))
        expect(result, result.id).toMatchObject({ outcome: 'skipped', skipKind: 'capability' });
      else expect(result.outcome, result.id).not.toBe('failed');
    }
  });
});

describe('a rev 22 deployment', () => {
  it('fails no scenario of the whole corpus, on hosted or on edge', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const run = await outcomes({ deployment, restrictions: REV22_DEPLOYMENT });
      expect(
        run.filter(([, outcome]) => outcome === 'failed'),
        deployment
      ).toEqual([]);
      expect(run.length, deployment).toBeGreaterThan(0);
      // The rule it keeps is still checked: a rev 23 deployment replaces it, and skips these.
      expect(
        run.find(([id]) => id === 'approval-arguments-cleared-at-every-final-state')?.[1],
        deployment
      ).toBe('passed');
    }
  }, 600_000);

  it('may be an edge that lists connections.user_links, and fails nothing for it', async () => {
    const run = await outcomes({
      deployment: 'edge',
      restrictions: { ...REV22_DEPLOYMENT, edgeUserLinks: true },
    });
    expect(run.filter(([, outcome]) => outcome === 'failed')).toEqual([]);
    expect(run.find(([id]) => id === EDGE_LINKS)?.[1]).toBe('passed');
    // It is a rev 22 deployment: what a rev 23 one keeps, this one clears.
    expect(run.find(([id]) => id === 'approval-arguments-cleared-at-every-final-state')?.[1]).toBe(
      'passed'
    );
  }, 600_000);
});
