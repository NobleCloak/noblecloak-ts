---
'@noblecloak/cli': minor
---

Add `noblecloak edge-issuer list|add|remove`: an organisation administrator registers the identity provider issuer
whose people an edge proxy may request approvals for. The commands sign in for `edge_issuers:manage` only, and
`--issuer` is sent exactly as typed.

`sp create`, `sp rotate` and `sp revoke` now also say that the change may have been applied, and how to check, when a
gateway answers 502, 503 or 504 or a success answer cannot be read. `sp revoke` now exits 1,
not 0, for a success answer whose `data` is null. Other exit codes are unchanged.
