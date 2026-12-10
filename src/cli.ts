#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { resolveConfig, workerName, type ConfigWriter } from "./generator";
import { detectFormat, type Format } from "./format";
import { CloudflareConfigWriter } from "./cloudflare";
import { WranglerConfigWriter } from "./wrangler";

const writers: Record<Format, ConfigWriter> = {
  cf: new CloudflareConfigWriter(),
  wrangler: new WranglerConfigWriter(),
};

const usage = `Usage: wrangler-configurer [--format wrangler|cf] [--worker-name]
  --format wrangler  Generate wrangler.jsonc
  --format cf        Generate cloudflare.config.ts for cf and Vite plugin v2
  --worker-name      Print the resolved Worker name without writing files
Without --format, detect the format from the installed project dependencies.`;

async function run() {
  const { values } = parseArgs({ options: {
    format: { type: "string" },
    "worker-name": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (values.format !== undefined && values.format !== "wrangler" && values.format !== "cf") {
    throw new Error("--format must be wrangler or cf");
  }

  const configPath = resolve("wrangler.config.ts");
  const module = await import(pathToFileURL(configPath).href);
  const config = resolveConfig((module.default ?? module).params);
  if (values["worker-name"]) {
    console.log(workerName(config));
  } else {
    writers[values.format ?? detectFormat()].write(config);
  }
}

run().catch((err: unknown) => {
  console.error(`wrangler-configurer: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
