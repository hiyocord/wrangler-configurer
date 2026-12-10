import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { GENERATED_HEADER, type ConfigWriter } from "./generator";
import type { Unstable_Config } from "wrangler";

type Fields = Record<string, unknown>;

const workerFields = {
  name: "name",
  main: "entrypoint",
  compatibility_date: "compatibilityDate",
  compatibility_flags: "compatibilityFlags",
  workers_dev: "workersDev",
  preview_urls: "previewUrls",
} as const;
const camelCase = (key: string) => key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const unsupported = (field: string): never => {
  throw new Error(`Cannot convert ${field} to cloudflare.config.ts; use Wrangler or migrate this setting explicitly`);
};

function object(value: unknown, field: string): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${field} must be an object`);
  }
  return value as Fields;
}

function checkKeys(value: Fields, allowed: readonly string[], prefix = "") {
  for (const key of Object.keys(value)) {
    if (value[key] !== undefined && !allowed.includes(key)) unsupported(`${prefix}${key}`);
  }
}

function observability(value: unknown): Fields {
  const fields = object(value, "observability");
  checkKeys(fields, ["enabled", "head_sampling_rate", "logs", "traces"], "observability.");
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => {
    if (value === undefined || (key !== "logs" && key !== "traces")) return [camelCase(key), value];
    const section = object(value, `observability.${key}`);
    const allowed = ["enabled", "head_sampling_rate", "persist", "destinations"];
    if (key === "logs") allowed.push("invocation_logs");
    checkKeys(section, allowed, `observability.${key}.`);
    return [key, Object.fromEntries(Object.entries(section).map(([key, value]) => [camelCase(key), value]))];
  }));
}

function renderCloudflareConfig(config: Partial<Unstable_Config>): string {
  checkKeys(config, [
    ...Object.keys(workerFields), "account_id", "observability", "vars", "kv_namespaces",
    "route", "routes", "upload_source_maps", "$schema",
  ]);
  if (typeof config.name !== "string" || !config.name.trim()) throw new Error("A Worker name is required");
  if (typeof config.compatibility_date !== "string" || !config.compatibility_date.trim()) {
    throw new Error("compatibility_date is required for cf");
  }
  if (config.route !== undefined && config.routes !== undefined) throw new Error("Use route or routes, not both");

  const worker: Fields = {};
  for (const from of Object.keys(workerFields) as (keyof typeof workerFields)[]) {
    if (config[from] !== undefined) worker[workerFields[from]] = config[from];
  }
  if (config.observability !== undefined) worker.observability = observability(config.observability);

  const env = new Map<string, string>();
  const addBinding = (name: string, expression: string) => {
    if (env.has(name)) throw new Error(`Duplicate binding: ${name}`);
    env.set(name, expression);
  };
  for (const [name, value] of Object.entries(config.vars ?? {})) {
    if (typeof value === "string") {
      addBinding(name, `bindings.text(${JSON.stringify(value)})`);
    } else {
      // Preserve literal JSON keys (including __proto__) instead of emitting an object initializer.
      const json = JSON.stringify(value);
      if (json === undefined) throw new Error(`vars.${name} must be JSON-serializable`);
      addBinding(name, `bindings.json(JSON.parse(${JSON.stringify(json)}))`);
    }
  }
  for (const [index, value] of (config.kv_namespaces ?? []).entries()) {
    const key = `kv_namespaces[${index}]`;
    const binding = object(value, key);
    checkKeys(binding, ["binding", "id", "remote"], `${key}.`);
    if (typeof binding.binding !== "string" || !binding.binding) throw new Error(`${key}.binding is required`);
    const { id, remote } = binding;
    addBinding(binding.binding, `bindings.kv(${JSON.stringify({ id, dev: remote === undefined ? undefined : { remote } })})`);
  }

  const routes = config.route === undefined ? config.routes ?? [] : [config.route];
  const domains: string[] = [];
  const triggers: string[] = [];
  for (const [index, value] of routes.entries()) {
    const key = `routes[${index}]`;
    const route = typeof value === "string" ? { pattern: value } : object(value, key);
    checkKeys(route, ["pattern", "zone_name", "zone_id", "custom_domain"], `${key}.`);
    if (typeof route.pattern !== "string" || !route.pattern) throw new Error(`${key}.pattern is required`);
    if (route.custom_domain === true) {
      // cf discovers the zone from the hostname for custom domains.
      domains.push(route.pattern);
    } else {
      triggers.push(`triggers.fetch(${JSON.stringify({ pattern: route.pattern, zone: route.zone_id ?? route.zone_name })})`);
    }
  }
  if (domains.length) worker.domains = domains;

  const props = Object.entries(worker).map(([key, value]) => `    ${key}: ${JSON.stringify(value)},`);
  if (env.size) {
    props.push("    env: {", ...Array.from(env, ([name, expression]) => (
      `      [${JSON.stringify(name)}]: ${expression},`
    )), "    },");
  }
  if (triggers.length) props.push("    triggers: [", ...triggers.map(t => `      ${t},`), "    ],");
  const imports = ["defineConfig", ...(env.size ? ["bindings"] : []), ...(triggers.length ? ["triggers"] : [])];
  return [
    `import { ${imports.join(", ")} } from "cf/config";`,
    "",
    "export default defineConfig({",
    ...(config.account_id !== undefined ? [`  accountId: ${JSON.stringify(config.account_id)},`] : []),
    "  worker: {",
    ...props,
    "  },",
    "});",
    "",
  ].join("\n");
}

export class CloudflareConfigWriter implements ConfigWriter {
  write(config: Partial<Unstable_Config>): void {
    const outPath = resolve("cloudflare.config.ts");
    try {
      const existing = readFileSync(outPath, "utf-8");
      if (!existing.startsWith(GENERATED_HEADER)) {
        throw new Error("Refusing to overwrite a non-generated cloudflare.config.ts");
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    writeFileSync(outPath, GENERATED_HEADER + renderCloudflareConfig(config), "utf-8");
    if (config.upload_source_maps !== undefined) {
      console.error("wrangler-configurer: Set build.sourcemap in your Worker's Vite environment to carry over upload_source_maps.");
    }
  }
}
