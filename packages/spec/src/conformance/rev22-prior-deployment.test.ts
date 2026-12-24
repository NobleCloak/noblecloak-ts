/**
 * The rev 22 scenarios against the mock, and against it started as a rev 21 deployment: each declares a rev 22
 * feature, so a deployment that lists none skips them all, and the rest of the corpus still passes it.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { runAgainstMock } from './against-mock.js';
import { loadScenarios } from './scenarios.js';

const REV22 = loadScenarios()
  .filter((s) => s.id.startsWith('rev22-'))
  .map((s) => s.id);
const REV21_DEPLOYMENT = { argumentViews: false, openerView: false, factsWildcard: false } as const;

describe('the rev 22 scenarios', () => {
  it('all pass on a hosted mock that serves the three features', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: REV22,
    });
    expect(run.results.map((r) => [r.id, r.outcome, r.failures])).toEqual(
      REV22.map((id) => [id, 'passed', []])
    );
    expect(REV22).toHaveLength(19);
  });

  it('are capability skips, and never failures, on a rev 21 deployment', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: REV22,
      restrictions: REV21_DEPLOYMENT,
    });
    expect(run.results).toHaveLength(REV22.length);
    for (const result of run.results)
      expect(result, result.id).toMatchObject({ outcome: 'skipped', skipKind: 'capability' });
  });
});

describe('a rev 21 deployment', () => {
  it('fails no scenario of the whole corpus, on hosted or on edge', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const run = await runAgainstMock({
        deployment,
        spec: loadCommittedDocument(),
        restrictions: REV21_DEPLOYMENT,
      });
      const failed = run.results
        .filter((r) => r.outcome === 'failed')
        .map((r) => [r.id, r.failures]);
      expect(failed, deployment).toEqual([]);
      expect(run.results.length, deployment).toBeGreaterThan(0);
    }
  }, 600_000);
});
