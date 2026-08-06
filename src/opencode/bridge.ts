import { Database } from "bun:sqlite";
import type {
  OpenCodeSession,
  OpenCodeSnapshot,
  OpenCodeToolStatus,
} from "../types.js";

// ---------------------------------------------------------------------------
// OpenCodeBridge — polls OpenCode's SQLite database via bun:sqlite
//
// Schema (derived from inspection):
//   session(id, title, time_updated, cost, agent, model)
//   message(id, session_id, role, ...)
//   part(id, message_id, session_id, data JSON)
//     data.type  = "tool" | "text" | "step-start" | ...
//     data.state = { status: "running"|"complete"|"error", ... }
//     data.tool  = tool name string (when type=="tool")
//
// Default DB path: ~/.local/share/opencode/opencode.db
// ---------------------------------------------------------------------------

type SessionRow = {
  id: string;
  title: string | null;
  time_updated: number;
  cost: number;
  agent: string | null;
  model: string | null;
};

type PartRow = {
  session_id: string;
  data: string; // JSON blob
};

export class OpenCodeBridge {
  private db: Database;
  private closed = false;

  constructor(private readonly dbPath: string) {
    // readonly: true — OpenCode is the sole writer
    this.db = new Database(dbPath, { readonly: true, create: true });
    // WAL lets us read while OpenCode writes
    try {
      this.db.exec("PRAGMA journal_mode = WAL;");
    } catch {
      // ignore — already set by writer
    }
  }

  /** Return a fresh snapshot of all sessions and the current tool status. */
  snapshot(): OpenCodeSnapshot {
    if (this.closed) {
      return { sessions: [], activeSessions: [], activeTool: null, status: "idle" };
    }
    try {
      return this._query();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/no such table/i.test(msg)) {
        return { sessions: [], activeSessions: [], activeTool: null, status: "idle" };
      }
      throw err;
    }
  }

  private _query(): OpenCodeSnapshot {
    // ---- Sessions (newest first, cap 20) -----------------------------------
    const sessionRows = this.db
      .query<SessionRow, []>(
        `SELECT id, title, time_updated, cost, agent, model
         FROM session
         ORDER BY time_updated DESC
         LIMIT 20`
      )
      .all();

    const sessions: OpenCodeSession[] = sessionRows.map((r) => ({
      id: r.id,
      title: r.title ?? null,
      timeUpdated: r.time_updated,
      cost: r.cost ?? 0,
      agent: r.agent ?? null,
      model: r.model ?? null,
    }));

    if (sessions.length === 0) {
      return { sessions: [], activeSessions: [], activeTool: null, status: "idle" };
    }

    const newestSessionId = sessions[0]!.id;

    // ---- Latest tool part in the newest session ----------------------------
    const partRow = this.db
      .query<PartRow, [string]>(
        `SELECT p.session_id, p.data
         FROM part p
         WHERE p.session_id = ?
           AND json_extract(p.data, '$.type') = 'tool'
         ORDER BY rowid DESC
         LIMIT 1`
      )
      .get(newestSessionId);

    let activeTool: string | null = null;
    let status: OpenCodeToolStatus = "idle";

    if (partRow) {
      try {
        const data = JSON.parse(partRow.data) as Record<string, unknown>;
        activeTool = typeof data["tool"] === "string" ? data["tool"] : null;
        const stateStatus =
          (data["state"] as Record<string, unknown> | undefined)?.["status"];
        if (stateStatus === "running") status = "running";
        else if (stateStatus === "error") status = "error";
        else if (stateStatus === "complete") status = "complete";
      } catch {
        // malformed JSON — ignore
      }
    }

    return {
      sessions,
      activeSessions: [newestSessionId],
      activeTool,
      status,
    };
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}
