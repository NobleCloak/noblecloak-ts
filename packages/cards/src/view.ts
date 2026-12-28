import { SLACK_LIMITS } from './limits.js';
import type {
  ApprovalCard,
  CardAction,
  CardDegradation,
  CardFacts,
  CardInput,
  CardPrincipal,
  CardRequirement,
  CardResolveAction,
} from './model.js';
import { isResolveAction } from './model.js';
import { payloadFor } from './payload.js';
import { CARD_TEXT, fill } from './text.js';

/** What the renderers share: the facts as rows, the history as lines, the inputs and the link. All raw text; a renderer escapes it. */

export interface FactRow {
  readonly label: string;
  readonly value: string;
}

/** Whether the card is for a request that is no longer pending: it has no inputs and no actions, and its link rides on the call. */
export function isFinal(card: ApprovalCard): boolean {
  const { call } = card.facts;
  return 'why' in call && call.why === 'final';
}

function agentText(agent: CardPrincipal): string {
  return agent.parent === undefined
    ? agent.text
    : `${agent.text} (${fill(CARD_TEXT.factAgentParent, { parent: agent.parent })})`;
}

/** The rows `Detail` shows as its facts, in its order. A member the read did not carry has no row. */
export function factRows(card: ApprovalCard): FactRow[] {
  const { details } = card;
  const rows: FactRow[] = [
    { label: CARD_TEXT.factTool, value: card.header.toolRef },
    { label: CARD_TEXT.factLevel, value: details.sideEffectLevel },
    { label: CARD_TEXT.factKind, value: details.obligationKind },
  ];
  if (details.requester !== undefined) {
    rows.push({ label: CARD_TEXT.factRequester, value: details.requester.text });
  }
  if (details.waitingOn !== undefined) {
    const names = details.waitingOn.principals?.map((principal) => principal.text).join(', ');
    rows.push({
      label: CARD_TEXT.factWaitingOn,
      value:
        names === undefined
          ? String(details.waitingOn.count)
          : `${String(details.waitingOn.count)}: ${names}`,
    });
  }
  if (details.agent !== undefined) {
    rows.push({ label: CARD_TEXT.factAgent, value: agentText(details.agent) });
  }
  if (details.run !== undefined) {
    rows.push({ label: CARD_TEXT.factRun, value: `${details.run.id} (${details.run.kind})` });
  }
  rows.push({ label: CARD_TEXT.factScope, value: details.scopeId });
  if (details.policy !== undefined) {
    const version = fill(CARD_TEXT.factPolicyVersion, { version: String(details.policy.version) });
    rows.push({ label: CARD_TEXT.factPolicy, value: `${details.policy.id} (${version})` });
  }
  if (details.continuationKind !== undefined) {
    rows.push({ label: CARD_TEXT.factContinuation, value: details.continuationKind });
  }
  rows.push({ label: CARD_TEXT.factCreated, value: details.createdAt });
  if (details.expiresAt !== undefined) {
    rows.push({ label: CARD_TEXT.factExpires, value: details.expiresAt });
  }
  rows.push({ label: CARD_TEXT.factDigest, value: details.actionDigest });
  return rows;
}

/**
 * What a requirement adds after its state, in one pair of brackets: the quorum progress ("1 of 2 approvals": the
 * approvals the read records over `needed`, which may include one the service does not count; a rejection is not
 * recorded there) when it needs more than one approval, "administrator override" when a recorded approval has the
 * `break_glass` basis, and "only 1 eligible" when the read carries `eligible_count`. Empty when none applies.
 */
function requirementNotes(requirement: CardRequirement): string {
  const notes: string[] = [];
  if (requirement.needed !== undefined && requirement.needed > 1) {
    notes.push(
      fill(CARD_TEXT.requirementProgress, {
        k: String(requirement.approvals?.length ?? 0),
        n: String(requirement.needed),
      })
    );
  }
  if (requirement.approvals?.some((approval) => approval.basis === 'break_glass') === true) {
    notes.push(CARD_TEXT.requirementBreakGlass);
  }
  if (requirement.eligibleCount !== undefined) {
    notes.push(fill(CARD_TEXT.requirementEligible, { count: String(requirement.eligibleCount) }));
  }
  return notes.length === 0
    ? ''
    : fill(CARD_TEXT.requirementNotes, { notes: notes.join(CARD_TEXT.requirementNotesJoin) });
}

/**
 * The requirements of the approval on one line, "1 of 2 met — finance: met by Dana (u-dana); legal: pending",
 * or `undefined` when the card has only the synthetic requirement (the read carried no `requirements`). A
 * requirement is labelled by its approver entries, or "Administrators" when it has none. A requirement that is
 * not met reads "pending" while the approval is pending and "not met" once it is not. A requirement that needs
 * more than one approval, holds a `break_glass` approval, or carries `eligible_count` ends in brackets saying so:
 * "legal: pending (1 of 2 approvals, only 1 eligible)".
 */
export function requirementsLine(card: ApprovalCard): string | undefined {
  const { requirements } = card.status;
  if (!requirements.some((requirement) => requirement.approvers !== undefined)) return undefined;
  const pending = !isFinal(card);
  const parts = requirements.map((requirement) => {
    const label =
      requirement.approvers === undefined || requirement.approvers.length === 0
        ? CARD_TEXT.requirementAdmins
        : requirement.approvers.join(', ');
    const notes = requirementNotes(requirement);
    if (requirement.state === 'approved') {
      const by = requirement.decidedBy?.text;
      return (by === undefined ? label : fill(CARD_TEXT.requirementMetBy, { label, by })) + notes;
    }
    return (
      fill(pending ? CARD_TEXT.requirementPending : CARD_TEXT.requirementNotMet, { label }) + notes
    );
  });
  const met = requirements.filter((requirement) => requirement.state === 'approved').length;
  const head = fill(CARD_TEXT.requirementsMet, {
    met: String(met),
    total: String(requirements.length),
  });
  return head + CARD_TEXT.requirementsSeparator + parts.join(CARD_TEXT.requirementsJoin);
}

/** The latest history entries, oldest first, one line each. */
export function historyLines(card: ApprovalCard, entries: number): string[] {
  return card.details.history.slice(-entries).map((entry) => {
    const line = fill(CARD_TEXT.historyEntry, {
      resolution: entry.resolution,
      by: entry.by.text,
      at: entry.at,
    });
    return entry.reason === undefined
      ? line
      : line + fill(CARD_TEXT.historyReason, { reason: entry.reason });
  });
}

/** The resolve actions of a card, at most `max` of them (a surface's `maxActions`): the only kind a v1 renderer renders. */
export function resolveActions(card: ApprovalCard, max: number): CardResolveAction[] {
  const all: readonly CardAction[] = card.actions;
  return all
    .filter((action: CardAction): action is CardResolveAction => isResolveAction(action))
    .slice(0, max);
}

/** The degradations that come from the resolve actions and the payload, before any size check. A card with no resolve action has none. */
export function actionDegradations(
  card: ApprovalCard,
  sentMessageId: string | undefined,
  maxActions: number,
  maxInputs: number
): CardDegradation[] {
  const all: readonly CardAction[] = card.actions;
  const offered = all.filter((action) => isResolveAction(action)).length;
  if (offered === 0) return [];
  if (sentMessageId === undefined || payloadFor(card, sentMessageId) === undefined) {
    return ['no_payload'];
  }
  const out: CardDegradation[] = [];
  if (offered > maxActions) out.push('actions_capped');
  const names = new Set(
    resolveActions(card, maxActions).flatMap((action) => action.inputs.map((input) => input.name))
  );
  if (names.size > maxInputs) out.push('inputs_capped');
  return out;
}

export interface InputRow {
  readonly input: CardInput;
  /**
   * True only when every action passed to `distinctInputs` takes the input and requires it. An action that
   * does not take it would otherwise be blocked by it: Teams validates every input on the card for every
   * `Action.Execute`. The server still enforces what each action requires.
   */
  readonly required: boolean;
}

/**
 * The distinct inputs of some actions, in first-seen order. Two actions that both take `reason` share one
 * field, because a platform card has one field for the person to fill and the buttons read it. The first
 * action's label and length win.
 */
export function distinctInputs(actions: readonly CardAction[], max: number): InputRow[] {
  const rows = new Map<string, { input: CardInput; required: boolean; takers: number }>();
  for (const action of actions) {
    const names = new Set<string>();
    for (const input of action.inputs) {
      const seen = rows.get(input.name);
      if (seen === undefined) rows.set(input.name, { input, required: input.required, takers: 1 });
      else {
        seen.required = seen.required && input.required;
        if (!names.has(input.name)) seen.takers += 1;
      }
      names.add(input.name);
    }
  }
  return [...rows.values()].slice(0, max).map(({ input, required, takers }) => ({
    input,
    required: required && takers === actions.length,
  }));
}

/** An `http` or `https` link the platforms accept as a button URL, or `undefined`. */
export function safeUrl(url: string, max: number = SLACK_LIMITS.buttonUrl): string | undefined {
  // eslint-disable-next-line no-control-regex
  const bad = /[\s\u0000-\u001f\u007f<>"\\^`{|}]/u;
  return /^https?:\/\/[^/?#]/iu.test(url) && url.length <= max && !bad.test(url) ? url : undefined;
}

/** The reason a card shows no call, as its fixed sentence. */
export function whyText(call: Extract<CardFacts['call'], { kind: 'link' }>): string {
  switch (call.why) {
    case 'unreadable':
      return CARD_TEXT.callUnreadable;
    case 'blocked':
      return CARD_TEXT.callBlocked;
    case 'not_on_read':
      return CARD_TEXT.callNotOnRead;
    case 'final':
      return call.unreadable === true ? CARD_TEXT.callUnreadable : CARD_TEXT.callFinal;
  }
}

/** What a message shows below its call, and the card with the actions the message may offer. */
export interface MessageParts {
  readonly card: ApprovalCard;
  readonly lines: readonly string[];
  readonly degraded: readonly CardDegradation[];
}

/**
 * The lines below the call, and the actions, for a message whose call was rendered as `call`. A message that does not
 * show the whole call has the card's `proposed` lines, if any, above its `notes`. Where `approveWith` does not let it
 * offer to approve, it keeps only a rejection and says so: no line stands in for the call.
 */
export function messageOf(
  card: ApprovalCard,
  call: { readonly shown: boolean; readonly degraded: readonly CardDegradation[] }
): MessageParts {
  const whole = call.shown && !call.degraded.includes('call_shortened');
  const lines = [...(whole ? [] : (card.proposed ?? [])), ...(card.notes ?? [])];
  const all: readonly CardAction[] = card.actions;
  const kept = all.filter((action) => !isResolveAction(action) || action.resolution === 'rejected');
  const allowed = card.approveWith === undefined || (card.approveWith === 'whole_call' && whole);
  return allowed || kept.length === all.length
    ? { card, lines, degraded: call.degraded }
    : {
        card: { ...card, actions: kept } as ApprovalCard,
        lines: [
          card.limitsUnsaid === true ? CARD_TEXT.approveWithheldLimits : CARD_TEXT.approveWithheld,
          ...lines,
        ],
        degraded: ['approve_withheld', ...call.degraded],
      };
}

/**
 * The degradations of one rendered message, in this order: the card's own, those from the resolve actions and the
 * payload, those from the call as rendered, `no_link` when `safeUrl` refuses the Approvals URL, and `minimal`
 * last when the message is the minimal one. Each appears once.
 */
export function collectDegradations(parts: {
  readonly card: ApprovalCard;
  readonly actions: readonly CardDegradation[];
  readonly call: readonly CardDegradation[];
  readonly linked: boolean;
  readonly minimal: boolean;
}): CardDegradation[] {
  const out = new Set<CardDegradation>(parts.card.degraded.filter((code) => code !== 'minimal'));
  for (const code of parts.actions) out.add(code);
  for (const code of parts.call) out.add(code);
  if (!parts.linked) out.add('no_link');
  if (parts.minimal) out.add('minimal');
  return [...out];
}
