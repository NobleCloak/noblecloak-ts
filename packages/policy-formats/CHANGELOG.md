# @noblecloak/policy-formats

## 0.6.2

### Patch Changes

- Updated dependencies [ef9763a]
  - @noblecloak/client@0.21.0

## 0.6.1

### Patch Changes

- 78843ac: The README and the error for a missing `@cedar-policy/cedar-wasm` now name the version this package asks for, 4.15.0. They named 4.14.0, which does not satisfy it.
- Updated dependencies [78843ac]
  - @noblecloak/client@0.20.1

## 0.6.0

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

## 0.5.0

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

## 0.4.0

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

## 0.3.1

### Patch Changes

- Updated dependencies [ed8ee7b]
  - @noblecloak/client@0.17.0

## 0.3.0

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

## 0.2.6

### Patch Changes

- Updated dependencies [219041e]
  - @noblecloak/client@0.15.0

## 0.2.5

### Patch Changes

- Updated dependencies [6d265a1]
  - @noblecloak/client@0.14.2

## 0.2.4

### Patch Changes

- 8f8f11e: README only: every package README now has an Install section, a usage section (Quickstart, Usage or Use) and a License section. `@noblecloak/cards` and `@noblecloak/setup-steps` gain Install; `@noblecloak/cli` and `@noblecloak/react` gain Quickstart; `@noblecloak/policy-formats` and `@noblecloak/theme` gain Usage; `@noblecloak/react` and `@noblecloak/theme` state the licence under a License heading. No code changes.
- Updated dependencies [8f8f11e]
- Updated dependencies [4a9cdca]
  - @noblecloak/client@0.14.1

## 0.2.3

### Patch Changes

- Updated dependencies [7ec6e0f]
  - @noblecloak/client@0.14.0

## 0.2.2

### Patch Changes

- Updated dependencies [5b4b045]
  - @noblecloak/client@0.13.1

## 0.2.1

### Patch Changes

- Updated dependencies [20a6b38]
- Updated dependencies [da6bdc6]
- Updated dependencies [2276872]
  - @noblecloak/client@0.13.0

## 0.2.0

### Minor Changes

- a208682: Rev 16 rules, approvers and exclude in Cedar and AGT. A `tool_invocation` policy with `rules`, `approvers` or `exclude` now exports instead of landing in `unsupported`. A policy with rules is written as one statement with the tightest outcome it can reach (its mode, every rule's result, and `ask` when a rule tests a fact other than by `exists`), marked `@noblecloak_encoding("rules_tightest")`; `rules`, `approvers` and `exclude` ride verbatim in `@noblecloak_rules`, `@noblecloak_approvers` and `@noblecloak_exclude`, so an import restores the exact policy, and each is reported `lossy` by member. The import recomputes the outcome and treats a body that no longer equals it as a conflict. `approval_routing` stays unsupported, with a reason that says it is an organisation setting. The dialect schemas are unchanged, and so are the existing golden files.

### Patch Changes

- Updated dependencies [a208682]
  - @noblecloak/client@0.12.0

## 0.1.5

### Patch Changes

- First release on the public npm registry. No code change: the versions step past the ones published to the organisation's package registry so that the public release is strictly newer.
- Updated dependencies
  - @noblecloak/client@0.11.1

## 0.1.4

### Patch Changes

- Updated dependencies [5cf6237]
  - @noblecloak/client@0.11.0

## 0.1.3

### Patch Changes

- Updated dependencies [40c58bd]
  - @noblecloak/client@0.10.0

## 0.1.2

### Patch Changes

- Updated dependencies [d427655]
  - @noblecloak/client@0.9.0

## 0.1.1

### Patch Changes

- Updated dependencies [ed41848]
  - @noblecloak/client@0.8.0

## 0.1.0

### Minor Changes

- b0add75: First release: NobleCloak `tool_invocation` policies to and from Cedar (NobleCloak dialect, every form) and
  AGT (an ACS manifest with an inline Cedar policy set bound at `pre_tool_call`, for AGT 5.0 and AGT main),
  client-side and pure. `exportCedar` and `exportAgt` return the file and a report of what each format
  cannot carry, also written as the file's leading comment block; `importCedar` and `importAgt` (from
  `@noblecloak/policy-formats/import`, which loads the optional peer `@cedar-policy/cedar-wasm` 4.14.0 on
  first use) return `PolicyWrite`s, what was unsupported, lossy or in conflict, and the file's origin
  (`{ format, digest }`). `canonicalPolicy` and `diffPolicies` compare policies; `detectFormat` tells the
  formats apart. A policy this package exported re-imports to the same canonical policy, and a file it wrote
  re-exports to the same bytes (with its
  comment block, when that export reported nothing beyond the policies the file holds).

  Rulings (David, 2026-10-22):

  - AGT export defaults to the latest release, 5.0 (manifest `0.3.1-beta`); `agtVersion: 'main'` writes
    `0.4.0-alpha.1`. Import accepts all six manifest versions the two engines accept.
  - `ask` and `escalate` are never written as a bare `permit` for an engine without approvals: in Cedar, and
    for AGT 5.0 unless `adviceAwareDispatcher: true`, they are a `forbid` marked
    `@noblecloak_encoding("fail_closed")`, reported as lossy. AGT main writes a `permit` with `@advice`
    escalate whose reason is `noblecloak.<mode>:<policy id>`.
  - `not_granted` is a `forbid` (a deny). `toolNames` maps `tool_ref`s to AGT tool names; without an entry
    the `tool_ref` is the name.

  Ruling (quarterback for David, 2026-10-23): a subject a format cannot express (in AGT: user, role, group,
  service) is dropped and reported, and the policy is exported for its other subjects, never omitted
  whole; a policy with no expressible subject is not exported.

- bde6fbe: Exports write no bidirectional control and no other default-ignorable code point raw (Trojan Source): a comment line,
  a Cedar string literal and a YAML scalar escape them visibly (`\uXXXX`, `\u{…}` in Cedar, `\UXXXXXXXX` in YAML above
  the Basic Multilingual Plane), with the interlinear annotation marks U+FFF9–FFFB, so a file reads as it evaluates. An
  import reads the escapes back, so every round trip holds. `commentSafe` (the rule for a comment line) is exported
  from the root entry.

### Patch Changes

- Updated dependencies [8d2f70d]
- Updated dependencies [cadb241]
- Updated dependencies [8b78e53]
- Updated dependencies [ea5f3f7]
- Updated dependencies [52347dd]
  - @noblecloak/client@0.7.0
