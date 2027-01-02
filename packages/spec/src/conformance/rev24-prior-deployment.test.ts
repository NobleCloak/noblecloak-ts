/**
 * The rev 24 scenarios against the mock, and against it started as a rev 23 deployment, one that does not list
 * `approvals.undo_of`: it runs the one scenario of the refusal and passes the rest of the corpus.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { runAgainstMock } from './against-mock.js';
import type { MockRun } from './against-mock.js';
import { loadScenarios } from './scenarios.js';

const REV24 = loadScenarios()
  .filter((s) => s.id.startsWith('rev24-'))
  .map((s) => s.id);
/** Runs only where `approvals.undo_of` is not listed. */
const WITHOUT = 'rev24-undo-of-is-refused-without-the-feature';
const REV23_DEPLOYMENT = { undoOf: false } as const;

const outcomes = async (
  run: MockRun
): Promise<readonly (readonly [string, string, readonly string[]])[]> =>
  (await runAgainstMock({ spec: loadCommittedDocument(), ...run })).results.map(
    (r) => [r.id, r.outcome, r.failures] as const
  );

describe('the rev 24 scenarios', () => {
  it('all pass on a hosted mock that serves the feature, which skips the one that runs without it', async () => {
    expect(await outcomes({ deployment: 'hosted', only: REV24 })).toEqual(
      REV24.map((id) => [id, id === WITHOUT ? 'skipped' : 'passed', []])
    );
    expect(REV24).toHaveLength(14);
  });

  it('are capability skips on a rev 23 deployment, but for the refusal of the member, which passes', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: REV24,
      restrictions: REV23_DEPLOYMENT,
    });
    expect(run.results).toHaveLength(REV24.length);
    for (const result of run.results) {
      if (result.id === WITHOUT) expect(result.outcome, result.id).toBe('passed');
      else expect(result, result.id).toMatchObject({ outcome: 'skipped', skipKind: 'capability' });
    }
  });
});

describe('a rev 23 deployment', () => {
  it('fails no scenario of the whole corpus, on hosted or on edge', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const run = await outcomes({ deployment, restrictions: REV23_DEPLOYMENT });
      expect(
        run.filter(([, outcome]) => outcome === 'failed'),
        deployment
      ).toEqual([]);
      expect(run.length, deployment).toBeGreaterThan(0);
    }
  }, 600_000);
});
