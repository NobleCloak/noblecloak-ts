import type { Meta, StoryObj } from '@storybook/react-vite';

import { otherViewOf, policyOf } from '../src/permissions-parse.js';
import { ModeLegend, Permissions, PolicyEditor, PolicySimulation } from '../src/permissions.js';
import type { PoliciesController } from '../src/permissions.js';
import { FAKE_POLICIES, fakePoliciesController } from '../src/testing/permissions-fake.js';

/**
 * The permissions components over a fixture controller (no service), rendered with the stylesheet the package ships.
 * A cell shows the published policy that governs the pair, or "No policy"; a cell never shows a composed value (the
 * Effective access view, which needs a service, does).
 */
const meta: Meta<typeof Permissions> = {
  title: 'Permissions/Permissions',
  component: Permissions,
  parameters: { layout: 'padded' },
};

export default meta;

type Story = StoryObj<typeof Permissions>;

/** The fixture controller with limits, a restriction, a payment tool that says nothing and what a limit has used. */
function limitsController(): PoliciesController {
  const base = fakePoliciesController();
  const limit = (row: Record<string, unknown>) => {
    const policy = policyOf({
      version: 1,
      source: 'authored',
      state: 'published',
      published_at: '2026-12-01T09:00:00.000Z',
      subjects: [{ type: 'organization' }],
      targets: { tools: 'all' },
      ...row,
    });
    if (policy === undefined) throw new Error('fixture policy does not parse');
    return { policy, view: otherViewOf(policy) };
  };
  return {
    ...base,
    facts: {
      ...base.facts,
      served: true,
      author: true,
      publish: true,
      importExport: false,
      principals: false,
      connections: true,
      runs: true,
      suggested: false,
      approvals: true,
      tightestWins: true,
      retire: true,
      callLimits: true,
      callCeiling: { calls: 300, per: 'minute' },
      spendingLimits: true,
      availability: true,
    },
    tools: [
      ...base.tools,
      {
        id: 't_pay',
        toolRef: 'mcp:payments:send_payout',
        connectionId: 'conn_payments',
        status: 'active',
        statusKnown: true,
        spendMissing: true,
      },
    ],
    others: {
      status: 'ready',
      policies: [
        limit({
          id: 'pol_calls',
          kind: 'call_limit',
          name: 'Nightly sync',
          subjects: [{ type: 'service', id: 'sp_nightly' }],
          config: { calls: 2000, per: 'minute' },
        }),
        limit({
          id: 'pol_cap',
          kind: 'spending',
          name: 'Refund cap',
          subjects: [{ type: 'role', id: 'support' }],
          config: {
            limit: { amount: 5000, currency: 'USD' },
            per: 'day',
            total: 'together',
            over: 'ask',
            time_zone: 'America/New_York',
          },
        }),
        limit({
          id: 'pol_connect',
          kind: 'availability',
          name: 'Who connects',
          config: { actions: ['connect'], only: [{ role: 'finance' }] },
        }),
      ],
    },
    spendingUsage: () =>
      Promise.resolve({
        ok: true,
        usage: {
          resetsAt: '2026-12-28T05:00:00.000Z',
          limit: { amount: 5000, currency: 'USD' },
          total: 'together',
          spent: 3200,
          callers: [],
        },
      }),
  };
}

export const Table: Story = {
  render: () => (
    <Permissions
      controller={fakePoliciesController({
        roles: [{ id: 'member' }, { id: 'admin', label: 'Administrators' }],
      })}
    />
  ),
};

/** The Limits and "Who may connect or attach" sections of a service that lists rev 23's policy features. */
export const LimitsAndAvailability: Story = {
  render: () => <Permissions controller={limitsController()} />,
};

export const ReadOnly: Story = {
  render: () => (
    <Permissions
      controller={fakePoliciesController({
        snapshot: {
          authoring: { readOnly: true, reason: 'not_offered', canPublish: false, canRetire: false },
        },
      })}
    />
  ),
};

export const Loading: Story = {
  render: () => (
    <Permissions controller={fakePoliciesController({ snapshot: { status: 'loading' } })} />
  ),
};

export const NotOffered: Story = {
  render: () => (
    <Permissions controller={fakePoliciesController({ snapshot: { status: 'unavailable' } })} />
  ),
};

export const ReadFailed: Story = {
  render: () => (
    <Permissions
      controller={fakePoliciesController({
        snapshot: {
          status: 'error',
          error: { kind: 'unavailable', code: 'service_unavailable', title: 'down', status: 503 },
        },
      })}
    />
  ),
};

export const Editor: Story = {
  render: () => (
    <PolicyEditor controller={fakePoliciesController()} policyId={FAKE_POLICIES[0]?.id ?? ''} />
  ),
};

export const Simulation: Story = {
  render: () => (
    <PolicySimulation
      controller={fakePoliciesController({
        simulation: {
          status: 'done',
          draftVersion: 3,
          result: {
            decision: 'step_up',
            reason: 'approval_required',
            actionDigest: 'a'.repeat(64),
            enforced: false,
            wouldBe: 'step_up',
            policy: { id: 'pol_ask', version: 3 },
            appliesToCaller: true,
            considered: {
              policies: [
                {
                  kind: 'tool_invocation',
                  id: 'pol_ask',
                  version: 3,
                  result: 'ask',
                  subject: { type: 'role', id: 'member' },
                  name: 'Ask before tracker writes',
                },
                {
                  kind: 'duplicate_requests',
                  id: null,
                  version: null,
                  result: 'none',
                  source: 'default',
                },
              ],
              composed: { decision: 'step_up', reason: 'approval_required' },
            },
          },
        },
      })}
      policyId="pol_ask"
    />
  ),
};

export const Legend: Story = {
  render: () => <ModeLegend />,
};
