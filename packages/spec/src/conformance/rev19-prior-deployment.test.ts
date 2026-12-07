/**
 * The rev 19 scenarios against a deployment of rev 16 to 18, which keeps requirements and does not list
 * `approvals.quorum`: each is a capability skip, since each declares the feature, and a deployment that lists it passes
 * them all.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { runAgainstMock } from './against-mock.js';
import { loadScenarios } from './scenarios.js';

const REV19 = loadScenarios()
  .filter((s) => s.id.startsWith('rev19-'))
  .map((s) => s.id);

describe('the rev 19 scenarios', () => {
  it('are five, and each needs the feature approvals.quorum', () => {
    expect(REV19).toHaveLength(5);
    for (const scenario of loadScenarios().filter((s) => REV19.includes(s.id)))
      expect(scenario.features, scenario.id).toContain('approvals.quorum');
  });

  it('pass on a deployment that serves approvals.quorum', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: REV19,
    });
    expect(run.results.map((r) => [r.id, r.outcome])).toEqual(REV19.map((id) => [id, 'passed']));
  });

  it('are capability skips on a deployment that keeps requirements and not a count', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: REV19,
      restrictions: { quorum: false },
    });
    expect(run.results).toHaveLength(5);
    for (const result of run.results)
      expect(result, result.id).toMatchObject({ outcome: 'skipped', skipKind: 'capability' });
  });
});
