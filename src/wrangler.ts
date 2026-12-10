import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Unstable_Config } from "wrangler";
import { GENERATED_HEADER, type ConfigWriter } from "./generator";

export class WranglerConfigWriter implements ConfigWriter {
  write(config: Partial<Unstable_Config>): void {
    writeFileSync(resolve("wrangler.jsonc"), GENERATED_HEADER + JSON.stringify(config, null, 2), "utf-8");
  }
}
