---
"extract-raw-preview": minor
---

Support edge runtimes: the `workerd` (Cloudflare Workers), `edge-light` (Vercel Edge, Next.js edge routes), and `worker` export conditions now resolve to the bytes-only browser build instead of the Node entry that imports `node:fs`.
