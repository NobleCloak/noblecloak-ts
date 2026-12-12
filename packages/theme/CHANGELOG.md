# @noblecloak/theme

## 0.2.0

### Minor Changes

- d010eab: Approvals as three tabs of full-width summary cards.

  `@noblecloak/react`: `<Approvals />` shows "Waiting for me", "Waiting on others" and "History". A card loads as it scrolls into view and shows the sentence and the call's content as fields (keys exactly as written, quoted unless a plain identifier), with Approve and Deny on the card under the whole-call rule: offered only when the fields show the whole call, and enabled while the card's own read is loaded and pending. "Show details" gives a plain-language explanation and "Show the raw approval" the ids and digest. The controller gains, all optional, `details`, `readCard`, `releaseCard`, `retryCard`, `others`, `loadOthers` and `loadMoreOthers`; a local `approval_conflict` (`local: true`) means this request changed, so reload it. The `ApprovalsStore` type (exported from `@noblecloak/react/approvals`) gains `readCard`, `releaseCard` and `retryCard` as required members: a host that implements or mocks that type must add them (the controller's stay optional). `detail` is now the focused card: a card becomes it when the person reads its full message, shows its details or starts a decision on it, and a listed card that is the open detail offers Close (`closeDetail`). New label keys: `tabMine`, `tabOthers`, `tabHistory`, `tabCount`, `tabCountMore`, `others*`, `card*`, `details*`, `raw*`, `focusedClose` and `pillLevel`; `tabPending` and `tabRecent` stay but are no longer shown. The request's sentence now reads from `rowTitleAction` and `rowTitleActionNoSource`, naming an unnamed requester with `whoSomeone` or `whoService`; `rowTitleTool` remains only for a tool that cannot be put in words, so a host that translated `rowTitleTool` should translate these four keys too.

  `@noblecloak/theme`: new optional inputs `--nc-shadow`, `--nc-card-radius` and `--nc-card-border`, which `Card` and the approval cards read; they default to a soft shadow, `--nc-radius` and `--nc-border`. Every `Card` now has a faint shadow by default; set `--nc-shadow: none` to keep the old flat look.

## 0.1.4

### Patch Changes

- 6d265a1: `DialogDescription` wraps a long unbroken word (`overflow-wrap: anywhere`), so a long tool reference in a confirm dialog stays inside it.

## 0.1.3

### Patch Changes

- 8f8f11e: README only: every package README now has an Install section, a usage section (Quickstart, Usage or Use) and a License section. `@noblecloak/cards` and `@noblecloak/setup-steps` gain Install; `@noblecloak/cli` and `@noblecloak/react` gain Quickstart; `@noblecloak/policy-formats` and `@noblecloak/theme` gain Usage; `@noblecloak/react` and `@noblecloak/theme` state the licence under a License heading. No code changes.

## 0.1.2

### Patch Changes

- First release on the public npm registry. No code change: the versions step past the ones published to the organisation's package registry so that the public release is strictly newer.

## 0.1.1

### Patch Changes

- a3fe662: `Dialog` reports a close the browser forces (Chromium's cancel that cannot be prevented, after repeated Escapes) from that cancel, instead of waiting for the close event the browser dispatches in a later task. `ConfirmDialog` no longer draws a confirm failure that lands in between into the closed dialog; the failure still reaches `onError` (noblecloak-ui#57). The close is reported once, not again on its close event.

## 0.1.0

### Minor Changes

- b8f48d4: `@noblecloak/react`: bring your own components. `Approvals`, `ApprovalRequest` and `ActionStatus` now render their controls and panels with `@noblecloak/theme`'s primitives (`Button` for every button, the queue rows and the Pending/Recent toggles included; `Checkbox`, `Textarea`, `Alert`, `Card`, `Tabs`). A new client subpath, `@noblecloak/react/slots`, exports `NcProvider` (also `NcComponentsProvider`), `useNc`, `useSlot`, `defaultComponents` and the `NcComponents` type; each component also takes a `components` prop shaped like `labels`. A replaced `Button` replaces every button of every module, and `labels` is unchanged. `@noblecloak/theme` is now a dependency (one slot context for a builder's provider and the modules) and publishes in the same release. `styles.css` inlines the theme's primitive styles after its tokens (still one file, no import), so the look of the controls changes to the theme's, their focus ring included (the theme's 2px ring in `--nc-ring`, which falls back to the accent, where the module drew a 3px accent ring; the detail heading keeps the module's); the module's own plain elements are reset inside `.nc-root` so a host's element rules do not reach them; `code` and the call's JSON use `--nc-font-mono`. The import line and the eight `--nc-*` inputs are unchanged, and the theme's further `--nc-*` names now re-theme the modules too.

  `@noblecloak/theme`: `Tabs` toggles and the `DataTable` sort header render through the `Button` slot (their look is unchanged), `Tabs` takes `onReselect`, called when the pressed item is pressed again (the module uses it so choosing Recent again still re-reads it), `NcComponentsContext` and `useSlot` are exported, `components.css` is exported on its own, the entry carries `'use client'` (it calls `createContext`, which a React Server Component cannot import), and `NcComponentsProvider` keeps its merged map while its `components` and the enclosing map are unchanged, so consumers below it do not re-render with its parent.

- a356619: First content: the token contract and twenty primitives for builders who bring no design system. `index.css` (tokens and primitive styles, scoped to `.nc-root`, no import, no reset of the host page, no web font), `tokens.css`, `tokens.json` and an opt-in `fonts.css`. The tokens keep the eight `--nc-*` names `@noblecloak/react` reads and add `--nc-accent-fg`, `--nc-danger-fg`, `--nc-surface`, `--nc-subtle`, `--nc-success`, `--nc-warning`, `--nc-font-mono` and `--nc-ring`. Primitives on native elements: Button, Textarea, Checkbox, Alert, Tabs, Card, Input, Label, Select, Switch, Badge, Dialog, ConfirmDialog, DataTable, Pagination, EmptyState, Skeleton, Spinner, Tooltip, Avatar and Separator, with a11y helpers. `NcComponents`, `defaultComponents` and `NcComponentsProvider` replace a primitive everywhere it renders.
