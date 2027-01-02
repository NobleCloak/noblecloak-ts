# @noblecloak/cards

One approval card model, built from a NobleCloak `/v1` approval read and rendered to Slack Block Kit and to
Adaptive Cards 1.5 (Teams). It is pure TypeScript: no React, no DOM, no Slack or Teams SDK, no network. It
depends on `@noblecloak/client` for types only.

- **Model:** `toApprovalCard`, `CARD_MODEL_VERSION`, `CHAT_RESOLUTIONS`, `CARD_DEGRADATIONS`, `CARD_TEXT`
- **Renderers:** `toBlockKit`, `toAdaptiveCard`; `renderBlockKit`, `renderAdaptiveCard` (the same, plus `degraded`)
- **Click payload:** `encodeActionPayload`, `parseActionPayload`, `parseExecuteData`, `findCardAction`, `clickIntent`
- **Limits**, **What a card shows**, **Safety**, **License**

## Install

```sh
npm install @noblecloak/cards
```

`@noblecloak/client` is its one dependency and arrives with it.

## Use

```ts
import { toApprovalCard, toBlockKit, toAdaptiveCard, renderBlockKit } from '@noblecloak/cards';

// `approval` is the body of GET /v1/approvals/{id}, read as the person who will see the card.
const card = toApprovalCard(
  approval,
  { principalId: viewer.id },
  {
    blockCallInChat: org.blockCallInChat, // true keeps the call out of chat
    approvalsUrl: `https://approvals.example.com/approvals/${approval.id}`,
    capabilities, // GET /v1/capabilities; `resolutions` and `features` are read
  }
);

const slack = toBlockKit(card, { sentMessageId }); // { text, blocks }
const teams = toAdaptiveCard(card, { sentMessageId }); // an Adaptive Card 1.5 object

// To know whether the buttons are all there, use the render* form:
const { message, degraded } = renderBlockKit(card, { sentMessageId });
// degraded: [] or some of the codes in CARD_DEGRADATIONS, below.
```

`degraded` says every way the message is less than the read offered. Its codes (`CARD_DEGRADATIONS`):

| Code               | Meaning                                                                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no_payload`       | The card has resolve actions but no working click payload (no `sentMessageId`, or an id that is no UUID, an empty or too long digest)                                                  |
| `actions_capped`   | The card has more resolve actions than the surface shows                                                                                                                               |
| `inputs_capped`    | Some input of a shown action is not on the message, so its button may fail                                                                                                             |
| `minimal`          | Title, headline, status and link only: the message was over the size cap, or `toApprovalCard` could not read the approval                                                              |
| `actions_dropped`  | The read lists an action the model skipped as invalid (a bad, duplicate or wrongly derived id, no string `kind`, an unknown or reserved input, a malformed `max_length` or `required`) |
| `actions_withheld` | The deployment lists `approvals.available_actions` and the pending read has none, so the card has no actions                                                                           |
| `approve_withheld` | The message does not show the whole call of a policy-set proposal, or cannot say in full which spending limits the call is over, so it offers only a rejection                         |
| `call_unreadable`  | The arguments are not an object, or could not be read                                                                                                                                  |
| `call_too_large`   | The call is over the surface's budget and the message points to the full call in Approvals                                                                                             |
| `call_shortened`   | The call is shown with a part cut or a value that could not be printed, and the message says so                                                                                        |
| `no_link`          | The Approvals URL is not an `http` or `https` link the platforms accept, so the message has no link                                                                                    |

`sentMessageId` is the id (a UUID) of the row the caller keeps for the message it sends. Without it the
renderers draw no buttons that resolve and no inputs, only the link to Approvals.

## What a card shows

- The fields `ApprovalRequest` shows: the tool, the side-effect level, the kind, the requester, the agent and its
  parent, the run, the scope, the policy, what the request waits on, the timing, the digest and the history.
- **The call** only when the read carries it, `blockCallInChat` is `false` and the model knows the approval's state.
  Otherwise the card says why (`facts.call` is a link with `why` of `blocked`, `not_on_read` or `unreadable`, for
  arguments that are present and not an object, or `final` on any card that is no longer pending) and points to
  Approvals.
- **Actions** only while the approval is `pending`. When the read has `available_actions` the card uses them,
  keeping their wording and inputs, and drops an action with a malformed input, an entry with no string `kind`, or an
  action on the id derived for the other resolution (`approve` for a rejection, `deny` for an approval)
  (`actions_dropped`). When it does
  not, a deployment that lists `approvals.available_actions` in `capabilities.features` gets no actions
  (`actions_withheld`): the absent member means this reader has none. Any other deployment gets approve and deny
  for each of `approved` and `rejected` that `capabilities.resolutions` lists. Only `CHAT_RESOLUTIONS`
  (`approved`, `rejected`) is ever offered, whatever else a read or the capabilities list.
- **A request that is no longer pending** (a `FinalCard`) keeps its facts, status and history and drops the inputs
  and the resolve buttons. Where the read still carries the call (an approved request, and from contract rev 23 a
  finished one whose service lists `approvals.arguments_kept`), the card shows it under "What this request showed of
  the call:", with the lines about what was masked and withheld; that says what the request showed, not who read it.
  `facts.call` then has `kind` `arguments` and `why` `final`. Arguments that are present and not an object give a link
  with `unreadable: true`, the "could not be read" sentence and `call_unreadable`, as on a pending card. A Block Kit card has no `actions` block and an Adaptive
  Card has no `actions` member; the link to Approvals rides on the first text about the call. A state the model does
  not know reads "Status unknown" and shows no call.
- **The note** of a final card is the reason of the deciding entry of the history, the latest entry whose
  resolution is the final resolution. No other entry lends its reason.

- **Requirements** (revision 16). When the read carries `requirements`, `status.requirements` has one entry per
  requirement the model can read, with `id`, a `state` (`approved` when it is met, else the approval's state),
  `decidedBy` and `decidedAt` from the latest approval that counts toward it, and the optional `approvers` (the role
  keys and user ids that may satisfy it; none means the organisation's administrators), `needed` and `approvals`. Both
  renderers then add one line before the status line, for example "1 of 2 met — finance: met by A. Lee (u-lee);
  legal: pending" (a requirement not met reads "not met" once the request is closed). A read without `requirements`,
  or with none the model can read, keeps the one entry `{ id: 'approval' }` and the renderers' output does not
  change.
- **Quorum** (revision 19). A requirement may need more than one distinct approver (`needed`, up to 10). The
  requirements line then ends a requirement in one pair of brackets: the progress ("1 of 2 approvals": the approvals
  the read records in `approvals` over `needed`, a rejection not among them; an approval from a principal no longer
  eligible stays recorded and the service may not count it, so the first number can exceed what counts) when `needed`
  is above 1, "administrator override" when a recorded approval has the `break_glass` basis (an administrator's
  override is one approval, never meeting the requirement outright), and "only 1 eligible" when the read
  carries `eligible_count` (the deployment's note that fewer principals could still answer than the answers
  outstanding; the approval stays open either way). For example "0 of 1 met — legal: pending (1 of 2 approvals, only 1
  eligible)". The model reads `eligible_count` as `eligibleCount` on the requirement, and only as a whole number of at
  least 0. A requirement with `needed` 1, no `break_glass` approval and no `eligible_count` reads as before.

### Argument views and the unmatched requester (contract rev 22)

The service applies a policy's view before it answers, and a card shows `arguments` as sent, filtering nothing. A
card's `notes` lines, rendered on both surfaces below the call, say which fields were masked and withheld
(with the policy's descriptions; at most 10 named on a line, the rest counted), what happens to unnamed fields and
whether the opener applied the view. They are absent when the card does not show the call. Other lines do not
depend on it and are on a pending card only: `requester_match: 'none'` warns the approver that the requester could not be matched to a member, and a
proposal preview whose view has `shows_more` says that approvers of that tool will see more, and for whose calls when the entry has a `subject` (a role or a service principal).

A pending card of a policy-set proposal also has a line for each entry of its preview's `loosening` ("Approving loosens "ask first" to "allowed" on "ext:crm:refund" for service principal "svc_billing"") and `ineffective` ("No effect on "ext:crm:refund", as a tighter policy for everyone applies: …"), at most 10 of each, the rest counted. The subject is everyone, a role, a
service principal (contract rev 23) or another by its type. When an entry or a list cannot be read, or the preview has
no `loosening`, a line says that some of the changes could not be read. An id in a line is quoted and cut at 80 characters.

**A message offers to approve a policy-set proposal only when it shows the whole call.** When the call is over the
surface's budget (as five ordinary rows can be on Slack), a part of it is cut, the read hides a part or carries none, or
`blockCallInChat` keeps it out, the message has no approve action. It says that the request can only be approved in
Approvals, keeps the rejection and the link, and is degraded `approve_withheld`. (One over the platform's size cap is the
`minimal` one, with the link alone.) A renderer of your own keeps to the card's `approveWith`. Showing the whole call
is asked of policy-set proposals alone; a card of any other tool keeps its actions, unless it is over a spending limit
it cannot say in full (below).

Such a message has an outline of the proposal in place of the call, the card's `proposed` lines: the agent and the
service principal it is bound to, each tool grant, each tool to register with its level, and each policy, "Proposed: "ask first" on "ext:crm:refund" for service principal "svc_billing"". At most 10 of each, the rest counted; the policies, like
the `loosening` lines, have the loosest mode first. The outline is not all that approving would do: it leaves out a tool's
description, schema and facts, for example. `blockCallInChat` keeps it out with the call.

### Spending limits (contract rev 23)

A pending card of an approval with `over_limits` has a line for each limit, among its `notes`: "Over the limit
'Refund cap' by $120.00 ($5,000 a day, together)". Money is written with the decimals ISO 4217 gives the currency. It
is there whether or not the call may be in chat. **The message offers to approve only when every line is whole:** where
an entry is not the contract's shape, the read gives this reader no `over_by` (the line then names the limit alone), a
line would be longer than a surface writes, or there are more than 10 limits, the card's `approveWith` is `never`,
its `limitsUnsaid` is `true`, and the message says that the limits are why it can only be approved in Approvals.

**Mind who sees the message.** `over_by` is what the read gave the reader the card was made for. With the limit and the
call's amount it gives away what others have spent, which is why the contract keeps it to administrators and to readers
who may resolve the approval. A message shows it to everyone who can see it, and `blockCallInChat` does not take it out:
send a card with `over_limits` only where all of them are such readers.

### Undoing a call (contract rev 24)

Where the read has `undo_of`, the card's `undoes` is set and both renderers add a line under the headline, "This request
undoes another call.", with a button or action that opens the original request. Everything else on the card is as for any
approval. The minimal card a renderer sends for a message over the platform's size cap keeps the line; the one
`toApprovalCard` makes for an approval it could not read has none. The link is made from `approvalsUrl`: where that URL holds this approval's
id once, as a whole path segment or query value, the original's id (`undoes.approvalId`) is put in its place. For any
other URL, and for a link the platform would not take, the line has no button and names the original by its id instead.
An `undo_of` that cannot be read leaves the line alone, with neither. The words are `CARD_TEXT.undoesCall`,
`CARD_TEXT.openUndone` and `CARD_TEXT.undoneId`. A click on the Slack button sends the action id `nc.open_undone`, which
resolves nothing.

`CARD_MODEL_VERSION` is bumped on any change to what a card shows, so a caller can record which version it sent. It is
8: a card of an undo says so (7: a pending card says which spending limits its call is over; 6: a card that is no longer pending shows the call its read carries, and a proposal's card says what it loosens, what has no effect and, where the whole call is not shown, outlines what is proposed and offers no approve action; 5 added the rev 22 notes, 4 added the quorum notes of the requirements line,
3 the requirements line).

## The click payload

A button carries three references, never authority:

```json
{ "v": 1, "approval_id": "…", "sent_message_id": "…", "expected_action_digest": "…" }
```

`parseActionPayload` is strict: exactly those four keys, `v` equal to 1, UUID ids and a non-empty digest, the whole
no longer than 2000 characters. It takes the string a Slack button carries or the object an Adaptive Card
`Action.Execute` carries, and it never throws.

- Which action was pressed is not in the payload. It is the platform's own identifier (Slack's `action_id`,
  Teams' `verb`), set to the `CardAction.id`. Rebuild the card from a fresh read as the person who clicked and
  call `clickIntent(card, payload, identifier)`: it gives `{ approvalId, resolution, expectedActionDigest }`, or
  `undefined` when the payload is for another approval or the card has no such resolve action, and then nothing is
  resolved. `expectedActionDigest` is the payload's, never the fresh card's, so a click on a message whose call
  has changed since is refused by the approvals service. `findCardAction` is the lookup it uses: an identifier
  derived from the capabilities (`approve`, `deny`) that the fresh card lacks, because the deployment began to
  list its own actions after the message was sent, finds the one resolve action with that resolution. A listed action on a derived id with the other resolution
  (`deny` that approves) is never offered, so it cannot reverse such a click (`actions_dropped`).
- A message sent earlier may still offer to approve a policy-set proposal that a new one would not. `clickIntent` gives
  `undefined` for that click when the fresh card's `approveWith` is `never`. When it is `whole_call`, the fresh card
  cannot tell what the clicked message showed: refuse the click yourself when the message you recorded was degraded
  `approve_withheld` or has a `CARD_MODEL_VERSION` below 6.
- Where the fresh card's read has `over_limits`, refuse a click that approves from a message with a
  `CARD_MODEL_VERSION` below 7: it did not say which limits the call is over.
- The digest is not a secret. What lets a click resolve is the platform's signature, a check of the clicker's
  identity at click time, and the approvals service's own eligibility decision.
- Teams merges the values of the card's inputs into `data`, so a click arrives as `{...payload, reason}` and
  `parseActionPayload` refuses it. Call `parseExecuteData(data)` instead: it gives `{ payload, inputs }`, the four
  payload keys checked as strictly and the other string values, or `undefined`.

## Safety

- Every server string is shown with invisible and bidirectional-control characters, line breaks and other control
  characters (C0, DEL, C1) and lone UTF-16 surrogates as `\uXXXX` escapes, so a server string cannot start a line
  of its own and a strict JSON decoder accepts the payload. Spaces other than the ordinary one (a no-break or an
  ideographic space) are shown as they are.
- **Slack:** untrusted text is in `plain_text` objects. The one `mrkdwn` object is the call's code block, with
  `verbatim` on. `&`, `<` and `>` are escaped in every string, `link_names` is never set, and a backtick inside
  the call is shown as the look-alike U+02CB so it cannot end the block.
- **Teams:** markdown characters and `<` are backslash-escaped, so no link, emphasis or `<at>` is live. An input
  label and an action title are plain text, so their angle and square brackets become look-alikes. The card has
  no `msteams` member, so nothing mentions anyone. Bare web addresses in text may still be linked by Teams.
- An action with an input named like a payload key (`v`, `approval_id`, `sent_message_id`,
  `expected_action_digest`) is left out, because Teams merges input values into the payload's `data`.
- An input is marked required only when every action on the card takes it and requires it. Teams validates every
  input on the card for every button, so a required input of one action would otherwise block the others; the
  server still enforces what each action requires.
- Every field is cut to its limit, ending in "…". A call nested deeper than 8 levels shows the deeper part as a
  count, a string in the call is cut at 500 characters, and a call over its budget is replaced by the sentence
  that points to Approvals. `toApprovalCard` never throws: a malformed optional member of the read is treated as
  absent, and an approval it cannot read at all (a throwing getter, a revoked proxy, options without
  `capabilities`) gives the minimal link-only card, `degraded: ['minimal']`.

## Limits

| Platform | Limit the renderer holds                                                                                                                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slack    | 50 blocks; section text 3000; 10 fields of 2000; header 150; button text 75; button value 2000; fallback `text` 4000; at most 10 resolve buttons; 5 inputs; the message within 40,000 UTF-8 bytes                           |
| Teams    | The serialised card within 80,000 bytes counted as UTF-16, two per code unit (the platform counts a message in UTF-16, allows 100 KB and advises 80 KB); at most 120 lines of the call; at most 5 resolve actions; 5 inputs |

A Slack message over 50 blocks or 40,000 bytes, and a Teams card over 80,000 UTF-16 bytes, is replaced by a minimal
one (title, headline, status and the link), and `renderBlockKit` and `renderAdaptiveCard` report `minimal`.

Resolve actions: at most 10 on Slack and 5 on Teams (`maxActions` in each limits object). Teams shows six primary
actions and moves the rest to an overflow menu, so five leave room for the Open in Approvals link on the card.
The rest are decided in Approvals through the link, and the render functions report `actions_capped`. Inputs past
the fifth distinct one are not rendered and the render functions report `inputs_capped`.

`SLACK_LIMITS` and `TEAMS_LIMITS` export the numbers, including the budgets chosen inside the platform limits
(`maxActions`, `inputs`, and Slack's `messageBytes`).

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
