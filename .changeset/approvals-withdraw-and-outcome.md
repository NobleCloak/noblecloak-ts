---
'@noblecloak/react': minor
---

`<Approvals />` can take a request back and says how an approved call went.

- **Withdraw** on the cards under "Waiting on others", after a second question. `ApprovalsController` gets the optional `withdraw(id)`; without it there is no button. `ApprovalsStore` has it too.
- **History** says whether an approved call was not made yet, or was made, and whether it worked, from the outcome record the approval names. Never the record's summary or error. After you approve, the outcome follows the message when it is known within 30 seconds. New optional members `readOutcome` and `followOutcome`, and the type `ApprovalOutcome`.
- A title names an `ext:` tool's namespace without `ext:` ("using billing"). A namespace or server that reads as a provider the module names stays in quotes.
- The count on a tab (`.nc-tab-count`) has a style of its own.

If you implement `ApprovalsStore` yourself, add `withdraw`, `readOutcome` and `followOutcome`.
