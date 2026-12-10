#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { generate, resolveConfig, workerName } from "./generator";

const usage = `Usage: wrangler-configurer [--format wrangler|cf] [--worker-name]
  --format wrangler  Generate wrangler.jsonc (default)
  --format cf        Generate cloudflare.config.ts for cf and Vite plugin v2
  --worker-name      Print the resolved Worker name without writing files`;

async function run() {
  const { values } = parseArgs({ options: {
    format: { type: "string", default: "wrangler" },
    "worker-name": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (values.format !== "wrangler" && values.format !== "cf") {
    throw new Error("--format must be wrangler or cf");
  }

  const configPath = resolve("wrangler.config.ts");
  const module = await import(pathToFileURL(configPath).href);
  const config = resolveConfig((module.default ?? module).params);
  if (values["worker-name"]) {
    console.log(workerName(config));
  } else {
    generate(config, values.format);
  }
}

run().catch((err: unknown) => {
  console.error(`wrangler-configurer: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
