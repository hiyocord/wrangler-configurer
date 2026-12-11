import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "wrangler-configurer-integration-"));
const npmCli = process.env.npm_execpath;
let tarball;

function npm(args, cwd, env = process.env) {
  return execFileSync(npmCli ? process.execPath : "npm", npmCli ? [npmCli, ...args] : args, {
    cwd, env, encoding: "utf-8", timeout: 180_000, stdio: ["ignore", "pipe", "inherit"],
  });
}

before(() => {
  const [pkg] = JSON.parse(npm(["pack", "--json", "--ignore-scripts", "--pack-destination", temp], repo));
  tarball = join(temp, pkg.filename);
});
after(() => rmSync(temp, { recursive: true, force: true }));

function fixture(kind, dependencies) {
  const cwd = join(temp, kind);
  mkdirSync(cwd);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => (
    !/^(CLOUDFLARE_|CF_API_|WRANGLER_)/i.test(key)
  )));
  Object.assign(env, {
    CLOUDFLARE_HOME: join(cwd, ".cloudflare-home"),
    XDG_CONFIG_HOME: join(cwd, ".config"),
    WRANGLER_SEND_METRICS: "false",
    VITE_WRANGLER_ARGS: JSON.stringify({ name: `${kind}-integration`, vars: { LABEL: kind } }),
  });
  const write = (path, contents) => writeFileSync(join(cwd, path), contents);
  const read = path => readFileSync(join(cwd, path), "utf-8");
  const exists = path => existsSync(join(cwd, path));
  write("package.json", JSON.stringify({ name: `${kind}-fixture`, private: true, type: "module" }));
  write("wrangler.config.ts", `export default { params: {
    name: "base-name",
    main: "./worker.ts",
    compatibility_date: "2025-10-08",
    vars: { LABEL: "base-label" },
  } };`);
  write("worker.ts", 'export default { fetch() { return new Response("ok"); } };');
  npm(["install", "--no-audit", "--no-fund", "--save-dev", tarball, ...dependencies], cwd, env);
  const exec = (...args) => npm(["exec", "--offline", "--", ...args], cwd, env);
  return { write, read, exists, exec };
}

test("minimum supported Wrangler consumes automatically generated wrangler.jsonc", () => {
  const f = fixture("wrangler", ["wrangler@4.0.0"]);
  assert.equal(f.exists("node_modules/cf"), false, "the optional cf peer must not be installed");
  f.exec("wrangler-configurer");
  assert.equal(f.exists("cloudflare.config.ts"), false);
  const config = JSON.parse(f.read("wrangler.jsonc").split("\n").slice(2).join("\n"));
  assert.equal(config.name, "wrangler-integration");
  assert.equal(config.vars.LABEL, "wrangler");
  const output = f.exec("wrangler", "deploy", "--dry-run", "--outdir", "dry-run");
  assert.match(output, /--dry-run: exiting now/);
  assert.ok(f.exists("dry-run/worker.js"));
});

test("installed cf and Vite plugin v2 consume automatically generated cloudflare.config.ts", () => {
  const f = fixture("cf", ["cf@1.0.0", "vite@8.4.2", "@cloudflare/vite-plugin@2.0.1"]);
  f.write("vite.config.ts", `import { cloudflare } from "@cloudflare/vite-plugin";
    export default { plugins: [cloudflare()] };`);
  f.exec("wrangler-configurer");
  assert.ok(f.exists("cloudflare.config.ts"));
  assert.equal(f.exists("wrangler.jsonc"), false);
  f.exec("cf", "build");
  const workerPath = ".cloudflare/output/v1/workers/default";
  const config = JSON.parse(f.read(`${workerPath}/worker.config.json`));
  assert.equal(config.name, "cf-integration");
  assert.equal(config.env.LABEL.value, "cf");
  assert.ok(f.exists(`${workerPath}/bundle/index.js`));
});
