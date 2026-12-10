import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

export type Format = "wrangler" | "cf";

export function detectFormat(cwd = process.cwd()): Format {
  // Resolve from the consumer, not from this package (which has a Wrangler peer).
  const require = createRequire(join(resolve(cwd), "package.json"));
  let cf: { exports?: Record<string, unknown> };
  try {
    cf = require("cf/package.json");
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    if (code === "MODULE_NOT_FOUND" || code === "ERR_PACKAGE_PATH_NOT_EXPORTED") return "wrangler";
    throw err;
  }
  if (!cf.exports?.["./config"]) return "wrangler";

  // Prefer the nearest explicit tool choice in workspace projects. A hoisted
  // cf install must not override a package that declares only Wrangler.
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    try {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8"));
      const has = (name: Format) => ["dependencies", "devDependencies", "optionalDependencies"]
        .some(field => Object.hasOwn(manifest[field] ?? {}, name));
      if (has("cf")) return "cf";
      if (has("wrangler")) return "wrangler";
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    if (dir === dirname(dir)) return "cf";
  }
}
