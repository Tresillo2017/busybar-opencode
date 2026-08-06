#!/usr/bin/env python3
"""BusyBar OpenCode: live session status, tool progress and navigation on your BUSY Bar.

    python app.py --host 127.0.0.1:8080             # safe emulator demo
    BUSY_HTTP_PASSWORD=... python app.py --live     # real BUSY Bar + OpenCode

The controller itself is TypeScript (run directly by Bun — no build step needed).

Requirements: Bun 1.0+ (bun.sh), OpenCode CLI installed (opencode.ai)
"""

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

APP = "busybar-opencode"


def base_url(host: str) -> str:
    value = host.rstrip("/")
    return value if value.startswith(("http://", "https://")) else "http://" + value


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="10.0.4.20", help="BUSY Bar ip[:port]")
    parser.add_argument(
        "--password",
        default=os.environ.get("BUSY_HTTP_PASSWORD"),
        help="local HTTP API password (prefer BUSY_HTTP_PASSWORD env var)",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="connect to the running OpenCode process instead of using demo data",
    )
    parser.add_argument(
        "--db",
        default=os.path.expanduser("~/.local/share/opencode/opencode.db"),
        help="path to OpenCode SQLite database (default: ~/.local/share/opencode/opencode.db)",
    )
    parser.add_argument(
        "--refresh-ms",
        type=int,
        default=1000,
        help="how often to poll OpenCode status in milliseconds (default: 1000)",
    )
    args = parser.parse_args()

    bun = shutil.which("bun")
    if not bun:
        parser.error("Bun is required; install it from https://bun.sh")

    url = base_url(args.host)
    password = args.password or ""

    # Over Wi-Fi a password is required; over USB (10.0.4.20) it is not needed
    host_only = args.host.split(":", 1)[0]
    is_usb = host_only == "10.0.4.20"
    is_loopback = host_only in {"127.0.0.1", "localhost"}
    if not password and is_loopback:
        password = "emulator"
    if not password and not is_usb and not is_loopback:
        parser.error(
            "set BUSY_HTTP_PASSWORD or pass --password when connecting over Wi-Fi"
        )

    pkg_dir = Path(__file__).resolve().parent

    env = os.environ.copy()
    env.update(
        {
            "BUSY_BAR_ADDR": url,
            "BUSY_HTTP_PASSWORD": password,
            "BUSY_APP_NAME": APP,
            "OPENCODE_DB_PATH": args.db,
            "OPENCODE_REFRESH_MS": str(args.refresh_ms),
        }
    )

    mode = "start" if args.live else "demo"
    # Bun runs TypeScript natively — no build step required
    entry = pkg_dir / "src" / "cli.ts"
    command = [bun, "run", str(entry), mode]

    print(f"{APP} ({mode}) -> {url}  (Ctrl-C to stop)", flush=True)
    try:
        return subprocess.run(
            command, env=env, cwd=str(pkg_dir), check=False
        ).returncode
    except KeyboardInterrupt:
        print("\nstopped.")
        return 0


if __name__ == "__main__":
    sys.exit(main())
