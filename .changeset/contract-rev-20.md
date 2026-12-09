---
'@noblecloak/spec': minor
'@noblecloak/client': minor
---

Contract rev 20 (release `contract-v1-rev20`): **a `continuation_conflict` names the open approval.** The retry mode of the Claude Agent SDK connector gates each retried call with a new `tool_use_id`, so its continuation differs from the open approval's and `decide` answered 409 `continuation_conflict` with no way to find the approval to redeem. The problem now carries `approval_id`.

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
