# busybar-opencode

An [OpenCode](https://opencode.ai) plugin that drives a [BUSY Bar](https://busy.app/) hardware display with live AI session status.

```
┌──────────────────────────────────────────┐
│ ■  my-project session                    │  ← status dot + session title
│ working                                  │  ← current tool or status
└──────────────────────────────────────────┘
```

**What it does:**

- Shows the current session title and status on the 72×16 LED display in real time
- Status dot changes colour: grey (idle) · purple (thinking) · blue (working) · amber (allow?) · green (done) · red (error)
- When OpenCode asks for a tool permission, the display blinks amber and lets you approve from the physical device — scroll the encoder to pick `once / always / reject`, press **OK** to confirm
- Receives live push events from OpenCode (no polling needed) via the plugin event API

## Prerequisites

- [OpenCode](https://opencode.ai) installed and in `$PATH`
- [Node.js](https://nodejs.org) or [Bun](https://bun.sh) for `npm install` / `bun install`
- A BUSY Bar connected over USB (`10.0.4.20`) or Wi-Fi

## Installation

### 1. Clone into your project's `.opencode/plugins/` directory

```sh
# Inside any project where you use OpenCode
mkdir -p .opencode/plugins
cd .opencode/plugins
git clone https://github.com/YOUR_ORG/busybar-opencode.git
cd busybar-opencode
npm install   # or: bun install
```

> The plugin file lives at `.opencode/plugins/busybar-opencode/.opencode/plugins/busybar.ts`.
> OpenCode scans `.opencode/plugins/**/*.ts` recursively, so it will be picked up automatically.

Alternatively, copy just the single plugin file:

```sh
mkdir -p .opencode/plugins
curl -o .opencode/plugins/busybar.ts \
  https://raw.githubusercontent.com/YOUR_ORG/busybar-opencode/main/.opencode/plugins/busybar.ts
```

If you copy the single file, make sure `protobufjs` is available in `node_modules` (needed for the BUSY Bar WebSocket decoder):

```sh
npm install protobufjs   # or: bun add protobufjs
```

### 2. Set environment variables

Create a `.env` in your project root (or export them in your shell):

```sh
BUSY_BAR_ADDR=http://10.0.4.20        # USB default; change for Wi-Fi
BUSY_HTTP_PASSWORD=                    # leave empty for USB; set for Wi-Fi
```

Optional:

```sh
BUSY_DISPLAY_PRIORITY=50
BUSY_APP_NAME=busybar-opencode
```

See `.env.example` for a template.

### 3. Run OpenCode normally

```sh
opencode
```

OpenCode loads plugins from `.opencode/plugins/` automatically. No extra flags needed.

## Display layout

```
Row 0 (y=0):  [dot] session title (up to 13 chars)
Row 1 (y=9):  tool name  OR  status label
```

| Status | Colour | Label |
|--------|--------|-------|
| idle | grey | waiting |
| thinking | purple | thinking |
| running | blue | working |
| pending (permission) | amber (blinking) | allow? [once] |
| completed | green | done |
| error | red | error |

## Physical controls (when a permission prompt appears)

| Input | Action |
|-------|--------|
| Encoder CW | Cycle to next reply option (`once → always → reject`) |
| Encoder CCW | Cycle to previous reply option |
| BACK button | Jump to `reject` |
| OK button | Send the selected reply to OpenCode |

## Configuration reference

| Variable | Default | Description |
|----------|---------|-------------|
| `BUSY_BAR_ADDR` | `http://10.0.4.20` | HTTP address of your BUSY Bar |
| `BUSY_HTTP_PASSWORD` | _(empty)_ | API password (Wi-Fi only; USB needs none) |
| `BUSY_APP_NAME` | `busybar-opencode` | Application name shown in BUSY Bar UI |
| `BUSY_DISPLAY_PRIORITY` | `50` | Display layer priority (higher = on top) |

---

## AI agent install prompt

Copy and paste the following into OpenCode (or any AI coding assistant) to have it install the plugin automatically in your current project:

```
Install the busybar-opencode OpenCode plugin in this project.

Steps:
1. Create the directory .opencode/plugins/ if it does not exist.
2. Download the plugin file from:
   https://raw.githubusercontent.com/YOUR_ORG/busybar-opencode/main/.opencode/plugins/busybar.ts
   and save it as .opencode/plugins/busybar.ts
3. Check if protobufjs is already in node_modules. If not, run:
   npm install protobufjs   (or bun add protobufjs if this project uses Bun)
4. Check if a .env file exists in the project root. If it does not, create one.
   Add these lines only if they are not already present:
     BUSY_BAR_ADDR=http://10.0.4.20
     BUSY_HTTP_PASSWORD=
5. Confirm the plugin file is at .opencode/plugins/busybar.ts and print a
   one-line summary of what was done.

Do not modify any existing source files. Do not commit anything.
```

> Replace `YOUR_ORG` with the actual GitHub org/user before sharing.

## How it works

The plugin is a single TypeScript file loaded by OpenCode at startup. It:

1. Subscribes to OpenCode push events (`session.status`, `permission.asked`, `permission.replied`) via the plugin event API — no database polling.
2. Opens a WebSocket to the BUSY Bar (`ws://{addr}/api/status/ws`) to receive physical encoder and button input, decoded from binary protobuf using an inlined schema.
3. Sends display updates to the BUSY Bar HTTP API (`POST /api/display/draw`).

The protobuf schema is inlined in the plugin file so there are no additional build steps or generated code.

## License

MIT
