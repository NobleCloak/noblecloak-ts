# @noblecloak/policy-formats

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
