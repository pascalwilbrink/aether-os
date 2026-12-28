// Starts every Aether-os service in one container (the root Dockerfile):
// migrations first, then the NestJS services, Iris and Atlas side by side.
// If one stops, the others are stopped and the container exits with its code,
// so the orchestrator restarts the whole thing.
//
// `node start.mjs --health` checks every selected service's /health/live
// instead (the image's HEALTHCHECK).
//
// Environment:
//   AETHER_SERVICES        which to run, comma-separated (default: all)
//   AETHER_MIGRATE         "false" to skip migrations (default: run them)
//   AETHER_DRY_RUN         "true" prints what would run and each service's own
//                          variables (names only), and exits
//   DATABASE_URL_TEMPLATE  e.g. postgres://aether:aether@db:5432/{service}:
//                          each service's DATABASE_URL, unless it has its own
//   <SERVICE>__<NAME>      <NAME> for that service only, e.g.
//                          KAIROS__PISTIS_CLIENT_SECRET, POLIS__LOG_LEVEL
// Everything else is passed to every service. Each service gets its own
// PORT, and <OTHER>_URL (POLIS_URL, PYLON_URL, ...) defaults to the service
// in this container.
import { spawn, spawnSync } from "node:child_process";

// The image's WORKDIR (/app), where the built workspace is.
const ROOT = process.cwd();

/** name, kind, port: nest services run from <name>/, next apps from ui/<name>/. */
const SERVICES = [
  ["polis", "nest", 3001],
  ["hephaestus", "nest", 3002],
  ["pistis", "nest", 3003],
  ["proxenos", "nest", 3004],
  ["kairos", "nest", 3005],
  ["kerykes", "nest", 3006],
  ["loculus", "nest", 3007],
  ["agora", "nest", 3008],
  ["seshat", "nest", 3009],
  ["pylon", "nest", 3011],
  ["ergon", "nest", 3013],
  ["episteme", "nest", 3014],
  ["initium", "nest", 3015],
  ["themis", "nest", 3016],
  ["kriterion", "nest", 3018],
  ["mnemon", "nest", 3019],
  ["archeion", "nest", 3020],
  ["synaxis", "nest", 3021],
  ["iris", "next", 3010],
  ["atlas", "next", 3012],
].map(([name, kind, port]) => ({ name, kind, port }));

export function selected(env) {
  const wanted = (env.AETHER_SERVICES ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  const unknown = wanted.filter(
    (name) => !SERVICES.some((s) => s.name === name),
  );
  if (unknown.length > 0) {
    throw new Error(
      `Unknown services in AETHER_SERVICES: ${unknown.join(", ")}`,
    );
  }
  return wanted.length === 0
    ? SERVICES
    : SERVICES.filter((s) => wanted.includes(s.name));
}

/** The environment one service runs with. */
export function environmentFor(service, env) {
  const own = `${service.name.toUpperCase()}__`;
  const result = {};
  for (const [name, value] of Object.entries(env)) {
    if (!name.includes("__") && !name.startsWith("AETHER_")) {
      result[name] = value;
    }
  }
  for (const other of SERVICES) {
    const url = `${other.name.toUpperCase()}_URL`;
    result[url] ??= `http://127.0.0.1:${other.port}`;
  }
  if (env.DATABASE_URL_TEMPLATE && service.kind === "nest") {
    result.DATABASE_URL = env.DATABASE_URL_TEMPLATE.replaceAll(
      "{service}",
      service.name,
    );
  }
  result.PORT = String(service.port);
  if (service.kind === "next") result.HOSTNAME = "0.0.0.0";
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith(own)) result[name.slice(own.length)] = value;
  }
  delete result.DATABASE_URL_TEMPLATE;
  return result;
}

function command(service, action) {
  if (service.kind === "next") {
    const dir = `${ROOT}/ui/${service.name}/.next/standalone`;
    return { cwd: dir, args: [`ui/${service.name}/server.js`] };
  }
  const cwd = `${ROOT}/${service.name}`;
  return action === "migrate"
    ? {
        cwd,
        args: [
          "node_modules/typeorm/cli.js",
          "migration:run",
          "-d",
          "dist/src/database/data-source.js",
        ],
      }
    : { cwd, args: ["dist/src/main.js"] };
}

async function health(services) {
  const results = await Promise.all(
    services.map(async (service) => {
      try {
        const response = await fetch(
          `http://127.0.0.1:${service.port}/health/live`,
          { signal: AbortSignal.timeout(3000) },
        );
        return response.ok;
      } catch {
        return false;
      }
    }),
  );
  return results.every(Boolean);
}

function main(env) {
  const services = selected(env);
  const migrate = env.AETHER_MIGRATE !== "false";

  if (env.AETHER_DRY_RUN === "true") {
    for (const service of services) {
      const prefix = `${service.name.toUpperCase()}__`;
      const own = Object.keys(env)
        .filter((name) => name.startsWith(prefix))
        .map((name) => name.slice(prefix.length));
      if (env.DATABASE_URL_TEMPLATE && service.kind === "nest")
        own.push("DATABASE_URL");
      console.log(
        `${service.name}: port ${service.port}, ` +
          `${migrate && service.kind === "nest" ? "migrate, then " : ""}start` +
          (own.length > 0 ? `; own: ${own.sort().join(" ")}` : ""),
      );
    }
    return;
  }

  if (migrate) {
    for (const service of services.filter((s) => s.kind === "nest")) {
      const { cwd, args } = command(service, "migrate");
      console.log(`[aether] migrating ${service.name}`);
      const result = spawnSync(process.execPath, args, {
        cwd,
        env: environmentFor(service, env),
        stdio: "inherit",
      });
      if (result.status !== 0) {
        console.error(`[aether] ${service.name}'s migrations failed`);
        process.exit(result.status ?? 1);
      }
    }
  }

  const children = new Map();
  let stopping = false;
  const stopAll = (signal) => {
    stopping = true;
    for (const child of children.values()) child.kill(signal);
  };

  for (const service of services) {
    const { cwd, args } = command(service, "start");
    const child = spawn(process.execPath, args, {
      cwd,
      env: environmentFor(service, env),
      stdio: "inherit",
    });
    children.set(service.name, child);
    child.on("error", (error) => {
      console.error(`[aether] ${service.name} didn't start: ${error.message}`);
    });
    child.on("exit", (code, signal) => {
      children.delete(service.name);
      if (!stopping) {
        console.error(
          `[aether] ${service.name} stopped (${signal ?? code}); stopping the others`,
        );
        process.exitCode = code || 1;
        stopAll("SIGTERM");
      }
      if (children.size === 0) process.exit();
    });
  }
  console.log(`[aether] started ${services.map((s) => s.name).join(", ")}`);

  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => stopAll(signal));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    if (process.argv.includes("--health")) {
      process.exitCode = (await health(selected(process.env))) ? 0 : 1;
    } else {
      main(process.env);
    }
  } catch (error) {
    console.error(`[aether] ${error.message}`);
    process.exit(1);
  }
}
