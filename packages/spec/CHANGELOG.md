# @noblecloak/spec

## 0.18.0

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

## 0.17.1

### Patch Changes

- dffc840: `startMock` no longer loses its port to another process while it starts: it listens first and keeps the port it is given. When the port asked for is taken, it now rejects with the listen error instead of never settling.
- 78843ac: The mock server now uses hono 4.13.28 and `@hono/node-server` 2.1.13, which carry upstream security fixes. The README now states the current contract revision. The mock behaves as before.
- Updated dependencies [78843ac]
  - @noblecloak/client@0.20.1

## 0.17.0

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

## 0.16.0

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

## 0.15.0

### Minor Changes

- de70d5a: Contract rev 21 (release `contract-v1-rev21`): **approval tags, `created_by=owned`, and names on an approval.** Two features, `approvals.tags` and `approvals.created_by_owned`, and three optional members that need no feature: `PolicyRef.name`, `NamedPrincipalRef.email` and `Approval.tool_display_name`. A rev 20 deployment omits all of them.

  **Tags (`approvals.tags`)**

  - **The member.** `Approval.tags` (`ApprovalTags`: at most 8, each matching `^[a-z0-9][a-z0-9_-]{0,39}$`) is on every representation of an approval (the single read, a row of the list, a stream event) where the feature is listed, always an array (`[]` when there are none), never null.
  - **Where they come from.** The caller: `tags` on `POST /v1/approvals`, on a decision and on each element of a batch, and `context.noblecloak.tags` on an AuthZEN request (the AuthZEN schema stays open, so a deployment without the feature ignores it). The policy: `tags` on `ToolInvocationConfig` and on `PolicyRule`, the two places that contribute requirements (not on `ApprovalRoutingConfig`, `SpendingConfig` or `DuplicateRequestsConfig`), listed in `policy_forms` as `tags`.
  - **Merge order.** The union is de-duplicated in first-seen order: policy tags first (policies in the order they contributed requirements, then each rule's), then the caller's. Over 8, the earliest 8 are kept, so policy tags win.
  - **The filter.** `tag=<t>[,<t>…]` on `GET /v1/approvals` and `GET /v1/approvals/stream` means any of, up to 8 values, each in the tag format (otherwise 400 `invalid_request`); it combines with `approver`, `created_by`, `state` and `order` as AND.
  - **The join rule.** A call that joins an open approval (an identical continuation, or none) adds its caller tags up to the cap, including an `approved` approval not yet consumed, and emits `approval.updated` when the set changed. A 409 `continuation_conflict` merges nothing. Tags are never removed.
  - **Tags are not identity.** They are not part of the call identity, the digest, the continuation, the Resumption or a Record, and never change who may resolve.
  - **Invalid and unserved.** Invalid caller tags are 400 `invalid_request` naming the member (`tags[2]`). A deployment without the feature answers a `tags` member and the `tag` parameter 400, and a policy `tags` member 422 `unsupported_policy_form`.

  **`created_by=owned` (`approvals.created_by_owned`)**

  - `created_by=owned` on the list and the stream returns the caller's own approvals plus those created by a service principal whose creator is the caller, revoked and expired service principals included. Only a user principal may ask; a service or agent principal gets 400 `invalid_request`, and so does any caller on a deployment without the feature (as for any value other than `me`).
  - **The owner counts as the requester.** The user who created a service principal is treated as the creator of its approvals for `waiting_on` (the user-creator shape: a count plus up to five named principals), for the arguments rule and for `on_deny`, and as the requester for every self-approval rule: the creator bar, `exclude: requester` and `Capabilities.self_approval_from_approver_surface`. The owner is never counted or named among the principals `waiting_on` lists.
  - **Owner visibility does not cover `continuation`.** That stays the service principal's alone.

  **Names, no feature**

  - **`PolicyRef.name`** (optional, `minLength: 1`, never the id repeated) through the new `NamedPolicyRef`, used only on `Approval.policy` and `ApprovalRequirement.policies`. Records, the Resumption and `DecisionPolicy` keep the bare `PolicyRef` `{id, version}`.
  - **`NamedPrincipalRef.email`** (optional, `format: email`): present only when the reader is a user principal of the same organisation and the named principal is a user. Absent for a service, agent or guest reader and always absent for a named service principal; never the id, never null. `display_name` keeps its meaning.
  - **`Approval.tool_display_name`** (optional, `minLength: 1`): the catalog's display name for the tool, never the `tool_ref` repeated or a name derived from it.

  `@noblecloak/client`: the generated types regenerate from rev 21 (`NamedPolicyRef`, `ApprovalTags`, `CreatedBy` as `me | owned`, `tags` on the decision, create and policy shapes, the `tag` query parameter). New `FeatureNotServedError` (`name`, `feature: string`). `GovernanceApi.decide` and `createApproval` with a non-empty `tags`, and the new third argument of `listApprovals(state, cursor, { tags })` (sent as `tag=a,b`), throw it before the request when the deployment's capabilities do not list `approvals.tags`; capabilities are read once per client and kept, a failed read is not. An empty `tags` array is no tags and reads nothing. The client has no `created_by` option, so it has no `approvals.created_by_owned` refusal.

  `@noblecloak/policy-formats`: a policy's `tags` and a rule's `tags` round-trip through Cedar and AGT in `@noblecloak_tags` (a canonical JSON array, order kept; a rule's ride inside `@noblecloak_rules`) and validate to the tag format (at most 8, each a valid tag) at `/config/tags/N` and `/config/rules/N/tags/M`. Every export reports them lossy: tags apply in every mode, and a Cedar or AGT engine does not enforce them.

  **Mock and conformance:** three new scenario files. Scenario 38 (tags) and 39 (`created_by=owned` and owner visibility) are gated on their feature, so against a deployment that does not list it they are capability skips. Scenario 38 includes `rev21-policy-tags-never-change-who-may-resolve`: the same policy published with and without `tags` asks for the same approvers, and the same approver resolves both. Scenario 40 (names) is not gated: each name is an optional member, so it asserts "absent, or exactly this" and passes on a rev 20 deployment by absence. Scenarios 01–37 are unchanged. The reference mock's unit tests, not scenarios, pin some rules: AuthZEN `context.noblecloak.tags`, tags on the elements of a batch, the repeated `tag` parameter, and the 422 for a deployment that lists `approvals.tags` but does not compose policies. Each rule a scenario pins has a flip in the conformance matrix that turns that scenario red.

### Patch Changes

- Updated dependencies [de70d5a]
  - @noblecloak/client@0.18.0

## 0.14.0

### Minor Changes

- ed8ee7b: Contract rev 20 (release `contract-v1-rev20`): **a `continuation_conflict` names the open approval.** The retry mode of the Claude Agent SDK connector gates each retried call with a new `tool_use_id`, so its continuation differs from the open approval's and `decide` answered 409 `continuation_conflict` with no way to find the approval to redeem. The problem now carries `approval_id`.

  - **The member.** `Problem.approval_id` (string): on 409 `continuation_conflict` with a stored obligation, the open approval whose continuation differs. It is present only when the caller can read that approval under Who sees an approval, as `rejected_approval_id` is. It is absent for a conflict between two elements of one batch (nothing is stored) and when the conflicting obligation is no longer found. Status, problem type and what is stored are unchanged: the stored continuation stays the approval's and is not replaced.
  - **Both routes.** `/v1/decisions`, `/v1/decisions/batch` and `POST /v1/approvals`.
  - **Batch.** A batch whose elements that would step up offer different continuations for one identity is refused whole with 409 `continuation_conflict`, before any element is decided, and so names no approval. The contract text states it beside the rule that one `step_up` element refuses a batch with 422 on a deployment without approvals. The same holds for an element that conflicts with an open obligation already stored: the batch is refused whole, with the 409 that names that approval, and no earlier element has opened one. The mock decided a batch in order and committed as it went, so it now scans first, for both kinds of conflict.
  - **Redeeming it.** Through the existing path: the Resumption for `approval_id`, then `/consume`. No new route and no change to `/consume`. The identity is scoped to the principal, or to the run `actor.run_id` selects, never to a session, so the approval may have been opened by another session of the same principal: a client that matches approvals to sessions checks the stored continuation's `correlation` (the server never reads it) before it consumes.
  - **Feature.** `continuations.conflict_approval_id`. A deployment that does not list it never sets the member, and a client treats the conflict as a refusal, as before rev 20.

  `@noblecloak/client`: the generated `Problem` type gains `approval_id`, and the `Problem` a `GovernanceApi` call returns exposes it as `approvalId` (`undefined` when the body has none), read as `rejectedApprovalId` is.

  **Mock and conformance**

  - The mock advertises `continuations.conflict_approval_id` where it serves approvals (`MockOptions.conflictApprovalId: false` starts it as a rev 19 deployment), sets `approval_id` on a conflict with a stored obligation, and pre-scans a batch as above.
  - `continuations.conflict_approval_id` joins the features a scenario may require. New scenarios in `37-rev20-conflict-approval-id.yaml`: `rev20-conflict-names-the-open-approval-and-it-is-redeemed`, `rev20-create-approval-conflict-names-the-open-approval` and `rev20-in-batch-conflict-names-no-approval`. Two breaks, `conflict_approval_id_omitted` and `batch_conflict_not_prescanned`, fail them. No scenario covers a caller who cannot read the approval: the mock scopes an identity to the caller's own principal or run, so no such caller reaches a conflict.

  A deployment that serves the member lists the feature in the same change; until then the rev 20 scenarios are capability skips. `bianoble/bianoble-coo#792` tracks the hosted deployment.

### Patch Changes

- Updated dependencies [ed8ee7b]
  - @noblecloak/client@0.17.0

## 0.13.0

### Minor Changes

- a0c1d1e: Contract rev 19 (release `contract-v1-rev19`): **quorum, a requirement met by N distinct approvers**. `ToolInvocationConfig` and `PolicyRule` gain the optional member `approvals_needed` (integer, 1 to 10, absent means 1): "two of the holders of `risk-committee`" is `approvers: [{ role: risk-committee }]` with `approvals_needed: 2`.

  - **Where the count comes from.** The requirement a policy contributes takes the count of the matching `ask` rule when that rule's own `approvers` are used (1 when it has no count, not the policy's); otherwise the policy's. A stopped walk takes the stopping `ask` rule's count (1 without one) when its own `approvers` are used, and 1 when the requirement falls back to the administrators. A count is valid without `approvers` on a policy (N of the administrators). A rule's count needs `then: ask`, else 400 `invalid_request`; without the rule's own `approvers` it is accepted and never used (the policy's approvers and count stay). It joins the identity of a requirement, so two requirements with the same approvers and `exclude` and different counts stay two, and one approve answers every one the approver is eligible for.
  - **Write-time refusal.** When every entry of the list a count applies to is a named user with no `when`, and the count exceeds the number of distinct users, the write is 400 `invalid_request` with `member` `config.approvals_needed` (on a rule `config.rules[<i>].approvals_needed`). A list with a role or a `when` is checked only when an approval opens.
  - **Answers.** `ApprovalRequirement.needed` is no longer "always 1": with the feature it is the count, at most 10. A principal that has answered a requirement, by approving or denying, is not eligible for it again, so a second approve from the same principal on a requirement it has answered is 403 `not_eligible` when no unmet requirement is left for it, instead of counting twice. An administrator's `break_glass` approve counts as one answer, never as meeting the requirement. `ApprovalRequirement` gains the optional `eligible_count` (integer, at least 0): how many principals could still answer when that is fewer than the answers outstanding; absent when the deployment did not resolve the holders or they are enough. The approval opens either way, since roles change.
  - **Compatibility of `eligible_count`.** `ApprovalRequirement` has been closed (`additionalProperties: false`) since rev 16, so a strict validator of rev 16 to 18, this repository's rev 16 to 18 conformance kit included, rejects a response that carries the member. A rev 19 deployment sets it only where it lists `approvals.quorum`; update strict clients first.
  - **Feature.** `approvals.quorum`, listed only with `approvals.requirements`, and `approvals_needed` under `policy_forms.tool_invocation.config_members`. A deployment that does not list it refuses `approvals_needed` (and a rule's) with 422 `unsupported_policy_form` naming the member and keeps every `needed` at 1, as in rev 16 to 18, and never sets `eligible_count`. A reader that assumed `needed` is 1 meets a larger count only from a deployment that lists the feature.

  `@noblecloak/client`: the generated `ToolInvocationConfig`, `PolicyRule` and `ApprovalRequirement` types gain the members.

  `@noblecloak/policy-formats`: neither Cedar nor AGT has an approval count, so the count is unmappable to anything an engine enforces. A policy's count is kept verbatim in the annotation `@noblecloak_approvals_needed` and a rule's inside `@noblecloak_rules`, so an import restores the exact policy, and each is reported `lossy` (not enforced). The validator accepts the member (an integer from 1 to 10; on a rule only with `then: ask`).

  **Mock and conformance**

  - The mock serves `approvals.quorum` where it keeps requirements (`MockOptions.quorum: false` starts it as a rev 16 to 18 deployment) and implements all of the above. It sets `eligible_count` only for a list of named users (less the requester when `exclude` holds it, less those who answered); it keeps no roster of a role's holders, so it sets none for a role or the administrators. It has no Core to re-check an earlier answerer's eligibility against, so a deployment's decay rule for a partial approval is not shown by the kit.
  - Conformance: `approvals.quorum` joins the features a scenario may require. New scenarios in `36-rev19-quorum.yaml` (the first three list their approvers by name, so none needs a roster of a role's holders): `rev19-two-of-two-approvers-meet-a-requirement`, `rev19-reject-after-a-partial-approve` and the negative `rev19-count-above-the-named-users-is-refused`; and `rev19-role-approvers-count-is-not-checked-at-write-time`, a count of ten on the administrator's role; and `rev19-two-of-a-role-met-by-two-distinct-holders`, a count of two on the administrator's role met by two principals that hold it (the `admin` token and the `--approver-surface-token` user, an administrator; so it also needs `self_approval_from_approver_surface`), then a repeat approve refused, then a holder's deny after another's partial approve rejecting a second approval. Three breaks, `quorum_count_ignored`, `quorum_same_approver_counts_twice` and `quorum_write_unchecked`, fail them.

  A deployment that keeps its own copy of the `ToolInvocationConfig` text re-copies it and lists `approvals.quorum` in the same change; until then it refuses `approvals_needed` and the rev 19 scenarios are capability skips.

### Patch Changes

- Updated dependencies [a0c1d1e]
  - @noblecloak/client@0.16.0

## 0.12.5

### Patch Changes

- Updated dependencies [219041e]
  - @noblecloak/client@0.15.0

## 0.12.4

### Patch Changes

- Updated dependencies [6d265a1]
  - @noblecloak/client@0.14.2

## 0.12.3

### Patch Changes

- 8f8f11e: Documentation only, no code changes. `@noblecloak/client`: the problem-code table lists all 46 codes of the contract (seven were missing) and the examples use the hosted API origin. `@noblecloak/react`: the mock implements revision 18, the import table lists the `permissions` and `connections` entries, the examples use the hosted origins, and the Quickstart holds the embed snippet. `@noblecloak/setup-steps`: says who uses the rule today and drops the first-release note. `@noblecloak/cli`: the README no longer names pre-production hosts. `@noblecloak/spec`: the contract's example audience and `servers` entry name `https://govern.noblecloak.com` (the `env` server variable is gone), and its header no longer says the file is generated.
- Updated dependencies [8f8f11e]
- Updated dependencies [4a9cdca]
  - @noblecloak/client@0.14.1

## 0.12.2

### Patch Changes

- Updated dependencies [7ec6e0f]
  - @noblecloak/client@0.14.0

## 0.12.1

### Patch Changes

- 5b4b045: Contract rev 18 errata (found by hosted COO's rev 18 implementation, bianoble-coo#722; the revision stays rev 18). Rev 18 said a reference of `tool_grants` names a tool the organisation owns (`owner_kind` `org`). A deployment also dispatches tools it provides itself, without registering them through `POST /v1/tools` (built-in integrations, such as a first-run sandbox), which no principal owns and which a service principal must be granted before it may list or call them. Those are exactly the tools a first-run setup proposal grants. The text now says a grant may name an organisation-owned tool **or a tool the deployment itself provides to the organisation**. Which of its own tools a deployment lets a service principal be granted is the deployment's choice, and one it does not is refused `target_unknown`, as a principal-owned tool already is. No schema, status, `code` or `member` changes. A client that sent only `org` tools is unaffected. A deployment that grants only `org` tools still conforms, because it refuses its own tools `target_unknown`. The `tool:noblecloak:` namespace and the proposal's own `tools` stay `shape`.
- Updated dependencies [5b4b045]
  - @noblecloak/client@0.13.1

## 0.12.0

### Minor Changes

- da6bdc6: Contract rev 17 (release `contract-v1-rev17`): **the `claude_agent_sdk` continuation kind**. `Continuation.kind` gains `claude_agent_sdk` for the Claude Agent SDK connector, which uses `delivery: pull`. Its `correlation` is documented as `{ session_id, tool_use_id, agent_id?, mode }` (`mode` `defer` or `retry`; a missing `agent_id` means the main agent) and stays opaque to the server, at most 8 KiB, echoed as sent. The seven existing kinds are unchanged and the enum stays closed: any other kind is still 400 `invalid_request`. The schema ties the new kind to `pull`: `claude_agent_sdk` with `push` or `held` is 400 `invalid_request`, and the seven earlier kinds keep every delivery. This is not a narrowing, because the kind did not exist before rev 17. `Capabilities` gains the optional member `continuation_kinds`, the continuation kinds the deployment accepts, as rev 6 added `continuation_deliveries`. Its items are open-ended strings, not an enum: the known values are the eight kinds of `Continuation.kind`, and a client treats a kind it does not know as one it does not send, so a rev 17 client or conformance kit still reads the capabilities of a later deployment that lists a kind added after rev 17. With it, an adapter can read `capabilities()` at startup instead of learning from the first decision's 400. Unlike `continuation_deliveries`, where absent means all three, an absent `continuation_kinds` means the seven kinds of rev 16, because a deployment that predates rev 17 cannot advertise the member; a deployment that accepts `claude_agent_sdk` lists it. A kind the deployment does not accept is 400 `invalid_request`. The member changes conformance (skip rather than fail) and discoverability, nothing else on the wire. Later revisions that add a kind add it to the member's known values.

  A deployment that keeps its own list of kinds adds `claude_agent_sdk` and advertises `continuation_kinds` with it in the same change; until then it answers 400 `invalid_request` and skips the lifecycle scenario.

  **Mock and conformance**

  - The mock validates a request against the document's schemas, so it accepts and echoes the new kind and refuses an unknown one. The mock advertises `continuation_kinds` on either deployment wherever it serves approvals, as the `Continuation.kind` enum of the document it implements (the eight kinds on the committed document).
  - Conformance: `continuation_kinds` joins the capability members a scenario may name in `advertises`, and the runner reads it from `GET /v1/capabilities`, ignoring a kind it does not know. A scenario may declare `serves_kind: <kind>`: it is skipped as a capability skip where `continuation_kinds` is advertised and lacks the kind, or is absent and the kind is not one of the seven of rev 16.
  - New scenarios in `34-rev17-claude-agent-sdk.yaml`: `rev17-claude-agent-sdk-continuation-lifecycle` and the negatives `rev17-unknown-continuation-kind-is-refused` and `rev17-claude-agent-sdk-is-pull-only`. Each declares `serves_delivery` for the one delivery it sends (`pull`, `pull`, `held`), so a deployment that does not serve that delivery skips it. The lifecycle also declares `serves_kind: claude_agent_sdk`, so a deployment that has not adopted the kind skips it, and uses `mode: retry`. The two negatives are not gated on the kind: a deployment that has not adopted it passes both.
  - `@noblecloak/client`: the generated `Continuation.kind` type gains `"claude_agent_sdk"`, and the generated `Capabilities` type gains `continuation_kinds?: string[]`.

- 2276872: Contract rev 18 (release `contract-v1-rev18`): **role rows, proposals without an agent, and tool grants in `tool:noblecloak:propose-policy-set`**, and **simulation as a service principal**. Four changes to `PolicySetProposal`, so that a set of starter policies is proposed and applied through the same reference as an agent's:

  - **`role` rows.** `PolicySetEntry.role` gains `role`: a `tool_invocation` policy for one role of the organisation, with exactly one subject `{ type: role, id: <key> }` (a bare role key, not empty and with no whitespace before or after it, never `everyone`, nor a key ending in `:everyone` or `/everyone`, each compared case-insensitively after Unicode NFKC normalisation), one tool and `mode` only. No open-time check compares a role row with the baseline. Instead `ApprovalPreview.ineffective` lists `{ tool_ref, subject }` for each role row whose mode is looser than the tightest mode a policy of `everyone` gives the same tool (a published one, or a baseline of the same set): under tightest-wins that row changes nothing while the policy of `everyone` stands. `ApprovalPreview.loosening` gains an entry with the optional member `subject` for each role row that loosens what its role gets: `from` is what tightest-wins composes for the role now (the published policies of the role, of `everyone` and of the organisation for the tool, or the default), `to` is what it composes with the proposal's baseline and the row, so an empty `loosening` still says that approving loosens nothing. The simulations, as the agent or as `everyone`, do not show what a role row does.
  - **`not_entitled`.** A role row needs the entitlement `policies.role_subjects`. Without it the proposal is refused 422 `proposal_refused` with the new `code` `not_entitled`, `member` naming the first role row and `detail` naming the key. Approving checks it again, and a refusal there resolves the approval `rejected` with `proposal_refused:not_entitled`. `Capabilities.entitlements` gains a description and `x-noblecloak-known-values` (`records.verify`, `evidence.export`, `policies.suggested`, `policies.role_subjects`), open-ended; a test pins that every key a route extension names is among them. The 403 problem type `entitlement_required` keeps its meaning (a route the organisation is not entitled to) and no new problem type or `Problem` member is added.
  - **`agent` is optional.** A proposal without it carries `baseline` and `role` rows and, optionally, `tools`; its preview simulates as `{ type: role, id: everyone }`. A `tightening` or `tool_grants` without an agent is `shape`. With an agent nothing changes from rev 14. This widens what a request may send: a reader of a proposal's `arguments` may find no `agent`, and such an approval names no agent.
  - **`tool_grants`.** Up to 50 distinct references of tools the organisation already owns (`owner_kind` `org`), granted on approval to the service principal in `agent.principal_id`, which they require (`shape` otherwise). A reference in the `tool:noblecloak:` namespace or among the proposal's own `tools` is `shape`; one that is no tool the organisation owns (a principal's tool included, whoever proposes it), or a withdrawn one, is `target_unknown` naming `action.arguments.tool_grants[<i>]`. Grants are applied in the same all-or-nothing step, after the binding and before the policies, and a grant that exists is kept. `ApprovalPreview.grants` lists them. A grant is a deployment-applied instruction: the visibility rule of `GET /v1/tools` (`Owner`) is unchanged, and what a grant does beyond that is the deployment's.

  **Simulate as a service principal.** `POST /v1/policies/{id}/simulate` (and `POST /v1/policies/simulate`, which defers to it) lists `service` among the simulated subject types. `service` simulates a call by that service principal: the deployment composes the policies whose subject is that principal, the policies of the agent it is bound to (if any), the `everyone` role and the organisation, as its gateway would except for any role the principal's token carries, which is not simulated; an unbound principal composes its own `service` policies, `everyone` and the organisation only. The id is the `AgentPrincipalWrite.principal_id` string. A deployment whose `policy_forms.subject_types` lacks `service` still accepts the simulation, as if no `service` policy existed. A text change only: `PolicySubject` already took `service`, which rev 17 answered 422 `unsupported_policy_form`; any other in-schema type (`group`) still is. No capability advertises it beyond the revision.

  `Capabilities` gains the optional member `proposals: { row_kinds, members }`, open-ended arrays with known values (`baseline | tightening | role`; `tool_grants`), the same list style as rev 17's `continuation_kinds`. Absent means what rev 14 accepts: `baseline` and `tightening`, no member. A row kind or member a deployment does not list is `shape`.

  A deployment that keeps its own copy of the `PolicySetProposal` text re-copies it and advertises `proposals` in the same change; until then it accepts what rev 14 did and the rev 18 scenarios are capability skips.

  **Mock and conformance**

  - The mock implements all of it on the hosted deployment and advertises every row kind and `tool_grants`; `MockOptions.proposals` starts it with less. The mock keeps no entitlements per organisation: an open reads the opener's token (the minted `entitled` token now holds `policies.role_subjects`; `creator_user` holds none) and records that set on the approval, and an approval reads the approving token's `entitlements` claim when it carries one, otherwise the recorded set. It records grants in its state and changes no tool's visibility.
  - The entitlement is the organisation's, so the scenarios name the organisation each token must belong to: the ones that open a role row as `entitled` and approve as `admin` need `--entitled-token` to be a user of the organisation of `--token` and `--admin-token`, holding `policies.role_subjects`; `rev18-role-row-not-entitled` opens as `other_org`, whose organisation must not hold it. Each first reads `GET /v1/capabilities` with that token and fails there, naming the entitlement, when the organisation is the wrong one.
  - Conformance: `proposals` joins the capability members a scenario may name in `advertises`, and the runner reads it from `GET /v1/capabilities`. A scenario may declare `serves_row_kind` or `serves_proposal_member`: it is a capability skip where `proposals` lacks the value, or is absent and the value is not one of rev 14's.
  - The mock simulates as a `service` subject: its own `service` policies, the agent `state.agents` binds it to, `everyone` and the organisation. The negatives `negative-simulate-as-a-subject` and `unsupported-policy-form-names-member` now send a `group` subject, which is still 422 naming `subject`.
  - New scenarios in `35-rev18-proposal-role-rows-and-grants.yaml`: `rev18-role-rows-applied-without-an-agent`, `rev18-tool-grants-previewed-and-applied`, `rev18-simulate-as-a-service-principal` (hosted, gated on `proposals` and on `policy_forms.subject_types` listing `role` and `agent`: unbound it gets the result of `everyone`; bound by a proposal with a tightening, the agent's tighter mode, named as what contributed), `rev18-simulate-as-a-service-principal-own-policies` (hosted, gated on `proposals` and on `policy_forms.subject_types` listing `service` and `role`: the principal's own `service` policy decides, and neither another principal's `service` policy nor a role policy is composed), `rev18-preview-names-a-shadowed-role-row`, `rev18-preview-names-a-loosening-role-row`, and the negatives `rev18-role-row-not-entitled`, `rev18-role-row-key-rules`, `rev18-no-agent-no-tightening-no-grants`, `rev18-tool-grants-need-a-principal` and `rev18-tool-grant-unknown-tool`. The re-check of the entitlement at approval has no scenario and no break (the kit cannot take an entitlement away between open and approval); the mock's tests cover it. New breaks: `proposal_role_unentitled_accepted`, `proposal_role_everyone_accepted`, `proposal_grants_without_principal_accepted`, `proposal_unknown_grant_accepted`, `preview_ineffective_missing`, `preview_grants_missing`, `preview_role_loosening_missing`, `simulate_service_ignores_binding`, `simulate_service_ignores_own_rows`, `simulate_service_holds_roles`.
  - `@noblecloak/client`: the generated types gain `PolicySetEntry.role` `"role"`, an optional `PolicySetProposal.agent`, `PolicySetProposal.tool_grants?`, `ApprovalPreview.grants?`, `ineffective?` and `loosening[].subject?`, and `Capabilities.proposals?`; the doc comment of `simulatePolicy` names `service`.

### Patch Changes

- Updated dependencies [20a6b38]
- Updated dependencies [da6bdc6]
- Updated dependencies [2276872]
  - @noblecloak/client@0.13.0

## 0.11.0

### Minor Changes

- a208682: Contract rev 16 (release `contract-v1-rev16`): **fact-conditioned policies and approval requirements**. A tool declares facts read from the arguments of a call, a `tool_invocation` policy's rules decide by them, and the approval a policy raises names who may answer it. Every addition is optional on the wire, so a rev 15 server's responses still validate against rev 16's response schemas; a deployment that does not list a rev 16 feature refuses its members with 422 `unsupported_policy_form` and behaves as rev 15.

  **Facts on a tool (feature `tools.facts`)**

  - `Tool.facts`, `ToolWrite.facts` and `ToolPatch.facts` (a patch replaces the whole map; `null` clears it): a `ToolFacts` map from a `FactName` (`^[a-z][a-z0-9_]{0,62}$`, at most 32) to a `FactBinding` `{ path, type, description? }`. `path` is one or more `.key` / `[N]` segments; a wildcard or a recursive descent is refused with 400 `invalid_request` naming the binding in `member`. `type` is `number`, `string`, `boolean` or `count` (an array's length). Nothing is coerced; a path that selects nothing, or a value of another type, leaves the fact with no value. A call that sends only `arg_digest` has no facts.

  **Rules (feature `policies.rules`)**

  - `ToolInvocationConfig.rules`: up to 32 `PolicyRule`s `{ when, then, approvers? }`, `when` being 1 to 8 `PolicyCondition`s `{ fact, op, value? }` over `eq ne in not_in gt gte lt lte exists`, all of which must hold. Walked in order: a rule with a false condition is skipped; otherwise one with an unevaluable condition stops the walk and the policy asks (routed to that rule's `approvers` when it is an `ask` rule that has them, else to the organisation's administrators, never to the policy's `approvers`); otherwise it matches and its `then` (`always_allow`, `ask`, `deny`) is the result; no match gives `mode`. Policies still compose tightest-wins. A condition naming a fact a known target does not declare, or comparing a fact that is neither a `number` nor a `count`, is 400 `invalid_request` naming the condition's `fact` in `member`.
  - A considered entry of a simulation gains `rule` (`{ index, then }`) and `missing_facts`, and a `Decision` (and a simulation's `SimulateResult`) gains `missing_facts`: on a `step_up`, the facts whose absence stopped the walk of a contributing policy.

  **Approvers, requirements and the organisation's setting (feature `approvals.requirements`)**

  - `ToolInvocationConfig.approvers` (`PolicyApprover`: `{ role }` or `{ user }`, each with an optional `when`), a rule's own `approvers` (only with `then: ask`), and `exclude: [requester]`. `approver_groups` is unchanged.
  - `Approval.requirements`: one `ApprovalRequirement` `{ id, policies, approvers, exclude, needed, met, approvals }` per policy that asked (identical eligible sets and `exclude` are one requirement listing both policies; `approvers` is a list of `ApproverRef`, empty meaning the organisation's administrators; `needed` is always 1). An approval opened through `POST /v1/approvals` carries the requirements a decision of the same call would set, and a call that matches an open approval joins it: a pending one gains the requirements it lacks, an approved one is joined as it is and keeps those it was approved under (an approval binds the decision it answered; one approval per call identity at a time). An approve meets every unmet requirement the approver is eligible for, and while one stays unmet it answers 200 with the approval still `pending` and emits `approval.updated`; anyone eligible for an unmet requirement may reject. `waiting_on` counts those eligible for an unmet requirement.
  - The new policy kind `approval_routing` (`ApprovalRoutingConfig` `{ org_admin_break_glass }`, organisation subject and every tool only, most recently published in force, `true` when none): an administrator may meet every requirement by break-glass. `Capabilities.policy_forms` gains `approval_routing`, and `tool_invocation.config_members` gains `rules`, `approvers` and `exclude`.
  - `Problem.member` is also set on the 400 `invalid_request` of a fact binding or a condition.

  **Mock and conformance**

  - The mock advertises `tools.facts` on either deployment, `policies.rules` where it authors policies (hosted), and `approvals.requirements` where it also serves approvals. It decides a call by composing the matching policies when one of them carries `rules`, `approvers` or `exclude`, and keeps requirements on the approvals those decisions open. New breaks `rules_ignored`, `missing_fact_falls_to_mode`, `partial_approve_resolves`, `exclude_requester_ignored` and `break_glass_ignores_setting`, each with a row of the broken-mock matrix.
  - New scenarios in `33-rev16-facts-rules-requirements.yaml`: `rev16-rules-decide-by-the-facts-of-the-call`, `rev16-requirements-met-one-by-one`, and the negatives `rev16-exclude-requester-refuses-the-requester` and `rev16-break-glass-follows-the-organisation-setting`. The features `tools.facts`, `policies.rules` and `approvals.requirements` are in the `FEATURES` a scenario may require.
  - A deployment that vendors the scenarios and runs them nightly adds the four new ids to its expected-skips until it serves the features.

  **React**

  - `KNOWN_POLICY_KINDS` gains `approval_routing`, so a policy of that kind reads as a documented kind (`kindKnown`).

### Patch Changes

- Updated dependencies [a208682]
  - @noblecloak/client@0.12.0

## 0.10.1

### Patch Changes

- First release on the public npm registry. No code change: the versions step past the ones published to the organisation's package registry so that the public release is strictly newer.
- Updated dependencies
  - @noblecloak/client@0.11.1

## 0.10.0

### Minor Changes

- 5cf6237: Contract rev 15 (release `contract-v1-rev15`): **per-approval actions**. An `Approval` can now say which actions the reader may take on this approval, typed, with the deployment's own wording and the inputs each takes. Until now the only source was the deployment-wide `Capabilities.resolutions`. Every addition is optional on the wire, so a rev 14 server's responses still validate against rev 15's response schemas, and nothing a rev 14 server answers changes.

  **`Approval.available_actions`**

  - An array of `ApprovalAction`, optional. Present only on `GET /v1/approvals/{id}`, only while the approval is `pending`, and only to a reader who may resolve it, as `Approval.preview` is; absent on a list row, a stream event and for every other reader. Every `resolve` action's `resolution` is one of `Capabilities.resolutions`. On a deployment that does not list `approvals.available_actions`, absent means the deployment does not say, and a client derives approve and deny from `Capabilities.resolutions`, as before. On a deployment that lists it, absent means no action for this reader, and a client derives none. Being listed is not authorisation: resolving still decides eligibility when it is called.
  - `ApprovalAction` is `{ id, kind, label, resolution?, inputs }`, a closed object. `id` is unique within the list. `kind` is an open enum whose documented value is `resolve`; a client ignores a kind it does not know. `resolution` is the closed `ResolveResolution` and is present exactly when `kind` is `resolve`. `inputs` may be empty.
  - `ApprovalActionInput` is `{ name, type, label, required, max_length? }`, a closed object. `type` is an open enum whose documented value is `text`; a client does not offer an action that has an input of a type it does not know. The input named `reason` fills `ResolveRequest.reason`; any other name is a member of `ResolveRequest.input`.

  **Feature `approvals.available_actions`.** Listed in `Capabilities.features` by a deployment that sets the member; it is in the `FEATURES` a scenario may require.

  **Mock and conformance**

  - The mock advertises the feature wherever it serves approvals, and lists an Approve and a Deny action (for the resolutions it serves) with the optional input `reason`, on the single read of a pending approval to a reader who may resolve it. New breaks `available_actions_shown_to_all` (eligibility and scope), `available_actions_shown_when_resolved` (pending), `available_actions_shown_without_resolve_scope` (scope) and `available_actions_shown_to_members` (eligibility, for a member), each with a row of the broken-mock matrix.
  - New scenarios in `32-rev15-available-actions.yaml`, all gated `features: [approvals.available_actions]`: `available-actions-for-approvers`, and the negatives `available-actions-hidden-from-others` (the person who opened it, a member who is not eligible, and the approver once it is resolved) and `available-actions-hidden-without-resolve-scope` (also gated `advertises: [user_resolve_scope]`).
  - A deployment that vendors the scenarios and runs them nightly adds the three new ids to its expected-skips until it serves the feature.

  **Quarterback calls**: QC1 visibility mirrors `preview` (single read, pending, a reader who may resolve it); QC2 `kind` and input `type` are open enums; QC3 the input name `reason` maps to `ResolveRequest.reason`.

  `@noblecloak/client`: regenerated (`ApprovalAction`, `ApprovalActionInput`, `Approval.available_actions`).

- 529a179: The package knows one document, `openapi.public.yaml`. `MockOptions.face`, `Target.face` and `Report.face` are
  removed, and `formatReport` prints `conformance <deployment>: …`. `nc-conform --face public` and
  `nc-mock --face public` are still accepted for this release and ignored with a deprecation line on stderr; any
  other value is a usage error. A deployment that extends the document adds its members to every approval handle the
  mock serves with the new `MockOptions.extendHandle`. The break `undeclared_handle_member` adds a member no schema
  declares to every handle, and every conformance run against the mock now fails a response member the document does
  not declare. `loadFace` is renamed `loadDocument`, and `loadFace` is no longer exported: a caller
  imports `loadDocument` instead.

### Patch Changes

- Updated dependencies [5cf6237]
  - @noblecloak/client@0.11.0

## 0.9.0

### Minor Changes

- 40c58bd: Contract rev 14 (release `contract-v1-rev14`): a **deployment-applied reference**, a `tool_ref` in the namespace `tool:noblecloak:` that names a change the deployment makes itself when an approval for it is approved, and its first instance, `tool:noblecloak:propose-policy-set`. A person opens it through `POST /v1/approvals`, an administrator approves it, and the deployment registers the agent's tools, binds its service principal and creates and publishes its policies in one step, or applies nothing. Every addition is optional on the wire, so a rev 13 server's responses still validate against rev 14's response schemas, with the narrowing named below.

  **Narrowings (named here)**

  - Registering a tool under `tool:noblecloak:` is now 422 `reserved_tool_ref` on every deployment, and a policy whose `targets` name a reference in that namespace is now 422 `policy_immutable` on create, replace and simulate; a rev 13 server that accepted the first fails the floor scenario `proposal-reserved-namespace`, and a hosted one that serves policies and accepted the second fails `proposal-policy-immutable`, which runs only there. Nothing else a rev 13 server answers changes on the wire.
  - Mock dev token, not the contract: `approver_surface_token` now also holds the administrator role (see Conformance and the mock).

  **Deployment-applied references**

  - **The namespace is reserved.** Registering a tool under `tool:noblecloak:` is 422 `reserved_tool_ref`. A deployment-applied reference is never listed by `GET /v1/tools` and is never decided as an ordinary tool (a decision on it is `deny` with reason `unknown_tool`). Its policy is fixed at `ask`: authoring a policy, replacing a draft or simulating a proposed body whose `targets` name a reference in the namespace is 422 `policy_immutable`, a new problem type (`createPolicy`, `updatePolicy` and `simulatePolicySet` answer it through the new response `UnprocessablePolicyWrite`; `publishPolicy` and the rest keep `UnprocessablePolicyForm`). `importPolicies` never imports such a policy: it lists it under `unsupported`, with a `reason` that names `policy_immutable`.
  - **A deployment says which it applies.** `Capabilities.deployment_applied` lists `{ tool_ref, arguments_schema_ref }`; `arguments_schema_ref` names the schema `action.arguments` must fit. A deployment that does not list a reference answers 422 `approval_unroutable`. `tool:noblecloak:propose-policy-set` is applied only by a deployment that authors and publishes policies of its own (today, hosted). `info.x-noblecloak-deployment-applied` carries the same table, machine-readable. There is no `x-noblecloak-deployment` tag on a reference: that extension tags operations, and the reference is reached through `POST /v1/approvals`, which is `both`.
  - **Stated once** in the API description ("Deployment-applied proposals (rev 14)"): the namespace, the capability, opening, the effect on approval, who approves and the preview.

  **`PolicySetProposal`** (the arguments of `tool:noblecloak:propose-policy-set`, a closed schema)

  - `agent` (`{ id }`, an agent of the organisation, and optionally `principal_id`, a service principal to bind); `tools` (up to 50 `ToolWrite`, `owner_kind: org`, `ext:` references only); `policies` (1 to 50 `PolicySetEntry`: `role` `baseline` or `tightening`, a `rationale` of 1 to 500 characters, a `PolicySetAssessment` and a `PolicyWrite`). A baseline is a `tool_invocation` policy on the one subject `{ role, everyone }` for one tool; a tightening is one on the one subject `{ agent, <agent.id> }` for one tool. No two policies of a proposal have the same target tool and subject (`shape`). A proposed policy's `config` carries `mode` only: any other member (`approver_groups`, `expires_after`, `on_deny`, ...) or an `origin` is `shape` with `member` naming it, because the approver sees the arguments, but what the checks at open and the preview compare is the mode alone (a change to the routing, the expiry or `on_deny` would get no check and no preview line). The whole `action.arguments` fits `limits.approval_arguments_max_bytes` where one is advertised (400 `invalid_request` otherwise); the two caps of 50 keep a typical proposal inside the 32 KiB that a deployment commonly sets.
  - **Refusals at open** are 422 `proposal_refused` (new), with the new `Problem.code`: `not_a_user`, `shape`, `unknown_agent`, `principal_bound`, `tool_ref_in_use`, `target_unknown`, `baseline_exists` and `tightening_looser`. `Problem.member` is widened from `unsupported_policy_form` to `unsupported_policy_form` and `proposal_refused`, and names the part of the body (`action.arguments.policies[1].policy.targets.tools[0]`); which code is reported when several apply is the deployment's choice. `reserved_tool_ref`'s title now names the namespace. No check at open refuses a tightening because a published policy of the same agent already governs its tool (by name or by `all`): such a proposal may open, and approving it never applies it (it is refused with `proposal_refused:policy_conflict`, unless a check run again refuses it first); such a change is made by editing or retiring that policy.

  **`Approval.preview`**

  - Present only on `GET /v1/approvals/{id}`, only while the approval is pending, and only to a reader who may approve it; absent everywhere else, and no part of `arguments`. `ApprovalPreview` is `{ simulations, loosening }`: `simulations` has one `{ tool_ref, result: SimulateResult }` for each tool the policies govern (in order of first appearance), composed for the agent with every proposed body beside the policies in force and the proposal's tools registered; `loosening` lists each baseline looser than the mode the deployment's default gives the tool, as `{ tool_ref, from, to }`.

  **Approving**

  - All or nothing, in the order tools, binding, policies (each created and published, in the order of `policies`). The checks that opening ran are run again against the state of that moment. If any step cannot be applied, nothing is applied: the approval resolves `rejected`, the answer to the approve call is still 200, and the last entry of `resolution_history` has `resolution: rejected`, `by` the administrator whose approval the deployment refused to apply, and `reason` `proposal_refused:<code>`, where `<code>` is a code above or `policy_conflict`. No new member records it: `HistoryEntry.reason` now says so. A success is `approved` and at once `consumed`; nothing resumes (the continuation is `mcp_held`). Denying applies nothing.
  - **Who approves.** An administrator of the organisation, under the deployment's own eligibility rules; the person who opened the proposal approves it only from the approver surface (`Capabilities.self_approval_from_approver_surface`), never with the token that opened it. That is the rule for every deployment-applied reference.

  **Conformance and the mock**

  - **New scenarios** (`31-rev14-policy-set-proposal.yaml`, nineteen): `proposal-reserved-namespace`, `proposal-policy-immutable`, `proposal-unroutable-where-not-applied`, `proposal-applied-on-approval`, `proposal-refused-at-approval-applies-nothing`, `proposal-rechecked-at-approval`, `proposal-denied-applies-nothing`, `proposal-preview-is-for-approvers`, `proposal-approver-must-be-an-administrator`, `proposal-self-approval-from-the-approver-surface`, `proposal-refused-not-a-user`, `proposal-refused-bad-shape`, `proposal-refused-config-beyond-mode`, `proposal-refused-agent-and-principal`, `proposal-refused-tools-and-targets`, `proposal-refused-baseline-exists`, `proposal-refused-tightening-looser`, `proposal-import-skips-reference` and `proposal-arguments-bound`. Each that applies a proposal unbinds the agent and retires its policies in `cleanup`; a tool it registers stays registered, under a reference of its own. A scenario gains the optional field `arguments_bytes` (the most bytes of arguments it sends: a capability skip where the deployment advertises a smaller `approval_arguments_max_bytes`), and `deployment_applied` joins the capability members that `advertises` may name (an empty list counts as not advertised).
  - **Mock.** The namespace is reserved; `deployment_applied` is advertised by the hosted mock; opening runs the schema, the rules beyond it and the checks against the state, and stores the preview; approving re-runs the checks, applies against a snapshot that it restores on any failure, and sends the `policy.published` events only once everything is applied. A deployment-applied approval is approved by an administrator only, and the mock's `approver_surface_token` now also holds the administrator role (the session of an administrator in the approvals module). New break flags, each with a row of the broken-mock matrix: `reserved_namespace_registrable`, `policy_on_deployment_applied_accepted`, `deployment_applied_listed_as_tool`, `service_principal_can_propose`, `proposal_refusal_code_missing`, `baseline_over_existing`, `tightening_looser_accepted`, `preview_loosening_missing`, `preview_shown_to_all`, `proposal_approved_by_non_admin`, `proposal_effect_partial`, `proposal_recheck_skipped`, `proposal_refusal_reason_missing`, `proposal_deny_applies`, `proposal_not_consumed`, `proposal_config_beyond_mode_accepted` and `proposal_baseline_config_beyond_mode_accepted`; the row of `arguments_bound_not_enforced` also names `proposal-arguments-bound`.
  - **Rev 13 scenario errata (no contract change).** `agent-policy-from-binding-only`, `simulate-set-without-anything-stored` and `unsupported-policy-form-names-member` authored `tool_invocation` policies with an `{ type: organization }` subject and no `serves_policy_subject_type` gate; the mock advertises every subject type, so they passed there, but a deployment that serves no organisation tool subject (hosted COO) could not run them. They now use `{ type: role, id: everyone }` and declare `serves_policy_subject_type: role` (`[role, agent]` for `agent-policy-from-binding-only`, which also authors agent-subject policies); the `duplicate_requests` steps keep `organization`, the only subject that kind takes. `unsupported-policy-form-names-member` also names its tool in `targets`, so a deployment that advertises `targets_all: false` reaches the `member` it checks. The generated scenario `policy-forms-advertised-are-accepted` creates a real `/v1/agents` row for its agent-subject drafts where the deployment serves `agents` (a placeholder id otherwise).
  - `@noblecloak/react` gains two entries in its problem-code table (`proposal_refused` and `policy_immutable` map to `invalid_request`; see its own changeset) and is otherwise unchanged.
  - Docs: `docs/how-to/propose-a-policy-set.md` (Propose a policy set for your agent), and the rev 14 section of the spec README.

  **Quarterback calls** (revisable before merge): QC1 the namespace is a contract concept, with `deployment_applied` and no operation tag; QC2 `PolicySetProposal` and its rules; QC3 `proposal_refused` with `code` and `member`, and `policy_immutable`; QC4 `Approval.preview` is `{ simulations, loosening }` where the brief wrote one `simulation` (a `SimulateResult` is for one call, so a proposal that governs several tools has one for each); QC5 all or nothing, with the refusal in `HistoryEntry.reason`; QC6 an administrator approves, and self-approval follows the approver-surface rule.

  `@noblecloak/client`: regenerated (`PolicySetProposal`, `PolicySetEntry`, `PolicySetAssessment`, `ApprovalPreview`, `Approval.preview`, `Capabilities.deployment_applied`, `Problem.code` and the wider `Problem.member`).

### Patch Changes

- Updated dependencies [40c58bd]
  - @noblecloak/client@0.10.0

## 0.8.0

### Minor Changes

- d427655: Contract rev 13 (release `contract-v1-rev13`): an agent is bound to one service principal, every caller holds the reserved role `everyone`, a set of proposed policies is simulated without storing any, and `unsupported_policy_form` names its member. Every addition is optional on the wire, so a rev 12 server's responses still validate against rev 13's response schemas. One behaviour changes: `actor.agent_id` no longer selects an agent's policies (below).

  **Agent identity**

  - **The binding.** `PUT /v1/agents/{id}/principal` with `{ principal_id }` binds an agent to one service principal of the organisation, and `DELETE` removes it. Both are for an administrator of the organisation (403 `forbidden` otherwise; a service principal never is one) and are served by both deployments (family `agents`). `principal_id` is the `id` that `Record.actor` and `GET /v1/principals` carry for the service principal; one that names no service principal of the organisation (a user, or a principal of another organisation) is 404 `not_found`; a service principal already bound to another agent is 409 `principal_bound`, a new problem type whose `agent_id` names the holder; `DELETE` on an unbound agent is 204. `Agent` gains `principal_id: string | null`, optional on the wire.
  - **Agent policies apply through the binding only (behaviour change).** On a decision, a record and a simulation without `subject`, the caller holds an agent's policies only if it is the service principal bound to that agent. `actor.agent_id` stays on decisions and records as a display hint and never selects policy: anyone who relied on the hint to have an agent's policy apply must bind the agent's service principal. Nor does the `agent_id` of a run named in `actor.run_id`. `ActorHint`, `Run.agent_id` and the `createRun` text say so. Agent policies only tighten: no composition rule changes.
  - **`Approval.agent`.** When the caller is a bound service principal the approval names the bound agent and the hint is ignored; when the caller is unbound the hint is shown as before.
  - Stated once in the API description ("Agent identity (rev 13)").

  **The `everyone` role**

  - Every caller holds the reserved role `everyone`, a user, an agent or a service principal. A policy may name it as a subject (`{ type: role, id: everyone }`) and it applies to every caller beside the caller's other subjects: the organisation's baseline.
  - It is reserved: a deployment never lets it be assigned, never lists it as a directory role (`GET /v1/principals?type=role` omits it, by its bare key, by an id in the deployment's own form ending in `:everyone` or `/everyone`, and by its display name) and never lets it be created.
  - A simulation as an agent is that agent's policies, `everyone` and the organisation's, and no user's or other role's (this amends the rev 11 text "and no user's or role's"). Simulating as `{ type: role, id: everyone }` gives the baseline.
  - The role key is `everyone`, never `default`: `default` is only a value of `ConsideredPolicies.policies[].source` (a default of the deployment), and the text now tells the two apart. Stated once in the API description ("Reserved roles (rev 13)").

  **Simulating a set**

  - `POST /v1/policies/simulate` (`simulatePolicySet`, family `policies`, both deployments) takes `SimulateSetRequest` (closed: `policies` of 1 to 100 `PolicyWrite`, `action`, and the optional `resource`, `context`, `actor`, `subject`) and answers a `SimulateEnvelope`. It is the route to use when nothing is published. The proposed bodies stand beside what is in force and never replace a stored policy. An entry from a proposed body has `id: null`, `version: null` and the new `proposed_index`; a default of the deployment, which also has a null `id` and `version`, carries `source` and never `proposed_index`. Bodies are validated as `POST /v1/policies` validates them (400 `invalid_request`, or 422 `unsupported_policy_form` with `member`). No administrator is needed except with `subject`. Nothing is written.

  **A structured `member`**

  - `Problem.member`, only on `unsupported_policy_form`: a dotted and bracketed path into the request body as sent (`subjects[0].type`, `config.mode`, `subject`, `policies[2].subjects[0].type`). `detail` stays human prose. The texts that said "`detail` names the member" now say `member` names it, with `detail` as the rev 12 reading.

  **Conformance and the mock**

  - **Reshaped scenarios** (every id kept): `routes-agents` also reads `principal_id: null`; `simulate-as-an-agent` adds a policy on `everyone` that the agent holds, and its gate's `otherwise` now takes `member: subject`, with `detail_matches` still accepted for a rev 12 deployment (a gate's `otherwise` gains an optional `member`).
  - **New scenarios** (`30-rev13-agent-identity.yaml`): `agent-binding-admin-only`, `agent-binding-refuses-a-user`, `agent-policy-from-binding-only`, `agent-policy-not-from-a-run`, `everyone-role-reaches-every-caller`, `everyone-role-not-a-directory-role`, `simulate-set-without-anything-stored`, `simulate-set-stands-beside-stored-policies`, `simulate-set-duplicate-stands-beside-in-force`, `unsupported-policy-form-names-member`. No scenario binds as a service principal: each binds as `admin` with `needs: [admin]`, and unbinds in a scenario `cleanup` that runs whether the steps passed or failed (a scenario gains an optional `cleanup` list of request steps, which may not name a variable saved at or after a gate step, and a step's `expect` an optional `follow_pages` that checks a listing to its last page, and a body predicate `lacks_where_matches` that no element's string member matches a pattern, case-insensitively with `ignore_case`). The generated `policy-forms-advertised-are-accepted` keeps its placeholder agent id: it creates drafts only, so no binding is involved, and creating a real agent would add a requirement on the `agents` family to a scenario generated from `policy_forms` alone.
  - **Mock.** The binding lives on the agent row; the agent arm of the caller's holder is the agent bound to the caller; `everyone` is held by every caller and every simulated subject but the organisation; `POST /v1/policies/simulate` reuses the simulation; every `unsupported_policy_form` carries `member` (and keeps the `detail` prefix). The mock's `decide` still answers from the tool's mode, so the binding and `everyone` are shown through simulate without `subject`. New break flags, each with a row of the broken-mock matrix: `agent_binding_unguarded`, `principal_bound_to_two_agents`, `hint_selects_agent_policy`, `unbound_caller_holds_agent_policy`, `everyone_not_held_by_service`, `agent_subject_loses_everyone`, `simulate_set_replaces_stored`, `unsupported_form_member_missing`, `everyone_listed_as_directory_role`, `everyone_listed_by_prefixed_id`, `approval_names_hinted_agent`, `simulate_set_duplicate_replaces_in_force`, `user_principal_bindable`, `proposed_entry_has_source`, `run_agent_selects_agent_policy` and `set_simulation_reads_hint`. A proposed `duplicate_requests` body stands beside the duplicate-requests setting in force and the tightest applies; a second one is 422 `unsupported_policy_form` with `member` `policies[<index>].kind`; with `subject`, the administrator check runs before the body is validated. A `ConsideredPolicies` entry is a default (`source`) or a proposed body (`proposed_index`), never both, and `Problem.member` has a grammar (a dotted and bracketed path starting at a top-level member).
  - `@noblecloak/react` gains one table entry only (`principal_bound` maps to `conflict`, so its problem-code table still equals the contract's registry; see its own changeset), and its README now says the mock implements revision 13. It is otherwise unchanged: it still sends `actor.agent_id` from its simulation form and reads the subject refusal from `detail`, both of which keep working against rev 13. Reading `member`, using `POST /v1/policies/simulate` and showing `everyone` are a follow-up.

  **Quarterback calls** (revisable before merge): QC1 the binding route and its 403/404/409/204 answers; QC2 the holder rules (the bound service principal only, and as an agent: the agent, `everyone` and the organisation); QC3 `Approval.agent` follows the binding; QC4 the mock's `decide` is unchanged; QC5 the role key is `everyone`; QC6 `POST /v1/policies/simulate` with `SimulateSetRequest`, `proposed_index` and null `id`/`version`; QC7 `Problem.member`; QC8 `everyone` is reserved and never a directory role.

  `@noblecloak/client`: regenerated (`Agent.principal_id`, `AgentPrincipalWrite`, `SimulateSetRequest`, `ConsideredPolicies.policies[].proposed_index`, `Problem.agent_id` and `Problem.member`, the two agent-binding operations and `simulatePolicySet`).

### Patch Changes

- f9a9f49: The broken-mock matrix runs each flip against only the scenarios its row names, four at a time, with mock start-up serialised. It proves the same thing: every break is caught by the scenarios that name it. It was checked against the old full-suite run row by row. The matrix test drops from about 16 minutes in CI to under a minute.

  - `runConformance` takes an internal `only` option, marked `@internal` and used by the matrix only. An id that matches no scenario throws, and naming the coverage result runs the full suite.
  - `COVERAGE_RESULT` is exported.
  - Conformance runs against a real deployment are unchanged.

- Updated dependencies [d427655]
  - @noblecloak/client@0.9.0

## 0.7.1

### Patch Changes

- a672c7b: `nc-conform` can read a webhook's deliveries from a public receiver, so a hosted deployment's real deliveries are checked. No change to the wire or to `openapi.yaml`: contract revision 12, unchanged.

  - **`--webhook-sink <https-base> --webhook-sink-token <token>`** (given together; `--webhook-sink-wait` 1-300 s, default 60, and `--webhook-sink-settle` 0-60 s, default 10). A `deliveries` control step then does a bearer `GET` of the URL the deployment returned as `data.url` when the scenario registered the webhook (the new optional `control.deliveries.url`), instead of asking mock control. The token is sent only to a URL under the sink's base; any other URL fails the step without a request.
  - **What the read does.** It checks each stored delivery's `NobleCloak-Webhook-Id` and `application/cloudevents+json` content type and that the body is JSON, then dedupes on the event `id` and orders by `time` (the contract lets a receiver see repeats and any order), holds each to `WebhookDelivery`, and polls every 2 s until the step's checks hold or the wait runs out. A read after the settle window decides the step, so a `length: 0` check has a window in which a leaked delivery would show.
  - **`${callback_base_url}`** replaces `https://hooks.example.com` in the scenarios: the sink's base when one is given, else `https://hooks.example.com`, so mock and COO-CI runs send the same URLs as before. The schema-refusal case in `callback-public-accepted` keeps its `http://` host. This fixes #44 when a run is given a public `--webhook-sink`: `negative-undeclared-delivery-is-refused` needs only a callback host that resolves public.
  - **Control skips are per kind.** A scenario is skipped `unconfigured` only if it has a control step that needs mock control and `--mock-control` is unset; a `deliveries`-only step is answered by the sink when one is given (`webhook-disabled-gets-nothing` still needs mock control). The `{ reset: true }` POST is sent only after a scenario that used mock control.

## 0.7.0

### Minor Changes

- ed41848: Contract rev 12 (release `contract-v1-rev12`): how registered browser origins govern CORS, and what a webhook delivery is. Registered origins and webhooks become an administrator's. Every other member it adds is optional, and a rev 11 server's responses still validate against rev 12's response schemas, with the removal of `Webhook.secret` and the narrowings listed below.

  **Browser origins (the preflight model)**

  - **CORS.** A preflight carries no token, so it is answered against the union of the deployment's own admitted origins and every organisation's registered origins; it never reveals which organisation registered one. An actual request carries the token and is checked against the caller organisation's registered origins plus the deployment's own: any other `Origin` is 403 `forbidden`, with no `Access-Control-Allow-Origin` on the response. A request without `Origin` is unaffected. A deployment may admit origins of its own that no organisation registered. Stated once, in the API description ("Browser origins (rev 12)").
  - **Who.** `GET /v1/origins` is open to any principal of the organisation. `PUT /v1/origins` is for an administrator of the organisation (403 `forbidden` otherwise), the rule for authoring a policy.
  - **Exact origins (a new restriction).** A registered origin is `scheme://host[:port]`, the form a browser sends in `Origin`, with no path, query, fragment, trailing slash, userinfo or wildcard, and `https` (`http` only for `localhost` and `127.0.0.1`). The form is canonical: a lowercase host, and no default port (`:443` for `https`). One that is not exact is 400 `invalid_request`, naming it; a deployment never normalises a submitted origin. `OriginsWrite` carries a coarse `pattern` only (the stated rule governs, and `origins-must-be-exact` pins the default port and upper-case host); `Origins` (the read) does not, so a rev 11 deployment's stored origin still validates. The mock's static `--allow-origin` list is unchanged.

  **Webhooks**

  - **Administrators.** `POST`, `GET` and `DELETE` on `/v1/webhooks` are for an administrator of the organisation (403 `forbidden` otherwise), because the events are organisation-wide. A webhook of another organisation is 404 `not_found`, answered before the administrator check.
  - **`Webhook.secret` is removed** (a breaking change for anyone reading it; nothing published reads it before the R4 flip, so it stays minor). A delivery is signed with the deployment's key, so there is no shared secret to return. `Webhook` stays open, so a rev 11 response that carries `secret` is still accepted.
  - **`Webhook.state`** (open: `active`, `disabled`; absent means `active`). A webhook whose deliveries failed continuously for 72 hours becomes `disabled` and gets no deliveries; there is no update route, so it is enabled again by deleting and recreating it.
  - **The delivery.** A new schema `WebhookDelivery` and a top-level `webhooks` entry (`webhookDelivery`): `POST` with `Content-Type: application/cloudevents+json`, a CloudEvents 1.0 structured-mode JSON object plus `signature`, a JWS compact serialization (ES256, `kid` in the header) whose payload is the JCS form of the object without `signature`, exactly the Resumption scheme, verified against `/.well-known/jwks.json`. One signature per event, shared by every subscriber: the body names no subscriber, and the subscription's id travels in the unsigned request header `NobleCloak-Webhook-Id`. Any 2xx means delivered; otherwise the deployment retries with backoff for at least 24 hours and then drops the delivery. Deliveries are not ordered; receivers dedupe on `id`.
  - **Thin events.** `data` names the resource and its new state and never carries the representation or `arguments`: `approval.resolved` is `{approval_id, state, resolution, resolved_at, tool_ref}` (sent when an approval reaches a final resolution, `approved` or `rejected`), `record.appended` is `{record_id, tool_ref, decision, ts}`, `policy.published` is `{policy_id, kind, version, published_at}`; the CloudEvents `subject` is the resource id, `type` the `WebhookEvent`, `source` the deployment's govern origin. New schemas `ApprovalResolvedData`, `RecordAppendedData` and `PolicyPublishedData` (all closed).

  **Conformance and the mock**

  - **Reshaped scenarios** (every id kept): `routes-origins` and `routes-webhooks` write as `admin` and add a 403 step for the creator (`routes-webhooks` expects no `secret` and `state: active`); the fifteen `callback-unroutable-*-webhooks` scenarios create as `admin` and declare `needs: [admin]`; `tenancy-webhooks-isolated` creates as `admin` and needs it (another organisation's non-administrator is now 403 on the list and 404 on the delete).
  - **New scenarios** (`29-origins-and-webhooks-rev12.yaml`): `origins-preflight-any-registered`, `origins-actual-request-org-checked`, `origins-must-be-exact`, `origins-and-webhooks-administrators-only`, and, through the mock's control (an `unconfigured` skip elsewhere), `webhook-delivery-signed`, `webhook-delivery-thin` (hosted) and `webhook-disabled-gets-nothing`.
  - **Steps.** A new `verify` step takes `kind: resumption | webhook_delivery`; `verify_resumption` still works as its alias. A control step takes `deliveries: { webhook_id }` (the mock's signed deliveries, each checked against `WebhookDelivery`, saved with the step's `save` and checked with `expect_body`) and `disable_webhook`. New predicates: `lacks_key` holds no member of that name at any depth, and `keys_exactly` holds an object to exactly its listed member names (`webhook-delivery-thin` uses it for each event's `data` and the envelope). A response's expected `headers` are interpolated like the request.
  - **Mock.** Answers a preflight for the union, refuses an actual request from a foreign origin after authentication, keeps an outbox of signed deliveries (never sending them), and enforces the administrator and exact-origin rules. New break flags, each with a row of the broken-mock matrix: `origin_check_ignores_org`, `registered_origin_preflight_refused`, `webhook_secret_returned`, `delivery_unsigned`, `delivery_signature_skips_data`, `delivery_carries_arguments`, `organisation_settings_unguarded`, `disabled_webhook_delivered` `inexact_origin_accepted`, `webhook_delivery_ignores_org` and `webhook_data_extra_member`.

  **Quarterback calls** (revisable before merge): QC1 `GET /v1/origins` open, `PUT` administrators; QC2 a foreign `Origin` on an actual request is 403 `forbidden`; QC3 webhooks are administrators'; QC4 `Webhook.secret` removed; QC5 CloudEvents structured mode plus `signature` (Resumption scheme); QC6 one signature per event and the subscription id in `NobleCloak-Webhook-Id`; QC7 `POST`, any 2xx, retries for at least 24 hours, `disabled` after 72 hours, no PATCH; QC8 thin events.

  `@noblecloak/client`: regenerated (`Webhook`, `WebhookDelivery`, the three event data schemas, `OriginsWrite`, the `webhooks` entry and the descriptions of the origins and webhooks operations).

  An origin stored before rev 12 that is not exact admits nothing (not for CORS, not as a `return_to`) but is still returned by `GET /v1/origins` so an administrator can replace it; a deployment never normalises an origin at request time.

### Patch Changes

- Updated dependencies [ed41848]
  - @noblecloak/client@0.8.0

## 0.6.0

### Minor Changes

- 8d2f70d: Contract rev 11 (unreleased; amends `contract-v1-rev11` before it is tagged): `POST /v1/connections/{id}/authorize` also authorizes again a `per_user` link that is `linked` (with `consent: given`) and an `org_shared` registration that is `connected` (administrators only, as before). Before, both were 400 `invalid_request`. A re-authorization keeps the credential in use, and the `status`, until the round trip completes: a completed round trip replaces the credential; one that ends in an error, or never completes, leaves the credential and the `status` as they were. A deployment that serves `connections.oauth` must accept these states.

  Conformance: a new scenario `connection-reauthorize` (hosted, `connections.oauth` and `connections.user_links`, with `oauth_return_to`) completes authorizations through the mock's control (a scenario step `control: { consent: { authorization_url, deny? } }`), so it runs against the mock and is an `unconfigured` skip elsewhere. The mock's control takes `consent`, which completes an authorization as following it to the consent page does. New break flag `reauthorize_drops_credential` (the re-authorization drops the credential in use at once), with its row of the broken-mock matrix.

  `@noblecloak/client`: regenerated (the description of `authorizeConnection`).

- 8b78e53: Contract rev 11 (release `contract-v1-rev11`): policy provenance and lifecycle; connection registration, each user's own credential link with consent, the OAuth authorize step and refresh; tool status; approvals blocked on the link of the principal the call runs as; and the capabilities that say what a deployment does of each. Every member it adds is optional on the wire, so a rev 10 server's responses still validate against rev 11's schemas (it does not pass rev 11's new scenarios), with the narrowings listed below. A server must not emit a rev 11 member to a rev 10 runner: `nc-conform` rejects undeclared members by default.

  **Policies**

  - **What composed a decision.** Each entry of `ConsideredPolicies` may carry `contributed: true` when the deployment used it to reach `composed` (under the rule below, every approval-requiring entry of a step-up; false or absent otherwise). It names which entries determined the outcome, never an order among them.
  - **`policies.tightest_wins`**, a feature of either kind, states how a deployment composes `tool_invocation` policies: across every matched entry the tightest mode wins, `deny` over needs approval (`ask`, `escalate`) over `always_allow`; `not_granted` composes as `deny` (provisional); a mode is loosened only through an exemption the deployment defines. A default is a fallback, listed only when nothing of its kind matched. `Decision.policy` and `SimulateResult.policy` name one of the contributing entries, the deployment's choice; `considered` gives the set. A deployment that does not list the feature states no rule.
  - **Simulate as a subject.** `SimulateRequest.subject` (`role`, `user`, `agent` or `organization`; `agent` added before release, see the simulate-as-agent changeset) answers for a hypothetical holder of exactly that subject. Administrators only (403 `forbidden`); another type, or one the deployment cannot simulate, is 422 `unsupported_policy_form` naming `subject`. The caller stays the token's principal and nothing is recorded.
  - **Retire and discard**, behind the hosted-only feature `policies.retire`: `POST /v1/policies/{id}/retire` takes a published policy out of reads and lists (404 afterwards), keeps its versions with the new `Policy.retired_at`, and, within the policy-cache interval, stops enforcement and naming it on new decisions and approvals; retiring a policy never published is 400. `DELETE /v1/policies/{id}/draft` discards a published policy's pending draft (404 when there is none) or deletes a policy never published. Authoring rules apply (404 before 403).
  - **`Policy.draft_version`** names the pending draft of a published policy, on the read and on list rows.
  - **`Capabilities.policy_forms`** names the `tool_invocation` modes, subject types, `targets_all` and config members a deployment enforces; an advertised form is never refused with 422.
  - **Provenance of an import.** `PolicyWrite.origin` (`format`, `digest`: the lowercase hex SHA-256 of the file as imported) makes a create `source: imported`; `Policy.origin` is read only and per version, and `source` never changes after create.
  - **Approver groups.** A policy's `approver_groups` together form one approval requirement, met by any eligible member of any listed group (D-A90); the schema may grow per ADR-0049 §6c.4.

  **Connections**

  - **The registration.** `Connection` gains `status` (open: `connected`, `pending_authorization`, `degraded`; the registration's, never a user's link), `status_detail` (closed: `unreachable`, `credential_rejected`, `introspection_failed`), `last_verified_at`, `auth_kind` (`none`, `bearer`, `oauth`) and `credential_tier` (open: `org_shared`, `per_user`). `ConnectionWrite.auth` says how the server authenticates callers and never carries a credential. No operation returns a credential.
  - **Credential tier**, fixed at create and set by an administrator only: `per_user` (the default where `connections.user_links` is advertised) or `org_shared` (the default elsewhere). An `org_shared` + `bearer` registration needs the write-only `org_credential`, which an administrator rotates with `PATCH`; `org_shared` + `oauth` starts `pending_authorization`.
  - **Each user's own link** (hosted, `connections.user_links`): `POST /v1/connections/{id}/link` with `consent: true` (required; anything else is 400) and, for `bearer`, a write-only `token`; `DELETE …/link` removes it (204, idempotent); `DELETE …/link/consent` revokes consent and keeps the credential; either drops an authorization in flight. `Connection.my_link` is the caller's own link and nobody else's; no route reads another user's link, an administrator's included.
  - **Authorize** (hosted, `connections.oauth`): `POST /v1/connections/{id}/authorize` with `return_to` answers a single-use `authorization_url`, on the caller's own link (`per_user`, after linking with consent) or on the organisation credential (`org_shared`, administrators only). The browser returns with `nc_connection`, `nc_result` and, on an error, an `nc_error` code from a closed list; the deployment keeps `return_to`'s own query and adds the `nc_*` parameters to it.
  - **Refresh and discover.** `POST /v1/connections/{id}/refresh` registers what the server offers (an upsert; tools no longer offered become `withdrawn`; a reference already registered another way is left as it is) and reports `tool_count`, `added`, `removed`, `reactivated`. `discover` stays a live dry run.
  - **Visibility** is stated once, on `Owner`: a `principal`-owned connection is its owner's and administrators'; an organisation's is every member's.
  - **Delete** keeps the rev 10 sentence and adds: the tools become `withdrawn`, their policies remain and list them in `unenforced_targets`, registering the same server URL again makes them `active` under the same `tool_ref`, and every user's link goes with the registration.
  - **`Capabilities.connection_registration`** (owner kinds and who) and **`connection_transports`**.

  **Tools.** `Tool.status` (open: `active`, `withdrawn`; absent means `active`); a decision for a withdrawn tool is `deny` with reason `unknown_tool`. `?connection=` is described. `tool_ref` is a deployment-assigned stable reference that clients compare and never parse.

  **Approvals.** `Approval.blocked_on` (`reason`, open: `credential_link_required`; `connection_id`) tells the principal the call runs as (the run's owner; on a direct call, the creator), and no one else, on the single read and list rows (never a stream event), that the call waits on their own link; the deployment neither executes the call nor issues a Resumption (the read is 404) while it is present. A direct call with no usable link that opens no approval is `deny` with reason `credential_link_required`, which the vocabulary maps to `deny`.

  **New problem type:** `connection_exists` (409 on `POST /v1/connections`, with `Problem.connection_id` when the caller may read the existing registration).

  **Narrowings.**

  - A deployment may refuse a `principal`-owned registration, or a registration by a caller who is not an administrator, with 403, and says so in `Capabilities.connection_registration`.
  - On every deployment, whatever `connection_registration` says, `PATCH`, `DELETE` and refresh of an `org`-owned connection are an administrator's: any other caller is 403 `forbidden`. A `principal`-owned connection is changed by its owner and by administrators.
  - A `principal`-owned connection is read and listed by its owner and administrators only (`Owner`); any other caller gets 404.
  - `PATCH /v1/connections/{id}` with `url` is 400 `invalid_request`.
  - A connection URL with userinfo (`user:password@`) is 400 `invalid_request`: a URL carries no credential.
  - A second registration of the same server URL in an organisation is 409 `connection_exists`.
  - `credential_tier: per_user` where `connections.user_links` is not advertised is 400 `invalid_request`.
  - A transport the deployment does not list in `connection_transports` is 400 `invalid_request`.

  Conformance (the mock and `nc-conform` follow). New scenario files `26-policies-rev11.yaml`, `27-connections.yaml` and `28-connection-links.yaml`; a new `routes-connection-links` exercises the link routes and authorize as the administrator alone; `routes-connections` and `tenancy-connections-isolated` register as `admin` (and need `--admin-token`) with a URL of their own, and the tenancy scenarios cover refresh, retire, discard, link, consent and authorize. New fixtures, each an `unconfigured` skip without it: `admin_role` (`--admin-role`, a role the administrator holds), `connection_server_url` (`--connection-server-url`, a tool server the deployment can enumerate; the routes only its scenarios reach are an `unconfigured` coverage skip that names it) and `oauth_return_to` (`--oauth-return-to`). New scenario gates: `serves_connection_owner_kind`, `unserved_connection_owner_kind`, `connection_registration_who`, `serves_connection_transport`, `unserved_connection_transport`; the `features` list gains `policies.retire`, `policies.tightest_wins`, `connections.oauth` and `connections.user_links`; `advertises` gains `policy_forms`, `connection_registration` and `connection_transports`. A generated scenario creates every form a deployment advertises in `policy_forms`. The edge scenarios check that `policies.retire`, `connections.oauth` and `connections.user_links` are not advertised and that the new hosted routes, `my_link` and `blocked_on` are absent there.

  The mock: simulate composes tightest-wins (no longer most specific first), marks `contributed`, and names the simulated policy when it contributed; it simulates as a subject (a user with the roles of its latest token here), retires and discards, stores `origin`, and advertises `policies.tightest_wins` wherever it serves policies and `policies.retire`, `policy_forms`, `connections.oauth` and `connections.user_links` on hosted. Connections keep a status, a tier and a write-only organisation credential; a server's URL is its identity (scheme and host case, default port and trailing slash do not count); refresh and discover answer two canned tools whose references stay stable across delete and re-add; links are per caller; a consent page at `/__mock/consent/{id}` (with control on) completes an authorization and returns with the `nc_` parameters; `blocked_on` follows the creator's link. `nc-mock` gains `--restrict-connection-registration` and `--connection-transports`. New break flags, each with a row of the broken-mock matrix: `considered_contributed_missing`, `simulate_subject_unguarded`, `retire_unguarded`, `org_credential_echoed`, `connection_owner_visible`, `refresh_does_not_register`, `duplicate_server_accepted`, `patch_url_accepted`, `withdrawn_tool_allowed`, `connection_registration_not_enforced`, `org_connection_change_unguarded`, `undeclared_transport_accepted`, `connection_token_echoed`, `authorize_return_unchecked`, `link_without_consent_accepted`, `link_visible_to_other_user`, `consent_revoke_ignored`, `blocked_on_shown_to_others`, `every_entry_contributed`. New predicate `lacks_members` (no element of an array carries all of the given members).

  `@noblecloak/client`: regenerated from contract rev 11 (`PolicyOrigin`, `ConnectionAuth`, `OrgCredential`, `ConnectionLink`, `ConnectionLinkRequest`, `ConnectionAuthorizeRequest`, `ConnectionAuthorizeResult`, `ConnectionRefreshResult` and their envelopes, and the members above). Members added are optional, so code written against rev 10 types still compiles.

  `@noblecloak/react`: `PROBLEM_KINDS` maps `connection_exists` to `conflict`, so the module's error kinds stay equal to the contract's problem types.

- 52347dd: Contract rev 11 (unreleased): `SimulateRequest.subject` takes `agent`. A simulation as an agent answers for a hypothetical caller acting as exactly that agent: the policies whose subjects name it, plus the organisation's; no user's and no role's. It stays administrator-only (403 `forbidden` otherwise), and a deployment that cannot simulate an agent answers 422 `unsupported_policy_form` naming `subject`, as for the other types; the types are now `role`, `user`, `agent` and `organization`.

  Conformance: `negative-simulate-as-a-subject` now asserts the 422 with a `service` subject (an `agent` one is no longer refused). New scenario `simulate-as-an-agent` (hosted, `admin_role`, skipped by capability where `policy_forms` does not list `agent`, `role` and `organization` subjects): an agent policy that denies, a role policy that allows and an organisation policy that asks; as the agent, the agent policy decides, the organisation policy is considered and the role policy is not. Its first simulation is gated: a deployment that answers 422 `unsupported_policy_form` whose `detail` names `subject` skips the rest by capability; any other answer fails (new HTTP step member `gate: { status, reason, otherwise: { status, problem, detail_matches? } }`, checked when scenarios load). The mock simulates as an agent. New break flag `simulate_agent_holds_roles` with its row of the broken-mock matrix. `@noblecloak/client`: regenerated.

### Patch Changes

- cadb241: Contract rev 11 errata (unreleased; found by a deployment's conformance run, not a defect of the deployment):

  - **Retire wording.** `POST /v1/policies/{id}/retire` said both that enforcement stops within the policy-cache interval and that "from the answer on, no new decision or approval names the retired policy", which a deployment that caches per instance cannot meet. It now says one window: once the deployment's policy-cache interval has passed, no new decision or approval names the retired policy. No scenario asserted the immediacy.
  - **`policy-retire-and-discard`** drafted for an `organization` subject, which a deployment whose `policy_forms` omits it refuses with 422 at the first draft, so the discard route was never reached. All three of its policies now name the role of the `admin_role` fixture, so it now needs that fixture (an `unconfigured` skip without it). The policies it discards and keeps govern a tool of their own, so publishing one never depends on how soon the retired one stops conflicting.
  - **New scenario gate `serves_policy_subject_type`** (one subject type or a list): a capability skip where `policy_forms` is advertised and its `tool_invocation.subject_types` lack one of them, or `policy_forms` has no `tool_invocation` entry; absent `policy_forms`, the scenario runs. Every scenario of `26-policies-rev11.yaml` names the subject types it drafts (`role`; `role` and `user` for the tightest-wins scenario). The loader refuses a value outside `PolicySubjectType`.
  - **`policy-forms-advertised-are-accepted`** (generated) drafted every mode, target and config member for an `organization` subject even where that type is not advertised, and named a `user` subject `"conformance"`. Its drafts now name an advertised subject type (`role` when advertised, else the first), a principal (user, group, agent, service) and an approver group by a uuid-shaped placeholder; with no subject type advertised it is a capability skip.

  - **`negative-connection-delete-withdraws-and-readd-rebinds`** (`27-connections.yaml`) authored a policy for a `user` subject `nobody_<uniq>`, which a deployment that requires uuid user ids refuses with 400. It now names `00000000-0000-4000-8000-<uniq>`.

  New break flags, each with a row of the broken-mock matrix: `discard_draft_ignored` (fails `policy-retire-and-discard`) and `advertised_policy_form_refused` (fails `policy-forms-advertised-are-accepted`). `@noblecloak/client`: regenerated (the description of `retirePolicy`).

- ea5f3f7: Contract rev 10 errata (noblecloak-ui#60); the revision stays rev 10. No schema, status or problem type changes; on the wire only the problem type's `title` text changes (the mock answers it in its 422 bodies), which RFC 9457 makes advisory. The document at the `contract-v1-rev10` tag predates these errata; a consumer that vendors the spec or its scenarios takes them from this release.

  - `422 unsupported_policy_form` now names a **config member** among the forms a deployment may refuse. The `createPolicy` description reads: a deployment may refuse a form it cannot enforce (a kind, a subject type, a target form, a mode or a config member, such as `expires_after` or `approver_groups`, it does not implement for the kind) with 422 `unsupported_policy_form`, whose `detail` names the member. The replace (`PUT /v1/policies/{id}`) and publish descriptions, the problem type's title and the `UnprocessablePolicyForm` response name the same list. A client already handles this problem on create, replace and publish; it can now also meet it for a config member such as `config.expires_after`.
  - Two scenarios no longer ask a deployment to enforce approval expiry, which neither tests: `hosted-authoring-routes` and `tenancy-policy-writes-isolated` create their policy with `config: { mode: ask, on_deny: halt }` instead of also setting `expires_after: PT30M`, so a deployment that refuses `expires_after` with 422 passes them. A corpus test keeps every create and replace that expects success, and does not also accept 422, free of `expires_after` and `approver_groups`.

  `@noblecloak/client`: regenerated; only the doc comments of the policy operations and of the `UnprocessablePolicyForm` response change.

- Updated dependencies [8d2f70d]
- Updated dependencies [cadb241]
- Updated dependencies [8b78e53]
- Updated dependencies [ea5f3f7]
- Updated dependencies [52347dd]
  - @noblecloak/client@0.7.0

## 0.5.0

### Minor Changes

- 5545f4b: Contract rev 10 (release `contract-v1-rev10`): policy kinds, the rejected-duplicate rule, the display-ready policy shape, and conformance scenarios a hosted deployment can pass. Rev 10 is the first released revision after rev 8: it includes rev 9 (`Approval.on_deny`), which was tagged and never released. Every member it adds is optional on the wire, so a rev 9 server's responses still validate against rev 10's schemas (it does not pass rev 10's new scenarios), and code written against rev 9 types still compiles, with the exceptions listed under `@noblecloak/client` below.

  - **Policy kinds.** `PolicyKind` is an open vocabulary (`tool_invocation`, `spending`, `duplicate_requests`) and is now the type of `Policy.kind` and `PolicyWrite.kind`; a client treats a kind it does not know as a policy it cannot evaluate, never as a decision, and its `config` as opaque. `ObligationKind` stays on the approval. `PolicyConfig` is a named `anyOf` of the three closed configurations (the schema `createPolicy` cited, which did not exist); a write whose `config` does not fit its `kind` is 400 `invalid_request`. New `DuplicateRequestsConfig`: `after_rejection` (`deny` | `ask_again`), `window_seconds` (60 to 2 592 000, default 86 400) and `max_reasks` (only with `ask_again`: how many rejections are each followed by a re-ask; a withdrawn or expired re-ask does not count; absent means no limit).
  - **`not_granted`** is a `PolicyMode` (the subject holds no grant; maps to `deny`), legal exactly where `deny` is. It is provisional: no deployment implements it yet.
  - **The policy shape.** `Policy` gains the optional `name`, `description`, `state` (`draft` | `published`), `targets` (`{ tools: all }` or 1 to 100 `tool_ref`s; absent on a write means every tool), the read-only `unenforced_targets`, `updated_at` and `updated_by` (a `PrincipalRef`: a policy carries no names). `PolicySubject` is a principal or `{ type: organization }`; `subjects` is a non-empty list of distinct subjects; a role subject's id is the bare role key. `GET /v1/policies` filters by `kind`, `tool`, `subject_type` and `state` and pages with `meta.next`. A read returns the published version, or the draft of a policy never published; a `PUT` on a published policy writes a draft as the next version, which `GET /v1/policies/{id}/versions` now lists (`published_at: null`). A policy on a tool the caller cannot see is left out of lists and is 404.
  - **Who authors.** Create, replace and publish require an administrator of the organisation (a service principal never is): 403 `forbidden`, after the 404 for a policy the caller cannot see. Simulate needs none.
  - **New problem types:** `unsupported_policy_form` (422, on create, replace and publish: a kind, subject type, target form or mode the deployment cannot enforce; `detail` names the member), `policy_conflict` (409 on publish, with `Problem.policy_id`), `rejected_duplicate` (409 on `POST /v1/approvals`, with `Problem.rejected_approval_id`).
  - **Publish** records durably: the pending draft becomes the published version, keeping its `version`, and a publish with no pending draft records nothing new; a deployment that serves webhooks delivers `policy.published` (it never was a stream event), and a `tool_invocation` policy's enforcement follows within the policy-cache interval, while a `duplicate_requests` policy is the organisation's setting from the answer of its publish.
  - **The rejected-duplicate rule**, on a deployment that advertises the feature `approvals.rejected_duplicate` (a deployment that does not keeps the rev 9 behaviour). "Terminal states free the identity" now covers all four end states: `consumed` (which also resets the rejection count), `expired` and `withdrawn` free the call; `rejected` frees it subject to the organisation's duplicate-requests policy, by default `deny` for 24 hours: an identical call within the window is `deny` with reason `rejected_duplicate` and the new `Decision.rejected_approval_id`, and opens nothing. Under `ask_again` it opens a fresh approval carrying the new `Approval.prior_rejections` (`count`, `last_at`; every reader, every representation) until `max_reasks` is exceeded. Only a resolver's rejection counts; a service principal's calls that name no run are not subject to it; it is an anti-nag rule, not a security control. The vocabulary gains `decision_from_reason: { rejected_duplicate: deny }`.
  - **Batch.** Identical elements of `POST /v1/decisions/batch` are one obligation: the first opens or joins it, the rest join it or are denied with it.
  - **Simulate explains.** It answers the new `SimulateEnvelope`: `SimulateResult` is `Decision`'s members plus `considered` (`ConsideredPolicies`: every policy that matched, each matched subject, the deployment's defaults with null ids and a `source`, and the `composed` decision; no precedence order). `Decision` and `DecisionEnvelope` are otherwise unchanged.
  - **Policy import and export** are marked with `x-noblecloak-feature: policies.import_export`: a hosted deployment that does not advertise the feature does not serve them.
  - **Narrowings.** A policy's `subjects` must be non-empty and hold no duplicate, and a subject carries no member but `type` and `id` (`{ type: organization }` carries `type` alone). Creating, replacing and publishing a policy need an administrator, where rev 9 named no rule. On a deployment that advertises `approvals.rejected_duplicate`, a call a resolver rejected is no longer free to ask again at once, and `POST /v1/approvals` may answer 409 `rejected_duplicate`.

  Conformance (the mock and `nc-conform` follow). A scenario may now require features (`features:`, from a closed list: `policies.author`, `policies.publish`, `policies.import_export`, `records.verify`, `evidence.export`, `approvals.rejected_duplicate`); one the deployment does not advertise is a `capability` skip, and the coverage check does not expect an operation whose feature is not advertised. New predicate `contains_members`. Reshaped: `hosted-authoring-routes` authors as `admin` (and `needs: [admin]`), registers its own organisation-owned tool and targets it, and PUTs `mode: ask`; its import and export moved to the new `hosted-policy-import-export` (`features: [policies.import_export]`, which also checks that another organisation cannot export); `tenancy-policy-writes-isolated` authors as `admin` and no longer exports; `routes-policies-read` and `tenancy-policies-isolated` pick a policy from `GET /v1/policies?kind=tool_invocation`. New scenarios: `policy-authoring-targets-name-state-and-versions`, `negative-policy-authoring-needs-an-administrator` (a `member` and the service-principal `creator` are 403), `negative-simulate-lists-the-policies-it-considered`, `negative-policy-config-must-fit-its-kind`, and, gated on `approvals.rejected_duplicate` and run as `creator_user`, `rejected-duplicate-is-denied-by-default`, `rejected-duplicate-create-approval-is-409`, `rejected-duplicate-frees-the-call-outside-the-window` (needs clock control), `rejected-duplicate-batch-decides-identical-elements-as-one` and, hosted only and in the last scenario file, `rejected-duplicate-ask-again-reopens-with-prior-rejections`, which sets the organisation's setting to `ask_again` and publishes `deny` again as its last step (a run that fails part-way leaves `ask_again` in place until the next run that passes). Every authoring scenario needs an administrator's token (`--admin-token`); without one it is an `unconfigured` skip rather than an authoring attempt as the creator, and the every-route check reports the routes only those scenarios reach as an `unconfigured` skip naming `admin`, as it already did for `approver` (so a run without `--admin-token` exits 1 unless it passes `--allow-skips`).

  The mock: the `admin` token holds the mock's own administrator role, `policy_admin`, which authors policies (who is an administrator stays each deployment's own rule); policies keep their versions (a `PUT` on a published policy writes a draft of the next version; publish makes the pending draft the published version); simulate walks the matching policies most specific first (the caller, its agent, a role it holds, the organisation, then the tool's own mode as the default) and lists them in `considered`; the mock's decide is unchanged; it applies the rejected-duplicate rule and advertises `approvals.rejected_duplicate` wherever it serves approvals. New break flags, each with a row of the broken-mock matrix: `rejected_duplicate_reopened`, `rejected_duplicate_reason_missing`, `rejection_never_frees`, `batch_duplicates_split`, `policy_authoring_unguarded`, `simulate_considered_missing`, `policy_config_kind_unbound`.

  `@noblecloak/client`: regenerated from contract rev 10 (`PolicyKind`, `PolicyConfig`, `DuplicateRequestsConfig`, `PolicyTargets`, `PolicyState`, `PolicySubjectType`, `ConsideredPolicies`, `SimulateResult`, `SimulateEnvelope`, and the members above). Members added are optional, so code written against rev 9 types still compiles, except where it relied on `Policy.kind` being the closed `ObligationKind`, on every policy subject having an `id` (the organisation subject has none) or on a policy's `config` being one of the two rev 9 configurations.

### Patch Changes

- Updated dependencies [5545f4b]
  - @noblecloak/client@0.6.0

## 0.4.0

### Minor Changes

- e2bee5b: Contract rev 9 (release `contract-v1-rev9`): `Approval.on_deny`. Everything on the wire is additive and optional: a rev 8 reader ignores the new member and a rev 8 server omits it.

  - `Approval.on_deny` (`resume` | `halt`, absent means not stated): what the requester's run does when the approval is denied, as a snapshot of the matching policy's `on_deny` taken when the approval was created, so a later edit of the policy does not change an approval that already exists. It is the creator's alone, on every representation of the approval the creator reads, and absent for every other reader. It is absent when no named policy matched (`policy` is absent), when the matching policy states none, and when the policy's mode is not `ask` or `escalate` (the legality matrix of `ToolInvocationConfig`). A deployment that does not implement `on_deny` on its policies omits it, and a client treats that as "not stated", never as `resume` or `halt`.

  Conformance (the mock and `nc-conform` follow): two new optional fixtures, `on_deny_tool_ref` (`nc-conform --on-deny-tool-ref`), a tool whose matching policy is `ask` (or `escalate`) and states `on_deny` and whose approvals the approver token may resolve, and `on_deny_silent_tool_ref` (`--on-deny-silent-tool-ref`), a tool whose matching policy is `ask` and states none; a scenario is an `unconfigured` skip without its fixture. A deployment that implements no `on_deny` passes `--no-on-deny`: the scenario that expects it is then a `capability` skip, which does not affect the exit code, while every deployment with an `ask` tool still supplies `on_deny_silent_tool_ref`, since the rule that `on_deny` is never `resume` or `halt` by default binds it too.

  New scenario `approval-on-deny-is-the-creators-snapshot`: `on_deny` is present for the creator on the single read, on its list row and on a stream event, and absent for an approver and a member who read the same approval, on an approver's list row and on every stream event an approver receives for it (a creation event included, where a deployment sends one); another organisation gets 404; it is absent when no named policy matched (a tool registered through the API). New scenario `approval-on-deny-is-absent-when-the-policy-states-none`: the creator of an approval whose named policy states no `on_deny` is told none, never `resume` or `halt`.

  Not proved over the wire: that `on_deny` is a snapshot (a hosted deployment serves the edit and the publish, but a run must not change a policy the deployment relies on, and an edge deployment serves no `PUT`), and that it is absent for a policy mode where it is illegal (`PUT /v1/policies/{id}` refuses such a policy, so no request can store one). The mock's unit tests cover both; a deployment's own tests must carry them.

  The mock snapshots `on_deny` from the stored policy the approval names when it opens the approval, only for `ask` and `escalate`, and gives it to the creator alone. The mock does not separate a policy's draft from its published version (a `PUT` takes effect at once), which a hosted implementation does. New break flags, each with a row of the broken-mock matrix: `on_deny_visible_to_all`, `on_deny_on_stream_to_all`, `on_deny_on_creation_event_to_all`, `on_deny_defaults_to_resume`.

### Patch Changes

- Updated dependencies [e2bee5b]
  - @noblecloak/client@0.5.0

## 0.3.1

### Patch Changes

- fe7fcbb: `nc-conform` no longer requires `--approver-token`. Without it, every scenario that has the approver act is skipped as `unconfigured` (the skip warning names `--approver-token`), so a run exits 1 unless it passes `--allow-skips`; failures still exit 1 either way, and `--token` stays required. The generated `every-route-responds-per-schema` check is likewise reported as an `unconfigured` skip, naming the routes, when it leaves unexercised a route only those scenarios reach; it is never a pass over routes that were not exercised. A run that passes `--approver-token` behaves as before. To make the skip possible, every scenario with an `as: approver` step now declares `approver` in `needs`; steps and expectations are unchanged.
- a48c615: The mock authorization server now carries the principal kind (`user`, `service` or `agent`) in a `principal_kind` claim of its own, and `TokenClaims` in the published types names that claim.

  Behaviour is unchanged for tokens the mock mints itself. The mock now refuses a token whose `principal_kind` is missing or is not `user`, `service` or `agent`, with 401 `invalid_token`, so a token minted by hand with the claim name the hosted platform used before this change is rejected instead of being read as a user. Rename the claim to `principal_kind` when minting.

- c912c13: The `header_identity_rejected` problem title no longer lists the gateway identity header names. It now reads "A request that carries a gateway identity header is rejected, whatever token it carries; identity comes only from the bearer token". The API description, the bearer scheme note and the shared 401 response still name all five rejected headers. Status and problem code are unchanged.
- Updated dependencies [1e76f7e]
  - @noblecloak/client@0.4.0

## 0.3.0

### Minor Changes

- e122c89: Contract rev 8 (release `contract-v1-rev8`): the user-track resolve scope. Everything on the wire is additive and optional: a rev 7 reader ignores the new member and a rev 7 server omits it.

  - `Capabilities.user_resolve_scope` (string, absent means the deployment requires no user scope to resolve): the OAuth scope a user's token must carry on `POST /v1/approvals/{id}/resolve`, `/approve`, `/deny` and `POST /v1/approvals/resolve/batch`. Without it the call is 403 `insufficient_scope`, answered before the body is validated, before the approval is looked up and before eligibility: an approval id that does not exist is still 403 `insufficient_scope`, and a missing scope is never reported as `not_found`, `invalid_request` or `not_eligible`. A service principal never resolves and is not asked for it. Withdraw, consume and every read are not gated. The `insufficient_scope` problem's title is widened from the service-principal case to name this one too.

  Conformance (the mock and `nc-conform` follow; the new scenario runs only where the deployment advertises `user_resolve_scope`, otherwise it is a `capability` skip; there, without `--approver-token-without-resolve-scope` it is an `unconfigured` skip):

  - `advertises` now accepts `user_resolve_scope`, and the `advertises` check runs before the token check (as the rev 7 surface gate does), so a deployment that lacks the member is a capability skip even when the run was not given the token. New control `approver_token_without_resolve_scope` (`nc-conform --approver-token-without-resolve-scope`): the token of the same user as `--approver-token`, minted without the advertised scope. The exported `MockTokens` type gains a required `approver_token_without_resolve_scope` (a type-level break for anyone who constructs it).
  - New scenario `user-token-without-resolve-scope-is-insufficient-scope`: the scopeless token is 403 `insufficient_scope` on resolve, approve, deny, the batch (the whole call) and a resolve of an approval that does not exist; it still reads the approval, which stays pending; the same user with the scope resolves it.
  - The mock advertises `user_resolve_scope: "approvals:resolve"` and mints that scope on every user token by default (a service principal's token still carries `module_api`). New break flag `resolve_without_scope_allowed` with a row of the broken-mock matrix.

### Patch Changes

- Updated dependencies [e122c89]
  - @noblecloak/client@0.3.0

## 0.2.0

### Minor Changes

- 5234ad3: Contract rev 6: the approvals items that were parked, in one revision. What an approver sees of who asked (`Approval.requester`, and an optional `display_name` on `PrincipalRef` and `name` on `Approval.agent`, best-effort and never the id repeated); why a read shows no arguments (`Approval.arguments_state` on the single read: `shown`, `not_enabled`, `not_sent`, `withheld`, `final`); who a pending approval waits on (`Approval.waiting_on`, the creator's alone). The stream takes `approver=me` and `state`, and the list takes a comma-separated set of `state` and `order=created_at|resolved_at` (`resolved_at` returns only what has been resolved, newest resolution first). `POST /v1/approvals/resolve/batch` resolves up to 100 approvals, each answered on its own (the approval, or the problem the single route gives), with `limits.resolutions_batch_max_items`. A problem may carry `retry_after_seconds` (equal to `Retry-After`, so a browser can read it) and, on a 503, `reason` (`eligibility_lookup` names a failed eligibility lookup); a deployment that answers a browser origin SHOULD expose `Retry-After` and `X-Request-Id`. `payload_too_large` (413) is registered on every route that takes a body, with `max_bytes`. A deployment may advertise `limits.approval_arguments_max_bytes`, `continuation_deliveries` and `tool_registration`. A `run_id` on a deployment that does not advertise `runs` is 404 `not_found`, and the AGT media type on `POST /v1/records` is stated as mandatory. One narrowing, named here: a tool owned by a principal (the default `owner_kind`) is now listed and read only by the principal that registered it and by the organisation's administrators, and a decision for it by anyone else is `deny` with reason `unknown_tool`. Everything else is additive: a rev 5 reader ignores the new members and a rev 5 server omits them.

  The mock and the conformance suite follow. The mock names its principals (distinct from their ids), implements each item above, and takes `--approval-arguments-max-bytes`, `--deliveries`, `--restrict-tool-registration`, `--max-body-bytes`, `--resolutions` and `--no-runs`; it has an `admin` dev token (the exported `MockTokens` type gains a required `admin` member, a type-level break for anyone who constructs that type). There are 31 new break flags, each with a row of the broken-mock matrix. The runner reads the new capability members: a scenario about a restriction is skipped as `capability` (not served) where the deployment does not advertise it, and the steps that register or change a tool as `admin` use `--admin-token`, falling back to `--token` when it is absent (only the scenario that needs a real administrator user, `tools-principal-owned-seen-by-administrator-users-only`, is skipped as `unconfigured` without it).

  Changed since the first rev 6 commit (each item is additive for a rev 5 client unless it says narrowing):

  - `Approval.arguments_state` depends on the reader: a reader who is neither the creator nor eligible to approve is told `final` for an approval in a final state and otherwise `withheld`, never `not_enabled`, `not_sent` or `shown`; the creator and an eligible approver get the first of `final`, `not_enabled`, `not_sent`, `shown`, never `withheld`. The text no longer says the tool's setting is readable by any member. This narrows what a non-eligible reader is told: it is told `withheld` where the first rev 6 commit could tell it `not_enabled` or `not_sent`; the vocabulary of values is unchanged.
  - `arguments_state` also appears on each approval of the list (`GET /v1/approvals`), with the same values and the same reader-dependent rule as on the single read, so a queue can tell why a row shows no arguments. The list still never carries `arguments`. A stream event may omit it, and a client then treats the state as unknown, never as `shown`. Additive: a rev 5 client ignores the member.
  - A registration whose reference belongs to a tool the caller cannot see is always 422 `tool_ref_in_use`, whatever level the caller asks for, with a body that carries no property of that tool. The level-dependent answers (400 `invalid_request`, 409 `side_effect_level_downgrade`) remain for a tool the caller can see. The existence of a reference within an organisation is not secret, and a later revision is expected to make the references of principal-owned tools unique per owner. A patch cannot change a reference, so it has no such answer. The title of the `tool_ref_in_use` problem no longer says "registered another way". This narrows the answers to a caller who collides with a hidden tool: it no longer gets 400 or 409 there.
  - Names appear only inside an approval. `PrincipalRef` is again id and kind, as in rev 5, and is what `Record.actor` and the signed Resumption's `approver` carry: never a name. A new `NamedPrincipalRef` (the same members and an optional `display_name`) is what `Approval.requester`, `Approval.approver`, the entries of `resolution_history` and the principals of `waiting_on` use. A rev 5 client's types stay valid, since a `NamedPrincipalRef` has every member of a `PrincipalRef`. A client that read `display_name` from a record's `actor` or from a Resumption (first rev 6 commit only; no rev 5 server sent one) must stop; that is the one narrowing here.
  - `Approval.waiting_on` is the single read's only: list rows and stream events never carry it, which is a narrowing relative to the previous pass (rev 5 had no `waiting_on`, so nothing a rev 5 client reads changes). It is best-effort: if the deployment cannot determine who is eligible, the creator's read is still 200 and omits it (additive). `count` is the principals eligible that the deployment knows of at the time of the read: it may be zero, may change, and is no promise of notification (clarification, no wire change).
  - Who is an administrator for tool visibility is now defined once ("Who registers tools"): a user the deployment recognises as an administrator of the organisation. A service principal never is, so it sees the tools it registered itself and the organisation-owned tools and no other principal's `principal`-owned tools. This is a narrowing relative to the first rev 6 commit, where a deployment could show those tools to a service principal that may register tools; rev 5 had no hidden tools at all, so for a rev 5 client the narrowing is the one already named above (principal-owned tools are hidden from other principals). Who may register on a deployment that restricts registration is unchanged and is separate from who sees another principal's tools. The conformance scenario for an administrator's own view (`tools-principal-owned-seen-by-administrator-users-only`) needs a real administrator user's token: a run without `--admin-token` skips it as `unconfigured` and exits 1 unless `--allow-skips` (every other `as: admin` step still falls back to `--token`).

- a9ce285: Contract rev 7 (release `contract-v1-rev7`): the same-surface self-approval rule, a run-scoped proxied-tool lifecycle, and the record's link outcome. Everything on the wire is additive and optional: a rev 6 reader ignores the new members and a rev 6 server omits them.

  - `Capabilities.self_approval_from_approver_surface` (boolean, absent means `false`): `true` says a person may resolve an obligation their own agent opened when the resolving token was issued to the deployment's approver surface (the approvals module's client). The creating principal's own token, from any client but the approver surface, is never eligible, and a token issued to the approver surface may not open an obligation on any path (`POST /v1/approvals`, a `step_up` on `POST /v1/decisions` or its batch, or an AuthZEN evaluation: 403 `forbidden`; `allow` and `deny` decisions are still answered) and may not consume a Resumption (`POST /v1/approvals/{id}/consume`: 403 `forbidden`).
  - `Record.approval_link` (`ApprovalLink { linked, reason? }`, reason one of `not_consumed`, `already_linked`, `not_found`): on the 201 of `POST /v1/records` (and of each element of the batch), present only when the request carried `approval_id`. The record is appended whether or not the link was made.

  Conformance (the mock and `nc-conform` follow; the surface scenarios run only where the deployment advertises `self_approval_from_approver_surface: true` (otherwise they are `capability` skips); there, without `--approver-surface-token` they are `unconfigured` skips):

  - New scenario field `self_approval_from_approver_surface: true | false`: the scenario runs only where `Capabilities.self_approval_from_approver_surface` (false when absent) has that value, and is otherwise a `capability` skip. New control `approver_surface_token` (`nc-conform --approver-surface-token`): the token of the same user as `--creator-user-token`, issued to the deployment's approver-surface client. `nc-mock --approver-surface-client <id>` names that client (default `noblecloak-approvals-module`); the exported `MockTokens` type gains a required `approver_surface_token` (a type-level break for anyone who constructs it), and the mock's tokens may carry `client_id`.
  - New scenarios `approver-surface-token-cannot-consume` (an external tool's Resumption: the approver-surface token's `/consume` is 403 `forbidden`), `creator-may-resolve-from-the-approver-surface` (the creator's own token is still 403 `not_eligible`; the same user's approver-surface token resolves: 200) and `approver-surface-token-cannot-open` (`POST /v1/approvals` with the approver-surface token: 403 `forbidden`). `creator-cannot-self-approve-through-either-door` is unchanged.
  - **Renamed, for the expected-failure lists of anyone who lists scenario ids:** `lifecycle-proxied-tool` is removed and replaced by `lifecycle-proxied-tool-run-scoped` (requires `approvals` and `runs`; the decision and the repeat decision both carry the same `actor.run_id`; the repeat decision is `allow`) and `lifecycle-proxied-tool-principal-scoped` (no run; the repeat decision after approval stays `step_up` with `approval.state: approved` and `resume_token_will_issue: false`, because a proxy obligation without a run cannot be admitted by the gateway; the caller must open a run). The mock answers `allow` for a proxy obligation only when it was created under a run.
  - New scenario `record-reports-whether-it-linked-to-the-approval`: a record that names an approval gets `approval_link` on its 201 (`not_consumed` before consume, `linked: true` after, `already_linked` for a second record), a record that names none gets no member, and a read of the record never carries it. The mock links a record only when the caller created the approval, it is consumed and it has no outcome record yet (otherwise `not_found`, `not_consumed`, `already_linked`).
  - Six new break flags (`surface_self_approval_refused`, `surface_token_may_open`, `surface_token_may_consume`, `principal_scoped_proxy_allowed`, `approval_link_missing`, `approval_link_always_linked`), each with a row of the broken-mock matrix.

### Patch Changes

- Updated dependencies [5234ad3]
- Updated dependencies [a9ce285]
  - @noblecloak/client@0.2.0

## 0.1.0

### Minor Changes

- 4d1d802: `nc-mock --allow-origin <origin>` (repeatable) and `MockOptions.allowedOrigins` let a browser on another origin call the mock. Each origin is exact: `*`, a pattern, a path or a trailing slash is refused. The answer follows the hosted API's CORS: a preflight is answered before authentication (on `/__mock/*` too), `Vary: Origin` whenever a list is set, no header for an unlisted origin, `Max-Age` 600, no credentials, and only `X-Request-Id` exposed. With no origin listed the mock sends no CORS header, as before.
- 1d6b2ba: The module API contract v1: one OpenAPI 3.1 document, its public face, a mock server and a conformance suite. Rev 3: the five rejected identity headers are named and the problem type is `header_identity_rejected`; records carry `context` and `enforced` and every appended record is `asserted`; `policy` is optional on the decision object and on a record (absent means no explicit policy matched and the default applied, never `null`), and when present its `id` and `version` are required, and `nc-conform` takes `--default-tool`, a tool no explicit policy matches; `aud` is the govern origin exactly; new problem types `continuation_unsupported`, `dpop_unsupported`, `organization_context_required` and `insufficient_scope`; `POST /v1/runs` names only an agent of the caller's organisation; `nc-conform` reads `GET /v1/capabilities` and skips a scenario for a route family the deployment does not advertise (`skipped: capability`), the mock takes `--advertise`. Rev 4: an approval carries its `continuation` to the principal that created it, in every state, and to no one else; `GET /v1/approvals` and `/v1/approvals/stream` take `created_by=me`; a service principal sees only the approvals it created (a read of another's by id, and a withdraw, consume or record naming it, is 404, and a records batch that names one is refused whole; resolve, approve and deny stay 403 `not_eligible` for a service principal whoever created the approval, which is why an approval id MUST be unguessable); `ApprovalHandle.resume_token_will_issue: false` means the caller has nothing to consume and must not execute the action itself; records carry an optional `degraded { reason, status?, request_id? }` (a record that carries it carries no `policy`, on a read as on a write) and `GET /v1/records` takes `degraded=true|false`; every problem this API produces carries a non-empty `request_id`, and `internal_error`, `service_unavailable` (with `Retry-After`), `reserved_tool_ref`, `system_tool_ref`, `side_effect_level_downgrade` and `batch_too_large` (with `max_items`) are registered; `Capabilities.limits` advertises batch limits below the contract's 100; the AuthZEN pin key is `x-noblecloak-authzen-version`. `nc-conform` takes `--reserved-tool-ref`, `--system-tool-ref` and `--mock-control`, and `--token` must be a service principal (`--other-service-token` is a second one, optional: the scenarios that need it are skipped without it); the mock has `POST /__mock/control`. Rev 5: a tool takes `show_arguments_to_approvers` (off unless set), and `Approval.arguments` appears on `GET /v1/approvals/{id}` only, while the setting is on and the approval is not final, to its creator and to a principal eligible to approve it (503 `service_unavailable` when eligibility cannot be determined), and on no other operation or delivery; `policy` is optional on `Approval` and `Resumption` (absent means the default applied, never synthesised or `null`); new problem types `approval_unroutable` (422 on `POST /v1/approvals`; `deny` with that reason on a decision) and `tool_ref_in_use` (422 on `POST /v1/tools`, checked after reserved and system and before already registered); a deployment may restrict who registers or changes tools (403 `forbidden`); pins: a policy `ask` is `step_up` on every invocation channel, a rejected approval has a Resumption with `resolution: rejected` and no `resume_token`, a deployment may refuse a delivery or a resolution it does not serve (400 `invalid_continuation`, 400 `invalid_request`). `nc-conform` takes `--admin-token` (the token of the steps that register or change a tool; absent, it is `--token`), `--member-token` (absent, the scenarios that need it are unconfigured skips) and `--tool-ref-in-use`; the mock has a `member` principal and nine more breaks.

  Breaking for existing consumers: `policy` may be absent on `Approval` and `Resumption`; `arguments` no longer appears on lists, streams, waits or resolve responses (only `GET /v1/approvals/{id}` carries it); `createApproval` for an unknown tool answers 422 `approval_unroutable` instead of 400; a writer that sends `show_arguments_to_approvers` to a rev 4 server gets 400; `MockTokens` gains a required `member`; and a conformance run without `--member-token` exits 1 unless it passes `--allow-skips`.

### Patch Changes

- 553f1f9: The mock's `POST /v1/approvals/{id}/consume` is atomic under concurrent requests: of two consumes in flight together, one answers 200 and the other 409 `obligation_consumed`.
- Updated dependencies [1d6b2ba]
  - @noblecloak/client@0.1.0
