// ---------------------------------------------------------------------------
// OpenCode-specific types
// ---------------------------------------------------------------------------

/** One session row from OpenCode's SQLite database. */
export type OpenCodeSession = {
  id: string;
  title: string | null;
  timeUpdated: number; // Unix ms
  cost: number;
  agent: string | null;
  model: string | null;
};

/** Granular status of the current work inside a session. */
export type OpenCodeToolStatus =
  | "idle"      // no tool running, no pending output
  | "running"   // a tool is actively executing
  | "complete"  // last tool finished cleanly
  | "error";    // last tool ended with an error

/** Snapshot of OpenCode state — what the display polls. */
export type OpenCodeSnapshot = {
  /** All sessions, newest first. */
  sessions: OpenCodeSession[];
  /** ID of the session the user has focused (selected by encoder). */
  activeSessions: string[];
  /** The tool currently executing (or last tool run) in the active session. */
  activeTool: string | null;
  /** Status of the active session's current work. */
  status: OpenCodeToolStatus;
};

// ---------------------------------------------------------------------------
// Display / controller types (analogous to busybar-codex ControllerView)
// ---------------------------------------------------------------------------

export type BusyButton = "ok" | "back" | "start";

export type BusyInput =
  | { kind: "button"; button: BusyButton; action: "press" | "release"; at: number }
  | { kind: "encoder"; delta: number; at: number }
  | { kind: "switch"; position: "busy" | "custom" | "off" | "apps" | "settings"; at: number };

export type ControllerView = {
  /** Title line (session title or "No sessions"). */
  title: string;
  /** Subtitle / status line. */
  subtitle: string;
  /** Visual status for colour coding. */
  status: OpenCodeToolStatus;
  /** Index of the focused session in the list (0-based). */
  slot: number;
  /** Total number of sessions. */
  slotCount: number;
  /** Whether the display is cleared / app dismissed. */
  dismissed: boolean;
};
