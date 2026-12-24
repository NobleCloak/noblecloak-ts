---
'@noblecloak/spec': minor
'@noblecloak/client': minor
'@noblecloak/policy-formats': minor
'@noblecloak/react': minor
'@noblecloak/cards': minor
---

Contract rev 22: **argument views and calls held at the edge.** Three features, `approvals.argument_views`, `approvals.opener_view` and `tools.facts_wildcard`, and two optional members that need no feature, `Approval.requester_match` and `Approval.act_as_self`. A rev 21 deployment omits all of them and refuses the new input members.

**The contract.** A policy's `approval_view` says field by field what its approvals show of the arguments; no response carries a withheld value or the original of a masked one, and on such an approval `action_digest` is a stand-in for every reader but its creator (and owner). A caller that keeps the arguments to itself opens an approval with `action.arg_digest` and an `opener` statement, which names each policy that asked with the rule that decided (`rule`) or the one that stopped its walk (`stopped_at`). A fact path may hold `[*]`. **Changed for existing rules:** a value of another type than its fact (`"5000"` for a number) is now ambiguous and not absent, so a rule that tests `exists` asks instead of being passed over. `ApprovalPreview.views` says, for each proposed view, whether approvers would see more than today.

`@noblecloak/spec`: the mock serves the three features, with scenarios for them and a flip that turns each red. `nc-conform` takes `--opener-token`; the opener scenarios are skipped as unconfigured without it.

`@noblecloak/client`: the generated types regenerate from rev 22, and `OpenerStatement` is exported. `decide` and `createApproval` with an `opener` throw `FeatureNotServedError` before the request on a deployment that does not list `approvals.opener_view`.

`@noblecloak/policy-formats`: `approval_view` round-trips through Cedar and AGT in `@noblecloak_approval_view`, is checked for its shape, and is reported lossy by every export. A policy with rules now exports as `ask` or tighter even when its rules test facts by `exists` alone, because an ambiguous fact makes `exists` ask; a `permit` an earlier version wrote for such a policy is reported as a conflict on import.

`@noblecloak/react`: the detail and the card list masked and withheld fields, warn of an unmatched requester and say when a proposed view shows more. A request whose requester could not be matched is opened before it can be approved. Fact paths take `[*]`.

`@noblecloak/cards`: pending cards carry the same lines on both surfaces (`notes`), and `CARD_MODEL_VERSION` is 5.
