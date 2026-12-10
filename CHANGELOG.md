# @hiyocord/wrangler-configurer

## 1.1.0

### Minor Changes

- [#89](https://github.com/hiyocord/wrangler-configurer/pull/89) [`44bfdfd`](https://github.com/hiyocord/wrangler-configurer/commit/44bfdfd2e70fcae3739cd97fe287cfee066c0fdd) Thanks [@kurages](https://github.com/kurages)! - Add `--format cf` to generate `cloudflare.config.ts` for the Cloudflare CLI and Vite plugin v2. When no format is specified, select it from the installed project dependencies, falling back to `wrangler.jsonc` for projects without a compatible `cf` installation. Use `--format` to override detection. Both formats use the same `VITE_WRANGLER_ARGS` overrides, and `--worker-name` prints the resolved Worker name without writing a file.
