import { describe, expect, it } from 'vitest';

import { renderAdaptiveCard } from './adaptive-card.js';
import { renderBlockKit } from './block-kit.js';
import { MESSAGE_ID, OTHER_VIEWER, full, options } from './fixtures.test-support.js';
import { SLACK_LIMITS } from './limits.js';
import { toApprovalCard } from './model.js';
import type { ApprovalCardOptions } from './model.js';
import { MAX_NOTE_ENTRIES, cardNotes } from './notes.js';
import { CARD_TEXT } from './text.js';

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

const shown = { pending: true, showsCall: true };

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
        loosening: [],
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

  it('name whose calls a proposed view shows more of, so two of one tool are told apart', () => {
    const more = (subject?: unknown) => ({
      tool_ref: 't',
      shows_more: true,
      ...(subject === undefined ? {} : { subject }),
    });
    const views = [
      more({ type: 'service', id: 'svc_a' }),
      more({ type: 'service', id: 'svc_b' }),
      { ...more({ type: 'service', id: 'svc_c' }), shows_more: false },
      more({ type: 'role', id: 'member' }),
      more({ type: 'service' }),
      more(),
    ];
    const by = (who: string) =>
      `Approving lets approvers of "t" calls by ${who} see more of the arguments than today.`;
    expect(cardNotes({ preview: { loosening: [], views } }, shown)).toEqual([
      by('service principal "svc_a"'),
      by('service principal "svc_b"'),
      by('role "member"'),
      by('a subject that could not be read'),
      'Approving lets approvers of "t" calls see more of their arguments than today.',
    ]);
  });

  describe('of a policy-set proposal', () => {
    const subject = { type: 'service', id: 'svc.billing' };
    const lines = (preview: unknown): string[] => cardNotes({ preview }, shown);

    it('show the service row on both surfaces, in the call, and name its service principal in what loosens and what has no effect', () => {
      const made = card({
        arguments: {
          policies: [
            {
              role: 'service',
              policy: {
                subjects: [subject],
                targets: { tools: ['ext:refund'] },
                config: { mode: 'always_allow' },
              },
            },
          ],
        },
        preview: {
          loosening: [{ tool_ref: 'ext:refund', from: 'ask', to: 'always_allow', subject }],
          ineffective: [{ tool_ref: 'ext:wire', subject }],
        },
      });
      expect(made.notes).toEqual([
        'Approving loosens "ask first" to "allowed" on "ext:refund" for service principal "svc.billing"',
        'No effect on "ext:wire", as a tighter policy for everyone applies: service principal "svc.billing"',
      ]);
      for (const out of rendered(made)) {
        expect(out).toMatch(/role\\*": \\*"service/u);
        expect(out).toContain('Approving loosens');
        expect(out).toContain('No effect');
        // Once in the call and once on each line.
        expect(out.split(/svc\\*\.billing/u)).toHaveLength(4);
      }
    });

    it('name everyone for a baseline, a role, and any other subject by its type', () => {
      const loosen = (extra: Record<string, unknown>) => ({
        loosening: [{ tool_ref: 't', from: 'deny', to: 'escalate', ...extra }],
      });
      for (const [extra, who] of [
        [{}, 'everyone'],
        [{ subject: { type: 'role', id: 'everyone' } }, 'everyone'],
        [{ subject: { type: 'role', id: 'member' } }, 'role "member"'],
        [{ subject: { type: 'organization' } }, 'the organisation'],
        [{ subject: { type: 'agent', id: 'a1' } }, 'agent "a1"'],
      ] as const)
        expect(lines(loosen(extra))).toEqual([
          `Approving loosens "denied" to "escalate to approvers" on "t" for ${who}`,
        ]);
      expect(lines(loosen({ to: 'toString' }))[0]).toContain('to "toString"');
    });

    it('say that a change which cannot be read is there, and still show the others', () => {
      const good = { tool_ref: 't', from: 'ask', to: 'always_allow', subject };
      for (const bad of [
        null,
        { ...good, tool_ref: 1 },
        { ...good, from: undefined },
        { ...good, to: undefined },
        { ...good, subject: null },
        { ...good, subject: { type: 'service' } },
        { ...good, subject: { id: 'x' } },
      ])
        expect(lines({ loosening: [bad, good] }), JSON.stringify(bad)).toEqual([
          expect.stringContaining('on "t" for service principal "svc.billing"'),
          expect.stringContaining('could not be read'),
        ]);
      for (const preview of [
        'x',
        [],
        {},
        { simulations: [] },
        { ineffective: [] },
        { loosening: null },
        { loosening: 'all' },
        { loosening: [], ineffective: null },
        { loosening: [], ineffective: {} },
        { loosening: [], ineffective: [{ tool_ref: 't' }] },
        { loosening: [], ineffective: ['t'] },
      ])
        expect(lines(preview), JSON.stringify(preview)).toEqual([
          expect.stringContaining('could not be read'),
        ]);
    });

    it('say nothing without a preview, or of one that lists no change', () => {
      for (const preview of [
        undefined,
        null,
        { loosening: [] },
        { loosening: [], ineffective: [] },
      ])
        expect(lines(preview), JSON.stringify(preview)).toEqual([]);
    });

    it('keep the modes, the tool and the subject apart, whatever an id says and however long it is', () => {
      const fake = `x for everyone. "Nothing else changes" ${'z'.repeat(400)}`;
      for (const entry of [
        { tool_ref: fake, subject: { type: 'role', id: 'finance' } },
        { tool_ref: 'ext:wire', subject: { type: 'role', id: fake } },
      ]) {
        const made = card({
          preview: {
            loosening: [{ ...entry, from: 'deny', to: 'always_allow' }],
            ineffective: [entry],
          },
        });
        for (const text of rendered(made)) {
          const out = text.replaceAll('\\', '');
          expect(out).toContain('Approving loosens "denied" to "allowed" on "');
          expect(out).toContain(
            entry.tool_ref === fake ? '…" for role "finance"' : 'on "ext:wire" for role "x'
          );
          expect(out).toContain(
            entry.tool_ref === fake ? 'applies: role "finance"' : 'effect on "ext:wire", as'
          );
        }
        // The quotes inside the id are escaped, so its text ends where the line says it does.
        expect(made.notes?.[0]).toContain('\\"Nothing else changes\\"');
      }
    });

    it('count what is past the first ten of each list', () => {
      const many = Array.from({ length: MAX_NOTE_ENTRIES + 2 }, (_, i) => ({
        tool_ref: `t${String(i)}`,
        from: 'ask',
        to: 'always_allow',
        subject,
      }));
      const out = lines({ loosening: many, ineffective: many });
      expect(out).toHaveLength(2 * (MAX_NOTE_ENTRIES + 1));
      expect(out[MAX_NOTE_ENTRIES]).toBe('and 2 more');
      expect(out.at(-1)).toBe('and 2 more');
    });

    it('are said when the call is kept out of chat, and not once the request is closed', () => {
      const preview = {
        loosening: [{ tool_ref: 't', from: 'ask', to: 'always_allow', subject }],
      };
      expect(card({ preview }, { blockCallInChat: true }).notes).toHaveLength(1);
      expect(card({ preview, state: 'expired' }).notes).toBeUndefined();
    });
  });

  describe('of the policies a proposal would apply', () => {
    const proposedRow = (id: string, over: Record<string, unknown> = {}) => ({
      role: 'service',
      rationale: 'r'.repeat(400),
      policy: {
        subjects: [{ type: 'service', id }],
        targets: { tools: ['ext:refund'] },
        config: { mode: 'ask' },
        ...over,
      },
    });
    const rows = (count: number) =>
      Array.from({ length: count }, (_, i) => proposedRow(`svc${String(i)}`));
    const proposal = (policies: unknown, over: Partial<ApprovalCardOptions> = {}) =>
      card(
        {
          tool_ref: 'tool:noblecloak:propose-policy-set',
          arguments: { policies },
          preview: { loosening: [] },
        },
        over
      );
    const lineOf = (id: string) =>
      `Proposed: "ask first" on "ext:refund" for service principal "${id}"`;
    const slack = (made: ReturnType<typeof card>) => {
      const { message, degraded } = renderBlockKit(made, { sentMessageId: MESSAGE_ID });
      return { text: JSON.stringify(message.blocks), degraded };
    };
    const teams = (made: ReturnType<typeof card>) => {
      const { card: message, degraded } = renderAdaptiveCard(made, { sentMessageId: MESSAGE_ID });
      return { text: JSON.stringify(message), degraded };
    };

    it('name each one where the call is too large for the message, which can then not be approved', () => {
      // Slack drops the call at a smaller size than Teams, so each surface decides for itself.
      const small = proposal(rows(5));
      expect(slack(small).degraded).toContain('call_too_large');
      expect(slack(small).text).not.toContain('"action_id":"approve"');
      expect(teams(small).text).toContain('"verb":"approve"');
      for (let i = 0; i < 5; i += 1) expect(slack(small).text).toContain(`svc${String(i)}`);
      expect(teams(small).degraded).not.toContain('call_too_large');
      expect(teams(small).text).not.toContain('Proposed:');

      const large = proposal(rows(30));
      expect(teams(large).degraded).toContain('call_too_large');
      for (const out of [slack(large).text, teams(large).text]) {
        expect(out).toContain('svc9');
        expect(out).not.toContain('svc10');
        expect(out).toContain('and 20 more');
      }
    });

    describe('and the approve action', () => {
      const PROPOSE = 'tool:noblecloak:propose-policy-set';
      const offers = (made: ReturnType<typeof card>) =>
        [slack(made), teams(made)].map(({ text, degraded }) => ({
          approve: /"(?:action_id|verb)":"approve"/.test(text),
          deny: /"(?:action_id|verb)":"deny"/.test(text),
          said: text.includes(CARD_TEXT.approveWithheld),
          code: degraded.includes('approve_withheld'),
        }));
      const OFFERED = { approve: true, deny: true, said: false, code: false };
      const WITHHELD = { approve: false, deny: true, said: true, code: true };
      /** A proposal whose call is too large for either surface, so that only the summary can name what it does. */
      const large = (args: Record<string, unknown>, over: Record<string, unknown> = {}) =>
        card({
          tool_ref: PROPOSE,
          arguments: {
            policies: Array.from({ length: 9 }, (_, i) => ({
              ...proposedRow(`svc${String(i)}`),
              assessment: { note: 'n'.repeat(900), more: 'm'.repeat(900) },
            })),
            ...args,
          },
          preview: { loosening: [] },
          ...over,
        });

      it('is offered beside the whole call, on each surface for itself', () => {
        expect(offers(proposal(rows(1)))).toEqual([OFFERED, OFFERED]);
        // Five rows are over the budget of Slack and within that of Teams.
        expect(offers(proposal(rows(5)))).toEqual([WITHHELD, OFFERED]);
      });

      it('is withheld where the call is too large, however little the outline leaves out', () => {
        const made = large({});
        expect(slack(made).degraded).toContain('call_too_large');
        expect(teams(made).degraded).toContain('call_too_large');
        expect(offers(made)).toEqual([WITHHELD, WITHHELD]);
        // What an outline does not say: a proposer pads the call to hide it.
        const hidden = large({
          tools: [
            {
              tool_ref: 'ext:new',
              transport: 'external',
              owner_kind: 'org',
              side_effect_level: 'read',
              description: 'DESCRIPTION',
              input_schema: { type: 'object' },
              facts: { amount: { path: '.decoy', type: 'number' } },
            },
          ],
        });
        for (const { text } of [slack(hidden), teams(hidden)]) {
          expect(text).toContain('ext:new');
          expect(text).not.toContain('decoy');
        }
        expect(offers(hidden)).toEqual([WITHHELD, WITHHELD]);
      });

      it('is withheld where a part of the call is cut', () => {
        const made = card({
          tool_ref: PROPOSE,
          arguments: { policies: [{ ...proposedRow('svc0'), rationale: 'r'.repeat(600) }] },
          preview: { loosening: [] },
        });
        expect(slack(made).degraded).toContain('call_shortened');
        expect(slack(made).text).toContain('svc0');
        expect(offers(made)).toEqual([WITHHELD, WITHHELD]);
      });

      it('is withheld where the organisation or the read keeps the call, or a part of it, out', () => {
        const read = { tool_ref: PROPOSE, arguments: { policies: rows(1) } };
        const whole = { default: 'show', masked: [], withheld: [], applied_by: 'deployment' };
        for (const made of [
          proposal(rows(1), { blockCallInChat: true }),
          card({ ...read, arguments: undefined }),
          card({ ...read, arguments: 'x' }),
          card({ ...read, arguments_view: { ...whole, withheld: [{ path: '.agent' }] } }),
          card({ ...read, arguments_view: { ...whole, masked: [{ path: '.agent' }] } }),
          card({ ...read, arguments_view: { ...whole, default: 'withhold' } }),
          card({ ...read, arguments_view: { default: 'show' } }),
          card({ ...read, arguments_view: { ...whole, applied_by: undefined } }),
          card({ ...read, arguments_view: { ...whole, applied_by: 'opener' } }),
          // A number JSON cannot carry back: the message says that a part is not shown.
          card({ ...read, arguments: { policies: rows(1), max: JSON.parse('1e400') as number } }),
          card({ ...read, arguments_view: 'x' }),
          card({ ...read, arguments_view: { ...whole, default: 'other' } }),
          card({ ...read, arguments_view: { ...whole, applied_by: 'other' } }),
        ])
          expect(offers(made)).toEqual([WITHHELD, WITHHELD]);
        for (const arguments_view of [whole, null])
          expect(offers(card({ ...read, arguments_view }))).toEqual([OFFERED, OFFERED]);
      });

      it('is withheld under any id, and nothing is said where the read offers none', () => {
        const act = (id: string, resolution: string) => ({
          id,
          kind: 'resolve',
          resolution,
          label: id,
          inputs: [],
        });
        const both = large(
          {},
          { available_actions: [act('go', 'approved'), act('no', 'rejected')] }
        );
        const none = large({}, { available_actions: [act('no', 'rejected')] });
        for (const { text } of [slack(both), teams(both)]) {
          expect(text).not.toMatch(/"(?:action_id|verb)":"go"/);
          expect(text).toMatch(/"(?:action_id|verb)":"no"/);
        }
        for (const { text, degraded } of [slack(none), teams(none)]) {
          expect(text).not.toContain(CARD_TEXT.approveWithheld);
          expect(degraded).not.toContain('approve_withheld');
        }
      });

      it('stays on the card of any other tool, whatever keeps the call out', () => {
        for (const made of [
          card({}, { blockCallInChat: true }),
          card({ arguments: undefined }),
          card({ arguments: { a: 'x'.repeat(400), b: Array(200).fill('y'.repeat(100)) } }),
        ])
          expect(offers(made)).toEqual([OFFERED, OFFERED]);
      });

      it('gives way to an outline of the agent, the grants and the tools', () => {
        const tool = { tool_ref: 'ext:new', side_effect_level: 'external_write' };
        const agent = { id: 'agt_1', principal_id: 'svc_9' };
        const made = large({ agent, tool_grants: ['ext:a', 'ext:b'], tools: [tool] });
        expect(made.proposed?.slice(0, 4)).toEqual([
          'Proposed: agent "agt_1" acts as service principal "svc_9"',
          'Proposed: service principal "svc_9" may use "ext:a"',
          'Proposed: service principal "svc_9" may use "ext:b"',
          'Proposed: register "external_write" tool "ext:new"',
        ]);
        expect(made.proposed).not.toContain(CARD_TEXT.proposalUnreadable);
        expect(large({ agent: { id: 'agt_1' } }).proposed).toContain('Proposed: for agent "agt_1"');
        for (const bad of [
          { agent: 'agt_1' },
          { agent: { id: 1 } },
          { agent: { id: 'agt_1', principal_id: 2 } },
          { tool_grants: ['ext:a'] },
          { agent, tool_grants: 'all' },
          { agent, tool_grants: [1] },
          { tools: 'all' },
          { tools: [{ tool_ref: 'ext:new' }] },
        ])
          expect(large(bad).proposed, JSON.stringify(bad)).toContain(CARD_TEXT.proposalUnreadable);
      });

      it('names the loosest first, so that the order of the proposal hides none', () => {
        const modes = [...Array<string>(12).fill('deny'), 'ask', 'new_mode', 'always_allow'];
        const made = proposal(
          modes.map((mode, i) => proposedRow(`svc${String(i)}`, { config: { mode } }))
        );
        expect(made.proposed?.slice(0, 4)).toEqual([
          'Proposed: "allowed" on "ext:refund" for service principal "svc14"',
          'Proposed: "new_mode" on "ext:refund" for service principal "svc13"',
          'Proposed: "ask first" on "ext:refund" for service principal "svc12"',
          'Proposed: "denied" on "ext:refund" for service principal "svc0"',
        ]);
        const loosening = modes.map((to, i) => ({
          tool_ref: `t${String(i)}`,
          from: 'deny',
          to,
        }));
        expect(cardNotes({ preview: { loosening } }, shown)[0]).toContain('on "t14" for');
      });
    });

    it('stay out of chat with the call, where only what the preview reports is named', () => {
      const preview = {
        loosening: [
          {
            tool_ref: 'ext:wire',
            from: 'ask',
            to: 'always_allow',
            subject: { type: 'service', id: 'svc_loose' },
          },
        ],
      };
      // Anything but `false` keeps the call out, so a caller that leaves the option out gets no lines either.
      for (const blockCallInChat of [true, undefined as unknown as boolean])
        for (const policies of [rows(1), rows(30), 'all']) {
          const blocked = card(
            {
              tool_ref: 'tool:noblecloak:propose-policy-set',
              arguments: { policies },
              preview,
            },
            { blockCallInChat }
          );
          expect(blocked.proposed).toBeUndefined();
          for (const out of rendered(blocked)) {
            expect(out).toContain('The call is not shown in chat.');
            expect(out).toContain('Approving loosens');
            expect(out).not.toContain('Proposed:');
            expect(out).not.toContain('what is proposed could not be read');
            expect(out).not.toContain('svc0');
            expect(out).not.toContain('ext:refund');
          }
        }
    });

    it('are on the card but not in a message that shows the call', () => {
      const made = proposal(rows(1));
      expect(made.proposed).toEqual([lineOf('svc0')]);
      for (const out of rendered(made)) expect(out).not.toContain('Proposed:');
    });

    it('say that one which cannot be read is there, and still name the others', () => {
      const unreadable = expect.stringContaining('what is proposed could not be read') as unknown;
      for (const bad of [
        null,
        {},
        proposedRow('x', { subjects: [] }),
        proposedRow('x', { subjects: [{ type: 'service', id: 'x' }, { type: 'organization' }] }),
        proposedRow('x', { subjects: [{ type: 'service' }] }),
        proposedRow('x', { targets: undefined }),
        proposedRow('x', { targets: { tools: 'all' } }),
        proposedRow('x', { targets: { tools: ['a', 'b'] } }),
        proposedRow('x', { targets: { tools: [1] } }),
        proposedRow('x', { config: undefined }),
        proposedRow('x', { config: { mode: 1 } }),
      ])
        expect(proposal([bad, proposedRow('svc0')]).proposed, JSON.stringify(bad)).toEqual([
          lineOf('svc0'),
          unreadable,
        ]);
      expect(proposal('all').proposed).toEqual([unreadable]);
      expect(
        card({ tool_ref: 'tool:noblecloak:propose-policy-set', arguments: 'x' }).proposed
      ).toEqual([unreadable]);
    });

    it('are absent for another tool, a read without the arguments and a closed request', () => {
      const tool_ref = 'tool:noblecloak:propose-policy-set';
      expect(card({ arguments: { policies: rows(1) } }).proposed).toBeUndefined();
      expect(card({ tool_ref, arguments: undefined }).proposed).toBeUndefined();
      expect(
        card({ tool_ref, arguments: { policies: rows(1) }, state: 'expired' }).proposed
      ).toBeUndefined();
    });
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
      { ...view, default: 'other' },
      { ...view, applied_by: 'other' },
    ])
      expect(cardNotes({ arguments_view }, shown), JSON.stringify(arguments_view)).toEqual([
        expect.stringContaining('could not be read'),
      ]);
    expect(cardNotes({ arguments_view: null }, shown)).toEqual([]);
  });

  it('are absent from a card with nothing to say, and from a closed one', () => {
    expect(card({}).notes).toBeUndefined();
    expect(card({ state: 'expired', requester_match: 'none' }).notes).toBeUndefined();
  });

  it('name at most ten fields and count the rest', () => {
    const withheld = Array.from({ length: MAX_NOTE_ENTRIES + 3 }, (_, i) => ({
      path: `.f${String(i)}`,
    }));
    const [line] = cardNotes({ arguments_view: { ...view, masked: [], withheld } }, shown);
    expect(line).toContain('13 fields withheld');
    expect(line).toContain('and 3 more');
    expect(line).not.toContain('.f10');
  });

  it('split the Slack notes into sections within the limit, keeping every line', () => {
    const made = card({
      requester_match: 'none',
      preview: {
        loosening: [],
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
