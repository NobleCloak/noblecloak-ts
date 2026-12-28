/**
 * The shape of revision 23 that a test of the document can hold: every addition is optional and leaves the closed
 * shapes a rev 22 client reads as they were, and what an `availability` configuration takes.
 */
import { describe, expect, it } from 'vitest';

import { FEATURES } from './families.js';
import { SpecIndex } from './validate.js';
import { loadCommittedDocument } from './testing.js';

type Node = Record<string, unknown>;

const document = loadCommittedDocument();
const schemas = (document.components as Node).schemas as Record<string, Node>;
const index = new SpecIndex(document);
const properties = (name: string): Record<string, Node> =>
  schemas[name]?.properties as Record<string, Node>;
const flat = (node: unknown): string => String(node).replace(/\s+/g, ' ');
const description = flat((document.info as Node).description);

describe('rev 23: the features', () => {
  it('are named in the description of Capabilities.features and known to the suite', () => {
    const features = flat(properties('Capabilities').features?.description);
    for (const name of [
      'approvals.arguments_kept',
      'policies.self_tightening',
      'policies.availability',
    ]) {
      expect(features).toContain(`\`${name}\``);
      expect(FEATURES as readonly string[]).toContain(name);
      expect(description).toContain(`the feature \`${name}\``);
    }
  });

  it('leave connections.user_links out of the hosted-only features', () => {
    const features = flat(properties('Capabilities').features?.description);
    const [, hostedOnly = ''] = /the hosted-only features \((.*?)\) and the features/.exec(
      features.replace(/\((rev[^)]*)\)/g, '[$1]')
    ) ?? [''];
    expect(hostedOnly).toContain('`connections.oauth`');
    expect(hostedOnly).not.toContain('`connections.user_links`');
  });
});

describe('rev 23: what a rev 22 client reads is unchanged', () => {
  it('keeps PrincipalKind and PolicyTargets as they were', () => {
    expect(schemas.PrincipalKind?.enum).toEqual(['user', 'agent', 'service', 'group', 'role']);
    expect(schemas.PolicyTargets).toMatchObject({
      required: ['tools'],
      additionalProperties: false,
    });
    expect(Object.keys(properties('PolicyTargets'))).toEqual(['tools']);
    expect(properties('Approval').arguments_state?.enum).toEqual([
      'shown',
      'not_enabled',
      'not_sent',
      'withheld',
      'final',
    ]);
  });

  it('requires none of the added members', () => {
    for (const [schema, member] of [
      ['PrincipalRef', 'external'],
      ['NamedPrincipalRef', 'external'],
      ['Record', 'approval_unused'],
      ['Policy', 'authority'],
      ['Connection', 'provider_ref'],
    ] as const) {
      expect(Object.keys(properties(schema)), schema).toContain(member);
      expect(schemas[schema]?.required, schema).not.toContain(member);
    }
  });

  it('takes the marks only as true, and no authority on a write', () => {
    const ref = index.schema('PrincipalRef');
    expect(ref({ id: 'u', kind: 'user', external: true })).toBe(true);
    expect(ref({ id: 'u', kind: 'user', external: false })).toBe(false);
    expect(properties('Record').approval_unused).toMatchObject({ const: true });
    expect(Object.keys(properties('PolicyWrite'))).not.toContain('authority');
  });
});

describe('rev 23: what the text withholds for an external person', () => {
  it('keeps email from them, whose kind is user, and the approver surface from the member they are matched to', () => {
    expect(flat(properties('NamedPrincipalRef').email?.description)).toContain(
      'absent for a service, agent or guest reader, or (rev 23) an external person'
    );
    expect(flat(properties('Approval').requester_match?.description)).toContain(
      'that member may not resolve this approval, from the approver surface either'
    );
    expect(description).toContain('for that member the approver surface makes no exception');
  });
});

describe('rev 23: an availability configuration', () => {
  const fits = index.schema('AvailabilityConfig');
  const finance = [{ role: 'finance' }];

  it('says who may, or who may not, for connect, attach or both', () => {
    for (const config of [
      { actions: ['connect'], only: finance },
      { actions: ['attach'], except: [{ role: 'intern' }, { user: 'u1' }] },
      { actions: ['connect', 'attach'], providers: ['p1'], only: finance },
    ])
      expect(fits(config), JSON.stringify(config)).toBe(true);
  });

  it('refuses both lists or neither, an empty one, providers without connect, and what it does not name', () => {
    for (const config of [
      { actions: ['connect'] },
      { actions: ['connect'], only: finance, except: finance },
      { actions: ['connect'], only: [] },
      { actions: [], only: finance },
      { actions: ['run'], only: finance },
      { actions: ['attach'], providers: ['p1'], only: finance },
      { actions: ['connect'], providers: [], only: finance },
      { actions: ['connect'], only: [{ role: 'finance', when: [] }] },
      { actions: ['connect'], only: [{ group: 'g' }] },
      { actions: ['connect'], only: finance, mode: 'deny' },
    ])
      expect(fits(config), JSON.stringify(config)).toBe(false);
  });
});

describe('rev 23: a service row in a policy-set proposal', () => {
  const rows = properties('PolicySetEntry').role;

  it('is added after the kinds a rev 22 deployment takes, and is a known value of row_kinds', () => {
    expect(rows?.enum).toEqual(['baseline', 'tightening', 'role', 'service']);
    const proposals = properties('Capabilities').proposals?.properties as Record<string, Node>;
    expect((proposals.row_kinds?.items as Node)['x-noblecloak-known-values']).toEqual(rows?.enum);
  });

  it('is for any service principal, needs no agent and no entitlement, and never loosens another policy', () => {
    const text = flat(schemas.PolicySetProposal?.description);
    expect(text).toContain(
      'where `id` names any service principal of the organisation, not only the one in `agent.principal_id`'
    );
    expect(text).toContain('it needs no `agent` and no entitlement');
    expect(text).toContain('under tightest-wins it never loosens one of them');
  });

  it('may be the subject of an entry in loosening, ineffective and views', () => {
    const fits = index.schema('ApprovalPreview');
    const subject = { type: 'service', id: 'sp_1' };
    expect(
      fits({
        simulations: [],
        loosening: [{ tool_ref: 'ext:t', from: 'ask', to: 'always_allow', subject }],
        ineffective: [{ tool_ref: 'ext:t', subject }],
        views: [{ tool_ref: 'ext:t', subject, view: { default: 'show' }, shows_more: true }],
      })
    ).toBe(true);
  });
});

describe('rev 23: what the text says of a finished approval', () => {
  const [, section = ''] = description.split('**What a finished approval keeps');
  const kept = section.split('**Argument views')[0] ?? '';

  it('is what it showed, never that an approver saw it, and no promise that it is there', () => {
    expect(kept).toContain('It is what the approval showed.');
    expect(kept).toContain('never a statement that anybody saw it');
    expect(kept).toContain('does not promise that a finished approval has its arguments');
  });
});
