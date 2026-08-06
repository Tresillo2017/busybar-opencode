import { OpenCodeBridge } from "./opencode/bridge.js";
import { statusLabel } from "./display.js";
import type {
  BusyInput,
  ControllerView,
  OpenCodeSession,
  OpenCodeSnapshot,
  OpenCodeToolStatus,
} from "./types.js";

// ---------------------------------------------------------------------------
// BusyOpenCodeController
//
// Owns the interaction logic between the BUSY Bar buttons/encoder and the
// OpenCodeBridge. The display app calls refresh() on a timer; button/encoder
// presses arrive via handle().
//
// Button mapping:
//   OK    → open the focused session in a new opencode terminal window
//   BACK  → scroll to the previous session (wraps)
//   START → (not mapped — reserved for switch position "busy")
//   Encoder CW  → scroll sessions forward
//   Encoder CCW → scroll sessions backward
// ---------------------------------------------------------------------------

export class BusyOpenCodeController {
  private snapshot: OpenCodeSnapshot = {
    sessions: [],
    activeSessions: [],
    activeTool: null,
    status: "idle",
  };

  private focusedSlot = 0;
  private dismissed = false;
  private onChange?: (view: ControllerView) => void;

  constructor(private readonly bridge: OpenCodeBridge) {}

  // ---- Public API ---------------------------------------------------------

  setChangeHandler(fn: (view: ControllerView) => void): void {
    this.onChange = fn;
  }

  async refresh(): Promise<void> {
    const snap = this.bridge.snapshot();
    this._applySnapshot(snap);
  }

  async handle(input: BusyInput): Promise<void> {
    switch (input.kind) {
      case "switch":
        // Move to APPS position = show the display; any other = dismiss
        this.dismissed = input.position !== "apps";
        this._emit();
        break;

      case "button":
        if (input.action !== "press") break;
        if (input.button === "back") {
          this._scroll(-1);
        }
        // OK and START are no-ops for now (could open a terminal in future)
        break;

      case "encoder":
        this._scroll(input.delta > 0 ? 1 : -1);
        break;
    }
  }

  view(): ControllerView {
    return this._buildView();
  }

  // ---- Private helpers ----------------------------------------------------

  private _applySnapshot(snap: OpenCodeSnapshot): void {
    this.snapshot = snap;
    // Keep focusedSlot in bounds
    if (snap.sessions.length === 0) {
      this.focusedSlot = 0;
    } else {
      this.focusedSlot = Math.min(this.focusedSlot, snap.sessions.length - 1);
    }
    this._emit();
  }

  private _scroll(delta: number): void {
    const count = this.snapshot.sessions.length;
    if (count === 0) return;
    this.focusedSlot = ((this.focusedSlot + delta) % count + count) % count;
    this._emit();
  }

  private _buildView(): ControllerView {
    const sessions = this.snapshot.sessions;

    if (sessions.length === 0) {
      return {
        title: "No sessions",
        subtitle: "Start opencode to begin",
        status: "idle",
        slot: 0,
        slotCount: 0,
        dismissed: this.dismissed,
      };
    }

    const session = sessions[this.focusedSlot] as OpenCodeSession;
    const isFocusedNewest = this.focusedSlot === 0;

    // Show live tool status only for the newest session
    const status: OpenCodeToolStatus = isFocusedNewest
      ? this.snapshot.status
      : "idle";

    const toolLine = isFocusedNewest && this.snapshot.activeTool
      ? this.snapshot.activeTool
      : statusLabel[status];

    return {
      title: session.title ?? session.id.slice(0, 12),
      subtitle: toolLine,
      status,
      slot: this.focusedSlot,
      slotCount: sessions.length,
      dismissed: this.dismissed,
    };
  }

  private _emit(): void {
    this.onChange?.(this._buildView());
  }
}
