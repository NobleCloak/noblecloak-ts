/**
 * The rev 20 scenarios against a deployment of rev 19, which does not list `continuations.conflict_approval_id`:
 * each is a capability skip, since each declares the feature, and a deployment that lists it passes them all.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { runAgainstMock } from './against-mock.js';
import { loadScenarios } from './scenarios.js';

const REV20 = loadScenarios()
  .filter((s) => s.id.startsWith('rev20-'))
  .map((s) => s.id);

describe('the rev 20 scenarios', () => {
  it('are three, and each needs the feature continuations.conflict_approval_id', () => {
    expect(REV20).toHaveLength(3);
    for (const scenario of loadScenarios().filter((s) => REV20.includes(s.id)))
      expect(scenario.features, scenario.id).toContain('continuations.conflict_approval_id');
  });

  for (const deployment of ['hosted', 'edge'] as const) {
    it(`pass on a ${deployment} deployment that serves the feature`, async () => {
      const run = await runAgainstMock({
        deployment,
        spec: loadCommittedDocument(),
        only: REV20,
      });
      expect(run.results.map((r) => [r.id, r.outcome])).toEqual(REV20.map((id) => [id, 'passed']));
    });
  }

  it('are capability skips on a deployment that does not list the feature', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: REV20,
      restrictions: { conflictApprovalId: false },
    });
    expect(run.results).toHaveLength(3);
    for (const result of run.results)
      expect(result, result.id).toMatchObject({ outcome: 'skipped', skipKind: 'capability' });
  });
});
