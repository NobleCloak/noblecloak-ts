/**
 * Call limits (rev 23, the feature `policies.call_limits`): the shape of a `call_limit` configuration, the three
 * examples of the design, and what the document says of the ceiling.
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

const nightly = { type: 'service', id: 'sp_nightly_sync' };

/** "Everyone 500 a minute except Nightly sync", "Nightly sync 2,000 a minute", "Everyone, refunds 20 an hour". */
const EXAMPLES = [
  {
    kind: 'call_limit',
    subjects: [{ type: 'organization' }],
    targets: { tools: 'all' },
    config: { calls: 500, per: 'minute', except: [nightly] },
  },
  {
    kind: 'call_limit',
    subjects: [nightly],
    targets: { tools: 'all' },
    config: { calls: 2000, per: 'minute' },
  },
  {
    kind: 'call_limit',
    subjects: [{ type: 'organization' }],
    targets: { tools: ['mcp:stripe:create_refund'] },
    config: { calls: 20, per: 'hour' },
  },
] as const;

describe('rev 23: the call_limit configuration', () => {
  const config = index.schema('CallLimitConfig');
  const write = index.schema('PolicyWrite');

  it('takes the three examples of the design', () => {
    for (const example of EXAMPLES) {
      expect(write(example), JSON.stringify(example)).toBe(true);
      expect(config(example.config), JSON.stringify(example.config)).toBe(true);
    }
  });

  it('takes each period, the bounds of calls, and 100 exceptions', () => {
    for (const per of ['minute', 'hour', 'day']) expect(config({ calls: 1, per }), per).toBe(true);
    expect(config({ calls: 1_000_000, per: 'day' })).toBe(true);
    const except = Array.from({ length: 100 }, (_, i) => ({ type: 'user', id: `u${String(i)}` }));
    expect(config({ calls: 5, per: 'minute', except })).toBe(true);
    expect(
      config({ calls: 5, per: 'minute', except: [...except, { type: 'user', id: 'over' }] })
    ).toBe(false);
  });

  it.each([
    ['calls 0', { calls: 0, per: 'minute' }],
    ['calls 1.5', { calls: 1.5, per: 'minute' }],
    ['calls above a million', { calls: 1_000_001, per: 'minute' }],
    ['per week', { calls: 5, per: 'week' }],
    ['no calls', { per: 'minute' }],
    ['no per', { calls: 5 }],
    ['an empty except', { calls: 5, per: 'minute', except: [] }],
    ['the same exception twice', { calls: 5, per: 'minute', except: [nightly, nightly] }],
    ['an unknown member', { calls: 5, per: 'minute', mode: 'deny' }],
  ])('refuses %s', (_, value) => {
    expect(config(value)).toBe(false);
    expect(write({ ...EXAMPLES[1], config: value })).toBe(false);
  });
});

describe('rev 23: call limits in the document', () => {
  it('names the kind as a known value of an open PolicyKind, and the feature', () => {
    expect(schemas.PolicyKind?.enum).toBeUndefined();
    expect(schemas.PolicyKind?.['x-noblecloak-known-values']).toContain('call_limit');
    expect(FEATURES as readonly string[]).toContain('policies.call_limits');
    expect(flat(properties('Capabilities').features?.description)).toContain(
      '`policies.call_limits`'
    );
    expect(description).toContain('the feature `policies.call_limits`');
  });

  it('adds an optional call_ceiling to the closed limits of Capabilities, counted by the minute', () => {
    const limits: Node = properties('Capabilities').limits ?? {};
    expect(limits.additionalProperties).toBe(false);
    expect(limits.required).toBeUndefined();
    expect((limits.properties as Node).call_ceiling).toMatchObject({
      type: 'object',
      required: ['calls', 'per'],
      additionalProperties: false,
      properties: { calls: { type: 'integer', minimum: 1 }, per: { const: 'minute' } },
    });
  });

  it('says that a limit that excepts the role `everyone` covers nobody', () => {
    expect(description).toContain(
      'The role `everyone` there is taken, and such a limit covers nobody.'
    );
    expect(flat(properties('CallLimitConfig').except?.description)).toContain(
      'a limit that excepts it covers nobody'
    );
  });

  it('says where a limit does not hold', () => {
    const [, section = ''] = /\*\*How often a caller may call(.*?)\*\*Who registers tools/.exec(
      description
    ) ?? ['', ''];
    for (const phrase of [
      '`POST /v1/decisions`',
      'AuthZEN',
      'a simulation',
      'edge proxy',
      'policy bundle',
      '`rate_limited`',
      'opens no approval',
      'may let calls through',
    ])
      expect(section, phrase).toContain(phrase);
  });
});
