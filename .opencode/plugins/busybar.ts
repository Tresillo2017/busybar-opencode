/**
 * busybar.ts — OpenCode plugin that drives the BUSY Bar hardware display.
 *
 * Events handled:
 *   session.status  → update status dot + label on display
 *   permission.asked  → show amber "allow?" on display, enable OK-to-approve
 *   permission.replied → clear permission state
 *
 * Physical input (BUSY Bar WebSocket):
 *   Encoder CW/CCW  → cycle permission reply options: once → always → reject
 *   OK button       → send the selected permission reply to OpenCode
 *
 * Config (env vars, falls back to these defaults):
 *   BUSY_BAR_ADDR          http://10.0.4.20
 *   BUSY_HTTP_PASSWORD     (empty = USB mode, no auth)
 *   BUSY_APP_NAME          busybar-opencode
 *   BUSY_DISPLAY_PRIORITY  50
 */

// ---------------------------------------------------------------------------
// Types (inline — plugin context cannot import from src/)
// ---------------------------------------------------------------------------

type PermissionReply = "once" | "always" | "reject";
type SessionStatusType = "idle" | "busy" | "retry";

type DrawElement =
  | {
      type: "rectangle";
      id: string;
      display: "front";
      x: number; y: number;
      width: number; height: number;
      border_width: number;
      fill: "solid";
      fill_colors: string[];
    }
  | {
      type: "text";
      id: string;
      display: "front";
      text: string;
      x: number; y: number;
      font: "tiny" | "small";
      color: string;
      width?: number;
      scroll_rate?: number;
      scroll_start_delay?: number;
      scroll_repeat_delay?: number;
    };

type DrawPayload = {
  application_name: string;
  priority: number;
  elements: DrawElement[];
};

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const ADDR     = (process.env["BUSY_BAR_ADDR"]         ?? "http://10.0.4.20").replace(/\/+$/, "");
const PASSWORD = process.env["BUSY_HTTP_PASSWORD"]      ?? "";
const APP_NAME = process.env["BUSY_APP_NAME"]           ?? "busybar-opencode";
const PRIORITY = Number(process.env["BUSY_DISPLAY_PRIORITY"] ?? "50");

// ---------------------------------------------------------------------------
// Display helpers (mirrors src/display.ts logic)
// ---------------------------------------------------------------------------

const STATUS_COLORS: Record<string, string> = {
  idle:      "#F2F4F7FF",   // busybar-codex idle white
  thinking:  "#36A3FFFF",   // blue — same as codex "thinking"
  pending:   "#FFB547FF",   // amber — permission waiting (codex "input")
  running:   "#36A3FFFF",   // blue — tool running
  completed: "#42D77DFF",   // green — done
  error:     "#FF5C66FF",   // red
  busy:      "#36A3FFFF",   // session.status busy → blue
  retry:     "#FFB547FF",   // session.status retry → amber
};

function trunc(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "~";
}

async function sendDraw(payload: DrawPayload): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (PASSWORD) headers["X-API-Token"] = PASSWORD;
  try {
    await fetch(`${ADDR}/api/display/draw`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    // Hardware offline — silently ignore
  }
}

async function clearDisplay(): Promise<void> {
  const headers: Record<string, string> = {};
  if (PASSWORD) headers["X-API-Token"] = PASSWORD;
  try {
    await fetch(
      `${ADDR}/api/display/draw?application_name=${encodeURIComponent(APP_NAME)}`,
      { method: "DELETE", headers },
    );
  } catch {}
}

// ---------------------------------------------------------------------------
// Display layout (inspired by busybar-codex)
// ---------------------------------------------------------------------------
//
// Front display: 72×16px
//
//   ┌──────────────────────────────────────────────────┐
//   │ WAITING       ← "tiny" font, status color        │  y=1
//   │ Session title ← "small" font, white, scroll      │  y=8
//   └──────────────────────────────────────────────────┘
//   x=2
//
//   Row 0 (y=1): status label, "tiny" font, status color
//   Row 1 (y=8): session title, "small" font, white — auto-scrolls if long
//   Optional todo badge: "■N" right-aligned in amber on row 1
//
// Status label map
const STATUS_LABELS: Record<string, string> = {
  idle:      "WAITING",
  busy:      "WORKING",
  running:   "WORKING",
  thinking:  "THINKING",
  pending:   "ALLOW?",
  completed: "DONE",
  retry:     "RETRY",
  error:     "ERROR",
};

function todoBadge(count: number): string | null {
  if (count <= 0) return null;
  return count <= 9 ? `■${count}` : "■9+";
}

function buildPayload(
  title: string,
  subtitle: string,
  statusKey: string,
  todoCount = 0,
  slotBadge: string | null = null,
): DrawPayload {
  const color = STATUS_COLORS[statusKey] ?? STATUS_COLORS["idle"]!;
  // subtitle is used as override label when provided (e.g. "allow? [once]"),
  // otherwise fall back to the standard STATUS_LABELS entry
  const label = subtitle ? subtitle.toUpperCase().slice(0, 14) : (STATUS_LABELS[statusKey] ?? "WAITING");
  const todoBadgeStr = todoBadge(todoCount);
  // Right-side badge: todo count takes priority over slot indicator
  const badge = todoBadgeStr ?? slotBadge;

  const elements: DrawElement[] = [
    // Dark background
    { type: "rectangle", id: "bg", display: "front",
      x: 0, y: 0, width: 72, height: 16,
      border_width: 0, fill: "solid", fill_colors: ["#05070AFF"] },
    // Status label — top row
    { type: "text", id: "label", display: "front",
      text: label,
      x: 2, y: 1,
      font: "tiny", color,
      width: 70 },
    // Session title — bottom row, scrolls if long
    { type: "text", id: "title", display: "front",
      text: trunc(title, 120),
      x: 2, y: 8,
      font: "small", color: "#F5F7FAFF",
      width: badge ? 52 : 70,
      scroll_rate: 420,
      scroll_start_delay: 900,
      scroll_repeat_delay: 1400 },
  ];

  if (badge) {
    const badgeColor = todoBadgeStr ? "#FFCC44FF" : "#888888FF"; // amber for todos, grey for slot
    const badgeX = Math.max(58, 72 - badge.length * 5);
    elements.push({
      type: "text", id: "badge", display: "front",
      text: badge,
      x: badgeX, y: 8,
      font: "small", color: badgeColor,
    });
  }

  return { application_name: APP_NAME, priority: PRIORITY, elements };
}

// ---------------------------------------------------------------------------
// Startup animation
// ---------------------------------------------------------------------------
//
// Sequence (total ≈ 480ms):
//   1–4. Loading bar grows left→right in 4 steps on dark background
//   5.   Full bar + "opencode" title appears (white text, tiny status label)
//   6.   Final idle frame via buildPayload() — matches normal display style
//
// Consistent with the new dark-bg + signal-bar layout.

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runStartupAnimation(): Promise<void> {
  const W = 72;
  const blue   = STATUS_COLORS["running"]!;   // #36A3FFFF
  const dim    = "#1A1E28FF";                  // subtle track on dark bg
  const barY   = 13;
  const barH   = 3;
  const bg     = "#05070AFF";
  const white  = "#F5F7FAFF";

  const raw = (elements: DrawElement[]): Promise<void> =>
    sendDraw({ application_name: APP_NAME, priority: PRIORITY, elements });

  // Helper: progress bar frame with consistent dark background
  const progressFrame = async (
    fillFraction: number,
    showText = false,
  ): Promise<void> => {
    const filled = Math.round(W * fillFraction);
    const elems: DrawElement[] = [
      // Dark background
      { type: "rectangle", id: "bg", display: "front", x: 0, y: 0, width: W, height: 16,
        border_width: 0, fill: "solid", fill_colors: [bg] },
      // Progress track
      { type: "rectangle", id: "track", display: "front", x: 0, y: barY, width: W, height: barH,
        border_width: 0, fill: "solid", fill_colors: [dim] },
    ];
    if (filled > 0) {
      elems.push(
        { type: "rectangle", id: "fill", display: "front", x: 0, y: barY, width: filled, height: barH,
          border_width: 0, fill: "solid", fill_colors: [blue] },
      );
    }
    if (showText) {
      // Status label row (tiny font, blue)
      elems.push(
        { type: "text", id: "label", display: "front", text: "LOADING",
          x: 5, y: 1, font: "tiny", color: blue, width: 66 },
      );
      // Title row (small font, white)
      elems.push(
        { type: "text", id: "title", display: "front", text: "opencode",
          x: 5, y: 8, font: "small", color: white, width: 66 },
      );
    }
    await raw(elems);
  };

  // Frames 1–4: loading bar grows (no text yet)
  await progressFrame(0.25);   await sleep(80);
  await progressFrame(0.50);   await sleep(80);
  await progressFrame(0.75);   await sleep(80);
  await progressFrame(1.00);   await sleep(80);

  // Frame 5: full bar + "LOADING / opencode" text
  await progressFrame(1.00, true);
  await sleep(120);

  // Frame 6: clear first, then draw final idle state — clears the progress bar track
  await clearDisplay();
  await sleep(50);
  await sendDraw(buildPayload("opencode", "ready", "idle"));
}

// ---------------------------------------------------------------------------
// Plugin state
// ---------------------------------------------------------------------------

/** Pending permission request for the active session. */
type PendingPermission = {
  requestID: string;
  sessionID: string;
  permission: string;   // tool name, e.g. "bash"
  patterns: string[];
};

let pendingPermission: PendingPermission | null = null;

/** Prevents double-firing the OK handler while a reply is in-flight. */
let awaitingReply = false;

/** Current reply choice when a permission is pending. */
const REPLY_OPTIONS: PermissionReply[] = ["once", "always", "reject"];
let replyIndex = 0;

/** Last known session status per sessionID. */
const sessionStatus = new Map<string, { type: SessionStatusType; title?: string }>();

/**
 * Ordered list of known sessionIDs (insertion order = discovery order).
 * Used to scroll through sessions with encoder/BACK.
 */
const sessionOrder: string[] = [];

/**
 * The session the user is currently viewing.
 * Defaults to the most-recently-active session.
 * Manually overridden when the user scrolls with encoder/BACK.
 */
let focusedSessionId: string | null = null;

/** Pending todo count per sessionID (pending + in_progress items). */
const sessionTodoCounts = new Map<string, number>();

/** Register a session in the ordered list if not already present. */
function registerSession(sessionID: string): void {
  if (!sessionOrder.includes(sessionID)) {
    sessionOrder.push(sessionID);
  }
}

// ---------------------------------------------------------------------------
// Blinking state for "allow?" animation — REMOVED
// (Blink timer interfered with encoder selection; static display is cleaner)
// ---------------------------------------------------------------------------

function stopBlink(): void {
  // No-op: kept for call-site compatibility while blink timer is removed.
}

// ---------------------------------------------------------------------------
// BUSY Bar WebSocket input — inlined protobuf + native WebSocket
// ---------------------------------------------------------------------------

// Protobuf schema (inlined from @busy-app/busy-lib worker bundle)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const PROTO_SCHEMA: Record<string, any> = {
  BSB_State: {
    nested: {
      StateUpdate: {
        oneofs: { state: { oneof: ["deviceName","power","brightness","audioVolume","wifi","updateState","updateCheck","timezone","matter","frame","input","timer","ble","autoUpdateState","timerProfiles"] } },
        fields: {
          deviceName:   { type: "BSB_Util.StringValue",       id: 1 },
          power:        { type: "BSB_State.Power",            id: 2 },
          brightness:   { type: "BSB_State.Brightness",       id: 3 },
          audioVolume:  { type: "BSB_Util.FloatValue",        id: 4 },
          wifi:         { type: "BSB_State.Wifi",             id: 5 },
          updateState:  { type: "BSB_Update.UpdateState",     id: 6 },
          updateCheck:  { type: "BSB_Update.UpdateCheck",     id: 7 },
          timezone:     { type: "BSB_Util.StringValue",       id: 8 },
          matter:       { type: "BSB_State.Matter",           id: 9 },
          frame:        { type: "BSB_Frame.Frame",            id: 10 },
          input:        { type: "BSB_Input.InputEvent",       id: 11 },
          timer:        { type: "BSB_Timer.Timer",            id: 12 },
          ble:          { type: "BSB_State.Ble",              id: 13 },
          autoUpdateState: { type: "BSB_Update.AutoUpdateState", id: 14 },
          timerProfiles:{ type: "BSB_Timer.TimerProfiles",    id: 15 },
        },
      },
      State: {
        fields: {
          timestamp: { type: "fixed64", id: 1 },
          updates:   { rule: "repeated", type: "BSB_State.StateUpdate", id: 2 },
          error:     { type: "BSB_Error.Error", id: 3 },
        },
      },
      Power:      { fields: { on:        { type: "bool",   id: 1 } } },
      Brightness: { fields: { value:     { type: "float",  id: 1 } } },
      Wifi:       { fields: { ssid:      { type: "string", id: 1 }, connected: { type: "bool", id: 2 } } },
      Matter:     { fields: { enabled:   { type: "bool",   id: 1 } } },
      Ble:        { fields: { enabled:   { type: "bool",   id: 1 } } },
    },
  },
  BSB_Input: {
    nested: {
      Button:        { values: { OK: 0, BACK: 1, START: 2 } },
      ButtonAction:  { values: { PRESS: 0, RELEASE: 1 } },
      SwitchPosition:{ values: { BUSY: 0, CUSTOM: 1, OFF: 2, APPS: 3, SETTINGS: 4 } },
      ButtonEvent:   { fields: { button: { type: "BSB_Input.Button", id: 1 }, action: { type: "BSB_Input.ButtonAction", id: 2 } } },
      SwitchEvent:   { fields: { position: { type: "BSB_Input.SwitchPosition", id: 1 } } },
      EncoderEvent:  { fields: { delta: { type: "sint32", id: 1 } } },
      InputEvent: {
        oneofs: { event: { oneof: ["buttonEvent","switchEvent","encoderEvent"] } },
        fields: {
          buttonEvent:  { type: "BSB_Input.ButtonEvent",  id: 1 },
          switchEvent:  { type: "BSB_Input.SwitchEvent",  id: 2 },
          encoderEvent: { type: "BSB_Input.EncoderEvent", id: 3 },
        },
      },
    },
  },
  BSB_Error:  { nested: { Error:         { fields: { message: { type: "string", id: 1 }, code: { type: "int32", id: 2 } } } } },
  BSB_Update: { nested: { UpdateState:   { fields: { available: { type: "bool", id: 1 } } }, UpdateCheck: { fields: { checking: { type: "bool", id: 1 } } }, AutoUpdateState: { fields: { enabled: { type: "bool", id: 1 } } } } },
  BSB_Timer:  { nested: { Timer: { fields: { seconds: { type: "int32", id: 1 }, running: { type: "bool", id: 2 } } }, TimerProfiles: { fields: { profiles: { rule: "repeated", type: "string", id: 1 } } } } },
  BSB_Frame:  { nested: { Frame:  { fields: { id: { type: "string", id: 1 } } } } },
  BSB_Util:   { nested: { StringValue: { fields: { value: { type: "string", id: 1 } } }, FloatValue: { fields: { value: { type: "float", id: 1 } } } } },
};

const BUTTON_MAP: Record<number, "ok" | "back" | "start"> = { 0: "ok", 1: "back", 2: "start" };

/**
 * Start listening to the BUSY Bar WebSocket for input events.
 * Returns a stop() function.
 *
 * `onOK`, `onEncoder`, `onBack` callbacks are called for relevant press events.
 */
function startBusyBarInput(callbacks: {
  onOK: () => Promise<void>;
  onEncoder: (delta: number) => Promise<void>;
  onBack: () => void;
}): () => void {
  // Lazy-import protobufjs (available in the project's node_modules)
  // We do a dynamic require at runtime to keep the plugin file self-contained.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  let StateType: { decode: (buf: Uint8Array) => unknown; toObject: (msg: unknown, opts: unknown) => unknown } | null = null;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const protobuf = require("protobufjs") as typeof import("protobufjs");
    const root = protobuf.Root.fromJSON({ nested: PROTO_SCHEMA });
    StateType = root.lookupType("BSB_State.State") as unknown as typeof StateType;
    console.log("[busybar] protobufjs loaded OK");
  } catch (err) {
    // protobufjs not available — no physical input, but display still works
    console.error("[busybar] protobufjs load failed:", err);
    return () => {};
  }

  const wsUrl = (() => {
    const base = ADDR.replace(/^http:\/\//i, "ws://").replace(/^https:\/\//i, "wss://");
    const auth = PASSWORD ? `?x-api-token=${encodeURIComponent(PASSWORD)}` : "";
    return `${base}/api/status/ws${auth}`;
  })();

  console.log("[busybar] connecting WS to", wsUrl.replace(/x-api-token=[^&]+/, "x-api-token=***"));

  let ws: WebSocket | null = null;
  let stopped = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  function connect(): void {
    if (stopped) return;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }
    ws.binaryType = "arraybuffer";

    ws.onopen = () => {
      console.log("[busybar] WS connected");
      // For local (USB/LAN) mode the device only streams input events after
      // receiving this enablement message. Without it no input is ever sent.
      ws?.send(JSON.stringify({ enable: true }));
    };

    ws.onmessage = (ev: MessageEvent) => {
      if (!(ev.data instanceof ArrayBuffer) || !StateType) return;
      let obj: { updates?: Array<{ state?: string; input?: { event?: string; buttonEvent?: { button?: number; action?: number }; encoderEvent?: { delta?: number } } }> };
      try {
        const decoded = StateType.decode(new Uint8Array(ev.data));
        obj = StateType.toObject(decoded, { longs: Number, bytes: Uint8Array, enums: Number, defaults: true }) as typeof obj;
      } catch {
        return;
      }
      for (const update of obj.updates ?? []) {
        if (update.state !== "input" || !update.input) continue;
        const inp = update.input;
        if (inp.event === "buttonEvent" && inp.buttonEvent) {
          if (inp.buttonEvent.action !== 0) continue; // only PRESS
          const btn = BUTTON_MAP[inp.buttonEvent.button ?? -1];
          if (btn === "ok")   void callbacks.onOK();
          if (btn === "back") callbacks.onBack();
        } else if (inp.event === "encoderEvent" && inp.encoderEvent) {
          const delta = inp.encoderEvent.delta ?? 0;
          if (delta !== 0) void callbacks.onEncoder(delta);
        }
      }
    };

    ws.onclose = (ev: CloseEvent) => {
      console.log("[busybar] WS closed, code:", ev.code);
      ws = null;
      if (ev.code === 3000) return; // auth failure — don't reconnect
      scheduleReconnect();
    };

    ws.onerror = (err: Event) => {
      console.error("[busybar] WS error:", err);
    };
  }

  function scheduleReconnect(): void {
    if (!stopped) {
      reconnectTimer = setTimeout(connect, 4000);
    }
  }

  connect();

  return () => {
    stopped = true;
    if (reconnectTimer !== null) clearTimeout(reconnectTimer);
    ws?.close();
    ws = null;
  };
}

// ---------------------------------------------------------------------------
// Plugin entry point
// ---------------------------------------------------------------------------

export default async ({ client }: { client: { postSessionIdPermissionsPermissionId: (opts: { path: { id: string; permissionID: string }; body: { response: PermissionReply } }) => Promise<void> } }) => {
  // Start BUSY Bar WebSocket input listener
  const stopInput = startBusyBarInput({
    onOK: async () => {
      // Only fire when a permission is genuinely pending and not already in-flight
      if (!pendingPermission || awaitingReply) return;
      awaitingReply = true;
      const reply = REPLY_OPTIONS[replyIndex] ?? "once";
      try {
        await client.postSessionIdPermissionsPermissionId({
          path: { id: pendingPermission.sessionID, permissionID: pendingPermission.requestID },
          body: { response: reply },
        });
      } catch {
        // OpenCode may have already replied / session gone — treat as success
      }
      // Optimistically clear local state; permission.replied event will confirm
      stopBlink();
      pendingPermission = null;
      awaitingReply = false;
      replyIndex = 0;
      // Redraw with last known session status
      await _redrawCurrent();
    },
    onEncoder: async (delta: number) => {
      if (pendingPermission && !awaitingReply) {
        // Permission mode: cycle reply options
        const dir = delta > 0 ? 1 : -1;
        replyIndex = ((replyIndex + dir) % REPLY_OPTIONS.length + REPLY_OPTIONS.length) % REPLY_OPTIONS.length;
        const reply = REPLY_OPTIONS[replyIndex] ?? "once";
        await sendDraw(buildPayload(pendingPermission.permission, `allow? [${reply}]`, "pending"));
      } else if (!pendingPermission && sessionOrder.length > 1) {
        // Normal mode: scroll through sessions
        const cur = focusedSessionId ? sessionOrder.indexOf(focusedSessionId) : 0;
        const dir = delta > 0 ? 1 : -1;
        const next = ((cur + dir) % sessionOrder.length + sessionOrder.length) % sessionOrder.length;
        focusedSessionId = sessionOrder[next] ?? null;
        await _redrawCurrent();
      }
    },
    onBack: () => {
      if (pendingPermission && !awaitingReply) {
        // BACK while permission pending = select "reject" (user still needs OK to confirm)
        replyIndex = REPLY_OPTIONS.indexOf("reject");
        const reply = REPLY_OPTIONS[replyIndex] ?? "reject";
        void sendDraw(buildPayload(pendingPermission.permission, `allow? [${reply}]`, "error"));
      } else if (!pendingPermission && sessionOrder.length > 1) {
        // Normal mode: scroll to previous session
        const cur = focusedSessionId ? sessionOrder.indexOf(focusedSessionId) : 0;
        const prev = ((cur - 1) % sessionOrder.length + sessionOrder.length) % sessionOrder.length;
        focusedSessionId = sessionOrder[prev] ?? null;
        void _redrawCurrent();
      }
    },
  });

  // Cleanup on process exit — clear the display so the bar closes
  process.on("exit", () => {
    stopInput();
    stopBlink();
    // clearDisplay is async but exit handlers must be synchronous.
    // Fire-and-forget: the HTTP request races with process death;
    // most of the time it completes before the event-loop drains.
    void clearDisplay();
  });

  // Draw a startup animation, then settle on "ready" idle state
  await runStartupAnimation();

  // ---------------------------------------------------------------------------
  // Helper: redraw current session status (used after clearing permission state)
  // ---------------------------------------------------------------------------
  async function _redrawCurrent(): Promise<void> {
    if (!focusedSessionId) return;
    const info = sessionStatus.get(focusedSessionId);
    if (!info) return;
    const title = info.title ?? focusedSessionId.slice(0, 12);
    const statusKey = info.type === "busy" ? "running" : info.type === "retry" ? "pending" : "idle";
    const label = info.type === "busy" ? "working" : info.type === "retry" ? "retrying" : "waiting";
    const todoCount = sessionTodoCounts.get(focusedSessionId) ?? 0;
    const slotBadge = sessionOrder.length > 1
      ? `${sessionOrder.indexOf(focusedSessionId) + 1}/${sessionOrder.length}`
      : null;
    await sendDraw(buildPayload(title, label, statusKey, todoCount, slotBadge));
  }

  // ---------------------------------------------------------------------------
  // Event handler
  // ---------------------------------------------------------------------------
  return {
    event: async ({ event }: { event: { type: string; properties?: Record<string, unknown> } }) => {
      // ---- session.status ------------------------------------------------
      if (event.type === "session.status") {
        const props = event.properties as {
          sessionID: string;
          status: { type: SessionStatusType; attempt?: number; message?: string };
          title?: string;
        } | undefined;
        if (!props) return;

        const { sessionID, status } = props;
        registerSession(sessionID);
        sessionStatus.set(sessionID, { type: status.type, title: props.title });

        // Auto-focus the most-recently active session unless the user has
        // manually scrolled away to a different one.
        if (!focusedSessionId || status.type === "busy") {
          focusedSessionId = sessionID;
        }

        // Only redraw if this is the focused session and no permission is pending.
        if (focusedSessionId !== sessionID) return;
        if (pendingPermission?.sessionID === sessionID) return;

        await _redrawCurrent();
        return;
      }

      // ---- session.idle (some versions emit this instead of session.status idle) --
      if (event.type === "session.idle") {
        const props = event.properties as { sessionID: string } | undefined;
        if (!props) return;
        const { sessionID } = props;
        registerSession(sessionID);
        const prev = sessionStatus.get(sessionID);
        sessionStatus.set(sessionID, { type: "idle", title: prev?.title });

        // Only redraw if focused
        if (focusedSessionId !== sessionID) return;
        if (pendingPermission?.sessionID === sessionID) return;
        await _redrawCurrent();
        return;
      }

      // ---- permission.asked ---------------------------------------------
      if (event.type === "permission.asked") {
        const props = event.properties as {
          id: string;
          sessionID: string;
          permission: string;
          patterns: string[];
        } | undefined;
        if (!props) return;

        registerSession(props.sessionID);
        // Permission always steals focus to the asking session
        focusedSessionId = props.sessionID;
        replyIndex = 0; // default to "once"
        pendingPermission = {
          requestID: props.id,
          sessionID: props.sessionID,
          permission: props.permission,
          patterns: props.patterns,
        };

        const reply = REPLY_OPTIONS[replyIndex] ?? "once";
        await sendDraw(buildPayload(props.permission, `allow? [${reply}]`, "pending"));
        return;
      }

      // ---- permission.replied -------------------------------------------
      if (event.type === "permission.replied") {
        const props = event.properties as {
          requestID?: string;
          sessionID?: string;
        } | undefined;
        // Clear if the reply matches our tracked permission
        if (!props?.requestID || pendingPermission?.requestID === props.requestID) {
          stopBlink();
          pendingPermission = null;
          awaitingReply = false;
          replyIndex = 0;
          await _redrawCurrent();
        }
        return;
      }

      // ---- message.part.updated (todo count via todowrite tool) -----------
      if (event.type === "message.part.updated") {
        const props = event.properties as {
          sessionID?: string;
          part?: {
            tool?: string;
            state?: {
              status?: string;
              metadata?: {
                todos?: Array<{ status?: string }>;
              };
            };
          };
        } | undefined;

        if (
          props?.part?.tool === "todowrite" &&
          props.part.state?.status === "completed" &&
          props.part.state.metadata?.todos
        ) {
          const sessionID = props.sessionID;
          if (!sessionID) return;

          const todos = props.part.state.metadata.todos;
          const remaining = todos.filter(
            (t) => t.status === "pending" || t.status === "in_progress",
          ).length;

          sessionTodoCounts.set(sessionID, remaining);

          // Update focused session display if it matches
          if (sessionID === focusedSessionId && pendingPermission?.sessionID !== sessionID) {
            await _redrawCurrent();
          }
        }
        return;
      }
    },
  };
};
