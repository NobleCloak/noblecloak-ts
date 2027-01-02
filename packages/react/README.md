# @noblecloak/react

React governance modules for NobleCloak. Today the package ships four modules. **Approvals**: a person sees
the approval requests waiting on them, sees what the call is (or is told plainly that they cannot), and
approves or denies it with an optional reason. **Action status**: the person (or service) that opened an
approval sees where it stands, who it waits on, since when, what a denial does and, once it is used, what
came of it. **Permissions**: an administrator sees, per role and tool, the published tool policy that governs the
pair, edits a policy as a draft, runs it in dry run for themselves and publishes it (see "Embed Permissions" below).
**Connections**: an administrator registers the organisation's tool servers and refreshes their tools, and every
person links a credential of their own to a server, with consent they can revoke (see "Embed Connections" below).
Approvals has three parts, each usable on its own:

- a headless store and hook, `useApprovals`, that lists the requests waiting on the signed-in person,
  follows the live stream and approves or denies;
- one component, `<Approvals />`, the queue and the detail of one request;
- browser sign-in as a public client, `createBrowserAuth`, for apps that have no sign-in of their own.

It talks to the NobleCloak module API and needs nothing else of the server.

## Contract revision

Approvals and Action status are built for **revision 8 of the module API contract**; the package's tests run against
the mock server of this repository's `packages/spec`, which implements revision 19. Four things need a service of
revision 6 or later: the stream's `approver=me` filter, the recently decided view (`state` as a set and
`order=resolved_at`), approving several requests at once, and the names, `requester` and `arguments_state` an
approval carries. Revision 8 adds the scope a person's token needs to resolve (`Capabilities.user_resolve_scope`,
see the sign-in section). Revision 9 adds `Approval.on_deny`, an optional member the creator reads. The Approvals module neither reads nor
shows it, so a revision 9 service behaves as revision 8 there; Action status shows it (see below), and reads it
as "not stated" from a service that omits it. Against a revision 5 service the queue, the detail and the decisions work as before:
the stream is opened without the filter when the service refuses it (400), the new members are absent and show
nothing, and the new views report the service's refusal. The Permissions module needs a service of revision 10
(the policies family, `considered` on a simulation). The Connections module needs a service of revision 11 (status,
kind of authentication and credential tier on a registration, refresh, and, where advertised, the OAuth round trip
and each person's link); against an earlier service it lists registrations and reads their missing members as not
stated. This version is not tested against earlier revisions of the contract.

## Install

```sh
bun add @noblecloak/react        # or: npm install @noblecloak/react
```

`react` ^19 is a peer dependency (the only version tested). `@noblecloak/client`, the typed API client, and
`@noblecloak/theme`, the primitives the components render, are dependencies and arrive with it. Import from the
subpaths; the package root has no module in it.

| Import                            | What it holds                                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@noblecloak/react/approvals`     | `useApprovals`, `useApprovalRequest`, `createApprovalsStore`, `requirementsOf`, `Approvals`, `ApprovalRequest`, `MODULE_ID` and the types                                |
| `@noblecloak/react/permissions`   | `usePolicies`, `usePolicyEditor`, `usePolicySimulate`, `useEffectivePolicies`, `createPoliciesStore`, `Permissions`, `MODULE_ID` and the types (see "Embed Permissions") |
| `@noblecloak/react/connections`   | `useConnections`, `useConnection`, `createConnectionsStore`, `Connections`, `ConnectionDetail`, `AddConnection`, `MODULE_ID` and the types (see "Embed Connections")     |
| `@noblecloak/react/action-status` | `useActionStatus`, `ActionStatus`, `MODULE_ID` and the types                                                                                                             |
| `@noblecloak/react/auth`          | `createBrowserAuth`, `useAuthState`, `AuthError`, the refresh-token stores and the types                                                                                 |
| `@noblecloak/react/slots`         | `NcProvider`, `useNc`, `useSlot`, `defaultComponents` and the `NcComponents` type (see "Bring your own components")                                                      |
| `@noblecloak/react/styles.css`    | the component's stylesheet, scoped under `.nc-root`; the hook and sign-in need none                                                                                      |

## Quickstart

Start with the Approvals module. Action status, Permissions and Connections each have a section of their own
further down.

### Embed it

`approvals` and `auth` are client modules (they start with `'use client'`), so under the Next.js App Router
use them from a client component. The component takes what `useApprovals` returns:

```tsx
'use client';

import { Approvals, useApprovals } from '@noblecloak/react/approvals';
import '@noblecloak/react/styles.css';

export function Inbox({ getToken }: { getToken: () => Promise<string> }) {
  const controller = useApprovals({ baseUrl: 'https://govern.noblecloak.com', getToken });
  return <Approvals controller={controller} />;
}
```

- `baseUrl` is the approvals API's origin. The API is always on another origin than your page, so it must let
  your page's exact origin call it (cross-origin requests, with `Authorization`).
- `getToken` is called for each request and receives `{ forceRefresh }` after a `401`. Return an access token
  issued for the API's audience. Any sign-in of your own works; `createBrowserAuth` below is one.
- `onSessionExpired` runs when a refreshed token is refused too; the component then shows "Sign in again",
  which calls its `onSignIn` prop, or refreshes the controller when you give none.
- `labels` replaces any string of the component (a value may hold `{name}` placeholders). `className` and the
  `--nc-bg`, `--nc-fg`, `--nc-muted`, `--nc-border`, `--nc-accent`, `--nc-danger`, `--nc-radius` and
  `--nc-font-sans` variables style it; with none set the colours follow `prefers-color-scheme`, and
  `data-nc-theme="light"` or `"dark"` on an ancestor overrides that. The declarations that map these variables
  onto the module's internal tokens are `@noblecloak/theme`'s `tokens.css`, and the controls and panels are the
  theme's primitives, styled by its `components.css`; both are inlined into `@noblecloak/react/styles.css` when
  the package is built, so the stylesheet is still one file with no import. The theme's further `--nc-*` names
  (`--nc-surface`, `--nc-accent-fg`, `--nc-font-mono` and the rest; see `@noblecloak/theme`) re-theme them too.
  Inside `.nc-root` the module's own plain elements are reset to the browser's defaults, so a host's element
  rules (`h2 { ... }`, `* { all: unset }`) do not reach them; nothing outside `.nc-root` is touched. Only the
  module's markup is reset: an element with no class, a theme primitive, or one with an `nc-` class other than
  the classes the modules pass to a replaceable component (`nc-detail`, `nc-error`, `nc-proposal`, `nc-tabs`,
  `nc-row`, `nc-toggle`). So an element a replacement component renders with its own classes keeps your rules, also when
  it merges in the class the module passes (`cn('my-card', className)`) and also when your rules are in a
  cascade layer (Tailwind v4); an element it renders with no class at all is reset like the module's own.
- `components` replaces the primitives the component renders; see "Bring your own components".
- Nothing runs at import and nothing needs `window` while rendering, so a server render is safe: the hook
  returns a constant idle snapshot there and starts work in the browser after hydration.

### Headless

`useApprovals` alone brings no component and no stylesheet: a bundle that imports only the hook contains
neither (the build asserts it). `createApprovalsStore(options)` is the same behaviour without React.

```ts
const { approvals, status, connection, detail, openDetail, approve, deny } = useApprovals({
  baseUrl,
  getToken,
});
```

- `approvals` is the first page of the requests waiting on the signed-in person (`state=pending` and
  `approver=me`); `truncated` says there are more. The list is the truth and the live stream a hint: the
  stream carries every request of the organisation, so each event leads to a re-list, and a list that cannot
  be read is an error, never an empty queue.
- `connection` is `connecting`, `live`, `polling` (the stream is down; the list is polled) or `offline`.
- A `503` is `unavailable`: retryable, with a backoff, and never shown as "not eligible" or as an empty queue.
  The module reads `Retry-After` (whole seconds or an HTTP date) from every non-2xx answer into
  `error.retryAfterMs`, and the built-in error message shows it for a rate-limited (`429`) error; the
  backoff for a `503` and for a failed list ignores it and uses its own schedule. Across origins a browser
  hands `Retry-After` to script only when the server lists it in `Access-Control-Expose-Headers`; otherwise
  `retryAfterMs` is absent.
- `approve(id, { reason })` and `deny(id, { reason })` answer `{ ok: true, approval }` or
  `{ ok: false, error }`; an API problem is returned, never thrown, and `error.requestId` is the id to quote.
  Decisions are confirmed by the server, not applied optimistically.

### Open one approval by id

`openDetail(id)` on the controller `useApprovals` returns opens the detail of one approval by id: it reads that
request from the single route (`GET /v1/approvals/{id}`) whether or not the queue lists it, so it works for a
request beyond the queue's first page, one that is already decided, and one that is not yours to decide (the
detail then says so, as for any request). `<Approvals>` shows whatever detail the controller holds. A host that
deep-links (a notification's `?approval=<id>`) calls it once, when it mounts:

```tsx
const controller = useApprovals({ baseUrl, getToken });
const { openDetail } = controller;
useEffect(() => {
  const id = new URLSearchParams(window.location.search).get('approval');
  if (id !== null) openDetail(id);
}, [openDetail]);
```

`closeDetail()` closes it. There is no separate `initialApprovalId` option: the call is the one way to open a
detail, from a row or from a link.

### One request on its own

`useApprovalRequest(id, options)` reads a single request by id, with no queue, no stream and no polling of a loaded request; an
`unavailable` read retries itself with backoff (`retryingInMs`). It takes the client and sign-in options of `useApprovals` (`baseUrl`, `getToken`, `fetch`, `onSessionExpired`,
`onFault`, and `enabled`, which reads nothing while false and leaves the status at `loading`), and returns the same detail state the queue's
open request holds, plus `retry()`. `onSessionExpired` runs once per refused session, like the queue's, and again after a read has succeeded. It reads again when `id` changes and drops a reply for the id it left.

```tsx
'use client';

import { ApprovalRequest, useApprovalRequest } from '@noblecloak/react/approvals';
import '@noblecloak/react/styles.css';

export function RequestPage({ id, getToken }: { id: string; getToken: () => Promise<string> }) {
  return <ApprovalRequest id={id} baseUrl="https://govern.noblecloak.com" getToken={getToken} />;
}
```

To read the request yourself (for example to act on its status), pass the hook's result instead:
`<ApprovalRequest request={useApprovalRequest(id, options)} />`.

- `request.status` is `loading`, `loaded`, `resolved`, `not_found`, `unavailable`, `forbidden`, `unauthorized`
  or `error`. A failed read is never shown as empty or as not found. `retry()` reads again from
  `unavailable`, `error`, `forbidden` or `unauthorized`. The type is the one `<Approvals />` uses for its open
  request, which also has `refreshing`; this hook never reaches it, because a loaded request is not read again.
- Once read, `request.approval` carries the tool (`tool_ref`), `action_digest`, the requester, the agent and its
  parent, the run, the policy id and version, `continuation_kind`, `created_at`, `expires_at`, `waiting_on` and
  `resolution_history`. A field the service does not send is absent, and the component leaves it out.
- On a service that lists `approvals.requirements`, `request.approval.requirements` says what must be met before the
  request is approved. The detail lists each requirement ("1 of 2 met"): who may satisfy it (a role by its key, a user
  by id, or the organisation's administrators when none is named), whether it is met, and who approved it ("Met by"
  once it is met, "Approved by" while it is not, as with 1 of 2 approvals), an administrator's override marked as such.
  A requirement that needs more than one approval (revision 19) says "N
  approvals needed", and "only N eligible" when the read carries `eligible_count` (the service's note that fewer
  principals could still answer than the answers outstanding; the request stays open). Without the member, or with one
  the module cannot read, the detail shows no requirements block. `requirementsOf(approval)` is the same reading
  without React; `eligibleCount` on a view is present only for a whole number of at least 0.
- `request.arguments` is present only when the service sends the call to this person
  (`approval.arguments_state`); otherwise the component shows the digest and says the call is not shown.
- Argument views (contract rev 22): the service applies a policy's view before it answers, and the components show
  `arguments` as sent, filtering nothing. Where the read carries `arguments_view`, the detail and the card list the
  masked and withheld fields with the policy's descriptions and say how many are withheld; the arguments shown in
  full are headed as what the request is allowed to show, not as the full call. Where it says `requester_match: 'none'`, both warn the approver that the requester could not be
  matched to a member. The preview of a proposed policy set says when its view lets approvers see more
  (`preview.views[].shows_more`), and for which role or service principal when the entry has a `subject`. The new label keys begin `view…`, `proposalView…`, plus `callViewHeading` and
  `requesterUnmatched`.
- An approval over a spending limit (contract rev 23, `over_limits`): above the decision buttons, and in the
  confirmation of "Approve selected", the card and the detail say which limit the call would pass, by how much where
  the reader is told (`over_by`), and when it resets. An entry the module cannot read is reported as a limit it cannot
  show, never left out silently.
- A finished approval (contract rev 23): where the service lists `approvals.arguments_kept` it returns what the
  approval showed after it is consumed, rejected, expired or withdrawn, to the people who may read its arguments. The
  detail, the card and `<ApprovalRequest />` show it with the same masked and withheld fields; a viewed call shown in
  full is headed "What this request showed of the call" (`callViewFinalHeading`). It says what the request showed, not
  who read it. When the service kept nothing (`arguments_state: 'final'`), the digest is shown as before. A decision and
  a stream event carry no arguments, so a card decided in this session is read again when it comes back in History.
  The warning about an unmatched requester is shown only while the request is pending.
- An approval that undoes another call (contract rev 24, `undo_of`): the card and the detail say "This request undoes
  another call." and otherwise show the call as usual. On a card, "Open the original request" opens it as the
  controller's open detail, one decided in this session included, and moves focus to it, unless you have moved focus
  elsewhere while it was being read. Where it cannot be read, focus stays on the heading above what the read gave.
  `<ApprovalRequest />` calls its `onOpenApproval` with the original's id, and without it names
  the original by that id. The label keys are `undoOfLine`, `undoOfOpen` and `undoOfId`.
- `<ApprovalRequest />` takes either `id` with the `useApprovalRequest` options, or `request` (a hook result), plus `className`, `labels`, `onSignIn` and `onOpenApproval`. It is
  read-only: it has no Approve, Deny or Close. To decide a request, open it from `useApprovals`.
- `useApprovalRequest` alone brings no component and no stylesheet (the build asserts it, as for `useApprovals`).

## Action status

`useActionStatus(approvalId, options)` is the view of the principal that **created** an approval, keyed by the id
it holds. It takes the client and sign-in options of `useApprovals` (`baseUrl`, `getToken`, `fetch`, `enabled`,
`pollMs`, `reconcileMs`, `onSessionExpired`, `onFault`) and returns the status plus `retry()`. The creator is
usually a service principal, which is never an approver, so it follows its own approvals (`created_by=me`) and
not the approver queue.

```tsx
'use client';

import { ActionStatus } from '@noblecloak/react/action-status';
import '@noblecloak/react/styles.css';

export function Status({
  approvalId,
  getToken,
}: {
  approvalId: string;
  getToken: () => Promise<string>;
}) {
  return (
    <ActionStatus
      approvalId={approvalId}
      baseUrl="https://govern.noblecloak.com"
      getToken={getToken}
    />
  );
}
```

To read the status yourself, pass the hook's result: `<ActionStatus status={useActionStatus(id, options)} />`.
The hook alone brings no component and no stylesheet (the build asserts it).

- `status` is `loading`, `ready`, `not_found`, `forbidden`, `unauthorized`, `unavailable` or `error`. A failed
  read is never shown as empty. `retry()` reads again after a failure, and again after an outcome that could not
  be read. A failure carries the read's `error`, and the component shows its request id (and, for `error`, the
  same sentence for its cause that `<Approvals />` uses).
- A session that ends on the stream or a list after the status was read stops the live updates, so the status is
  `unauthorized` (the host's `onSessionExpired` runs once) rather than a frozen `ready`; `retry()`, or the Sign in
  again button, starts them again once the host has a new session. Any other fault that ends the run (a bug in
  it, reported through `onFault` as `internal_error`) stops them the same way, so the status is `error` with that
  cause, and `retry()` (the Try again button) starts the run again. A settled status stays as it is.
- When `ready`, `connection` is the approvals store's connection (`connecting`, `live`, `polling` or `offline`, as
  `useApprovals` reports it; a settled status is `offline`, since its updates have stopped), and `stale` is true
  while a status that is not settled may be out of date: the list or capabilities read that would see a change
  is failing, or the live updates have stopped (`offline`). While one of those reads fails, the approvals store
  reads it again on the list's backoff (1 s doubling to 30 s), and `retry()` starts the run again
  at once. `connecting` is not out of date, since every mount starts there, and neither is `polling` while the
  list still reads. The component then says "This status may be out of date." under the state, so a pending or
  approved status is never shown as live when its reads are failing.
- When `ready`, `state` is the approval's state (`pending`, `approved`, `rejected`, `consumed`, `expired`,
  `withdrawn`), `since` is when it was created, and `refreshing` is true while it is read again (the last content
  stays).
- `pendingOn` (only while `pending`) says who it waits on: `{ kind: 'principals', count, principals }` for a user
  creator (up to five named approvers), `{ kind: 'count', count }` for a service-principal creator (a count only,
  which may be zero), and `{ kind: 'unknown' }` when the service did not say. It comes from `waiting_on`, which
  only the single read of one approval carries, so the hook reads that one approval again when a live event names
  it and only while it is pending.
- `onDeny` is `resume` or `halt` as the policy that matched stated it when the approval was created, and
  `not_stated` when the service omits it (a service that does not implement it, or a policy that states none).
  It is never guessed.
- `outcome` (only when `consumed`) is built from the outcome record the approval names (`outcome_record_id`,
  read with `GET /v1/records/{id}`) and holds the record's id, what it says happened (`result`: `succeeded`,
  `failed` or `unknown`) and when it was recorded, not the record. When the approval names no record, or the record
  cannot be read (403, 404, a failed request), it is `{ status: 'unavailable', reason }` (with the failed read's
  `error`, request id included, when a read failed) and the component says "Outcome not available" with the
  reason. A 404 is `not_found` whether or not its body is a problem document; any other failure status (a 408, a
  400, a 5xx) and a 200 whose body is not JSON (a proxy's page) are `unavailable`, and each has a Try again
  control. Only a 200 whose JSON is not a record for this approval this version can read (another record, another
  approval, an outcome status it does not know) is `reason: 'malformed'`: it is reported through `onFault`, and
  has no Try again control, since a record is never changed and the same read gives the same answer. Whether a creator may read its own outcome record is the service's rule
  and is not stated by the contract, so a 403 is shown, not assumed away.
  A record that states no `outcome` (the member is optional on a Record) is `{ status: 'unavailable', reason:
'no_outcome' }` and reads "the record states no outcome"; "Reported as unknown" is kept for a record that
  states `unknown` itself. A record is never changed, so `no_outcome` and `no_record` show no Try again control and
  `retry()` does not re-read a `no_outcome` record.
- A consumed approval that names no outcome record (`no_record`) is never settled: the stream and the periodic
  list keep running while the component is mounted, and the approval is read again on each list, because the
  record may be linked later. There is no bound or backoff on that wait. It is the cost of showing the outcome
  as soon as one is linked; a host whose consumers never record an outcome should unmount the component (or
  pass `enabled: false`) once the state is `consumed`.
- The creator reads over bearer tokens and the approvals routes, so the limits in `/v1/capabilities` stop it as
  they stop an approver: a deployment that requires DPoP (every bearer request is refused) or advertises no
  `resolutions` (the approvals family is not served), and one that serves no approvals at all (404), give
  `{ status: 'error', error: { kind: 'unsupported' } }`, shown as "This service does not support that action." with no
  Try again control.
- `settled` is true when nothing further can change: a denied, expired or withdrawn approval, or a consumed one
  whose outcome record was read, was refused, or could not be read (a network or server error). The stream and
  the polls stop then, and `retry()` (or the Try again button) reads the record again. An approved approval is
  not settled (it waits to be used), and neither is a consumed one that names no record yet. A gone approval
  (`not_found`), a deployment that does not serve it (`unsupported`) and an approval reply this version cannot
  read (`error` with `malformed_response`) also stop the stream and the polls; `retry()` reads the approval
  afresh. A gone approval has a Try again button, since it may be visible later (a lag, or access granted
  since); `unsupported` has none.
- `<ActionStatus />` is theme-slotted like `<Approvals />` (the stylesheet is `@noblecloak/react/styles.css`; the
  component imports none) and takes `approvalId` with the options, or `status`, plus `className`, `labels` and
  `onSignIn`. It is read-only.

## Sign in

`createBrowserAuth` is an OAuth 2.1 authorization-code flow with PKCE (S256) for a **public client**: no
client secret exists in a browser.

```ts
import { createBrowserAuth } from '@noblecloak/react/auth';

export const auth = createBrowserAuth({
  issuer: 'https://auth.noblecloak.com', // endpoints come from its metadata document
  clientId: '<the id of your registered public client>',
  redirectUri: 'http://localhost:3000/approvals/callback', // exact, on this page's origin
  resource: 'https://govern.noblecloak.com', // the API's origin: the token's audience
});
```

- `useAuthState(auth)` gives the state: `signed_out`, `redirecting`, `completing`, `signed_in`, `denied` or
  `error`. **Nothing signs in by itself**: call `auth.signIn(returnTo)` from a click, never on mount and never
  after a denial, so a refusal cannot loop. On the redirect page call `auth.completeSignIn()` once; it removes
  the code from the address before it does anything else. On load, `auth.restore()` takes one refresh from a
  stored refresh token without a redirect.
- Pass `getToken: (options) => auth.getToken(options)` to `useApprovals`.
- A construction that cannot be right (an issuer or resource that is not an `https:` origin, or
  `http://localhost`; a redirect address that is not on this page's origin) throws `AuthError`, so a
  misconfiguration fails at once and not at sign-in.
- `scope` (optional) is what the sign-in asks for. By default `createBrowserAuth` asks for `approvals:resolve`
  (the contract's rev 8 `Capabilities.user_resolve_scope`): a deployment that advertises it answers a person's
  token that lacks it with 403 `insufficient_scope` when it resolves, approves or denies, and reads, withdrawals
  and consumption are not gated by this scope. That scope is why this module asks; a client that does not ask for
  it, such as the NobleCloak Claude Code plugin, gets a token without it, so such a token can open and read approvals but cannot
  resolve them. Pass `scope: ''` to send no `scope` parameter (a sign-in that only reads), or your own
  space-separated scope tokens to replace the default. NobleCloak's authorization server drops a scope it does not issue, and the
  token then carries no scope; another authorization server may refuse the sign-in with `invalid_scope` instead, in which
  case pass `scope: ''` or the scope it issues. Where the API gates the resolve, a token without the scope gets 403
  `insufficient_scope`. A refresh keeps the scopes of the
  original grant, so a tab signed in before the deployment issues the scope keeps a token without it; the module shows
  the generic "no access" text for that 403, and the person must sign in again (a fresh sign-in, not a refresh) to
  pick the scope up.
- **Sign-in errors.** A failure is an `AuthError` with a `code`, in the `error` state or thrown at construction:
  `invalid_target`, `invalid_scope`, `redirect_uri_mismatch`, `state_mismatch`, `missing_callback_parameters`,
  `no_pending_request`, `invalid_grant`, `metadata_unavailable`, `network`, `server_error` and `signed_out`.
  `invalid_target` means the `resource` is not a bare origin: it must be an absolute `https:` origin (or
  `http://localhost`) with no path, query or trailing slash, and `createBrowserAuth` throws it at construction.
  The same code appears in the `error` state when the sign-in service answers the redirect with
  `error=invalid_target`, meaning it does not accept that API as a target for this client; then the deployment
  is not configured for it, and retrying does not help. An API's own audience problem reaches
  `@noblecloak/client` as `wrong_audience` or `invalid_token`, not as an `AuthError`.
- The sign-in service shows its own consent page when the app asks for access, and asks **on every
  authorization**; the module remembers no grant. What the page says is the service's text, not the module's.
  Choosing "deny" there returns the page to `denied`, with a button to try again.

### What `sessionStorage` does and does not protect

The access token is kept in memory only and is gone on reload. The **refresh token** is kept in
`sessionStorage` (under `nc.auth.refresh.<clientId>`) so that a reload in the same tab restores the session
without a new sign-in; it is scoped to that tab and cleared when the tab closes. Where `sessionStorage` is
missing or refuses a write (some private-browsing modes, a full quota), the default store keeps the refresh
token in memory instead, and a reload then signs in again. Either way the token stays with the one tab,
which keeps it from another tab, another window and a later visit. It does **not** protect against script running in your page: any
script that executes there can read `sessionStorage` exactly as it can read memory. The defence is a
content-security policy (next section) and keeping third-party script out of the page. The refresh token is
single-use: the service rotates it on each refresh and revokes the whole family if an old one is replayed. A
duplicated tab copies `sessionStorage`, so two tabs can share one family; the second to refresh ends in the
signed-out state with a message, not in a loop. To keep the refresh token somewhere else, give
`storage` a `RefreshTokenStore` (`memoryRefreshStore()` keeps it in memory only, so a reload signs in again).

## Content-security policy

The module needs no `'unsafe-inline'` and no `'unsafe-eval'`, and no inline style: it renders no `style`
attribute, and the stylesheet is a file. A policy that fits it, in the shape the example app sends with a fresh
nonce on each response:

```text
default-src 'self'; script-src 'self' 'nonce-<nonce>'; style-src 'self' 'nonce-<nonce>';
connect-src 'self' <the API's origin> <the issuer's origin>; object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'none'
```

- `connect-src` must list the API and the issuer: the module calls the API (list, read, resolve and the
  stream, which is a `fetch` with a bearer token, not `EventSource`) and the issuer's metadata, token and
  revocation endpoints. Every request is sent with `credentials: 'omit'`.
- The authorization request is a top-level navigation to the issuer, so `form-action` and `connect-src` need
  no entry for it.
- Give the redirect page `Cache-Control: no-store` and `Referrer-Policy: no-referrer`: its address holds the
  authorization code until the module removes it.

## What an approver is and is not shown

For what an approval itself covers (one call, one scope, used once), see "What an approval covers" (`docs/what-an-approval-covers.md` in the repository).

The person decides on a **fresh read of that one request**, and what the read returns is all the person gets.

- **The queue** shows each request as one sentence that says what is asked and by whom, the whole tool
  reference, its side-effect level (as a word, never by colour alone), how long ago it was made, and "Review
  and decide". The sentence is "{requester} wants to {action} using {source}" for a call, and "Policy setup from
  {requester}" for a policy-set proposal (`tool:noblecloak:propose-policy-set`). `{requester}` is the name the
  service gives the principal it verified (`requester.display_name`): it is always the one named as asking. The
  agent (`agent.name`) is the caller's own display hint, not an identity, so it is only ever "via {agent}" on
  the row's detail line, never the asker and never the agent a proposal is "for" (that is read from the proposed
  policy's own subjects, in the open request). With no requester name a call's sentence says
  "Someone" or "A service principal", a proposal reads "A policy setup request", and the id is in the open request,
  never in the row. The tool and its source are the
  tool reference split at its last `:`, or the tool and the server of an `mcp:{server}/{surface}/{tool}`
  reference. `{action}` is the tool in words (`ext:billing:issue_refund` is "wants to issue refund using
  billing"), so `issue_refund` and `issue-refund` read alike and are told apart by the reference under the
  sentence; the service sends no display name for a tool. A tool that cannot be put in words, or whose words
  include a word of the sentence ("using", "via"), reads "wants to use {tool}", with the tool and its source as
  the service wrote them. Of an `ext:` reference the sentence names the namespace alone, without `ext:`. A
  source the service wrote that reads as a provider the module names (`ext:github:…`, a server called
  `gmail`; letter case and punctuation aside) is shown in quotes, so it cannot pass for the integration. Names,
  the tool and the source are cut short and isolated each on its own, so one cannot push the tool out of the
  sentence or reorder it; a tool or source is shown bare only when it is made of letters, digits and
  `_ . : / @ + -`; any other (a space, a bracket, a look-alike, a blank) is shown in quotes, and inside the
  quotes only letters (not modifier letters), numbers, the space and printable ASCII are shown as they are
  (the ASCII quote and the backslash behind a backslash); every other character is an escape. A tool segment
  with a `:` or an `@` is quoted too. So a tool cannot pass for a source or for the words around it. Control
  and format characters show as escapes, and a name shows at most two combining marks in a row. A proposal's
  tool lines are written the same way. The ids and the digest
  are facts of the open request. A queue row never carries the
  call's arguments: the module removes them from anything the list, the stream or a decision returns. The
  queue shows more of itself on request ("Show more requests", in steps of 50 up to the 200 the service
  returns at once). `<Approvals />` has three tabs of full-width cards: **Waiting for me** (the queue),
  **Waiting on others** (the requests you made that are still open; read on first use) and **History** (the
  requests decided lately, newest decision first, with who decided each). A card's content loads as it scrolls
  into view and is released when it scrolls away. A card shows the sentence, the call's content as fields
  (a field key is shown exactly as written, in quotes unless it is a plain identifier of letters, digits and
  `_ . -`) and, for a request you may decide, **Approve** and **Deny** on the card itself. The whole-call rule
  holds there as in the detail: Approve and Deny are offered only once the card's fields show the whole call
  (otherwise "Read full message to approve" opens the full call first) and enable only while the card's own
  read is loaded and pending. A card has two further layers, both closed by default: **"Show details"**
  explains, without ids, why it needs approval, who can approve, the kind of approval, the tool, the requester,
  the expiry and what has happened; **"Show the raw approval"** adds the ids and the digest. A local
  `approval_conflict` (`local: true`) means this request changed while you were looking at it: reload it (both
  the card and any open detail are read again). **"Approve selected"** is offered only for a request that shows no arguments: its
  `arguments_state` is `not_enabled` (the tool does not show its calls to approvers) or `not_sent` (the
  agent sent only a digest), so there is nothing an approver could have been shown. Every other row has no
  checkbox and says why in words: it has a call to read, it is withheld from you, the service did not say
  (an absent `arguments_state` is unknown, as from a service that predates it), or its requester could not be
  matched to a member (`requester_match` `none`, contract rev 22). Those are opened and decided
  one at a time, so a person never approves arguments they were not shown. The ticked requests go in one call,
  each with the digest its row had when you confirmed. A request that changed since then is not approved:
  the module does not send it if it already knows of the change, and otherwise the server refuses the old
  digest with 409. Either way it counts as not approved and is never approved with the new digest. The
  controller refuses a row that is not eligible with `precondition`, and the page sends no batch request for it. `approveMany(ids, shown)`
  takes `shown`, the digests the person confirmed, as a required argument, so every caller states what the person
  saw; an id with no entry in it is not sent (it answers `conflict`). Against a rev 5
  service no row is eligible, so the control is absent and the single approve and deny work as before.
- **The cards on the controller** are additive and optional, so a controller written before them still
  type-checks: `details` (the single read of each card, by approval id), `readCard(id)`, `releaseCard(id)` and
  `retryCard(id)` (start, drop and retry that read), `others` (the "waiting on others" list, absent until
  first asked for), `loadOthers()` and `loadMoreOthers()`. `approve` and `deny` accept a request whose card is
  loaded and pending as well as one whose detail is open; if the two show different digests they refuse with
  the local `approval_conflict` and read both again. The new label keys are `tabMine`, `tabOthers`,
  `tabHistory`, `tabCount`, `tabCountMore`, `othersHeading`, `othersLoading`, `othersEmpty`, `othersRetry`,
  `othersTruncated`, `othersShowMore`, the `card*` keys (`cardShowDetails`, `cardHideDetails`,
  `cardReadFullToApprove`, `cardMoreFields` and the rest), the `details*` keys (`detailsTool` and the rest),
  the `raw*` keys (`rawShow`, `rawApprovalId`, `rawDigest`) and `focusedClose`, the "Close this request"
  control above the tabs for a request opened by id that no tab lists. `tabPending` and `tabRecent`
  stay, unused, so a host's override still type-checks. The cards read three optional theme
  inputs, `--nc-shadow`, `--nc-card-radius` and `--nc-card-border` (see `@noblecloak/theme`).
- **Withdraw** is on each card under **Waiting on others**, and nowhere else. It asks once more, naming the
  request, then sends `POST /v1/approvals/{id}/withdraw`: the card leaves the list and the module says that
  nobody is asked any more, with focus on the next card or on the heading. If the service refuses because
  the request was answered, used or ran out meanwhile, the module says which above the cards and reads the card
  again; `useApprovals` then takes a request that is no longer pending, or gone, off the list at once. A request
  that did not reach the service stays, and can be tried again. The service lets only the one
  who created a request withdraw it. It is `withdraw(id)` on the controller, which is optional: without it
  there is no button.
- **How the call went** is on a History card. An approval that is approved and not used says "Approved, not
  used yet." A used one says "The call was made", with "and worked", "and failed" or "It is not known whether
  it worked" and the time, from the outcome record the approval names (`GET /v1/records/{id}`). The record is
  read when the card comes into view, never for the whole list. Its summary and error are never shown, since
  they can hold a value. A read that fails for another reason than a 401, 403 or 404 (the network, a 429 or
  5xx), or whose reply is not JSON, is tried twice more. A reader who may not see the record, or an approval with no record yet, gets "The
  call was made." and no error. After you approve here, the outcome follows the message about your decision
  if it is known within 30 seconds (after "Approve selected", those of up to three of the requests). On the controller these are the
  optional `readOutcome(approval)` and `followOutcome(id, signal)`. When the controller's `readCard` changes (as
  `useApprovals`'s does with its `baseUrl`, `scope` or `enabled`), the outcomes and why a withdrawal did not happen
  are cleared, so a controller of your own should keep `readCard` the same function while its data is the same.
- The new label keys are `withdraw`, `withdrawHeading`, `withdrawQuestion`, `withdrawConfirm`,
  `withdrawCancel`, `withdrawSending`, `resultWithdrawn`, `withdrawAnswered`, `withdrawUsed`,
  `withdrawExpired`, `withdrawForbidden`, `errorUnavailableWithdrawal`, `callNotUsed`, `callMade`, `callSucceeded`, `callFailed`,
  `callUnknown` and `followedOutcome`. The count on a tab is `.nc-tab-count`, a pill in the theme's colours.
- **The detail** is read on its own: selecting a row reads that request again, every time, and **Approve and
  Deny are disabled until that read has loaded**. The store enforces this, not only the component: a decision
  for a request whose detail is not open and loaded is refused locally, with no network call. The digest sent
  with a decision is the digest of the read the person saw. If the request changes while it is open (a new
  digest, or another state), the detail re-reads it once and shows that it changed; a changed digest needs one
  acknowledgement before the buttons come back. A request that is no longer pending shows its outcome and
  history and no buttons. The detail is headed by the same sentence as the row. The reason box, Approve and
  Deny are one group, "Your decision", pinned to the bottom of the screen while the detail is taller than it,
  so a decision is never below a long call; when the buttons are off because the call above is not shown in
  full, or because the request changed and the change is not yet acknowledged, the group says so.
- **The call** is shown in one of two ways, and the page says which, in words:
  - the full call, headed "The full call, as returned for this request" (when the server returned the
    arguments: the tool is registered to show them to approvers and the reader may see them);
  - the digest alone, with the whole digest and a copy button, and the reason when the service gives one
    (`arguments_state`, contract revision 6): "This tool is not set to show its calls to approvers", "The
    request that opened this approval did not carry the call itself", or "The call itself is not shown to
    you". When the service gives none (an older service, or a state this version does not know), the wording
    is "The arguments of this call are not shown to you. You are approving the call identified by this
    digest." and claims no reason.

  Arguments are untrusted. They are shown as text only (no HTML, no markdown, no links), pretty-printed with
  keys in the order received, and bidirectional controls, zero-width and other invisible characters are shown
  as an escape (`\uXXXX`, or `\u{XXXXX}` above U+FFFF) so a value cannot reorder or hide what is read. A long call is cut with a control to show more;
  **a call that cannot be shown whole (too deep, too long, a repeated key, a number that does not survive
  parsing) leaves Approve and Deny disabled**. Nothing is ever shown as a summary written by the agent.

- **A policy-set proposal** (`tool:noblecloak:propose-policy-set`, contract revision 14 and later) gets a panel
  above the full call, "What approving this does" (the full call stays under "Show the full call", open, and the
  approver can close it; the panel is not a substitute for it, it reads only some members of the call), read from the call and from the `preview` the single read
  serves to a reader who may approve it. Any other approval has no panel, whatever it carries. The panel
  shows, each when it has something to show:
  - **Policies**: grouped by subject (Everyone, then each role, then agents, then service principals), one line per policy, with the
    tool, the mode (`Allowed`, `Ask first`, `Escalate to approvers`, `Denied`, `Not granted`) and the row kind
    (baseline, role row, tightening, and from contract revision 23 service row). A tool `mcp:{server}/{surface}/{tool}` is shown as "tool on server"; the
    full reference is the line's tooltip.
  - **What changes**: each `loosening` entry as "subject on tool: from → to", or "None of the proposed policies
    loosens anything." when the preview lists none. Only a reader served a preview sees this section, and the page never
    says so without one. The line is about the modes of the proposed policies only; tool grants, new tools and the
    binding of the agent are listed in their own sections. A changed binding can loosen what a service principal gets for
    a tool; the preview reports that only where the set has a service row for that service principal and tool.
  - **Has no effect**: the `ineffective` rows, `role` and `service` rows a tighter policy for everyone shadows.
  - **Tools granted**: the call's `tool_grants` (or the preview's `grants` when the call lists none), under
    the agent's id when the proposal names one.
  - **New tools to register** and the **agent**: the `tools` of the call, and the agent with the service
    principal it is bound to, or "keeps its current binding" when the proposal gives none.

  A reader the call is withheld from sees the generic digest-only view; a reader who is served the call but no
  preview (the person who proposed it, or an approved request not yet used) sees the call's parts only.
  The panel is shown only when the full call can be shown whole (not too large, no repeated key, nothing inexact);
  a call that is merely cut on the first view still gets the panel, with Approve and Deny off until Show all. When
  the call cannot be whole, a line says so and the panel is left out, so a summary never sits beside a call it may
  not match. (A reader served the preview but not the call has no call to cut.)
  The simulations of the preview are not shown. The full call stays on the page below the panel, and Approve
  and Deny are enabled by it being whole, as for any request. Members the module does not know are ignored; a
  call or preview that is present but not the shape the contract gives (a `loosening` that is not a list, a
  policy without a mode) is not summarised: the page shows the full call alone, with "The service sent a reply
  this page could not read." The panel's words are `labels` (the `proposal…` keys) and the panel is a `Card`,
  so a replacement `Card` reaches it (class `nc-proposal`).

- **Also shown**: who requested it, the agent (by name when the service gives one) and its parent, the run, the
  scope, the policy and its version (when the request carries one), what the approval is for, how the call
  continues, when it was created and when it expires, and its history. A person is shown by the name the
  service gives with the id beside it ("Ada Lovelace (user_ada)"), and by the id alone when it gives no name:
  a name is whatever the service says, so the id is never dropped. Names are text like any other value the
  service sends.
- **Never shown**: the continuation, the outcome record and any member the module does not list, so a field a
  later revision adds cannot break or change what is rendered. (The `preview` is read for a policy-set
  proposal only, as above.)
- **Actions**: Approve on a `delete` or `admin` call opens a confirmation dialog (the theme's `ConfirmDialog`, a
  modal: focus is held inside it and starts on Cancel, Escape cancels, and the page behind cannot be used). It
  names the request being approved, shows the exact tool reference it was made from (any character that is not printable ASCII as an escape; the whole reference up to 256 characters, then its start, its end, its length and the first 8 hex digits of its SHA-256, the whole being in the details), and the level that asks for
  it. Deny never asks. The dialog closes, and
  nothing is sent, if the request can no longer be decided while it is open (the detail reloads, its digest
  changes, or it is no longer pending). A decision that the server refuses
  is explained in plain words, with the request id: not eligible (a person made an approver moments ago may be
  refused briefly), already decided, expired, not found, or the service is unavailable (retry; when the service
  says the cause is its check of who may decide, the page says that, and the wait it names). The wait is read from
  the `Retry-After` header when the browser can read it and otherwise from the problem's `retry_after_seconds`.

## Bring your own components

Every control and panel the components render is one of `@noblecloak/theme`'s primitives, named by its role:
`Button` (every button, the queue rows and the Pending/Recent switch's toggles included), `Checkbox`,
`Textarea`, `Alert` (the error blocks), `Card` (the open request, and a policy-set proposal's panel) and `Tabs` (the Pending/Recent switch). Give
your own component for a role, and every element of that role in every module uses it, with no other change:

```tsx
'use client';

import { ActionStatus } from '@noblecloak/react/action-status';
import { Approvals } from '@noblecloak/react/approvals';
import type { ApprovalsController } from '@noblecloak/react/approvals';
import { NcProvider } from '@noblecloak/react/slots';
import type { NcComponents } from '@noblecloak/react/slots';
import type { ButtonProps } from '@noblecloak/theme';

/** Your button: it drops the theme-only props, adds its class to the module's and passes the rest on. */
function MyButton({ variant, size, loading, disabled, className, ...props }: ButtonProps) {
  return (
    <button
      className={['my-button', className].filter(Boolean).join(' ')}
      disabled={disabled === true || loading === true}
      {...props}
    />
  );
}

const components: Partial<NcComponents> = { Button: MyButton };

export function Inbox(props: {
  controller: ApprovalsController;
  approvalId: string;
  getToken: () => Promise<string>;
}) {
  return (
    <NcProvider components={components}>
      <Approvals controller={props.controller} />
      <ActionStatus
        approvalId={props.approvalId}
        baseUrl="https://govern.noblecloak.com"
        getToken={props.getToken}
      />
    </NcProvider>
  );
}
```

- Each component also takes a `components` prop of the same shape, like `labels`:
  `<Approvals components={{ Button: MyButton }} />`. The prop wins over an enclosing `NcProvider`, an inner
  provider over an outer one, and a role you leave out keeps the theme's primitive.
- A replacement receives the primitive's props (`MyButton` gets `ButtonProps`: the native button props, a `ref`
  among them, plus `variant`, `size` and `loading`) and must pass on the ones that make the module work: the
  `onClick`, `disabled`, `aria-*` attributes (`aria-pressed`, `aria-current`), the `ref`, which the module uses
  to move focus, and the `className`, which the module lays out the queue rows, the Pending/Recent toggles, the
  open request, a proposal's panel and the error blocks by (`nc-row`, `nc-toggle`, `nc-detail`, `nc-proposal`, `nc-error`, `nc-tabs`). Merge it
  with your own classes rather than replacing it, as `MyButton` does; the module's reset leaves an element
  carrying those classes to your rules (see "Embed it"). A replacement `Alert` must pass on `role`: the modules
  give every error block `role="alert"` themselves, so a replacement that spreads its props keeps the error
  announced.
  `defaultComponents` is the shipped map, to spread under a replacement or to wrap one.
- `useNc()` returns the map in force where it is called and `useSlot(name, fallback)` one role, so your own
  components can render the same replacements. Both are client-only, like the provider.
- `labels` is unchanged and separate: replacing a component never changes a string. When a part fails to
  render, its fallback message keeps the default words and the theme's own frame; its retry button is your
  `Button`, or the theme's when yours throws, so a failing replacement stays inside the module too.
- A replacement `Tabs` gets `onReselect` as well as `onValueChange`: call it when the pressed toggle is pressed
  again, which is how choosing "History" again reads that list again.
- `@noblecloak/react/slots` re-exports `@noblecloak/theme`'s provider, so a provider from either package reaches
  the modules: there is one context. The import line of the stylesheet is unchanged.

## Embed Permissions

`@noblecloak/react/permissions` reads the `/v1` policies family. Its hook learns what the service offers from
`GET /v1/capabilities` alone: without the `policies` family the component shows that policies are not offered here;
without `policies.author` it is read-only; without `policies.publish` drafts are shown with their version and no
Publish control.

```tsx
'use client';
import { Permissions, usePolicies } from '@noblecloak/react/permissions';

export function PolicyTable({ getToken }: { getToken: () => Promise<string> }) {
  const policies = usePolicies({
    baseUrl: 'https://govern.noblecloak.com',
    getToken,
    roles: [{ id: 'member' }, { id: 'admin', label: 'Administrators' }],
  });
  return <Permissions controller={policies} />;
}
```

- `usePolicies` returns the lists, the role × tool `matrix`, the drafts and whether authoring is on, plus
  `setCell`, `create`, `update(id, seen, write)`, `spendingUsage(id, cursor?)`, `publish(id, shown)`, `retire(id)`, `discardDraft(id, shown?)`, `editor(id)` and `simulation(id)`. `usePolicyEditor(policies, id)` and
  `usePolicySimulate(policies, id)` bind one policy's editor and dry run; `createPoliciesStore` is the store without
  React. `useEffectivePolicies(policies)` binds the effective view. The components are `Permissions`,
  `PolicyEditor`, `PolicySimulation`, `EffectiveAccess`, `PolicyRoundTrip` and `ModeLegend`; every word is in their `labels`, and every
  control renders through the slots.
- **Rules, approvers and exclusion** (revision 16). Where `policy_forms.tool_invocation.config_members` lists them, the
  editor offers `rules` (ordered; each rule is "when" conditions over the facts the policy's target tools declare, an
  outcome, and for an asking rule its own approvers; each reads as a sentence such as "If amount is greater than 5000,
  deny"), `approvers` (a role by key or a user by id, each optionally only when conditions hold) and `exclude`
  (the requester cannot approve their own call), and, once the policy has rules, labels the mode "When no rule matches". The editor warns, and does
  not block, when no outcome can ask the approvers, or when a condition names a fact no target tool declares (or a
  test that does not fit its type) and the policy targets `all` or a tool that is not registered yet, where the
  contract accepts it. What the contract refuses (a condition with no value, a list over its limit, approvers on a
  rule that does not ask, and, when every target is a registered tool, a fact a target does not declare or an order
  test on a fact that is not a number or count) is marked once a save is refused, and nothing is sent until it is
  fixed. A rules member the editor cannot read is left exactly
  as it is. `usePolicyEditor` returns `setRules`, `setApprovers` and `setExclude`; `checkRules` and the other helpers
  of `permissions-rules` are the same reading without React.
- **Approvals needed** (revision 19). Where `config_members` also lists `approvals_needed`, the editor shows a whole
  number from 1 to 10 (1 is the default and is left out of the policy) for the policy, under "Approvals needed", and
  for every rule that asks, beside that rule's approvers; a rule's sentence then ends ", 2 approvals needed" when the
  rule names approvers of its own and the count is above 1. A rule's count applies only when the rule names approvers of its own, and the editor warns, without
  blocking, when it names none. A rule that stops asking drops its count with its approvers. A count outside 1 to 10 is
  marked once a save is refused and nothing is sent; the service's own refusal (for example a count above the number of
  distinct named users) is shown beside the count it names. A count the editor cannot read is left as it is.
  `usePolicyEditor` returns `setApprovalsNeeded(count)` for the policy's count; a rule's count is set with
  `withRuleApprovalsNeeded` and `setRules`.
- **Approval routing.** Where `policy_forms` lists `approval_routing`, `Permissions` shows the organisation's break-glass
  setting (on unless a published `approval_routing` policy says otherwise). Changing it writes the next draft of
  the published `approval_routing` policy in force and publishes it (or creates and publishes one when none is
  published): `setApprovalRouting(breakGlass)`. It never writes over a pending draft somebody else wrote: it answers
  `draft_changed`, and that draft is then in the Drafts tray, to publish or discard first. The table of tools never
  marks it as a pending draft.
- **Limits** (contract revision 23). Where the service lists `policies.call_limits` or `policies.spending_limits`,
  `Permissions` has a "Limits" section: each limit with its state and one sentence that says what it does, the built-in
  ceiling on calls (`limits.call_ceiling`), whose "Change" starts an all-tools, by-the-minute limit for the
  organisation (while a published limit for everyone, on all tools by the minute, already replaces the ceiling, the
  row names it and has no "Change"), and, to an administrator, a form. The form asks calls or spending, who, each or together (spending,
  nothing chosen in advance), which tools, how much, what happens over it, the exceptions and a name, and its sentence
  changes as it is filled in. The time zone starts as the browser's. An amount is digits with an optional point and no
  more decimals than the currency has: a comma, a symbol or a space is refused, never read as another number. Before a
  publish, the published limits of the same kind that name some of the same callers and tools are listed (for
  spending, in the same currency; a role and a user are not matched: the policies do not say who holds a role). A published spending limit shows what is used and
  when it resets (`spendingUsage(id, cursor?)`); with `each`, the callers are read when they are opened, and a reader
  the service refuses is shown nothing of it. Tools that can move money and declare no `spend` are named; with
  `onOpenTool(tool)` each name is a button.
- **Who may connect or attach** (contract revision 23). Where the service lists `policies.availability`, a section of
  that name lists and writes `availability` policies the same way. One with an action other than `connect` or
  `attach`, or that names tools and does not cover `attach`, counts as holding something the module cannot read.
- **Writing those three kinds.** `create(write)` takes them, and `update(id, seen, write)` writes the next draft only
  while the newest version is still `seen`: otherwise it answers `draft_changed`, and the form keeps what was typed. A
  version that holds something the module cannot read, in its configuration or in whom or what it covers, the listed
  one or a pending draft, is shown as sent and is never edited or published from its section (`config_not_known`). Their drafts are listed in their own section (`limitDrafts`), never on the
  grid or in the Drafts tray. A form open in one of the sections stays as typed through `controller.refresh()`: the
  sections are hidden while it reads, and while a failed read shows its error. Without authoring the sections are
  read-only. A write the organisation's plan does not cover is refused with the service's reason, and authoring stays
  on. Where a feature is not listed, a policy of that
  kind is under "Other policies": a `call_limit` or `availability` one in words, a `spending` one as sent.
- **Policies it shows and does not write.** A policy under "Other policies" or in one of those sections says "not
  enforced: " and the tool for each tool the service says it does not enforce that policy on. A policy whose
  `authority` is not `organization`, such as a rule a person wrote for their own calls, is never on the grid or in the
  Drafts tray; if the service lists one it is under "Other policies". The policy editor opens such a policy, and a
  `call_limit`, `spending` or `availability` one, read-only, whoever reads it (`authoring.reason` is `not_editable`),
  and a save, a publish or a discard of a policy with another authority is refused without a request
  (`authority_not_editable`). A service may save a new policy that names its writer alone as that person's own rule,
  when they are no administrator: the module reports that as an error (`written_as_own_rule`, with the draft's id),
  never as a saved draft, and stops offering writes, as it does after a refusal with 403. The module does not ask for a
  person's own rules (`GET /v1/policies?authority=self`) and has no screen to write them.
- **The dry run** shows, for each considered policy, the rule that decided it or the facts the call did not carry, and
  the facts missing from the call overall. A person's own rule is marked "their own rule".
- A cell shows the published policy that governs the pair (mode, name, version, author), or "No policy" and that the
  deployment's default applies. What the five modes mean on the wire is in
  [The ladder](../../docs/the-ladder.md).
- **Host-supplied subject UI.** `renderSubjects` renders the host's own UI in the panel of policies for users, agents
  and groups, under its list, given `{ controller, entries, openPolicy }`; the module renders nothing of its own
  there, and what the host renders authors through the controller. `subjectLabel(subject)` gives a display name the
  module shows beside a subject's type and id (never instead of them) in that panel, the Suggested panel, the editor
  and the dry run; `PolicyEditor` and `PolicySimulation` take it too. Both are optional and the module calls no service for them.
- Import and export as Cedar or an AGT manifest: pass `roundTrip={{ formats, loadImporter? }}`, the converter
  `@noblecloak/policy-formats` loaded by your app (this package does not depend on it, so an app without the panel
  never bundles it). See [Importing and exporting tool policies](../../docs/policy-import-export.md).

Known limits:

- **Roles come from the host.** Columns are the `roles` you pass, the roles the policies name and, where the service
  lists principals, its roles; neither the reference mock nor every deployment lists roles.
- **Effective access** ("Effective access", `useEffectivePolicies`) is for administrators: it runs a dry run as each
  role and the organisation, which the service refuses to anyone else (after one refusal the view shows a note; a
  host that passes `readOnly` gets no view and no request). It names what set a cell only where the service
  advertises `policies.tightest_wins`. It needs a published policy to run the dry run against, and it runs at most
  four at once, for the rows on screen.
- **Retire and discard** need a service that advertises `policies.retire` (`authoring.canRetire`): a cell whose
  policy governs it alone offers "No policy (retire it)", the editor offers Retire and Discard draft, and the Drafts
  tray Discard, each after a confirm. Elsewhere the editor says the service does not offer them.
- **Paging.** Lists are read page by page through `meta.next`; a service that pages with another member is read as
  one page.
- **A pending draft** of a published policy is known only once read (opening the policy, or a cell or tray action).
- **Withdrawn tools** (`Tool.status: withdrawn`, contract revision 11) keep their row and their policies, marked
  "Withdrawn"; their cells write nothing, and a policy is edited as a whole in the editor. A status the module does
  not know is shown as sent and treated as not callable, as the contract asks. A policy target the tool
  list does not show is listed with its policy under "Policies this table cannot place", and the editor lists the
  targets the service says it does not enforce (`unenforced_targets`).

## Embed Connections

`@noblecloak/react/connections` reads the `/v1` connections family. Its hook learns what the service offers from
`GET /v1/capabilities` alone: without the `connections` family the component shows that connections are not available
here; without `connections.oauth` it offers no OAuth; without `connections.user_links` it shows no "my credential"
part; `connection_registration` and `connection_transports` narrow the form to the owner kinds and transports served.

```tsx
'use client';
import { Connections, useConnections } from '@noblecloak/react/connections';

export function ToolServers({ getToken }: { getToken: () => Promise<string> }) {
  const connections = useConnections({ baseUrl: 'https://govern.noblecloak.com', getToken });
  return <Connections controller={connections} />;
}
```

- `useConnections` returns the registrations, the capabilities it read, the registrations with a change in flight
  (`pending`) and whether the administrator's changes are offered, plus `create`, `rename`, `refresh(id)`,
  `remove(id)`, `rotateOrgCredential`, `link(id, { consent: true, token? })`, `unlink`, `revokeConsent`, `authorize`
  and `detail(id)`. `useConnection(connections, id)` binds one registration's registered tools and, after
  `discover()`, what its server offers now beside them. `createConnectionsStore` is the store without React. The
  components are `Connections` (the list, the form and the open registration), `ConnectionDetail` and
  `AddConnection`; every word is in their `labels`, and every control renders through the slots.
- **Tool facts** (revision 16). Where the service lists `tools.facts` and the caller may change the registration, the
  tools table has a Facts column and Edit facts on each registered tool: a table of name, path and type
  (`number`, `string`, `boolean` or `count`, the length of a list) with an optional description. Saving replaces the
  tool's whole map of facts (`updateToolFacts(toolId, facts | null)`, which sends `{ facts }` alone; none removes
  them), and a refusal that names a fact is shown at its row. A tool whose `facts` the module cannot read is not edited,
  since a save would replace what it could not show.
- **How a tool spends** (contract revision 23). Where the service lists `policies.spending_limits` and the caller is
  not known to be no administrator, the tools table has a Spending column, on any registration, that says whether the
  tool declares how it spends. Its Edit opens where the amount is, whether it is written in whole or minor units, and
  where the currency is or which it always is, with an example of what a call will count as ("`amount: 1250` will count
  as $12.50"). Minor units are read by ISO 4217: do not declare them for a tool whose provider counts a currency
  otherwise (Stripe does for MGA, ISK and UGX). `updateToolSpend(toolId, spend | null)` sends `{ spend }` alone;
  a 403 turns administration off, except `entitlement_required`, whose reason the editor shows. A `spend` the module cannot read is neither edited nor removed.
  A tool the deployment provides is not listed here; the Permissions module's limit form shows what it spends.
- **Reconnect.** The list offers Reconnect where the caller's credential is not in use (an OAuth authorization starts
  at once; a token or consent opens the registration), and an open registration offers authorizing again, replacing a
  token, linking again and giving consent again. `catalog` takes the host's presets (`ConnectionPreset`), each a tile
  that opens the form filled in with it; `AddConnection` takes one as `initial`.
- **Return handling.** `authorize` sends the browser to the authorization server through `onNavigate` (default
  `window.location.assign`) and asks it to come back to `returnTo` (default: the current page) with a nonce of its own
  added as `nc_state`, which it keeps in `sessionStorage`. On return, the store reads `nc_connection`, `nc_result` and
  `nc_error` once, keeps them as `lastReturn` only when the nonce and the registration match the authorization this
  browser started and the registration is in the list, and takes any of them out of the address. The component says
  the result in its own words; it never shows text from the address. This relies on the service keeping the query of
  `returnTo` when it adds the `nc_*` parameters; where it does not, the authorization still completes and no result is
  shown.
- **No credential** is shown or kept: tokens are typed into write-only fields and sent once, and a person sees only
  their own link. What connections are, owner and visibility, the tiers and why OAuth leaves the page are in
  [Connections](../../docs/connections.md).

Known limits:

- **Who is an administrator** is learned from the service: the module offers the administrator's changes until a
  change is refused with 403, then stops offering them (a plan's refusal of a tool's `spend`,
  `entitlement_required`, is not counted). Pass `readOnly` when the app already knows.
- **No roster.** Who has linked a credential is not shown, administrators included; the contract has no such read.
- **Approvals blocked on a link** (`Approval.blocked_on`) are not shown here; that belongs to the Approvals module.

## Client-only entries

`@noblecloak/react/approvals`, `@noblecloak/react/action-status`, `@noblecloak/react/auth`, `@noblecloak/react/slots`, `@noblecloak/react/permissions` and `@noblecloak/react/connections` start with a `'use client'` directive, so
under the Next.js App Router everything they export, `MODULE_ID` and `AuthError` included, is a client
reference in a server component. A server component cannot read `MODULE_ID` as a string or test
`instanceof AuthError`; do that in a client component. The other entries have no directive.

## Example

`examples/next-app` in this repository is a complete Next.js App Router app that embeds the Approvals,
Permissions and Connections modules, signs in
and carries a content-security policy. It also runs against the reference mock server with no sign-in
service. Its README has the steps.

## License

Apache-2.0; see the repository `LICENSE` and `NOTICE`.
