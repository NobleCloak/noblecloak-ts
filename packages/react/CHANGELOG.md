# @noblecloak/react

## 0.16.0

### Minor Changes

- ef9763a: `<Approvals />` can take a request back and says how an approved call went.

  - **Withdraw** on the cards under "Waiting on others", after a second question. `ApprovalsController` gets the optional `withdraw(id)`; without it there is no button. `ApprovalsStore` has it too.
  - **History** says whether an approved call was not made yet, or was made, and whether it worked, from the outcome record the approval names. Never the record's summary or error. After you approve, the outcome follows the message when it is known within 30 seconds. New optional members `readOutcome` and `followOutcome`, and the type `ApprovalOutcome`.
  - A title names an `ext:` tool's namespace without `ext:` ("using billing"). A namespace or server that reads as a provider the module names stays in quotes.
  - The count on a tab (`.nc-tab-count`) has a style of its own.

  If you implement `ApprovalsStore` yourself, add `withdraw`, `readOutcome` and `followOutcome`.

- ef9763a: Contract rev 24: **an approval can say which call it undoes.** One feature, `approvals.undo_of`. A rev 23 deployment does not list it, refuses the new member and never sets the new one.

  **The contract.** `POST /v1/approvals` takes `undo_of: { approval_id, requester_roles? }`, and `Approval.undo_of` names the original on every read. An undo asks what its original was approved under, plus what is asked of its own call; `exclude: requester` bars the original's requester, and also whoever starts the undo. It is its own call, at most one is open for an original, and the duplicate-requests rule does not apply to it. Its caller consumes it and runs the call, or, where the deployment executes the restoring tool, the deployment runs the call once the undo is approved. A refusal is 422 `undo_refused` with a `code`.

  `@noblecloak/spec`: the mock serves the feature, with scenarios for it and a flip that turns each red. `nc-conform` takes `--reversible-approval-id`; the scenario that needs it is skipped as unconfigured without it. One scenario has the deployment run a call of `--proxied-tool`. A `GET` step of a scenario may say `within_seconds` in its `expect`: it is read again until it passes or the time is over.

  `@noblecloak/client`: the generated types regenerate from rev 24. `createApproval` with `undo_of` throws `FeatureNotServedError` before the request on a deployment that does not list `approvals.undo_of`.

  `@noblecloak/react`: a card and the detail say that a request undoes another call and lead to it (`onOpenApproval` on `<ApprovalRequest />`).

  `@noblecloak/cards`: a card of an undo says so on both surfaces, with a link to the original (`ApprovalCard.undoes`), and `CARD_MODEL_VERSION` is 8.

### Patch Changes

- Updated dependencies [ef9763a]
  - @noblecloak/client@0.21.0

## 0.15.1

### Patch Changes

- 78843ac: A small internal tidy-up after a linter update. No change in behaviour.
- Updated dependencies [78843ac]
  - @noblecloak/client@0.20.1

## 0.15.0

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

## 0.14.0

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

## 0.13.0

### Minor Changes

- d010eab: Approvals as three tabs of full-width summary cards.

  `@noblecloak/react`: `<Approvals />` shows "Waiting for me", "Waiting on others" and "History". A card loads as it scrolls into view and shows the sentence and the call's content as fields (keys exactly as written, quoted unless a plain identifier), with Approve and Deny on the card under the whole-call rule: offered only when the fields show the whole call, and enabled while the card's own read is loaded and pending. "Show details" gives a plain-language explanation and "Show the raw approval" the ids and digest. The controller gains, all optional, `details`, `readCard`, `releaseCard`, `retryCard`, `others`, `loadOthers` and `loadMoreOthers`; a local `approval_conflict` (`local: true`) means this request changed, so reload it. The `ApprovalsStore` type (exported from `@noblecloak/react/approvals`) gains `readCard`, `releaseCard` and `retryCard` as required members: a host that implements or mocks that type must add them (the controller's stay optional). `detail` is now the focused card: a card becomes it when the person reads its full message, shows its details or starts a decision on it, and a listed card that is the open detail offers Close (`closeDetail`). New label keys: `tabMine`, `tabOthers`, `tabHistory`, `tabCount`, `tabCountMore`, `others*`, `card*`, `details*`, `raw*`, `focusedClose` and `pillLevel`; `tabPending` and `tabRecent` stay but are no longer shown. The request's sentence now reads from `rowTitleAction` and `rowTitleActionNoSource`, naming an unnamed requester with `whoSomeone` or `whoService`; `rowTitleTool` remains only for a tool that cannot be put in words, so a host that translated `rowTitleTool` should translate these four keys too.

  `@noblecloak/theme`: new optional inputs `--nc-shadow`, `--nc-card-radius` and `--nc-card-border`, which `Card` and the approval cards read; they default to a soft shadow, `--nc-radius` and `--nc-border`. Every `Card` now has a faint shadow by default; set `--nc-shadow: none` to keep the old flat look.

### Patch Changes

- Updated dependencies [d010eab]
  - @noblecloak/theme@0.2.0

## 0.12.2

### Patch Changes

- Updated dependencies [de70d5a]
  - @noblecloak/client@0.18.0

## 0.12.1

### Patch Changes

- Updated dependencies [ed8ee7b]
  - @noblecloak/client@0.17.0

## 0.12.0

### Minor Changes

- a0c1d1e: Quorum (contract rev 19) in the modules.

  `@noblecloak/react`: the rules and approvers editor gains the approval count, `approvals_needed` (a whole number from 1 to 10, 1 by default and then left out of the policy). It is shown for the policy ("Approvals needed") and for each rule that asks, only where `policy_forms.tool_invocation.config_members` lists `approvals_needed`; a rule's sentence ends ", 2 approvals needed" when it asks, names approvers of its own and its count is above 1. A rule's count is kept through a change of its approvers and dropped with them when the rule stops asking; it is only used when the rule names approvers of its own, and the editor warns, without blocking, when it names none. A count outside 1 to 10 is marked once a save is refused and nothing is sent; a refusal of the service names the count it refers to. A count the editor cannot read is left as it is. `usePolicyEditor` and the editor store gain `setApprovalsNeeded(count)`; `PolicyRule` gains `approvals_needed`; `readApprovalsNeeded` and `withRuleApprovalsNeeded` are exported from `@noblecloak/react/permissions`; `RULE_LIMITS` gains `approvalsNeeded`. The approval detail renders `eligible_count` as "only N eligible" next to the count a requirement needs (`ApprovalRequirementView.eligibleCount`, present only for a whole number of at least 0). The detail labels the recorded approvals of a requirement "Met by" once it is met and "Approved by" while it is not.

  `@noblecloak/cards`: the requirements line of the Slack and Teams cards now ends a requirement in brackets with the quorum progress ("1 of 2 approvals", the approvals the read records, which may include one from a principal the service does not count) when it needs more than one approval, "administrator override" when a recorded approval has the `break_glass` basis, and "only N eligible" when the read carries `eligible_count`, for example "0 of 1 met — legal: pending (1 of 2 approvals, only 1 eligible)". A requirement that needs one approval, has no `break_glass` approval and carries no `eligible_count` reads as before. `CardRequirement` gains `eligibleCount`, `CARD_TEXT` gains the strings, and `CARD_MODEL_VERSION` is 4.

### Patch Changes

- a0c1d1e: README: the spec mock the package's tests run against implements revision 19.
- Updated dependencies [a0c1d1e]
  - @noblecloak/client@0.16.0

## 0.11.1

### Patch Changes

- Updated dependencies [219041e]
  - @noblecloak/client@0.15.0

## 0.11.0

### Minor Changes

- 0ce98e3: `<Approvals>`: the list and the detail say in words what is asked and by whom, and the decision is always reachable. The TypeScript API is additive; the DOM and the stylesheet are not: see "Changed in the DOM and CSS" below.

  A row is one sentence, the whole tool reference, the side-effect level and age, and "Review and decide". For a call the sentence is "{requester} wants to use {tool} ({source})"; for a policy-set proposal "Policy setup from {requester}". `{requester}` is the principal the service verified (`requester.display_name`) and is always the one named as asking. `agent.name` is the caller's own display hint, so it is never the asker: it shows only as "via {agent}" on a row's detail line. With no requester name the sentence has none and the id stays in the detail. `{tool}` and `{source}` are the tool reference split at its last `:` (an `mcp:` reference is the tool and its server), as written, so `issue_refund` and `issue-refund` and the same tool of two namespaces never read alike. Names, the tool and the source are cut short and isolated, each on its own. A tool or source is shown bare only when it is made of letters, digits and `_ . : / @ + -`; any other (a space, a bracket, a look-alike, a blank) is shown in quotes, and inside the quotes only letters (not modifier letters), numbers, the space and printable ASCII are shown as they are (the ASCII `"` and the backslash behind a backslash); every other character is an escape such as `ˮ`. A tool segment with a `:` or an `@` is quoted too, so a tool named `safe_read (ext:trusted)` or `safe_read@ext:trusted` cannot read as a tool with a source. Control characters (except tab and line breaks) and format characters show as escapes, and a name shows at most two combining marks in a row. The agent hint is never shown as the agent a proposal is for: that is in the proposed policy's own subjects, in the open request, where the tool lines of a proposal are isolated and quoted the same way. The open request is headed by the same sentence, and "Recently decided" rows use it. The checkbox of a row is named by the sentence.

  The reason box, Approve and Deny are one group, "Your decision", pinned to the bottom of the screen under a long call. The group says why the buttons are off when the call is not shown in full or the request changed and is not acknowledged. A policy-set proposal's full call is under "Show the full call": open, and collapsible by the approver (the summary above it reads only some members of the call). "Show all" keeps the call in place and moves focus to its heading. Approve on a `delete` or `admin` call opens a modal (the theme's `ConfirmDialog`: focus held inside and starting on Cancel, Escape cancels) that names the request, the exact tool reference (non-ASCII characters shown as escapes; the whole of it up to 256 characters, then its start, its end, its length and the first 8 hex digits of its SHA-256) and the level; Deny still never asks, and the dialog closes without sending if the request can no longer be decided while it is open.

  Changed in the DOM and CSS:

  - the `.nc-no-choose` element (the note beside a row with no checkbox) is gone; the note is a muted span inside the row button, with new text;
  - the inline "Confirm approval" group (`role="group"` labelled "Confirm approval", with its prompt and two buttons) is gone; a dialog replaces it;
  - a queue row's accessible name is now its sentence, the reference, the level, the age and "Review and decide" (it was the reference, requester, level, digest and age), and its button carries `data-approval-id`;
  - `.nc-actions` is now `position: sticky` and `display: flex` (it was a grid) and has `role="group"`; the reason box is 2 rows (was 3);
  - new classes `nc-call-fold`, `nc-row-open` and `nc-row-ref`; `details` and `summary` are in the stylesheet's element reset; the call's heading takes focus after "Show all".

  Additive `labels` keys: `rowTitleTool`, `rowTitleToolAnon`, `rowTitleProposal`, `rowTitleProposalAnon`, `toolWithSource`, `rowToolUnknown`, `rowVia`, `rowOpen`, `callFullToggle`, `decisionLabel`, `decisionCallNotWhole`, `decisionDigestChanged`, `confirmHeading`, `confirmRequest`, `confirmToolRef`, `confirmToolRefLong`. No key is removed or renamed. `rowDigest` and `rowRequester` are no longer shown in a row. Default text changed for `rowSelect` ("Select: {tool}", where `{tool}` is now the sentence), `rowNoBatchReadable` ("Open this request to read its call before approving.") and `rowNoBatchUnknown` ("Open this request to read it before approving.").

### Patch Changes

- Updated dependencies [6d265a1]
- Updated dependencies [6d265a1]
  - @noblecloak/client@0.14.2
  - @noblecloak/theme@0.1.4

## 0.10.2

### Patch Changes

- 8f8f11e: Documentation only, no code changes. `@noblecloak/client`: the problem-code table lists all 46 codes of the contract (seven were missing) and the examples use the hosted API origin. `@noblecloak/react`: the mock implements revision 18, the import table lists the `permissions` and `connections` entries, the examples use the hosted origins, and the Quickstart holds the embed snippet. `@noblecloak/setup-steps`: says who uses the rule today and drops the first-release note. `@noblecloak/cli`: the README no longer names pre-production hosts. `@noblecloak/spec`: the contract's example audience and `servers` entry name `https://govern.noblecloak.com` (the `env` server variable is gone), and its header no longer says the file is generated.
- 8f8f11e: README only: every package README now has an Install section, a usage section (Quickstart, Usage or Use) and a License section. `@noblecloak/cards` and `@noblecloak/setup-steps` gain Install; `@noblecloak/cli` and `@noblecloak/react` gain Quickstart; `@noblecloak/policy-formats` and `@noblecloak/theme` gain Usage; `@noblecloak/react` and `@noblecloak/theme` state the licence under a License heading. No code changes.
- Updated dependencies [8f8f11e]
- Updated dependencies [8f8f11e]
- Updated dependencies [4a9cdca]
  - @noblecloak/client@0.14.1
  - @noblecloak/theme@0.1.3

## 0.10.1

### Patch Changes

- Updated dependencies [7ec6e0f]
  - @noblecloak/client@0.14.0

## 0.10.0

### Minor Changes

- 318e7c0: `<Approvals>` shows what approving a policy-set proposal does. When the open approval is `tool:noblecloak:propose-policy-set`, the detail gets a panel above the full call and the Approve and Deny buttons: the proposed policies grouped by subject (Everyone, each role, agents) with the tool, the mode and the row kind; what changes, from the `preview` the single read serves to a reader who may approve (each loosening as "subject on tool: from → to", or "Approving loosens no policy."); the role rows that have no effect; the tools granted, the tools to register and the agent to bind. A reader who is served the call but no preview sees the call's parts and no claim about loosening. A call or preview that is present but not the contract's shape is not summarised: the full call is shown with the module's "could not read" message. Every other approval is unchanged. The words are new `labels` keys (`proposal…`), the panel renders through the `Card` slot with the class `nc-proposal`, and the stylesheet gains rules for it. `openDetail(id)`, which already opens one approval's detail by id whether or not the queue lists it, is now documented as the deep-link call.

### Patch Changes

- Updated dependencies [5b4b045]
  - @noblecloak/client@0.13.1

## 0.9.0

### Minor Changes

- fc8eb12: Fact conditions and approver routing in the React modules, and requirements on the card. In `@noblecloak/react`: the connections tools table edits a tool's fact bindings (`updateToolFacts`, `ConnectionToolInfo.facts`, the capability `toolFacts`); the policy editor gains Rules, Approvers and Exclusions, each shown only where `policy_forms` lists the member, with `setRules`, `setApprovers` and `setExclude`, `checkRules` and the `permissions-rules` helpers, and a save the contract would refuse is not sent (`rules_invalid`); `Permissions` shows the break-glass setting (`setApprovalRouting`); the dry run shows the rule that decided and the facts the call lacked; the approval detail lists the requirements of an approval (`requirementsOf`); `ConnectionsError` and `PermissionsError` carry the problem's `member`. In `@noblecloak/cards`: `toApprovalCard` emits one `CardRequirement` per requirement of the read (with optional `approvers`, `needed` and `approvals`), both renderers add a requirements line when the read carried them, and `CARD_MODEL_VERSION` is 3. A read without requirements renders exactly as before.

### Patch Changes

- Updated dependencies [20a6b38]
- Updated dependencies [da6bdc6]
- Updated dependencies [2276872]
  - @noblecloak/client@0.13.0

## 0.8.5

### Patch Changes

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

- Updated dependencies [a208682]
  - @noblecloak/client@0.12.0

## 0.8.4

### Patch Changes

- First release on the public npm registry. No code change: the versions step past the ones published to the organisation's package registry so that the public release is strictly newer.
- Updated dependencies
  - @noblecloak/client@0.11.1
  - @noblecloak/theme@0.1.2

## 0.8.3

### Patch Changes

- Updated dependencies [5cf6237]
  - @noblecloak/client@0.11.0

## 0.8.2

### Patch Changes

- 4c1eda2: Maps the contract's new problem codes `proposal_refused` and `policy_immutable` (rev 14) to the `invalid_request` kind, so the code table still equals the contract's registry. No component opens a proposal or authors a policy that names a deployment-applied reference.
- Updated dependencies [40c58bd]
  - @noblecloak/client@0.10.0

## 0.8.1

### Patch Changes

- d3d31fe: Maps the contract's new problem code `principal_bound` (rev 13) to the `conflict` kind, so the code table still equals the contract's registry. No component calls the agent-binding route.
- Updated dependencies [d427655]
  - @noblecloak/client@0.9.0

## 0.8.0

### Minor Changes

- 3e67ebe: Remove the `./audit` and `./principals` subpath exports. They were placeholders that exported only `MODULE_ID`; the
  Audit and Principals modules are not in v1, and the subpaths come back when the modules land.

## 0.7.1

### Patch Changes

- Updated dependencies [ed41848]
  - @noblecloak/client@0.8.0

## 0.7.0

### Minor Changes

- 2d6ebb9: Add the Connections module, `@noblecloak/react/connections` (now a client entry): `useConnections`, `useConnection`
  and `createConnectionsStore` over the `/v1` connections family (contract rev 11), and the `Connections`,
  `ConnectionDetail` and `AddConnection` components. It learns what a service offers from its capabilities alone
  (`connections`, `connections.oauth`, `connections.user_links`, `connection_registration`, `connection_transports`): an
  administrator registers a tool server (its URL is its tools' identity and cannot change), sees its state, refreshes
  and lists its tools (with what the server offers now beside them), renames it, rotates an organisation credential and
  deletes it; every person links a credential of their own to a `per_user` registration only after an explicit consent
  step, and can revoke that consent or unlink, each saying the tools stay available to others. An OAuth link or an
  organisation credential leaves the page for the authorization and comes back with `nc_connection`, `nc_result` and
  `nc_error`, which the module reads once and takes out of the address; it shows the result only for an authorization
  this browser started (a nonce kept in `sessionStorage` and added to the return page as `nc_state`; a service that
  drops that page's query completes the authorization and no result is shown) of a registration in its list, and in its
  own words only (no text of the address is shown). No credential is ever shown or kept: a token is typed into a
  write-only field and sent once. A caller the service refuses an administrator's change (403) is offered those changes
  no more; a principal still changes its own registrations.
- c5b7704: Connections: Reconnect wherever it makes sense. The list has a Reconnect action on every registration whose credential is not in use for the caller (its own link waits, stopped working or has its consent revoked; or, for an administrator, the organisation credential waits or stopped working): an OAuth authorization starts at once, and a token or consent to give opens the registration. An open registration offers "Authorize my link again" on a `linked` OAuth link and "Authorize the organisation credential again" on a `connected` `org_shared` OAuth registration (administrators), beside the existing replace-token, link-again and give-consent-again actions; both need a service that serves the rev 11 re-authorization. A registration shows when it was registered.

  `catalog` (on `Connections`) takes the host's presets (`ConnectionPreset`: name, URL, and optionally a description, transport, kind of authentication and OAuth scopes, issuer and client id), each a tile whose Connect opens the form filled in with it, marked Registered when a registration of that URL is listed. `AddConnection` takes one as `initial`. The module ships no presets.

- a106119: Permissions gains an "Effective access" view (`useEffectivePolicies`, `EffectiveAccess`, and a switch in
  `Permissions`): for each role and the organisation, and each tool, a dry run as that subject (contract revision 11
  `SimulateRequest.subject`) shows the decision and, where the service advertises `policies.tightest_wins`, the entries
  it marked `contributed` ("Set by"); without it the view lists what matched and claims no rule. Dry runs are sent only
  when the view is shown, for the rows on screen, at most four at once, cached per basis and published versions, and
  aborted on dispose. Simulating as a subject is an administrator's: the first refusal (403) ends the view with a note,
  a refused subject type (422) marks its column, and a host that passes `readOnly` gets no view and sends nothing. The
  basis is the published policies, or one draft as if published. `PolicyCapabilityFacts` gains `tightestWins` and
  `ConsideredEntry` gains `contributed`.
- 2cc1fd3: Permissions: host-supplied subject UI. `renderSubjects` (on `Permissions`) renders the host's own UI in the panel of policies for users, agents and groups, under its list, given a `SubjectSlotContext` (`controller`, that panel's `entries`, and `openPolicy(id)` to open a policy in the component's editor); the module renders nothing of its own there. `subjectLabel` (on `Permissions`, `PolicyEditor` and `PolicySimulation`; type `SubjectLabel`) gives a display name for a subject, shown beside its type and id, never instead of them, in that panel, the Suggested panel, the editor's subjects and a dry run's considered entries; `Permissions` passes it to the editor and dry run it opens. A label that throws or is empty is left out. Both are optional and call no service.
- aa48923: Add the Permissions module, `@noblecloak/react/permissions` (now a client entry): `usePolicies`,
  `usePolicyEditor`, `usePolicySimulate` and `createPoliciesStore` over the `/v1` policies family, and the
  `Permissions`, `PolicyEditor`, `PolicySimulation` and `ModeLegend` components. It learns what a service offers
  from its capabilities alone, shows for each role and tool the published policy that governs the pair (or that
  the deployment's default applies), and makes no claim about how policies combine. The stylesheet's element reset also
  covers tables, forms and `option`.

  Rulings (David, 2026-10-22):

  - All five modes are offered; `escalate` and `not_granted` are marked as ones a service may refuse, and its 422
    `detail` says why.
  - `ask` is worded as the contract has it: a step-up an eligible approver resolves, never the caller.
  - The ladder page (`docs/the-ladder.md`) makes no claim about how policies combine until the contract states one
    (revision 11): its `not_granted` and `deny` section gives only the decision and reason each maps to.
  - Suggested policies are rendered only (no adopt); `duplicate_requests` policies are read-only; the example's
    roles come from `NEXT_PUBLIC_NC_ROLES`.

- 722d367: Permissions gains a policy import/export panel, `PolicyRoundTrip` (also through `Permissions`' `roundTrip` prop),
  built on `@noblecloak/policy-formats`, which the host loads and passes in (`formats`, and `loadImporter` to import), so
  an app that does not use the panel never bundles or installs it, and only one that imports files loads the Cedar
  parser. Export writes Cedar (every published tool policy, or one policy, published or draft) or an AGT manifest
  (every published tool policy and the tool inventory, AGT 5.0 by default or main), shows the export report before the
  download and writes it at the top of the file. Import reads a pasted or chosen file, always shows its report, matches
  each policy to the organisation's by its policy key, shows what it would change against the pending draft or the
  published version, and saves a change as a draft with its `origin` (contract revision 11), which the editor then
  simulates and publishes; forms the service's `policy_forms` do not list are not offered for saving, and a 422 is
  shown through the module's problem display. Without authoring an import is shown and nothing is saved. The store gains
  `latest(id)` and `saveImported(write, { origin, id?, seen? })`; `PolicyInfo` gains `draftVersion` and `origin`, and
  `PolicyCapabilityFacts` gains `policyForms`.
- a9d3dfe: Permissions: retire a policy and discard a draft, where the service advertises `policies.retire` (rev 11). The store gains `retire(id)` (`POST /v1/policies/{id}/retire`: the policy leaves the lists at once, its pending draft with it) and `discardDraft(id)` (`DELETE /v1/policies/{id}/draft`: a published policy keeps its published version; one never published is deleted; given the draft the caller showed, a draft rewritten since is refused as `draft_changed`), refused without a request as `retire_not_offered` where the feature is not advertised and as `read_only` where authoring is off; a 403 turns authoring off as any write's does. `AuthoringState.canRetire` and `PolicyCapabilityFacts.retire` say whether they are offered; `PolicyDiscardResult` is the discard's outcome (`deleted` when the policy was never published). A policy the service answers 404 for, or that a list read no longer shows, leaves the store with its pending draft.

  The components offer them to an administrator, each after a confirm that says what it does (history kept; once the service's policy-cache interval has passed, a retired policy is not enforced and no new decision or approval names it; the published version stays in force when a draft is discarded): a cell whose published policy governs it alone has "No policy (retire it)…", returning it to no policy; the editor has Retire policy and Discard draft (`PolicyEditor` takes `onRemoved`, called with the sentence that reports a policy that is gone, and `Permissions` closes the editor with it); the Drafts tray has Discard. The "removal is not available" sentence is gone: the editor says the service does not offer retiring only where authoring is on and `policies.retire` is not advertised.

- 7530075: Permissions reads `Tool.status` (contract revision 11). A withdrawn tool keeps its row and its policies, marked
  "Withdrawn", and its cells are read-only: `setCell` on it answers the precondition `tool_not_callable` and sends
  nothing. A status the module does not know is kept and shown as sent, and, as the contract asks, the tool is treated
  as not callable, so its cells are read-only too. A published policy or a draft whose target
  names no listed tool is placed in `matrix.unplaced` with the new reason `target_not_listed` and those `toolRefs`, and
  the table lists it with its policy. The editor shows a policy's `unenforced_targets`.

### Patch Changes

- 3226475: `Approvals`: with the Pending/Recent tabs shown, the tabs row keeps its own height and the detail panel grows on its own (noblecloak-ui#55). The detail spans the module's first two grid rows, and the first row (the tabs) used to grow with a tall detail, opening a gap between the tabs and the queue; `styles.css` now gives the root `grid-template-rows: auto 1fr`, so only the second row takes what the detail needs. With no tabs, the first row is the queue, which likewise no longer grows with the detail.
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

- Updated dependencies [8d2f70d]
- Updated dependencies [cadb241]
- Updated dependencies [8b78e53]
- Updated dependencies [a3fe662]
- Updated dependencies [ea5f3f7]
- Updated dependencies [52347dd]
  - @noblecloak/client@0.7.0
  - @noblecloak/theme@0.1.1

## 0.6.1

### Patch Changes

- Updated dependencies [5545f4b]
  - @noblecloak/client@0.6.0

## 0.6.0

### Minor Changes

- b8f48d4: `@noblecloak/react`: bring your own components. `Approvals`, `ApprovalRequest` and `ActionStatus` now render their controls and panels with `@noblecloak/theme`'s primitives (`Button` for every button, the queue rows and the Pending/Recent toggles included; `Checkbox`, `Textarea`, `Alert`, `Card`, `Tabs`). A new client subpath, `@noblecloak/react/slots`, exports `NcProvider` (also `NcComponentsProvider`), `useNc`, `useSlot`, `defaultComponents` and the `NcComponents` type; each component also takes a `components` prop shaped like `labels`. A replaced `Button` replaces every button of every module, and `labels` is unchanged. `@noblecloak/theme` is now a dependency (one slot context for a builder's provider and the modules) and publishes in the same release. `styles.css` inlines the theme's primitive styles after its tokens (still one file, no import), so the look of the controls changes to the theme's, their focus ring included (the theme's 2px ring in `--nc-ring`, which falls back to the accent, where the module drew a 3px accent ring; the detail heading keeps the module's); the module's own plain elements are reset inside `.nc-root` so a host's element rules do not reach them; `code` and the call's JSON use `--nc-font-mono`. The import line and the eight `--nc-*` inputs are unchanged, and the theme's further `--nc-*` names now re-theme the modules too.

  `@noblecloak/theme`: `Tabs` toggles and the `DataTable` sort header render through the `Button` slot (their look is unchanged), `Tabs` takes `onReselect`, called when the pressed item is pressed again (the module uses it so choosing Recent again still re-reads it), `NcComponentsContext` and `useSlot` are exported, `components.css` is exported on its own, the entry carries `'use client'` (it calls `createContext`, which a React Server Component cannot import), and `NcComponentsProvider` keeps its merged map while its `components` and the enclosing map are unchanged, so consumers below it do not re-render with its parent.

### Patch Changes

- dd97825: `styles.css` is now built from `@noblecloak/theme`'s token CSS, inlined at build time: the import path, the eight `--nc-*` input names and their light and dark defaults are unchanged, and the stylesheet still has no import, no reset and no web font. It also declares the theme's additional internal variables, which no module rule reads yet, so no computed style of a module element changes.
- Updated dependencies [b8f48d4]
- Updated dependencies [a356619]
  - @noblecloak/theme@0.1.0

## 0.5.0

### Minor Changes

- f757ad4: Add the `action-status` module: `useActionStatus(approvalId)` and `<ActionStatus />`, the view of the principal that created an approval. It reports the state, who a pending approval waits on (`waiting_on`: named approvers, or a count only for a service-principal creator, or unknown), since when, what a denial does (`on_deny`, or "not stated" when the service omits it), and, once the approval is consumed, the outcome from the record it names (`outcome_record_id`), with "outcome not available" and a reason when there is none or it cannot be read (the failed read's `error` rides along; a 200 whose JSON is not this approval's record, which the same read would give again, is `malformed`, reported through `onFault` and not retried, while a failure status or a body that is not JSON is retryable). It follows the creator's own approvals over the existing stream and polling, and stops when nothing further can change. A ready status carries the approvals store's `connection` and a `stale` flag, true while an unsettled status may be out of date (the list or capabilities read failing, or the live updates stopped; not while the stream is still connecting), and the component then says "This status may be out of date."; a fault that ends the live updates is an `error` status whose `retry()` starts them again. `@noblecloak/react/action-status` is now a client entry (`'use client'`) and its hook and component are probed by the build for tree-shaking.

  In `useApprovals` too, an `onFault` that throws no longer loses the fault: it is reported as it would be without one.

## 0.4.2

### Patch Changes

- Updated dependencies [e2bee5b]
  - @noblecloak/client@0.5.0

## 0.4.1

### Patch Changes

- Updated dependencies [1e76f7e]
  - @noblecloak/client@0.4.0

## 0.4.0

### Minor Changes

- dba4c19: Add `useApprovalRequest(id, options)` and `<ApprovalRequest id />` (or `<ApprovalRequest request />` for a hook result you already hold) to `@noblecloak/react/approvals`: read one approval request by id with no queue, stream or polling, and show it read-only (tool, digest, the call when the service allows it, requester, agent and parent, run, policy, timing, what it waits on, history). `useApprovals` behaves as before.

## 0.3.0

### Minor Changes

- e122c89: `createBrowserAuth` gains `scope?: string`, and the authorize request now carries it. The default is `approvals:resolve`, the scope a deployment that advertises contract rev 8's `Capabilities.user_resolve_scope` requires of a person's token to resolve, approve or deny an approval; before this change the request carried no `scope`. Pass `scope: ''` to send no `scope` parameter, or your own space-separated scope tokens to replace the default; a value that is not scope tokens throws `AuthError('invalid_scope')` at construction. Core drops a scope it does not issue (the token then carries no scope); another authorization server may refuse the sign-in with `invalid_scope`, in which case pass `scope: ''` or the scope it issues. A client that does not ask for the scope, such as the plugin, gets a token without it; whether Core restricts the scope per client is not decided here.

### Patch Changes

- Updated dependencies [e122c89]
  - @noblecloak/client@0.3.0

## 0.2.0

### Minor Changes

- 5234ad3: Approvals module against contract rev 6. A request shows who asked for it, and the agent, the approver and each entry of the history by name with the id beside it (the id alone when the service names none); a call that is not shown says why (`arguments_state`: the tool is not set to show its calls, the request carried only a digest, or you are not allowed to see it) and claims no reason when the service says none. The stream is opened with `approver=me`, but an event is only a prompt to read the filtered list, never a queue row by itself (a service may ignore the filter, and the contract does not say whether it applied it); a service that answers 400 to the parameter gets an unfiltered stream. A visible change for the person: a new request now appears after a short re-read of the list, not the instant its stream event arrives. The re-read waits 250 ms after the last event (at most 2 s of a steady stream) and the list read is what shows the row, because the module cannot know the stream was filtered. New on the controller, all optional so a host's own controller keeps compiling: `loadMore` (the queue grows by 50 to the 200 the service returns at once), `loadRecent` and `loadMoreRecent` with a `recent` snapshot member (the recently decided requests, newest decision first), and `approveMany(ids, shown)` (`shown`, the digests the person confirmed, is required, so no caller skips the check; an id without one is not sent; approves the chosen requests in calls of at most 50, only those whose `arguments_state` is `not_enabled` or `not_sent`, each with the digest its row had when the person confirmed; a request whose call could be read, or whose state is absent or withheld, is refused with `precondition`; it opens no detail). The component adds a "Recently decided" tab, "Show more requests" and "Show older", and, for a request that shows no arguments, a checkbox with "Approve selected" and a confirmation (every other row says in words why it has none). An error carries the problem's `reason` (a 503 `eligibility_lookup` is told as "could not check whether you may decide", not as unavailable), and the wait comes from `retry_after_seconds` when the browser cannot read `Retry-After`. `waiting_on` is shown from the single read only (nothing when absent, zero when zero), never from a list row or an event. Needs a contract rev 6 service for the filter, the recent view and the batch; against a rev 5 service the queue, the detail and the single approve and deny work as before, no batch approve is offered, the recent view reports the service's refusal and nothing is shown for a member the service did not send.

### Patch Changes

- 65f3e4f: What the package publishes. The README documents embedding, sign-in, the content-security policy and what an approver is and is not shown, and states the contract revision the package is built against. The published declarations no longer carry the test seams `createBrowserAuthWith` and `escapeInvisible` (marked `@internal`, stripped from the build), and `ApprovalsError` is one union that names no helper the package does not export. An import of only `useApprovals` now bundles no component: two top-level calls that kept the component and a date formatter in a bundle are marked pure.
- Updated dependencies [5234ad3]
- Updated dependencies [a9ce285]
  - @noblecloak/client@0.2.0

## 0.1.0

### Minor Changes

- f6402b1: The approvals store and hook. `@noblecloak/react/approvals` now exports `useApprovals(options)` and `createApprovalsStore(options)`; `useApprovals` returns the `ApprovalsController` that `<Approvals controller={…}/>` takes. The store holds the queue (`state=pending&approver=me`, first page, `truncated` when there is more), the stream (the module's own parser over `fetch`, never `EventSource`), the 401 rule (one forced `getToken` refresh and one retry, then `onSessionExpired`), the reconciliation of list and stream with tombstones and a 30-second suppression after `not_eligible`, the backoff and polling bounds, and the stream watchdog. Approve and Deny work only for the one open approval whose detail was read in this session; `arguments` are held in that open detail only and are stripped from every list, stream event and resolve response.

  Shared-contract changes in `approvals-types.ts`, all of them against the unreleased 0.0.0 draft types:

  - `ApprovalsErrorBase.cause?: unknown` is new (additive). It is set only on local `network` errors (`network`, `client_error`, `token_unavailable`) to name the exception behind a request that produced no response, and not on errors that came from a response.
  - `UseApprovalsOptions.onFault(fault)` is new (additive). It is called with a fault in a subscriber or in event handling, or with a bug the store met; without it the fault is reported with `reportError` where the runtime has one and written to `console.error` as `name: message` otherwise. `useApprovals` reads it when the fault happens, so adding or removing it after the first render takes effect.
  - `expectedActionDigest` is removed from `ResolveOptions`: **Breaking** for a caller of `approve` or `deny` that passed it. It stays on the store-only `resolve` call.
  - `ApprovalSummary` omits `continuation`, which only the single read returns: **Breaking**: a value typed `Approval` that has `continuation` is no longer assignable.
  - `ApprovalDetailState` gains `argumentsSource?: string` on `refreshing`, `loaded` and `resolved` (additive): the exact text of the `arguments` member of the single read, so a number is shown as it was sent and a repeated key is told.

  Two limits of what is shown. A duplicated tab shares `sessionStorage` and so one refresh-token family; the second tab to refresh ends with the "two tabs" message. The arguments are shown from the text that was sent where the browser lets `JSON.parse` read a number's source (Chrome 114, Safari 18.4, Firefox 135 and later), so `12345678901234567890`, `1.0`, `-0` and `1e400` appear as sent; where it does not, a number that a double may not hold exactly is announced and Approve and Deny stay off. A key that an object names twice is announced and keeps them off too. Integer-like keys still render in sorted order, as JavaScript orders them.

- f6402b1: Browser sign-in for the approvals module. `@noblecloak/react/auth` now exports `createBrowserAuth` and `useAuthState`, with `sessionStorageRefreshStore` (the default) and `memoryRefreshStore`, beside `AuthError` and the types. It is the authorization code flow with PKCE (S256 only) for a public client: `resource` is sent on every authorize request, no `scope` is asked for, the access token lives in memory only and the one refresh token in `sessionStorage` (tab-scoped) or in a store the host supplies. A refresh is single-flight and is never retried with a spent token; a replay, such as a duplicated tab, ends the session cleanly in `signed_out`. `signIn()` runs only when the host calls it, and a denied or failed consent is a state (`denied`, `error`), never a loop. `createBrowserAuth` throws `AuthError('invalid_target')` for a `resource` that is not an origin and `AuthError('redirect_uri_mismatch')` for a redirect URI that is not exact or not on the page's origin.

  `createBrowserAuth` throws `AuthError('server_error')` for an `issuer` that is not an absolute `https:` (or `http://localhost`) URL. `AuthError.code` is one of `signed_out`, `invalid_grant`, `network`, `server_error`, `invalid_target`, `redirect_uri_mismatch`, `state_mismatch`, `no_pending_request`, `missing_callback_parameters` and, new in this change, `metadata_unavailable`: a refresh could not load the sign-in service's metadata. It is a code of its own so that a caller can tell an outage from a session that ended: the token was not presented, the session and the stored refresh token are kept, and the call may be repeated. Metadata that names another issuer, an endpoint that is not https, or a `token_endpoint` or `revocation_endpoint` on another origin than the issuer is refused. A refresh response without a new `refresh_token` keeps the stored one (RFC 6749 section 6).

  `@noblecloak/react/approvals` and `@noblecloak/react/auth` start with `'use client'`; the other entries do not.

  `BrowserAuthOptions` gains an optional `onFault(fault)` (additive), called with a fault in a subscriber or in the `storage` the host supplied; without it the fault is reported with `reportError` where the runtime has one and written to `console.error` as `name: message` otherwise. A `storage.get()` that throws is treated as holding no token, so `signOut()` and `restore()` always complete.

- f6402b1: The approvals component. `@noblecloak/react/approvals` now exports `Approvals`, with the types `ApprovalsProps`, `ApprovalsLabelKey` and `ApprovalsLabels`. `<Approvals controller={…}/>` renders the queue and the open request from a controller (the shape `useApprovals` returns): the call is shown as inert, bounded text, or as its digest with a plain statement of which view it is; Approve and Deny are on only while the request is loaded, and approving a `delete` or `admin` call asks for a second click. `labels` replaces any string, `onSignIn` handles an expired session, and `@noblecloak/react/styles.css` styles it under `.nc-root` with the `--nc-*` custom properties and light and dark colours.
- 4d1d802: The approvals module's public types (`ApprovalsController`, `ApprovalSummary`, `ApprovalDetailState`, `ApprovalsError`, `ResolveResult`, `UseApprovalsOptions`, `ApprovalsStore`), the `./auth` entry with the sign-in types and `AuthError`, and the `./styles.css` entry. The package now depends on `@noblecloak/client` and has a peer dependency on `react` 19.

  `sideEffects` is now `["**/*.css"]` instead of `false`, so a bundler keeps the stylesheet import. The `./approvals` and `./auth` entries start with `'use client'`.

  `ApprovalsError` carries `type` (the problem document's `type` URI, verbatim) and `retryAfterMs` (from `Retry-After`, when the server sent one), and has a `malformed_response` kind for a response that arrived but could not be read as the contract's shape; a list that cannot be parsed surfaces as that error and never as an empty `approvals`.

### Patch Changes

- Updated dependencies [1d6b2ba]
  - @noblecloak/client@0.1.0
