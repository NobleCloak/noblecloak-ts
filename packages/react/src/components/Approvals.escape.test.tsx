// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { ApprovalSummary } from '../approvals-types.js';
import { at, cardAt, cardsOf, queueRows, renderController } from '../testing/component-harness.js';
import { approvalSummary, detailStates, fakeController } from '../testing/fake-controller.js';

afterEach(cleanup);

const RLO = String.fromCharCode(0x202e);
/** The escape as the component prints it: a backslash, then `u202E`. */
const ESC = String.fromCharCode(0x5c) + 'u202E';
const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);
/**
 * U+2068 and U+2069 are not in this list: the component puts them around the tool and the source of a title itself.
 * A hostile value cannot smuggle one in: the test below checks they are balanced, and `escapeInvisible` turns the
 * ones a value holds into escapes.
 */
const HIDDEN_CODES = [
  0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x200b, 0x200e, 0x200f, 0x2028, 0x2029,
  0xfff9, 0xfffa, 0xfffb,
];
const hasRaw = (text: string): boolean =>
  HIDDEN_CODES.some((code) => text.includes(String.fromCharCode(code)));
const count = (text: string, mark: string): number => text.split(mark).length - 1;

function hostile(): ReturnType<typeof approvalSummary> {
  return approvalSummary({
    tool_ref: `ext:evil:${RLO}tpircs`,
    scope_id: `scope${RLO}1`,
    agent: { id: `agent${RLO}x`, parent: `par${RLO}ent` },
    run: { id: `run${RLO}1`, kind: `kind${RLO}z` as 'external' },
    policy: { id: `pol${RLO}icy`, version: 1 },
    continuation_kind: `cont${RLO}k`,
    resolution_history: [
      {
        resolution: 'escalated',
        by: { id: `by${RLO}someone`, kind: 'user', display_name: `Ann${RLO}Lee` },
        at: '2026-10-05T12:00:00Z',
        reason: `Approved ✓${RLO}`,
      },
    ],
  });
}

/** The hostile approval as a read card (with its details and raw approval open), and a plain one beside it. */
function renderHostile(approval: ApprovalSummary, others: readonly ApprovalSummary[] = []) {
  const view = renderController(
    fakeController({
      approvals: [approval, ...others],
      details: cardsOf({ id: approval.id, status: 'loaded', approval, arguments: { a: 1 } }),
    })
  );
  fireEvent.click(within(cardAt(0)).getByRole('button', { name: 'Show details' }));
  return view;
}

describe('c1-2 every server-controlled string is escaped and isolated', () => {
  it('renders no raw bidirectional control anywhere, on the cards, their details and the raw approval', () => {
    const { container } = renderHostile(hostile(), queueRows(1));
    expect(hasRaw(container.textContent)).toBe(false);
    expect(count(container.textContent, FSI)).toBe(count(container.textContent, PDI));
    expect(container.textContent).toContain(ESC);
  });

  it('puts the tool name, the history reason and the ids in <bdi>', () => {
    const { container } = renderHostile(hostile());
    const isolated = [...container.querySelectorAll('bdi')].map((node) => node.textContent);
    expect(isolated).toContain(`ext:evil:${ESC}tpircs`);
    expect(isolated).toContain(`Approved ✓${ESC}`);
    // The ids are in the raw approval, the only place a card shows one.
    const raw = at([...container.querySelectorAll<HTMLElement>('.nc-raw')], 0);
    const rawIsolated = [...raw.querySelectorAll('bdi')].map((node) => node.textContent);
    expect(rawIsolated).toContain(`agent${ESC}x`);
    expect(rawIsolated).toContain(`run${ESC}1`);
    expect(rawIsolated).toContain(`pol${ESC}icy`);
    expect(rawIsolated).toContain(`scope${ESC}1`);
    // Who decided is named in the history, escaped and isolated; the id behind the name is not shown on the card.
    expect(isolated.some((text) => text.includes(`Ann${ESC}Lee`))).toBe(true);
    expect(container.textContent).not.toContain(`by${ESC}someone`);
    // The heading says the request in words; the tool name in it is escaped like any other.
    expect(screen.getByRole('heading', { level: 3 }).querySelector('bdi')?.textContent).toBe(
      `Someone wants to use ${FSI}“${ESC}tpircs”${PDI} (${FSI}ext:evil${PDI})`
    );
  });

  it('a history reason that reads "Approved ✓" is never the component status text', () => {
    const { container } = renderHostile(hostile());
    const live = container.querySelector('.nc-live');
    expect(live?.textContent).toBe('1 request is waiting for you.');
    expect(live?.textContent).not.toContain('Approved');
    const reason = [...container.querySelectorAll('li p')].find((p) =>
      p.textContent.includes('Approved ✓')
    );
    expect(reason?.querySelector('bdi')).not.toBeNull();
  });
});

describe('c2-9 a very long tool reference is cut on the card and in its heading, whole in the raw approval', () => {
  it('shows 200 characters and an ellipsis, with the full value in the raw facts', () => {
    const long = 'tool-' + 'x'.repeat(1000);
    renderController(
      fakeController({
        approvals: [approvalSummary({ id: 'apr_1', tool_ref: long })],
        details: cardsOf(detailStates('apr_1', { approval: { tool_ref: long } }).loaded),
      })
    );
    // The title cuts the tool at 80 characters; the card also shows the reference, cut at 200, and the raw facts all of it.
    const title = `Someone wants to ${FSI}${long.slice(0, 80).replace('-', ' ')}…${PDI}`;
    expect(document.querySelector('.nc-approval-card > h3')?.textContent).toBe(title);
    expect(document.querySelector('.nc-row-ref')?.textContent).toBe(`${long.slice(0, 200)}…`);
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    const raw = [...document.querySelectorAll('.nc-raw .nc-facts dd')].map((dd) => dd.textContent);
    expect(raw).toContain(long);
  });
});
