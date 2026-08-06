import { BusyBarClient } from "./busy/client.js";
import { BusyOpenCodeController } from "./controller.js";
import { needsDisplayClear, renderDisplay } from "./display.js";
import { OpenCodeBridge } from "./opencode/bridge.js";
import type { Config } from "./config.js";
import type { ControllerView } from "./types.js";

export async function runController(
  config: Config,
  options: {
    log?: (msg: string) => void;
    onExit?: () => void;
  } = {}
): Promise<() => Promise<void>> {
  const log = options.log ?? console.log;
  const busy = new BusyBarClient(config.busyAddress, config.busyPassword, log);

  const online = await busy.getStatus();
  if (!online) {
    throw new Error(`Cannot reach BUSY Bar at ${config.busyAddress}`);
  }
  log("BUSY Bar is online.");

  const bridge = new OpenCodeBridge(config.openCodeDbPath);
  log(`Polling OpenCode DB: ${config.openCodeDbPath}`);

  const controller = new BusyOpenCodeController(bridge);

  let lastPayload = "";
  let lastView: ControllerView | undefined;
  let drawChain = Promise.resolve();

  const draw = (view = controller.view()) => {
    const clearFirst = needsDisplayClear(lastView, view);
    lastView = view;

    const payload = view.dismissed
      ? undefined
      : renderDisplay(view, config.busyAppName, config.busyDisplayPriority);

    const serialized = payload ? JSON.stringify(payload) : "dismissed";
    if (serialized === lastPayload) return;
    lastPayload = serialized;

    drawChain = drawChain
      .then(async () => {
        if (clearFirst) await busy.clear(config.busyAppName);
        if (payload) await busy.draw(payload);
      })
      .catch((err) =>
        log(
          `BUSY display update failed: ${err instanceof Error ? err.message : String(err)}`
        )
      );

    if (!payload) void drawChain.then(() => options.onExit?.());
  };

  controller.setChangeHandler(draw);
  await controller.refresh();
  await drawChain;

  const refresh = setInterval(async () => {
    try {
      await controller.refresh();
    } catch (err) {
      log(
        `OpenCode status refresh failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }, config.refreshMs);

  log(
    "BusyBar OpenCode is running. Move the BUSY Bar switch to APPS to see status."
  );

  return async () => {
    clearInterval(refresh);
    bridge.close();
    await drawChain.catch(() => {});
    await busy.clear(config.busyAppName).catch(() => {});
  };
}
