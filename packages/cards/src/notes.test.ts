import { describe, expect, it } from 'vitest';

import { renderAdaptiveCard } from './adaptive-card.js';
import { renderBlockKit } from './block-kit.js';
import { OTHER_VIEWER, full, options } from './fixtures.test-support.js';
import { SLACK_LIMITS } from './limits.js';
import { toApprovalCard } from './model.js';
import type { ApprovalCardOptions } from './model.js';
import { MAX_NOTE_ENTRIES, cardNotes } from './notes.js';

const view = {
  default: 'withhold',
  withheld: [{ path: '.api_key', description: 'API key' }],
  masked: [{ path: '.card', mask: 'card_last4' }],
  applied_by: 'deployment',
};

const card = (extra: Record<string, unknown>, over: Partial<ApprovalCardOptions> = {}) =>
  toApprovalCard(
    { ...full(), arguments: { card: '•••• 4242' }, ...extra },
    OTHER_VIEWER,
    options(over)
  );

const rendered = (made: ReturnType<typeof card>): string[] => [
  JSON.stringify(renderBlockKit(made).message.blocks),
  JSON.stringify(renderAdaptiveCard(made).card),
];

describe('the notes of a card (rev 22)', () => {
  it('say on both surfaces what was masked and withheld, and keep the masked value as sent', () => {
    for (const out of rendered(card({ arguments_view: view }))) {
      expect(out).toContain('•••• 4242');
      expect(out).toContain('Masked: .card');
      expect(out).toContain('1 field withheld: .api');
      expect(out).toContain('API key');
      expect(out).toContain('Fields the policy does not name are withheld.');
    }
  });

  it('warn of an unmatched requester and of a proposed view that shows more', () => {
    const made = card({
      requester_match: 'none',
      preview: {
        views: [
          { tool_ref: 'mcp:a:b', shows_more: true },
          { tool_ref: 'mcp:a:c', shows_more: false },
        ],
      },
    });
    for (const out of rendered(made)) {
      expect(out).toContain('could not be matched to a member');
      expect(out).toContain('see more of their arguments than today');
      expect(out).not.toContain('a:c calls');
    }
  });

  it('say nothing of the view of a call the card does not show', () => {
    const made = card({ arguments_view: view }, { blockCallInChat: true });
    expect(made.notes).toBeUndefined();
  });

  it('say that a view which cannot be read hid something', () => {
    for (const arguments_view of [
      'all',
      { ...view, withheld: 'all' },
      { ...view, masked: [{ mask: 'last4' }] },
      { ...view, default: undefined },
      { ...view, applied_by: 1 },
    ])
      expect(cardNotes({ arguments_view }, true), JSON.stringify(arguments_view)).toEqual([
        expect.stringContaining('could not be read'),
      ]);
    expect(cardNotes({ arguments_view: null }, true)).toEqual([]);
  });

  it('are absent from a card with nothing to say, and from a closed one', () => {
    expect(card({}).notes).toBeUndefined();
    expect(card({ state: 'expired', requester_match: 'none' }).notes).toBeUndefined();
  });

  it('name at most ten fields and count the rest', () => {
    const withheld = Array.from({ length: MAX_NOTE_ENTRIES + 3 }, (_, i) => ({
      path: `.f${String(i)}`,
    }));
    const [line] = cardNotes({ arguments_view: { ...view, masked: [], withheld } }, true);
    expect(line).toContain('13 fields withheld');
    expect(line).toContain('and 3 more');
    expect(line).not.toContain('.f10');
  });

  it('split the Slack notes into sections within the limit, keeping every line', () => {
    const made = card({
      requester_match: 'none',
      preview: {
        views: Array.from({ length: MAX_NOTE_ENTRIES }, (_, i) => ({
          tool_ref: `mcp:${'t'.repeat(200)}:${String(i)}`,
          shows_more: true,
        })),
      },
      arguments_view: view,
    });
    const texts = renderBlockKit(made).message.blocks.map(
      (block) => (block as { text?: { text?: string } }).text?.text ?? ''
    );
    for (const text of texts) expect(text.length).toBeLessThanOrEqual(SLACK_LIMITS.sectionText);
    const all = texts.join('\n');
    for (const note of made.notes ?? []) expect(all).toContain(note);
  });

  it('keep the Slack section within its limit, whatever the descriptions', () => {
    const long = Array.from({ length: 10 }, (_, i) => ({
      path: `.f${String(i)}`,
      description: '<&>'.repeat(66),
    }));
    const made = card({
      requester_match: 'none',
      arguments_view: { ...view, masked: long, withheld: long },
    });
    for (const block of renderBlockKit(made).message.blocks) {
      const text = (block as { text?: { text?: string } }).text?.text ?? '';
      expect(text.length).toBeLessThanOrEqual(SLACK_LIMITS.sectionText);
    }
  });
});
