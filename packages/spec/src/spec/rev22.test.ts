/**
 * The shape of revision 22 that a test of the document can hold: what carries arguments beside a view, and the
 * views of a proposal's preview.
 */
import { describe, expect, it } from 'vitest';

import { SpecIndex } from './validate.js';
import { loadCommittedDocument } from './testing.js';

type Node = Record<string, unknown>;

const document = loadCommittedDocument();
const schemas = (document.components as Node).schemas as Record<string, Node>;

/** Every object schema under `components.schemas`, with where it is. */
function objects(
  node: unknown,
  at: string,
  out: { at: string; schema: Node; properties: string[] }[] = []
): { at: string; schema: Node; properties: string[] }[] {
  if (Array.isArray(node)) node.forEach((item, i) => objects(item, `${at}.${String(i)}`, out));
  else if (typeof node === 'object' && node !== null) {
    const schema = node as Node;
    if (typeof schema.properties === 'object' && schema.properties !== null)
      out.push({ at, schema, properties: Object.keys(schema.properties) });
    for (const [key, child] of Object.entries(schema)) objects(child, `${at}.${key}`, out);
  }
  return out;
}

describe('rev 22: nothing carries unmasked arguments beside a view', () => {
  const withView = objects(schemas, 'schemas').filter((o) =>
    o.properties.includes('arguments_view')
  );

  it('has a view beside the arguments on an approval and on what a simulation says an approver sees', () => {
    expect(withView.map((o) => o.at)).toEqual([
      'schemas.Approval',
      'schemas.SimulateResult.properties.approver_arguments',
    ]);
  });

  it('gives each of them one member that holds arguments, the view of them, in a closed object', () => {
    for (const { at, schema, properties } of withView) {
      expect(
        properties.filter((p) => p.includes('argument') && p !== 'arguments_state').sort(),
        at
      ).toEqual(['arguments', 'arguments_view']);
      // `Approval` is open to later members; the rest of the closed objects take no other.
      if (at !== 'schemas.Approval') expect(schema.additionalProperties, at).toBe(false);
    }
  });

  it('keeps the opener statement, which carries a view, out of every response', () => {
    const referring = objects(schemas, 'schemas').filter((o) =>
      JSON.stringify(o.schema.properties).includes('#/components/schemas/OpenerStatement')
    );
    expect(referring.map((o) => o.at)).toEqual([
      'schemas.DecisionRequest',
      'schemas.CreateApprovalRequest',
    ]);
  });
});

describe('rev 22: how many hidden fields are listed', () => {
  const index = new SpecIndex(document);
  const paths = (count: number, extra: Node = {}): Node[] =>
    Array.from({ length: count }, (_, i) => ({ path: `.f${String(i)}`, ...extra }));
  const lists = (count: number): Node => ({
    default: 'withhold',
    withheld: paths(count),
    masked: paths(count, { mask: 'last4' }),
  });

  it('has no bound on an approval, whose views may name more than one of them can', () => {
    expect(index.schema('ArgumentsView')({ ...lists(320), applied_by: 'deployment' })).toBe(true);
  });

  it('is at most 256 of each in what an opener sends', () => {
    const fits = index.schema('OpenerStatement');
    const statement = (view: Node): Node => ({ view: { arguments: {}, ...view }, evaluated: [] });
    expect(fits(statement(lists(256)))).toBe(true);
    for (const member of ['withheld', 'masked'])
      expect(fits(statement({ ...lists(0), [member]: lists(257)[member] })), member).toBe(false);
  });
});

describe('rev 22: the views of a proposal preview', () => {
  const fits = new SpecIndex(document).schema('ApprovalPreview');
  const entry = { tool_ref: 'mcp:a:b', view: { default: 'redact' }, shows_more: false };
  const preview = (views: unknown[]): unknown => ({ simulations: [], loosening: [], views });

  it('takes an entry with and without a subject', () => {
    expect(fits(preview([entry, { ...entry, subject: { type: 'role', id: 'finance' } }]))).toBe(
      true
    );
  });

  it('refuses an entry that lacks a member or has another', () => {
    for (const member of ['tool_ref', 'view', 'shows_more']) {
      const without = Object.fromEntries(Object.entries(entry).filter(([key]) => key !== member));
      expect(fits(preview([without])), member).toBe(false);
    }
    expect(fits(preview([{ ...entry, arguments: {} }]))).toBe(false);
  });
});
