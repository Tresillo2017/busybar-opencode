/**
 * Minimal BUSY Bar HTTP client — uses Bun's native fetch.
 * Covers only what busybar-opencode needs: draw, clear, and basic status.
 *
 * The BUSY Bar local API is plain HTTP on port 80 (USB: 10.0.4.20).
 * USB connections (10.0.4.20) require no authentication.
 * Wi-Fi connections require the X-API-Token header with the password
 * set in the BUSY Bar local web interface.
 */

export type DrawElement =
  | {
      type: "text";
      id: string;
      text: string;
      x: number;
      y: number;
      font: "tiny" | "normal" | "large";
      color: string;
      align?: string;
    }
  | {
      type: "rectangle";
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      border_width?: number;
      border_color?: string;
      fill?: string;
      fill_colors?: string[];
    };

export type DrawPayload = {
  application_name: string;
  priority: number;
  elements: DrawElement[];
};

export class BusyBarClient {
  private readonly password: string;

  constructor(
    private readonly address: string,
    password: string,
    private readonly log: (msg: string) => void = console.log
  ) {
    this.password = password;
  }

  private url(path: string): string {
    return this.address.replace(/\/$/, "") + path;
  }

  private async request(
    method: string,
    path: string,
    body?: unknown
  ): Promise<Response> {
    const headers: Record<string, string> = {};
    if (this.password) {
      headers["X-API-Token"] = this.password;
    }
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(this.url(path), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return res;
  }

  /** POST /api/display/draw */
  async draw(payload: DrawPayload): Promise<void> {
    const res = await this.request("POST", "/api/display/draw", payload);
    if (!res.ok && res.status !== 409) {
      throw new Error(`draw failed: HTTP ${res.status}`);
    }
  }

  /** DELETE /api/display/draw?application_name=... */
  async clear(appName: string): Promise<void> {
    const res = await this.request(
      "DELETE",
      `/api/display/draw?application_name=${encodeURIComponent(appName)}`
    );
    if (!res.ok && res.status !== 404) {
      throw new Error(`clear failed: HTTP ${res.status}`);
    }
  }

  /** GET /api/status — returns true if the bar responds */
  async getStatus(): Promise<boolean> {
    try {
      const res = await this.request("GET", "/api/status");
      return res.ok;
    } catch {
      return false;
    }
  }
}
