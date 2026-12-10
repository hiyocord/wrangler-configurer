import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const publisher = join(repo, "scripts/publish-changesets.sh");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "changesets-dual-publish-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
  const version = "1.1.0";
  const name = "@hiyocord/wrangler-configurer";
  for (const dir of ["bin", "dist", ".changeset"]) mkdirSync(join(cwd, dir));
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ name, version, packageManager: "npm@11.21.3" }));
  writeFileSync(join(cwd, "package-lock.json"), JSON.stringify({ name, version, lockfileVersion: 3, packages: { "": { name, version } } }));
  writeFileSync(join(cwd, "dist/cli.mjs"), "// fixture\n");
  writeFileSync(join(cwd, ".changeset/config.json"), JSON.stringify({ access: "public", baseBranch: "master" }));
  const output = join(cwd, "output.ndjson");
  const log = join(cwd, "publishes.log");
  writeFileSync(join(cwd, "bin/npm"), `#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const [cmd] = process.argv.slice(2);
if (cmd === '--version' || cmd === '-v') { console.log('11.21.3'); process.exit(0); }
const host = new URL(process.env.npm_config_registry).hostname;
assert.ok(['npm.pkg.github.com', 'registry.npmjs.org'].includes(host));
assert.equal(process.env.GITHUB_TOKEN, undefined);
assert.equal(process.env.NPMJS_TOKEN, undefined);
assert.equal(process.env.NPM_TOKEN, undefined);
assert.equal(process.env.NPM_ID_TOKEN, undefined);
assert.equal(process.env.CHANGESETS_OUTPUT, undefined);
const config = fs.readFileSync(process.env.npm_config_userconfig, 'utf8');
assert.ok(config.startsWith('@hiyocord:registry=https://' + host + '/\\n'));
if (host === 'npm.pkg.github.com') {
  assert.equal(process.env.NODE_AUTH_TOKEN, 'github-test');
  assert.ok(config.includes('//' + host + '/:_authToken=' + '$' + '{NODE_AUTH_TOKEN}'));
  assert.equal(process.env.ACTIONS_ID_TOKEN_REQUEST_URL, undefined);
  assert.equal(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, undefined);
} else {
  assert.equal(process.env.NODE_AUTH_TOKEN, undefined);
  assert.ok(!config.includes('_authToken'));
  assert.equal(process.env.ACTIONS_ID_TOKEN_REQUEST_URL, 'https://oidc.invalid');
  assert.equal(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, 'oidc-test');
}
const state = join(process.cwd(), host + '.published');
if (cmd === 'info') {
  const versions = fs.existsSync(state) ? ['1.0.1', '1.1.0'] : ['1.0.1'];
  console.log(JSON.stringify({ versions, 'dist-tags': { latest: versions.at(-1) } }));
} else if (cmd === 'publish') {
  assert.equal(fs.existsSync(state), false, 'do not republish an existing registry version');
  assert.equal(process.argv.includes('--access'), true);
  fs.appendFileSync('${log.replaceAll("'", "\\'")}', host + '\\n');
  if (host === process.env.TEST_FAIL_REGISTRY) {
    console.log(JSON.stringify({ error: { code: 'E404', summary: 'mock npmjs publish rejection' } }));
    process.exit(1);
  }
  fs.writeFileSync(state, '1.1.0');
  console.log('{}');
} else {
  throw Error('Unexpected npm subcommand: ' + cmd);
}
`, { mode: 0o755 });
  git("init", "-q", "-b", "master");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("add", "package.json", "package-lock.json", ".changeset/config.json", "dist/cli.mjs");
  git("commit", "-qm", "Version Packages");
  return {
    run(fail = "", oidc = true) {
      return spawnSync("bash", [publisher], { cwd, encoding: "utf-8", timeout: 30_000, env: {
        ...process.env, PATH: [join(cwd, "bin"), join(repo, "node_modules/.bin"), process.env.PATH].join(delimiter),
        GITHUB_TOKEN: "github-test",
        NPMJS_TOKEN: "legacy-npmjs-test", NPM_TOKEN: "legacy-npm-test", NPM_ID_TOKEN: "ambient-oidc", NODE_AUTH_TOKEN: "ambient-token",
        ACTIONS_ID_TOKEN_REQUEST_URL: oidc ? "https://oidc.invalid" : "",
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: oidc ? "oidc-test" : "",
        CHANGESETS_OUTPUT: output,
        TEST_FAIL_REGISTRY: fail, NPM_CONFIG_OFFLINE: "true",
      } });
    },
    tags: () => git("tag", "--list"),
    published: () => existsSync(log) ? readFileSync(log, "utf-8").trim().split("\n") : [],
    events: () => existsSync(output) ? readFileSync(output, "utf-8").trim().split("\n").filter(Boolean).map(JSON.parse) : [],
  };
}

test("publishes to both registries before Changesets emits the tag event", t => {
  const f = fixture(t);
  const first = f.run();
  assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`);
  assert.deepEqual(f.published(), ["npm.pkg.github.com", "registry.npmjs.org"]);
  assert.equal(f.tags(), "v1.1.0");
  assert.deepEqual(f.events(), [{ type: "git-tag", tag: "v1.1.0", packageName: "@hiyocord/wrangler-configurer" }]);
  const retry = f.run();
  assert.equal(retry.status, 0, `${retry.stdout}\n${retry.stderr}`);
  assert.equal(f.published().length, 2);
  assert.equal(f.events().length, 1);
});

test("partial failure leaves no tag and retry publishes only the missing copy", t => {
  const f = fixture(t);
  const failed = f.run("registry.npmjs.org");
  assert.equal(failed.status, 1, `${failed.stdout}\n${failed.stderr}`);
  assert.match(failed.stdout + failed.stderr, /mock npmjs publish rejection/);
  assert.equal(f.tags(), "");
  assert.deepEqual(f.events(), []);
  const retry = f.run();
  assert.equal(retry.status, 0, `${retry.stdout}\n${retry.stderr}`);
  assert.deepEqual(f.published(), ["npm.pkg.github.com", "registry.npmjs.org", "registry.npmjs.org"]);
  assert.equal(f.tags(), "v1.1.0");
  assert.equal(f.events().length, 1);
});


test("missing OIDC permissions fail before either registry is published", t => {
  const f = fixture(t);
  const result = f.run("", false);
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Trusted Publishing requires GitHub Actions with id-token: write/);
  assert.deepEqual(f.published(), []);
  assert.deepEqual(f.events(), []);
});
