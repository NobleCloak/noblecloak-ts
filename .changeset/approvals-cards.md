---
'@noblecloak/react': minor
'@noblecloak/theme': minor
---

Approvals as three tabs of full-width summary cards.

`@noblecloak/react`: `<Approvals />` shows "Waiting for me", "Waiting on others" and "History". A card loads as it scrolls into view and shows the sentence and the call's content as fields (keys exactly as written, quoted unless a plain identifier), with Approve and Deny on the card under the whole-call rule: offered only when the fields show the whole call, and enabled while the card's own read is loaded and pending. "Show details" gives a plain-language explanation and "Show the raw approval" the ids and digest. The controller gains, all optional, `details`, `readCard`, `releaseCard`, `retryCard`, `others`, `loadOthers` and `loadMoreOthers`; a local `approval_conflict` (`local: true`) means this request changed, so reload it. New label keys: `tabMine`, `tabOthers`, `tabHistory`, `tabCount`, `tabCountMore`, `others*`, `card*`, `details*`, `raw*` and `focusedClose`; `tabPending` and `tabRecent` stay but are no longer shown.

`@noblecloak/theme`: new optional inputs `--nc-shadow`, `--nc-card-radius` and `--nc-card-border`, which `Card` and the approval cards read; they default to a soft shadow, `--nc-radius` and `--nc-border`. Every `Card` now has a faint shadow by default; set `--nc-shadow: none` to keep the old flat look.
