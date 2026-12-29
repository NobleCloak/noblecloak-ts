---
'@noblecloak/spec': patch
---

`startMock` no longer loses its port to another process while it starts: it listens first and keeps the port it is given. When the port asked for is taken, it now rejects with the listen error instead of never settling.
