import { describe, expect, it } from 'vitest';

import { renderAdaptiveCard } from './adaptive-card.js';
import { renderBlockKit } from './block-kit.js';
import {
  APPROVALS_URL,
  APPROVAL_ID,
  OTHER_VIEWER,
  full,
  options,
} from './fixtures.test-support.js';
import { OPEN_UNDONE_ACTION_ID, SLACK_LIMITS } from './limits.js';
import { toApprovalCard } from './model.js';
import type { ApprovalCardOptions } from './model.js';
import { CARD_TEXT } from './text.js';

const ORIGINAL = '33333333-3333-4333-8333-33333333333c';
const ORIGINAL_URL = `https://approvals.example.com/approvals/${ORIGINAL}`;

const card = (extra: Record<string, unknown>, over: Partial<ApprovalCardOptions> = {}) =>
  toApprovalCard({ ...full(), ...extra }, OTHER_VIEWER, options(over));

const undo = { undo_of: { approval_id: ORIGINAL } };

const slack = (made: ReturnType<typeof card>) => renderBlockKit(made).message.blocks;
const teams = (made: ReturnType<typeof card>) => renderAdaptiveCard(made).card.body;

/** The blocks after the header and the headline that say the request is an undo. */
const slackLine = (made: ReturnType<typeof card>) =>
  slack(made).filter((block) => JSON.stringify(block).includes(CARD_TEXT.undoesCall));

describe('an approval that undoes another call (contract rev 24)', () => {
  it('says so in one line on both surfaces, under the headline, with a link to the original', () => {
    const made = card(undo);
    expect(made.undoes).toEqual({ approvalId: ORIGINAL, url: ORIGINAL_URL });
    expect(slack(made)[2]).toEqual({
      type: 'section',
      text: { type: 'plain_text', text: CARD_TEXT.undoesCall, emoji: false },
      accessory: {
        type: 'button',
        text: { type: 'plain_text', text: CARD_TEXT.openUndone, emoji: false },
        action_id: OPEN_UNDONE_ACTION_ID,
        url: ORIGINAL_URL,
      },
    });
    expect(teams(made).slice(2, 4)).toEqual([
      { type: 'TextBlock', text: CARD_TEXT.undoesCall, wrap: true },
      {
        type: 'ActionSet',
        actions: [{ type: 'Action.OpenUrl', title: CARD_TEXT.openUndone, url: ORIGINAL_URL }],
      },
    ]);
    expect(slackLine(made)).toHaveLength(1);
  });

  it('shows the call, the actions and everything else as for any approval', () => {
    const without = card({});
    const made = card(undo);
    expect(without.undoes).toBeUndefined();
    expect({ ...made, undoes: undefined }).toEqual({ ...without, undoes: undefined });
    expect(slack(made).filter((_, i) => i !== 2)).toEqual(slack(without));
    expect(teams(made).filter((_, i) => i !== 2 && i !== 3)).toEqual(teams(without));
    expect(JSON.stringify(slack(without))).not.toContain(CARD_TEXT.undoesCall);
    expect(JSON.stringify(teams(without))).not.toContain(CARD_TEXT.undoesCall);
  });

  it('says so on a request that is no longer pending', () => {
    for (const state of ['approved', 'rejected', 'consumed', 'expired'] as const) {
      const made = card({ ...undo, state });
      expect(slackLine(made), state).toHaveLength(1);
      expect(JSON.stringify(teams(made)), state).toContain(CARD_TEXT.undoesCall);
    }
  });

  it('keeps the line and drops the link where the original cannot be read or linked to', () => {
    const cases: [string, ReturnType<typeof card>][] = [
      ['not an object', card({ undo_of: 'apr_1' })],
      ['no id', card({ undo_of: {} })],
      ['an id that is a path step', card({ undo_of: { approval_id: '..' } })],
      ['a link without the id', card(undo, { approvalsUrl: 'https://approvals.example.com/a' })],
      [
        'a link that holds the id twice',
        card(undo, { approvalsUrl: `${APPROVALS_URL}?from=${APPROVAL_ID}` }),
      ],
      [
        'an id that is only part of a segment',
        card(undo, { approvalsUrl: `https://approvals.example.com/apr-${APPROVAL_ID}` }),
      ],
      ['an id that does not end its segment', card(undo, { approvalsUrl: `${APPROVALS_URL}-x` })],
    ];
    for (const [name, made] of cases) {
      expect(made.undoes?.url, name).toBeUndefined();
      // With no link to follow, the line names the original by its id, where there is one.
      const id = made.undoes?.approvalId;
      const named = id === undefined ? undefined : `Original request: ${id}`;
      expect(slack(made)[2], name).toEqual({
        type: 'section',
        text: { type: 'plain_text', text: CARD_TEXT.undoesCall, emoji: false },
      });
      if (named !== undefined)
        expect(slack(made)[3], name).toEqual({
          type: 'context',
          elements: [{ type: 'plain_text', text: named, emoji: false }],
        });
      expect(JSON.stringify(slack(made)).includes('Original request:'), name).toBe(
        named !== undefined
      );
      expect(teams(made)[2], name).toMatchObject({ text: CARD_TEXT.undoesCall });
      expect(teams(made)[3]?.type, name).not.toBe('ActionSet');
      expect(JSON.stringify(teams(made)).includes('Original request:'), name).toBe(
        named !== undefined
      );
    }
    expect(cases.filter(([, made]) => made.undoes?.approvalId !== undefined)).toHaveLength(5);
  });

  it('names the original by id on the minimal card too, and neutralises the id', () => {
    const made = card(
      { undo_of: { approval_id: '<!channel> **a**' } },
      { approvalsUrl: 'https://approvals.example.com/a' }
    );
    expect(JSON.stringify(slack(made)[3])).toContain('Original request: ');
    expect(JSON.stringify(slack(made)[3])).not.toContain('<!channel>');
    expect(JSON.stringify(teams(made)[3])).toContain('Original request: ');
    expect(JSON.stringify(teams(made)[3])).not.toContain('**a**');
  });

  it('links through a query value, and encodes the id', () => {
    const made = card(
      { undo_of: { approval_id: 'a/b c' } },
      { approvalsUrl: `https://approvals.example.com/open?approval=${APPROVAL_ID}&x=1` }
    );
    expect(made.undoes?.url).toBe('https://approvals.example.com/open?approval=a%2Fb%20c&x=1');
  });

  it('draws no button for a link the platforms would not take, and names the original', () => {
    const made = card(undo, {
      approvalsUrl: `ftp://approvals.example.com/approvals/${APPROVAL_ID}`,
    });
    expect(slack(made)[2]).not.toHaveProperty('accessory');
    expect(JSON.stringify(slack(made)[3])).toContain(`Original request: ${ORIGINAL}`);
    expect(teams(made)[3]).toMatchObject({
      type: 'TextBlock',
      text: expect.stringContaining('Original request: ') as unknown,
    });
    expect(SLACK_LIMITS.buttonUrl).toBeGreaterThan(0);
  });

  it('takes no listed action under the id of its own button', () => {
    const made = card({
      ...undo,
      available_actions: [
        {
          kind: 'resolve',
          id: OPEN_UNDONE_ACTION_ID,
          resolution: 'approved',
          label: 'Approve',
          inputs: [],
        },
      ],
    });
    expect(made.actions).toEqual([]);
    expect(made.degraded).toContain('actions_dropped');
  });
});
