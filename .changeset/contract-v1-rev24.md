---
'@noblecloak/spec': minor
'@noblecloak/client': minor
'@noblecloak/react': minor
'@noblecloak/cards': minor
---

Contract rev 24: **an approval can say which call it undoes.** One feature, `approvals.undo_of`. A rev 23 deployment does not list it, refuses the new member and never sets the new one.

**The contract.** `POST /v1/approvals` takes `undo_of: { approval_id, requester_roles? }`, and `Approval.undo_of` names the original on every read. An undo asks what its original was approved under, plus what is asked of its own call; `exclude: requester` bars the original's requester, and also whoever starts the undo. It is its own call, at most one is open for an original, and the duplicate-requests rule does not apply to it. Its caller consumes it and runs the call, or, where the deployment executes the restoring tool, the deployment runs the call once the undo is approved. A refusal is 422 `undo_refused` with a `code`.

`@noblecloak/spec`: the mock serves the feature, with scenarios for it and a flip that turns each red. `nc-conform` takes `--reversible-approval-id`; the scenario that needs it is skipped as unconfigured without it. One scenario has the deployment run a call of `--proxied-tool`. A `GET` step of a scenario may say `within_seconds` in its `expect`: it is read again until it passes or the time is over.

`@noblecloak/client`: the generated types regenerate from rev 24. `createApproval` with `undo_of` throws `FeatureNotServedError` before the request on a deployment that does not list `approvals.undo_of`.

`@noblecloak/react`: a card and the detail say that a request undoes another call and lead to it (`onOpenApproval` on `<ApprovalRequest />`).

`@noblecloak/cards`: a card of an undo says so on both surfaces, with a link to the original (`ApprovalCard.undoes`), and `CARD_MODEL_VERSION` is 8.
