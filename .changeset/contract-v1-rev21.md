---
'@noblecloak/spec': minor
'@noblecloak/client': minor
'@noblecloak/policy-formats': minor
---

Contract rev 21 (release `contract-v1-rev21`): **approval tags, `created_by=owned`, and names on an approval.** Two features, `approvals.tags` and `approvals.created_by_owned`, and three optional members that need no feature: `PolicyRef.name`, `NamedPrincipalRef.email` and `Approval.tool_display_name`. A rev 20 deployment omits all of them.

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
