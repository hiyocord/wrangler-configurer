---
"@hiyocord/wrangler-configurer": minor
---

Add `--format cf` to generate `cloudflare.config.ts` for the Cloudflare CLI and Vite plugin v2. The default output remains `wrangler.jsonc`. Both formats use the same `VITE_WRANGLER_ARGS` overrides, and `--worker-name` prints the resolved Worker name without writing a file.
