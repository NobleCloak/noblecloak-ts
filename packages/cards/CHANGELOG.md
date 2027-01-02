# @noblecloak/cards

## 0.6.0

### Minor Changes

- ef9763a: Contract rev 24: **an approval can say which call it undoes.** One feature, `approvals.undo_of`. A rev 23 deployment does not list it, refuses the new member and never sets the new one.

  **The contract.** `POST /v1/approvals` takes `undo_of: { approval_id, requester_roles? }`, and `Approval.undo_of` names the original on every read. An undo asks what its original was approved under, plus what is asked of its own call; `exclude: requester` bars the original's requester, and also whoever starts the undo. It is its own call, at most one is open for an original, and the duplicate-requests rule does not apply to it. Its caller consumes it and runs the call, or, where the deployment executes the restoring tool, the deployment runs the call once the undo is approved. A refusal is 422 `undo_refused` with a `code`.

  `@noblecloak/spec`: the mock serves the feature, with scenarios for it and a flip that turns each red. `nc-conform` takes `--reversible-approval-id`; the scenario that needs it is skipped as unconfigured without it. One scenario has the deployment run a call of `--proxied-tool`. A `GET` step of a scenario may say `within_seconds` in its `expect`: it is read again until it passes or the time is over.

  `@noblecloak/client`: the generated types regenerate from rev 24. `createApproval` with `undo_of` throws `FeatureNotServedError` before the request on a deployment that does not list `approvals.undo_of`.

  `@noblecloak/react`: a card and the detail say that a request undoes another call and lead to it (`onOpenApproval` on `<ApprovalRequest />`).

  `@noblecloak/cards`: a card of an undo says so on both surfaces, with a link to the original (`ApprovalCard.undoes`), and `CARD_MODEL_VERSION` is 8.

### Patch Changes

- Updated dependencies [ef9763a]
  - @noblecloak/client@0.21.0

## 0.5.1

### Patch Changes

- Updated dependencies [78843ac]
  - @noblecloak/client@0.20.1

## 0.5.0

### Minor Changes

- 3dc8f9d: Contract rev 23: **what a finished approval showed, rules people set for themselves, who may connect or attach, how often a caller may call, how much may be spent, and the tools a deployment provides.** Six features, `approvals.arguments_kept`, `policies.self_tightening`, `policies.availability`, `policies.call_limits`, `policies.spending_limits` and `tools.built_in`, and optional members that need no feature. A rev 22 deployment serves none of them, and a rev 22 client reads a rev 23 deployment's answers unchanged. **A client that writes back a policy it read must now drop `authority` too**, beside the read-only members it already drops: `PolicyWrite` is closed, so `PUT /v1/policies/{id}` with it is 400 `invalid_request`. `@noblecloak/react` builds its writes from the members it knows and is not affected.

  **The contract.** A deployment that keeps arguments returns, after an approval is consumed, rejected, expired or withdrawn, what that approval showed: `arguments_state` stays `shown` and `arguments_view` says what was withheld and masked. It is a record of what the approval showed, not of who read it. A user who is not an administrator may write a `tool_invocation` policy for their own calls (`Policy.authority: self`); it can only tighten what they get, names no approver, view or tag (an approval it alone asks for keeps the views and tags of the organisation's policies that matched), and is left out of the policy list unless `authority=self` asks for it. An `availability` policy says who may `connect` to a provider or `attach` a tool, with `only` or `except`; every policy that covers the act must permit it. Also new: `PrincipalRef.external`, `Record.approval_unused`, `considered[].authority`, `Connection.provider_ref`, and links of a person's own credential on a deployment that runs at the edge. **Clarified from rev 22:** `requester_match` is absent on the requester's own reads, an external person is given no member's email, the member an external person is matched to may not answer their request from the approver surface either, and an approver entry with no `when` is in force whatever `opener.evaluated[].approvers` lists.

  **A policy for one service principal in a policy-set proposal.** `PolicySetEntry.role` gains `service`, a row for any one service principal of the organisation, with one tool and the `config` a `role` row may have. It needs no agent and no entitlement, may be looser or tighter, and loosens no other policy. An id that names no service principal is refused `shape`, and the checks run again at approval. `ApprovalPreview.loosening`, `ineffective` and `views` name the service principal in `subject`. A deployment lists `service` in `Capabilities.proposals.row_kinds`; a rev 22 one does not, and refuses the row. A rev 22 `@noblecloak/react` shows such a row, and its entries in the preview, as "service" and the id. A rev 22 `@noblecloak/cards` shows it only in the call: where the call is too large for the message or kept out of chat, that card names no row, says to view the call in Approvals, and can still be approved, as for the other kinds of row. Update the package before a deployment lists `service`.

  **Call limits.** A `call_limit` policy says how many calls each caller may make in a `minute`, `hour` or `day` (`CallLimitConfig`: `calls`, `per`, and an optional `except`), on all tools or on named tools that share one count. Its subjects are the organisation, users, roles, agents and services. Every limit that covers a call must have room, and limits never conflict. A deployment that lists the feature has a built-in ceiling, `Capabilities.limits.call_ceiling`, which a published limit on all tools by the minute replaces for those it covers. A call over a limit is refused with `rate_limited` and opens no approval; a deployment that cannot reach its count may let calls through. A limit does not hold for an answer of `/v1/decisions` or AuthZEN, a simulation or an edge proxy. A self policy and a policy-set proposal carry none.

  **Spending limits and built-in tools.** A `spending` policy says how much money may go through a deployment in a `day` or a `month`, by `each` caller or by everyone `together`, and whether a call over it is refused or asked (`SpendingConfig`; it was a provisional placeholder that no deployment served, and its form changed). A tool says how a call to it spends in `spend` (`ToolSpend`), which only an administrator writes; `spend_missing` marks a known payment tool without it. An approval over an `ask` limit carries `over_limits`, with `over_by` only for an administrator or a reader who may resolve it, `GET /v1/policies/{id}/spending` reads what a limit has used, and the reason `spending_limit_reached` names a refusal. A limit does not hold for an answer of `/v1/decisions` or AuthZEN, a simulation or an edge proxy. `include=built_in` on `GET /v1/tools` adds the tools a deployment provides, read-only. A rev 22 client reads all of it.

  `@noblecloak/spec`: the mock serves all of it, each feature with a start option that turns it off, with scenarios for the rules and a flip that turns each red. **A fresh hosted mock now holds more than it did, which tests written against it may see:** one pending approval over a spending limit, two published `spending` policies, a payment tool that carries `spend_missing`, and a built-in refund tool listed only with `include=built_in`; `spendingLimits: false` with `builtInTools: false` starts it without them. `nc-conform` takes `--external-approver-token`, a caller acting for an external person it states to be the `--approver-token` user, and `--approver-from-surface-token`, that user with a token of the approver surface; without them the scenarios that need them are `unconfigured` skips. It also takes `--built-in-tool-id` and `--over-limit-approval-id`, a built-in tool and a pending approval over a spending limit, which the contract cannot make, on the same terms.

  `@noblecloak/client`: the generated types regenerate from rev 23. New `listPolicies` and `createPolicy`; asking for `authority: 'self'` or writing an `availability`, a `call_limit` or a `spending` policy throws `FeatureNotServedError` before the request on a deployment that does not list the feature. New `registerTool`, `updateTool` and `getPolicySpending`; a tool write with `spend` and the spending read throw the same way without `policies.spending_limits`.

  `@noblecloak/policy-formats`: an `availability` policy, a `call_limit` policy, a `spending` policy and a policy whose `authority` is not `organization` are reported as not expressible in Cedar and AGT, and are never written to the file.

  `@noblecloak/react`: a finished approval shows the arguments it kept and what was hidden. `Permissions` has a "Limits" section for call limits and spending limits and a "Who may connect or attach" section for availability policies, each shown only where its feature is listed, with a sentence for every policy and a form to write, publish and retire one; a published spending limit shows what is used and when it resets, the built-in ceiling on calls is a row, and payment tools that declare no `spend` are named (`onOpenTool` makes each a button). The store takes those three kinds in `create`, and gains `update` and `spendingUsage`; their drafts are in `limitDrafts`, not in `drafts`. **`PoliciesController`, `PoliciesStore`, `ConnectionsController` and `ConnectionsStore` gain required members (`update`, `spendingUsage`, `updateToolSpend`), so a controller a host builds by hand must add them.** The Connections module edits how a tool spends beside its facts. A request over a spending limit says which, above the decision buttons. A listed policy of another kind names each tool the service says it does not enforce it on (`unenforced_targets`, label `unenforcedTarget`). A policy of a kind or an authority the module does not write is shown read-only, never on the grid or in the Drafts tray, and a write of one with another authority is refused without a request (`authority_not_editable`; `authoring.reason` `not_editable`). A write the service saves as the writer's own rule, because they are no administrator, is an error (`written_as_own_rule`) and turns authoring off, as a 403 does. The unmatched-requester warning is shown only while a request is pending. A proposal's panel names a service row and its service principal (labels `proposalKindService` and `proposalSubjectService`). Where the preview lists no loosening it says "None of the proposed policies loosens anything." (`proposalLoosensNothing`, before "Approving loosens no policy."), because the contract now says that `ApprovalPreview.loosening` leaves out what a changed binding loosens, except for the tool of a `service` row.

  `@noblecloak/cards`: a card that is no longer pending shows the call its read carries, with the same lines about hidden fields, unless `blockCallInChat` keeps it out. This includes an approved request that is not consumed yet, whose card showed no call before. A final card's `facts.call` may now be `{ kind: 'arguments', why: 'final', arguments }`, arguments that are not an object degrade a final card as they do a pending one (`call_unreadable`, `unreadable: true` on the link), and `CARD_MODEL_VERSION` is 7. A pending card of an approval with `over_limits` has a line for each limit, and offers to approve only when every line is there whole: where one is not the contract's shape, lacks `over_by` or would be cut, or there are more than 10, the card's `approveWith` is `never` (`approve_withheld`). A caller refuses a click that approves such an approval from a message a version below 7 made. A pending card of a policy-set proposal has a line for each policy that loosens something and each that has no effect, for everyone, a role or a service principal, also when `blockCallInChat` keeps the call out. **A message offers to approve such a proposal only when it shows the whole call.** Where the call is too large, cut, hidden in part by the read or kept out by `blockCallInChat`, the message can only reject it, and it is approved in Approvals (the card's `approveWith`, and the new degradation `approve_withheld`). `clickIntent` refuses an approval from an older message when the fresh card allows none; for one whose fresh card needs the whole call, the caller checks the message it recorded (see the README). A message that can only reject outlines the proposal in the card's new `proposed` lines, unless `blockCallInChat` keeps the call out: the agent and its service principal, tool grants, tools to register and policies (the loosest first), at most 10 of each and the rest counted. Cards of other tools keep their actions. A value JSON cannot carry, such as `1e400`, is marked as not shown (`call_shortened`) and no longer printed as `null`. The line about a proposed view that shows approvers more names the role or service principal whose calls it covers, as the panel of `@noblecloak/react` does (labels `proposalViewShowsMoreFor` and `proposalViewShowsNoMoreFor`).

### Patch Changes

- Updated dependencies [3dc8f9d]
  - @noblecloak/client@0.20.0

## 0.4.0

### Minor Changes

- 0163012: Contract rev 22: **argument views and calls held at the edge.** Three features, `approvals.argument_views`, `approvals.opener_view` and `tools.facts_wildcard`, and two optional members that need no feature, `Approval.requester_match` and `Approval.act_as_self`. A rev 21 deployment omits all of them and refuses the new input members.

  **The contract.** A policy's `approval_view` says field by field what its approvals show of the arguments; no response carries a withheld value or the original of a masked one, and on such an approval `action_digest` is a stand-in for every reader but its creator (and owner). A caller that keeps the arguments to itself opens an approval with `action.arg_digest` and an `opener` statement, which names each policy that asked with the rule that decided (`rule`) or the one that stopped its walk (`stopped_at`). A fact path may hold `[*]`. **Changed for existing rules:** a value of another type than its fact (`"5000"` for a number) is now ambiguous and not absent, so a rule that tests `exists` asks instead of being passed over. `ApprovalPreview.views` says, for each proposed view, whether approvers would see more than today.

  `@noblecloak/spec`: the mock serves the three features, with scenarios for them and a flip that turns each red. `nc-conform` takes `--opener-token`; the opener scenarios are skipped as unconfigured without it.

  `@noblecloak/client`: the generated types regenerate from rev 22, and `OpenerStatement` is exported. `decide` and `createApproval` with an `opener` throw `FeatureNotServedError` before the request on a deployment that does not list `approvals.opener_view`.

  `@noblecloak/policy-formats`: `approval_view` round-trips through Cedar and AGT in `@noblecloak_approval_view`, is checked for its shape, and is reported lossy by every export. A policy with rules now exports as `ask` or tighter even when its rules test facts by `exists` alone, because an ambiguous fact makes `exists` ask; a `permit` an earlier version wrote for such a policy is reported as a conflict on import.

  `@noblecloak/react`: the detail and the card list masked and withheld fields, warn of an unmatched requester and say when a proposed view shows more. A request whose requester could not be matched is opened before it can be approved. Fact paths take `[*]`.

  `@noblecloak/cards`: pending cards carry the same lines on both surfaces (`notes`), and `CARD_MODEL_VERSION` is 5.

### Patch Changes

- Updated dependencies [0163012]
  - @noblecloak/client@0.19.0

## 0.3.2

### Patch Changes

- Updated dependencies [de70d5a]
  - @noblecloak/client@0.18.0

## 0.3.1

### Patch Changes

- Updated dependencies [ed8ee7b]
  - @noblecloak/client@0.17.0

## 0.3.0

### Minor Changes

- a0c1d1e: Quorum (contract rev 19) in the modules.

  `@noblecloak/react`: the rules and approvers editor gains the approval count, `approvals_needed` (a whole number from 1 to 10, 1 by default and then left out of the policy). It is shown for the policy ("Approvals needed") and for each rule that asks, only where `policy_forms.tool_invocation.config_members` lists `approvals_needed`; a rule's sentence ends ", 2 approvals needed" when it asks, names approvers of its own and its count is above 1. A rule's count is kept through a change of its approvers and dropped with them when the rule stops asking; it is only used when the rule names approvers of its own, and the editor warns, without blocking, when it names none. A count outside 1 to 10 is marked once a save is refused and nothing is sent; a refusal of the service names the count it refers to. A count the editor cannot read is left as it is. `usePolicyEditor` and the editor store gain `setApprovalsNeeded(count)`; `PolicyRule` gains `approvals_needed`; `readApprovalsNeeded` and `withRuleApprovalsNeeded` are exported from `@noblecloak/react/permissions`; `RULE_LIMITS` gains `approvalsNeeded`. The approval detail renders `eligible_count` as "only N eligible" next to the count a requirement needs (`ApprovalRequirementView.eligibleCount`, present only for a whole number of at least 0). The detail labels the recorded approvals of a requirement "Met by" once it is met and "Approved by" while it is not.

  `@noblecloak/cards`: the requirements line of the Slack and Teams cards now ends a requirement in brackets with the quorum progress ("1 of 2 approvals", the approvals the read records, which may include one from a principal the service does not count) when it needs more than one approval, "administrator override" when a recorded approval has the `break_glass` basis, and "only N eligible" when the read carries `eligible_count`, for example "0 of 1 met — legal: pending (1 of 2 approvals, only 1 eligible)". A requirement that needs one approval, has no `break_glass` approval and carries no `eligible_count` reads as before. `CardRequirement` gains `eligibleCount`, `CARD_TEXT` gains the strings, and `CARD_MODEL_VERSION` is 4.

### Patch Changes

- Updated dependencies [a0c1d1e]
  - @noblecloak/client@0.16.0

## 0.2.5

### Patch Changes

- Updated dependencies [219041e]
  - @noblecloak/client@0.15.0

## 0.2.4

### Patch Changes

- Updated dependencies [6d265a1]
  - @noblecloak/client@0.14.2

## 0.2.3

### Patch Changes

- 8f8f11e: README only: every package README now has an Install section, a usage section (Quickstart, Usage or Use) and a License section. `@noblecloak/cards` and `@noblecloak/setup-steps` gain Install; `@noblecloak/cli` and `@noblecloak/react` gain Quickstart; `@noblecloak/policy-formats` and `@noblecloak/theme` gain Usage; `@noblecloak/react` and `@noblecloak/theme` state the licence under a License heading. No code changes.
- Updated dependencies [8f8f11e]
- Updated dependencies [4a9cdca]
  - @noblecloak/client@0.14.1

## 0.2.2

### Patch Changes

- Updated dependencies [7ec6e0f]
  - @noblecloak/client@0.14.0

## 0.2.1

### Patch Changes

- Updated dependencies [5b4b045]
  - @noblecloak/client@0.13.1

## 0.2.0

### Minor Changes

- fc8eb12: Fact conditions and approver routing in the React modules, and requirements on the card. In `@noblecloak/react`: the connections tools table edits a tool's fact bindings (`updateToolFacts`, `ConnectionToolInfo.facts`, the capability `toolFacts`); the policy editor gains Rules, Approvers and Exclusions, each shown only where `policy_forms` lists the member, with `setRules`, `setApprovers` and `setExclude`, `checkRules` and the `permissions-rules` helpers, and a save the contract would refuse is not sent (`rules_invalid`); `Permissions` shows the break-glass setting (`setApprovalRouting`); the dry run shows the rule that decided and the facts the call lacked; the approval detail lists the requirements of an approval (`requirementsOf`); `ConnectionsError` and `PermissionsError` carry the problem's `member`. In `@noblecloak/cards`: `toApprovalCard` emits one `CardRequirement` per requirement of the read (with optional `approvers`, `needed` and `approvals`), both renderers add a requirements line when the read carried them, and `CARD_MODEL_VERSION` is 3. A read without requirements renders exactly as before.

### Patch Changes

- Updated dependencies [20a6b38]
- Updated dependencies [da6bdc6]
- Updated dependencies [2276872]
  - @noblecloak/client@0.13.0

## 0.1.2

### Patch Changes

- Updated dependencies [a208682]
  - @noblecloak/client@0.12.0

## 0.1.1

### Patch Changes

- Updated dependencies
  - @noblecloak/client@0.11.1

## 0.1.0

### Minor Changes

- ffbd67a: New package. `toApprovalCard` builds one approval card from a `/v1` approval read, a viewer and the caller's
  options: the fields `ApprovalRequest` shows, the call only when the read carries it and nothing blocks it,
  and typed actions with their own inputs. A request that is no longer pending (`FinalCard`) keeps its facts,
  status and history and drops only the call, the inputs and the resolve buttons. `toApprovalCard` never throws:
  an approval it cannot read gives the minimal link-only card, `degraded: ['minimal']`.

  `toBlockKit` renders the card to Slack Block Kit and `toAdaptiveCard` to an Adaptive Card 1.5, both with
  bounded, escaped output. `renderBlockKit` and `renderAdaptiveCard` return the same, plus `degraded`, the ways the
  message is less than the read offered: `CARD_DEGRADATIONS` lists the codes `no_payload`, `actions_capped`,
  `inputs_capped`, `minimal`, `actions_dropped`, `actions_withheld`, `call_unreadable`, `call_too_large`,
  `call_shortened` and `no_link`.

  `encodeActionPayload` and `parseActionPayload` carry a click as three references. `parseExecuteData` reads the
  `data` of a Teams `Action.Execute`, where Teams has merged the input values into the payload. `findCardAction`
  maps the platform's action identifier to the card's resolve action, and `clickIntent` turns a click into the
  approval, the resolution and the digest the message was sent with.

### Patch Changes

- Updated dependencies [5cf6237]
  - @noblecloak/client@0.11.0
