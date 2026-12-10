import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.mjs", import.meta.url));
const params = {
  name: "test-worker",
  main: "./src/index.ts",
  compatibility_date: "2025-10-08",
  compatibility_flags: ["nodejs_compat"],
  workers_dev: false,
  preview_urls: true,
  observability: { enabled: true, logs: { invocation_logs: true, head_sampling_rate: 1 } },
  upload_source_maps: true,
};

function fixture(t, config = params) {
  const cwd = mkdtempSync(join(tmpdir(), "wrangler-configurer-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (name, contents) => writeFileSync(join(cwd, name), contents);
  write("wrangler.config.ts", `export default { params: ${JSON.stringify(config)} };`);
  return {
    cwd, write,
    read: name => readFileSync(join(cwd, name), "utf-8"),
    exists: name => existsSync(join(cwd, name)),
    run(args = [], overrides = "") {
      return spawnSync(process.execPath, [cli, ...args], {
        cwd, encoding: "utf-8", env: { ...process.env, VITE_WRANGLER_ARGS: overrides },
      });
    },
  };
}

test("default and explicit Wrangler mode preserve the existing JSONC and merge behavior", t => {
  const f = fixture(t);
  const overrides = JSON.stringify({ name: "override", compatibility_flags: ["nodejs_compat_v2"],
    observability: { logs: { head_sampling_rate: 0.25, invocation_logs: null } } });
  assert.equal(f.run([], overrides).status, 0);
  const initial = f.read("wrangler.jsonc");
  assert.match(initial, /^\/\/ This file is auto-generated/);
  assert.deepEqual(JSON.parse(initial.split("\n").slice(2).join("\n")), {
    ...params, name: "override", compatibility_flags: ["nodejs_compat_v2"],
    observability: { enabled: true, logs: { invocation_logs: true, head_sampling_rate: 0.25 } },
  });
  assert.equal(f.run(["--format", "wrangler"], overrides).status, 0);
  assert.equal(f.read("wrangler.jsonc"), initial);
  assert.equal(f.exists("cloudflare.config.ts"), false);
});

test("cf mode emits a loadable config for Workers and Nexus settings", async t => {
  const f = fixture(t, { ...params, vars: { LABEL: "example", OPTIONS: { active: true } },
    kv_namespaces: [{ binding: "KV", id: "default-id" }],
    routes: [{ pattern: "example.com", zone_name: "example.com", custom_domain: true },
      { pattern: "api.example.com/*", zone_name: "example.com" }],
  });
  // Stand in for the public builders so unit tests do not install or invoke either deployment CLI.
  mkdirSync(join(f.cwd, "node_modules/cf"), { recursive: true });
  f.write("node_modules/cf/package.json", '{"type":"module","exports":{"./config":"./config.js"}}');
  f.write("node_modules/cf/config.js", `
    export const defineConfig = x => x;
    export const bindings = {
      text: value => ({ type: "text", value }), json: value => ({ type: "json", value }),
      kv: options => ({ type: "kv", ...options }),
    };
    export const triggers = { fetch: options => ({ type: "fetch", ...options }) };`);
  const overrides = '{"name":"overridden","kv_namespaces":[{"binding":"KV","id":"override-id"}]}';
  const first = f.run(["--format", "cf"], overrides);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stderr, /build\.sourcemap/);
  assert.equal(f.exists("wrangler.jsonc"), false);
  const source = f.read("cloudflare.config.ts");
  const { default: config } = await import(pathToFileURL(join(f.cwd, "cloudflare.config.ts")).href);
  assert.deepEqual(config.worker, {
    name: "overridden", entrypoint: params.main, compatibilityDate: params.compatibility_date,
    compatibilityFlags: params.compatibility_flags, workersDev: false, previewUrls: true,
    observability: { enabled: true, logs: { invocationLogs: true, headSamplingRate: 1 } },
    domains: ["example.com"], triggers: [{ type: "fetch", pattern: "api.example.com/*", zone: "example.com" }],
    env: { LABEL: { type: "text", value: "example" }, OPTIONS: { type: "json", value: { active: true } },
      KV: { type: "kv", id: "override-id" } },
  });
  assert.equal(f.run(["--format", "cf"], overrides).status, 0);
  assert.equal(f.read("cloudflare.config.ts"), source);
});

test("worker-name returns the merged name and does not generate config", t => {
  const f = fixture(t);
  const result = f.run(["--worker-name"], '{"name":"other-worker"}');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "other-worker");
  assert.equal(f.exists("wrangler.jsonc"), false);
  assert.equal(f.exists("cloudflare.config.ts"), false);
});

test("cf mode rejects unsupported settings without writing a partial file", t => {
  const f = fixture(t, { ...params, durable_objects: { bindings: [] } });
  const result = f.run(["--format", "cf"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Cannot convert durable_objects/);
  assert.equal(f.exists("cloudflare.config.ts"), false);
  assert.equal(f.run().status, 0);
});

test("cf mode does not replace a hand-written config", t => {
  const f = fixture(t);
  f.write("cloudflare.config.ts", "export default {};");
  const result = f.run(["--format", "cf"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Refusing to overwrite/);
  assert.equal(f.read("cloudflare.config.ts"), "export default {};");
});

test("invalid format and malformed overrides fail before writing", t => {
  const f = fixture(t);
  assert.match(f.run(["--format", "other"]).stderr, /must be wrangler or cf/);
  assert.match(f.run([], "[]").stderr, /must be a JSON object/);
  assert.equal(f.exists("wrangler.jsonc"), false);
});

test("auto-selects a compatible cf install and honors explicit overrides", t => {
  const f = fixture(t);
  mkdirSync(join(f.cwd, "node_modules/cf"), { recursive: true });
  f.write("node_modules/cf/package.json", '{"exports":{"./package.json":"./package.json","./config":"./config.js"}}');
  assert.equal(f.run().status, 0);
  assert.equal(f.exists("cloudflare.config.ts"), true);
  assert.equal(f.exists("wrangler.jsonc"), false);
  assert.equal(f.run(["--format", "wrangler"]).status, 0);
  assert.equal(f.exists("wrangler.jsonc"), true);
});

test("hoisted cf respects the closest workspace dependency declaration", t => {
  const f = fixture(t);
  mkdirSync(join(f.cwd, "node_modules/cf"), { recursive: true });
  f.write("node_modules/cf/package.json", '{"exports":{"./package.json":"./package.json","./config":"./config.js"}}');
  f.write("package.json", '{"devDependencies":{"cf":"^1.0.0"}}');
  const child = join(f.cwd, "packages/worker");
  mkdirSync(child, { recursive: true });
  f.write("packages/worker/wrangler.config.ts", `export default { params: ${JSON.stringify(params)} };`);
  const run = () => spawnSync(process.execPath, [cli], {
    cwd: child, encoding: "utf-8", env: { ...process.env, VITE_WRANGLER_ARGS: "" },
  });
  f.write("packages/worker/package.json", '{"devDependencies":{"wrangler":"^4.43.0"}}');
  assert.equal(run().status, 0);
  assert.equal(f.exists("packages/worker/wrangler.jsonc"), true);
  assert.equal(f.exists("packages/worker/cloudflare.config.ts"), false);
  f.write("packages/worker/package.json", '{}');
  assert.equal(run().status, 0);
  assert.equal(f.exists("packages/worker/cloudflare.config.ts"), true);
});
