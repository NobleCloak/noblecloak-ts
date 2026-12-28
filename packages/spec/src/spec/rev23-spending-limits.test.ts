/**
 * Spending limits (rev 23, the feature `policies.spending_limits`): the shape of a `spending` configuration and of
 * `ToolSpend`, the three examples of the design, the decimals of a currency (which the schema cannot say), and what
 * the document says of limits and of where they do not hold.
 */
import { describe, expect, it } from 'vitest';

import { currencyDecimals, fitsCurrency, isCurrencyCode } from './currency.js';
import { FEATURES } from './families.js';
import { SpecIndex } from './validate.js';
import { loadCommittedDocument } from './testing.js';

type Node = Record<string, unknown>;

const document = loadCommittedDocument();
const schemas = (document.components as Node).schemas as Record<string, Node>;
const paths = document.paths as Record<string, Record<string, Node>>;
const index = new SpecIndex(document);
const properties = (name: string): Record<string, Node> =>
  schemas[name]?.properties as Record<string, Node>;
const flat = (node: unknown): string => String(node).replace(/\s+/g, ' ');
const description = flat((document.info as Node).description);

const usd = (amount: number) => ({ amount, currency: 'USD' });

/** "Support, together $5,000 a day", "Everyone, each $500 a day", "Purchasing, together $20,000 a month". */
const EXAMPLES = [
  {
    kind: 'spending',
    subjects: [{ type: 'role', id: 'support' }],
    targets: { tools: ['mcp:stripe:create_refund'] },
    config: { limit: usd(5000), per: 'day', total: 'together', over: 'ask' },
  },
  {
    kind: 'spending',
    subjects: [{ type: 'organization' }],
    targets: { tools: ['mcp:stripe:create_refund'] },
    config: { limit: usd(500), per: 'day', total: 'each', over: 'deny' },
  },
  {
    kind: 'spending',
    subjects: [{ type: 'role', id: 'purchasing' }],
    targets: { tools: 'all' },
    config: { limit: usd(20000), per: 'month', total: 'together', over: 'deny' },
  },
] as const;

describe('rev 23: the spending configuration', () => {
  const config = index.schema('SpendingConfig');
  const write = index.schema('PolicyWrite');
  const base = EXAMPLES[1].config;

  it('takes the three examples of the design', () => {
    for (const example of EXAMPLES) {
      expect(write(example), JSON.stringify(example)).toBe(true);
      expect(config(example.config), JSON.stringify(example.config)).toBe(true);
    }
  });

  it('takes no over, a time zone, the bounds of the amount and 100 exceptions', () => {
    const except = Array.from({ length: 100 }, (_, i) => ({ type: 'user', id: `u${String(i)}` }));
    expect(config({ limit: usd(0.01), per: 'day', total: 'each' })).toBe(true);
    expect(config({ ...base, limit: usd(1_000_000_000_000) })).toBe(true);
    expect(config({ ...base, time_zone: 'America/New_York', except })).toBe(true);
    expect(config({ ...base, except: [...except, { type: 'user', id: 'over' }] })).toBe(false);
  });

  it.each([
    ['amount 0', { ...base, limit: usd(0) }],
    ['a negative amount', { ...base, limit: usd(-1) }],
    ['an amount above the bound', { ...base, limit: usd(1_000_000_000_001) }],
    ['an amount as a string', { ...base, limit: { amount: '5', currency: 'USD' } }],
    ['per week', { ...base, per: 'week' }],
    ['no total', { limit: usd(5), per: 'day' }],
    ['no per', { limit: usd(5), total: 'each' }],
    ['no limit', { per: 'day', total: 'each' }],
    ['currency usd', { ...base, limit: { amount: 5, currency: 'usd' } }],
    ['no currency', { ...base, limit: { amount: 5 } }],
    ['an unknown over', { ...base, over: 'allow' }],
    ['an empty time_zone', { ...base, time_zone: '' }],
    ['an empty except', { ...base, except: [] }],
    ['an unknown member', { ...base, mode: 'deny' }],
    ['an unknown member of limit', { ...base, limit: { ...usd(5), cents: 500 } }],
  ])('refuses %s', (_, value) => {
    expect(config(value)).toBe(false);
    expect(write({ ...EXAMPLES[1], config: value })).toBe(false);
  });

  it('is no longer provisional', () => {
    expect(schemas.SpendingConfig?.['x-noblecloak-status']).toBeUndefined();
    expect(flat(schemas.PolicyKind?.description)).not.toContain('`spending` (provisional)');
  });
});

describe('rev 23: the decimals of a currency', () => {
  it.each([
    ['USD', 2],
    ['EUR', 2],
    ['JPY', 0],
    ['KWD', 3],
    ['BHD', 3],
    ['CLF', 4],
  ])('gives %s %i', (code, decimals) => {
    expect(currencyDecimals(code)).toBe(decimals);
  });

  it('knows the codes of ISO 4217 and no others', () => {
    expect(isCurrencyCode('USD')).toBe(true);
    expect(isCurrencyCode('ZZZ')).toBe(false);
    expect(isCurrencyCode('usd')).toBe(false);
  });

  // Not asked of the runtime: Node's `Intl` may list none of the first four, and it lists withdrawn codes, as Bun's does.
  it('takes the same codes on every runtime', () => {
    for (const code of ['CLF', 'UYW', 'UYI', 'VED', 'XCG', 'ZWG'])
      expect(isCurrencyCode(code), code).toBe(true);
    for (const withdrawn of ['DEM', 'ESP', 'ANG', 'BGN', 'CUC', 'HRK'])
      expect(isCurrencyCode(withdrawn), withdrawn).toBe(false);
  });

  it('has a code for every currency it gives other than two decimals', () => {
    const listed =
      'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF BHD IQD JOD KWD LYD OMR TND CLF UYW';
    for (const code of listed.split(' ')) {
      expect(isCurrencyCode(code), code).toBe(true);
      expect(currencyDecimals(code), code).not.toBe(2);
    }
  });

  it.each([
    [10.01, 'USD', true],
    [10.001, 'USD', false],
    [0.5, 'JPY', false],
    [500, 'JPY', true],
    [0.001, 'KWD', true],
    [0.0001, 'KWD', false],
    // The decimal text of the number decides: 0.1 + 0.2 reads as 0.30000000000000004.
    [0.1 + 0.2, 'USD', false],
    [1.1, 'USD', true],
    [1_000_000_000_000, 'USD', true],
    [1e-7, 'USD', false],
  ])('%f %s fits: %s', (amount, code, fits) => {
    expect(fitsCurrency(amount, code)).toBe(fits);
  });
});

describe('rev 23: ToolSpend', () => {
  const spend = index.schema('ToolSpend');
  const amount = { path: '.amount', unit: 'minor' };

  it('takes a path or a fixed currency, and both units', () => {
    expect(spend({ amount, currency: { path: '.currency' } })).toBe(true);
    expect(spend({ amount: { path: '.a.b[0]', unit: 'major' }, currency: { fixed: 'USD' } })).toBe(
      true
    );
  });

  it.each([
    ['no unit', { amount: { path: '.amount' }, currency: { fixed: 'USD' } }],
    ['an unknown unit', { amount: { path: '.a', unit: 'cents' }, currency: { fixed: 'USD' } }],
    ['no path', { amount: { unit: 'minor' }, currency: { fixed: 'USD' } }],
    ['both path and fixed', { amount, currency: { path: '.c', fixed: 'USD' } }],
    ['neither path nor fixed', { amount, currency: {} }],
    ['a lower-case fixed currency', { amount, currency: { fixed: 'usd' } }],
    [
      'a path with [*]',
      { amount: { path: '.lines[*].a', unit: 'minor' }, currency: { fixed: 'USD' } },
    ],
    ['a currency path with [*]', { amount, currency: { path: '.lines[*].c' } }],
    ['no amount', { currency: { fixed: 'USD' } }],
    ['no currency', { amount }],
    ['an unknown member', { amount, currency: { fixed: 'USD' }, per: 'day' }],
  ])('refuses %s', (_, value) => {
    expect(spend(value)).toBe(false);
  });

  it('says that a fixed currency ISO 4217 does not have is refused, which the schema cannot', () => {
    expect(spend({ amount, currency: { fixed: 'ZZZ' } })).toBe(true);
    expect(flat(properties('ToolSpend').currency?.description)).toContain('400 `invalid_request`');
  });

  it('is optional on a tool, its write and its patch, where null removes it', () => {
    const value = { amount, currency: { fixed: 'USD' } };
    expect(index.schema('ToolPatch')({ spend: null })).toBe(true);
    expect(index.schema('ToolPatch')({ spend: value })).toBe(true);
    expect(properties('Tool').spend).toBeDefined();
    expect(properties('ToolWrite').spend).toBeDefined();
    expect(schemas.Tool?.required).not.toContain('spend');
  });
});

describe('rev 23: spending limits in the document', () => {
  const [, section = ''] = /\*\*How much may be spent(.*?)\*\*Who registers tools/.exec(
    description
  ) ?? ['', ''];

  it('names the two features', () => {
    expect(FEATURES as readonly string[]).toContain('policies.spending_limits');
    expect(FEATURES as readonly string[]).toContain('tools.built_in');
    const features = flat(properties('Capabilities').features?.description);
    expect(features).toContain('`policies.spending_limits`');
    expect(features).toContain('`tools.built_in`');
    expect(description).toContain('the feature `policies.spending_limits`');
  });

  it('adds the spending read, the include parameter and the refusals of the tool writes', () => {
    const read = paths['/v1/policies/{id}/spending']?.get;
    expect(read?.['x-noblecloak-feature']).toBe('policies.spending_limits');
    expect(read?.['x-noblecloak-deployment']).toBe('hosted');
    const list = paths['/v1/tools']?.get;
    expect((list?.parameters as Node[]).map((p) => p.name)).toContain('include');
    expect(Object.keys(list?.responses as Node)).toContain('400');
    expect(Object.keys(paths['/v1/tools/{id}']?.patch?.responses as Node)).toContain('422');
  });

  it('asks for a limit in the currency of a call only where some limit covers the call', () => {
    expect(section).toContain(
      'A call that any limit covers is refused unless at least one of those limits is in its currency'
    );
    expect(section).toContain('A call that no limit covers is not refused for its currency.');
  });

  it('refuses an amount that is no whole number of minor units, in either unit', () => {
    expect(section).toContain('not a whole number of minor units');
    expect(section).toContain('a `minor` value with any fraction');
  });

  it('says that only an administrator writes spend, on POST and PATCH alike', () => {
    expect(section).toContain(
      'Only an administrator of the organisation sets, replaces or removes'
    );
    for (const [path, method] of [
      ['/v1/tools', 'post'],
      ['/v1/tools/{id}', 'patch'],
    ] as const)
      expect(flat(paths[path]?.[method]?.description), path).toContain(
        'only an administrator of the organisation'
      );
  });

  it('does not require over_by, which is given only to some readers', () => {
    expect(schemas.ApprovalOverLimit?.required).not.toContain('over_by');
    expect(flat(properties('ApprovalOverLimit').over_by?.description)).toContain(
      'only to an administrator'
    );
    expect(section).toContain('may resolve the approval now');
  });

  it('adds over_limits to an approval and the reason to a decision', () => {
    expect(properties('Approval').over_limits).toBeDefined();
    expect(flat(properties('Decision').reason?.description)).toContain('`spending_limit_reached`');
  });

  it('states the rules of counting and of approvals', () => {
    for (const phrase of [
      'at least one of those limits is in its currency',
      'counts, approved or not',
      'stays counted',
      'cannot reach its totals',
      'service credential',
      'with no person',
      'calls to that tool are refused while the limit names it',
      '`spending_limit_reached`',
    ])
      expect(section, phrase).toContain(phrase);
  });

  it('says where these limits do not hold, and promises nothing there', () => {
    for (const phrase of [
      '`POST /v1/decisions`',
      'AuthZEN',
      'a simulation',
      'edge proxy',
      'policy bundle',
    ])
      expect(section, phrase).toContain(phrase);
  });
});
