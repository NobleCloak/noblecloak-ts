# @noblecloak/cards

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
