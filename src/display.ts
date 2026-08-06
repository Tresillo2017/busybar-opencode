import type { DrawElement, DrawPayload } from "./busy/client.js";
import type { ControllerView, OpenCodeToolStatus } from "./types.js";

// ---------------------------------------------------------------------------
// Status colours (RGBA hex strings for the BUSY Bar API)
// ---------------------------------------------------------------------------

export const statusColor: Record<OpenCodeToolStatus, string> = {
  idle: "#F2F4F7FF",
  running: "#36A3FFFF",
  complete: "#42D77DFF",
  error: "#FF5C66FF",
};

export const statusLabel: Record<OpenCodeToolStatus, string> = {
  idle: "IDLE",
  running: "WORKING",
  complete: "DONE",
  error: "ERROR",
};

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

// Display is 72 × 16 pixels, tiny font is ~5px tall.
// Layout (3 rows of 5px each, 1px gap):
//   Row 0 (y=0):  status dot + session title (truncated to ~60px)
//   Row 1 (y=6):  tool name or idle message
//   Row 2 (y=12): slot indicator  e.g. "2 / 7"

const W = 72;

/** Truncate a string so its pixel width fits in maxChars (tiny font ≈ 4px/ch). */
function trunc(s: string, maxChars: number): string {
  if (s.length <= maxChars) return s;
  return s.slice(0, maxChars - 1) + "…";
}

/** Status indicator dot (3×3 rectangle). */
function dot(status: OpenCodeToolStatus): DrawElement {
  return {
    type: "rectangle",
    id: "status_dot",
    x: 0, y: 1, width: 3, height: 3,
    border_width: 0,
    fill: "solid",
    fill_colors: [statusColor[status]],
  };
}

export function renderDisplay(
  view: ControllerView,
  appName: string,
  priority: number
): DrawPayload {
  const col = statusColor[view.status];
  const titleStr = trunc(view.title, 14); // ~56px after 4px dot+gap
  const subtitleStr = trunc(view.subtitle, 17); // full width
  const slotStr =
    view.slotCount > 0 ? `${view.slot + 1} / ${view.slotCount}` : "";

  const elements: DrawElement[] = [
    dot(view.status),
    {
      type: "text",
      id: "title",
      text: titleStr,
      x: 5, y: 0,
      font: "tiny",
      color: "#FFFFFFFF",
    },
    {
      type: "text",
      id: "subtitle",
      text: subtitleStr,
      x: 0, y: 6,
      font: "tiny",
      color: col,
    },
    {
      type: "text",
      id: "slot",
      text: slotStr,
      x: W, y: 12,
      font: "tiny",
      align: "top_right",
      color: "#888888FF",
    },
  ];

  return { application_name: appName, priority, elements };
}

/** Returns true if the display needs a full clear before redraw (e.g. dismissed → visible). */
export function needsDisplayClear(
  prev: ControllerView | undefined,
  next: ControllerView
): boolean {
  if (!prev) return false;
  return prev.dismissed && !next.dismissed;
}
