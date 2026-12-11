/**
 * The rev 21 scenarios against a deployment of rev 20, which does not list `approvals.tags`: each is a capability skip,
 * since each declares the feature, and a deployment that lists it passes them all (the hosted-only ones are skipped
 * on edge for the deployment, not for the feature).
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { runAgainstMock } from './against-mock.js';
import { loadScenarios } from './scenarios.js';

const TAGS = loadScenarios()
  .filter((s) => s.id.startsWith('rev21-') && (s.features ?? []).includes('approvals.tags'))
  .map((s) => s.id);

describe('the rev 21 approval-tags scenarios', () => {
  it('are the ten of scenario 38, and each needs the feature approvals.tags', () => {
    expect(TAGS).toEqual([
      'rev21-caller-tags-on-every-representation',
      'rev21-policy-and-rule-tags-merge-before-caller',
      'rev21-two-policies-merge-in-requirement-order',
      'rev21-join-adds-caller-tags-once',
      'rev21-join-over-cap-keeps-policy-tags',
      'rev21-conflict-merges-no-tags',
      'rev21-tag-filter-any-of-and-with-state',
      'rev21-tag-filter-no-match-is-empty',
      'rev21-invalid-tags-are-refused',
      'rev21-tags-are-not-identity',
    ]);
  });

  it('pass on a hosted deployment that serves the feature', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: TAGS,
    });
    expect(run.results.map((r) => [r.id, r.outcome])).toEqual(TAGS.map((id) => [id, 'passed']));
  });

  it('pass on an edge deployment that serves the feature, but for the three that need policies authored', async () => {
    const run = await runAgainstMock({
      deployment: 'edge',
      spec: loadCommittedDocument(),
      only: TAGS,
    });
    const hostedOnly = [
      'rev21-policy-and-rule-tags-merge-before-caller',
      'rev21-two-policies-merge-in-requirement-order',
      'rev21-join-over-cap-keeps-policy-tags',
    ];
    for (const result of run.results)
      expect(result.outcome, result.id).toBe(hostedOnly.includes(result.id) ? 'skipped' : 'passed');
  });

  it('are capability skips, and never failures, on a deployment that does not list the feature', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: TAGS,
      restrictions: { tags: false },
    });
    expect(run.results).toHaveLength(TAGS.length);
    for (const result of run.results)
      expect(result, result.id).toMatchObject({ outcome: 'skipped', skipKind: 'capability' });
  });
});
