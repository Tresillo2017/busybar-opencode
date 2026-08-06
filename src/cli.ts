#!/usr/bin/env bun
import { loadConfig } from "./config.js";
import { runController } from "./app.js";
import { runDemo } from "./demo.js";

const [command = "demo"] = process.argv.slice(2);

async function main(): Promise<void> {
  if (["help", "--help", "-h"].includes(command)) {
    printHelp();
    return;
  }

  const config = loadConfig();

  if (command === "demo") {
    console.log(`busybar-opencode demo → ${config.busyAddress}  (Ctrl-C to stop)`);
    const stop = await runDemo(
      config.busyAppName,
      config.busyAddress,
      config.busyPassword,
      config.busyDisplayPriority,
      console.log
    );
    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      stop();
      process.exit(0);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    return;
  }

  if (command === "start") {
    let requestExit!: () => void;
    const exitRequested = new Promise<void>((resolve) => {
      requestExit = resolve;
    });

    const stop = await runController(config, {
      log: console.log,
      onExit: requestExit,
    });

    let stopping = false;
    const shutdown = async () => {
      if (stopping) return;
      stopping = true;
      await stop();
      process.exit(0);
    };
    process.once("SIGINT", () => void shutdown());
    process.once("SIGTERM", () => void shutdown());
    void exitRequested.then(() => shutdown());
    return;
  }

  throw new Error(`Unknown command: ${command}. Use "start" or "demo".`);
}

function printHelp(): void {
  console.log(`
busybar-opencode — BUSY Bar controller for OpenCode

Usage:
  bun src/cli.ts [command]

Commands:
  start   Poll the live OpenCode SQLite database and display session status
  demo    Run a synthetic demo (no OpenCode needed)
  help    Show this help

Environment variables:
  BUSY_BAR_ADDR           BUSY Bar HTTP address  (default: http://10.0.4.20)
  BUSY_HTTP_PASSWORD      BUSY Bar API password  (required)
  BUSY_APP_NAME           Application name       (default: busybar-opencode)
  BUSY_DISPLAY_PRIORITY   Display priority 1-100 (default: 50)
  OPENCODE_DB_PATH        OpenCode SQLite path   (default: ~/.local/share/opencode/opencode.db)
  OPENCODE_REFRESH_MS     Poll interval ms       (default: 1000)
`.trim());
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
