import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";

export type Config = {
  busyAddress: string;
  busyPassword: string;
  busyDisplayPriority: number;
  busyAppName: string;
  /** Absolute path to OpenCode's SQLite database file. */
  openCodeDbPath: string;
  /** Polling interval in milliseconds. */
  refreshMs: number;
};

function expandHome(p: string): string {
  return p.startsWith("~/") ? resolve(homedir(), p.slice(2)) : p;
}

export function loadConfig(cwd = process.cwd()): Config {
  const local = resolve(cwd, ".env.local");
  const standard = resolve(cwd, ".env");
  loadEnv({ path: existsSync(local) ? local : standard });
  return parseConfig(process.env);
}

export function parseConfig(env: NodeJS.ProcessEnv): Config {
  const busyAddress = env["BUSY_BAR_ADDR"]?.trim() || "http://10.0.4.20";
  const busyPassword = env["BUSY_HTTP_PASSWORD"]?.trim() || "";
  const priority = Number(env["BUSY_DISPLAY_PRIORITY"] || 50);
  const refreshMs = Number(env["OPENCODE_REFRESH_MS"] || 1000);
  const rawDb =
    env["OPENCODE_DB_PATH"]?.trim() ||
    "~/.local/share/opencode/opencode.db";
  const openCodeDbPath = expandHome(rawDb);

  if (!/^https?:\/\//.test(busyAddress))
    throw new Error("BUSY_BAR_ADDR must start with http:// or https://.");
  // Password is optional for USB connections (10.0.4.20); required for Wi-Fi
  const isUsb = busyAddress === "http://10.0.4.20";
  if (!busyPassword && !isUsb)
    throw new Error("BUSY_HTTP_PASSWORD is required when connecting over Wi-Fi.");
  if (!Number.isInteger(priority) || priority < 1 || priority > 100)
    throw new Error("BUSY_DISPLAY_PRIORITY must be an integer from 1 to 100.");
  if (!Number.isFinite(refreshMs) || refreshMs < 250 || refreshMs > 60_000)
    throw new Error("OPENCODE_REFRESH_MS must be between 250 and 60000.");

  return {
    busyAddress,
    busyPassword,
    busyDisplayPriority: priority,
    busyAppName: env["BUSY_APP_NAME"]?.trim() || "busybar-opencode",
    openCodeDbPath,
    refreshMs,
  };
}
