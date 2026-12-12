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
  it('are the eleven of scenario 38, and each needs the feature approvals.tags', () => {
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
      'rev21-policy-tags-never-change-who-may-resolve',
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

  it('pass on an edge deployment that serves the feature, but for the four that need policies authored', async () => {
    const run = await runAgainstMock({
      deployment: 'edge',
      spec: loadCommittedDocument(),
      only: TAGS,
    });
    const hostedOnly = [
      'rev21-policy-and-rule-tags-merge-before-caller',
      'rev21-two-policies-merge-in-requirement-order',
      'rev21-join-over-cap-keeps-policy-tags',
      'rev21-policy-tags-never-change-who-may-resolve',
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

const OWNED = loadScenarios()
  .filter(
    (s) => s.id.startsWith('rev21-') && (s.features ?? []).includes('approvals.created_by_owned')
  )
  .map((s) => s.id);

describe('the rev 21 owned-approvals scenarios', () => {
  it('are the seven of scenario 39, and each needs the feature approvals.created_by_owned', () => {
    expect(OWNED).toEqual([
      'rev21-owned-lists-own-and-owned-service-approvals',
      'rev21-owned-includes-revoked-service-principals',
      'rev21-owned-includes-a-revoked-principals-approval',
      'rev21-owned-refused-for-a-service-principal',
      'rev21-owner-reads-as-creator-but-not-continuation',
      'rev21-owner-cannot-approve-their-service-principals-approval',
      'rev21-owned-stream-matches-list',
    ]);
  });

  it('pass on a hosted and on an edge deployment that serve the feature', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const run = await runAgainstMock({ deployment, spec: loadCommittedDocument(), only: OWNED });
      expect(
        run.results.map((r) => [r.id, r.outcome, r.failures]),
        deployment
      ).toEqual(OWNED.map((id) => [id, 'passed', []]));
    }
  });

  it('are capability skips, and never failures, on a deployment that does not list the feature', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: OWNED,
      restrictions: { owned: false },
    });
    expect(run.results).toHaveLength(OWNED.length);
    for (const result of run.results)
      expect(result, result.id).toMatchObject({ outcome: 'skipped', skipKind: 'capability' });
  });
});

const NAMES = loadScenarios()
  .filter((s) => s.id.startsWith('rev21-') && s.features === undefined)
  .map((s) => s.id);

describe('the rev 21 names scenarios', () => {
  it('are the five of scenario 40, which no feature gates', () => {
    expect(NAMES).toEqual([
      'rev21-policy-ref-carries-its-name',
      'rev21-email-only-to-same-org-user-readers',
      'rev21-service-principal-never-has-email',
      'rev21-tool-display-name-from-the-catalog',
      'rev21-resumption-and-record-keep-bare-policy-refs',
    ]);
  });

  it('pass on a hosted deployment, and on an edge one but for the two that need policies authored', async () => {
    const hosted = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: NAMES,
    });
    expect(hosted.results.map((r) => [r.id, r.outcome, r.failures])).toEqual(
      NAMES.map((id) => [id, 'passed', []])
    );
    const edge = await runAgainstMock({
      deployment: 'edge',
      spec: loadCommittedDocument(),
      only: NAMES,
    });
    const needPolicies = [
      'rev21-policy-ref-carries-its-name',
      'rev21-resumption-and-record-keep-bare-policy-refs',
    ];
    expect(edge.results.map((r) => [r.id, r.outcome])).toEqual(
      NAMES.map((id) => [id, needPolicies.includes(id) ? 'skipped' : 'passed'])
    );
  });

  it('still pass, on absence, against a rev 20 deployment that omits every name', async () => {
    const run = await runAgainstMock({
      deployment: 'hosted',
      spec: loadCommittedDocument(),
      only: NAMES,
      restrictions: { names: false },
    });
    expect(run.results.map((r) => [r.id, r.outcome, r.failures])).toEqual(
      NAMES.map((id) => [id, 'passed', []])
    );
  });
});

describe('a rev 20 deployment, with all three restrictions together', () => {
  it('fails no scenario of the whole corpus, on hosted or on edge', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const run = await runAgainstMock({
        deployment,
        spec: loadCommittedDocument(),
        restrictions: { tags: false, owned: false, names: false },
      });
      const failed = run.results
        .filter((r) => r.outcome === 'failed')
        .map((r) => [r.id, r.failures]);
      expect(failed, deployment).toEqual([]);
      expect(run.results.length, deployment).toBeGreaterThan(0);
    }
  }, 600_000);
});
