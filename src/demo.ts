import type { ControllerView, OpenCodeToolStatus } from "./types.js";
import type { DrawPayload } from "./busy/client.js";
import { statusColor, statusLabel } from "./display.js";

// ---------------------------------------------------------------------------
// Demo: synthetic OpenCode-like snapshot that cycles through states
// ---------------------------------------------------------------------------

const DEMO_SESSIONS = [
  { id: "ses_demo01", title: "Refactor auth module", model: "claude-sonnet" },
  { id: "ses_demo02", title: "Fix login bug", model: "claude-sonnet" },
  { id: "ses_demo03", title: "Add dark mode", model: "claude-opus" },
];

const DEMO_TOOLS = [
  "bash",
  "read",
  "write",
  "edit",
  "grep",
  "glob",
  "webfetch",
];

const DEMO_STATUSES: OpenCodeToolStatus[] = ["running", "complete", "idle", "error"];

const PHASE_MS = 2500; // ms per demo phase

export async function runDemo(
  appName: string,
  address: string,
  password: string,
  priority: number,
  log: (msg: string) => void
): Promise<() => void> {
  const { BusyBarClient } = await import("./busy/client.js");
  const { renderDisplay } = await import("./display.js");

  const busy = new BusyBarClient(address, password, log);
  log(`Demo mode → ${address}`);

  let running = true;
  let phase = 0;

  const timer = setInterval(async () => {
    if (!running) return;
    const session = DEMO_SESSIONS[phase % DEMO_SESSIONS.length]!;
    const tool = DEMO_TOOLS[phase % DEMO_TOOLS.length]!;
    const status = DEMO_STATUSES[phase % DEMO_STATUSES.length]!;

    const view: ControllerView = {
      title: session.title,
      subtitle: status === "running" ? tool : statusLabel[status],
      status,
      slot: phase % DEMO_SESSIONS.length,
      slotCount: DEMO_SESSIONS.length,
      dismissed: false,
    };

    const payload = renderDisplay(view, appName, priority);
    try {
      await busy.draw(payload);
    } catch (err) {
      log(`draw error: ${err instanceof Error ? err.message : String(err)}`);
    }
    phase++;
  }, PHASE_MS);

  return () => {
    running = false;
    clearInterval(timer);
    busy.clear(appName).catch(() => {});
  };
}
