accepts `ReportScreen` (`screenWidth`, `screenHeight`, `pixelRatio`) |# sc-data-tunnel

Connects to Star Citizen's local gRPC telemetry stream
(`sc.game.telemetry.v1.GameTelemetryService/TelemetryStream`), keeps the latest data in memory,
and serves it as JSON over plain HTTP GET endpoints.

> The telemetry service is undocumented by CIG and build-specific. Protos and behaviour may change with patches.

## Game setup (LIVE)

The desktop app walks you through this: its **setup page** (tray → *Setup / diagnostics*, or
http://127.0.0.1:29100/setup) checks each step, and fixes what it can with one click after you
confirm. It opens by itself on first run when something is missing. *Disable telemetry* on the
same page undoes its changes. By hand:

1. Set a Windows user environment variable so the game starts its gRPC server:
   ```powershell
   [Environment]::SetEnvironmentVariable('GRPC_CLIENT_SERVER_ENABLED', 'true', 'User')
   ```
2. Fully quit the RSI Launcher (including the tray icon) and start it again so it picks up the variable.
3. Add the telemetry cvars to the channel's `user.cfg` (e.g. `…\StarCitizen\LIVE\user.cfg`):
   ```
   grpc.client.server.port = 2942
   server.game.telemetry.enabled = 1
   ```
   PTU and the other test channels use port `50051`.
4. Launch the game. `Game.log` should contain
   `Service 'sc.game.telemetry.v1.GameTelemetryService' registered`.
   Frames start flowing once you've spawned.

LIVE listens on `127.0.0.1:2942`. For the Node server, set `GRPC_ADDRESS` to match the channel.

## Protos

Copy `api.proto` and `types.proto` into `proto/sc/game/telemetry/v1/`. They're loaded at runtime,
so after a patch you just replace the files and restart. No code generation needed. Endpoint
sections are derived from the fields of `TelemetryStreamResponse`.

## Run

```sh
yarn install
yarn dev        # server (tsx watch) + debug page (Vite) together
# or
yarn build && yarn start
```

## Desktop app (.NET, preview)

A .NET 10 rewrite of the server lives in [server/](server/) (see [docs/PLAN.md](docs/PLAN.md), feature 2).
It serves the same endpoints, plus `maxAge` and `/schema`, and runs in the system tray. The tray icon
is green while frames arrive, amber when connected without recent frames, and red while waiting for
the game. Its tooltip shows the detected channel and build; while red, it names the first failing
setup check. Left click opens the setup page while a setup check fails, otherwise the debug page.
The right-click menu shows the app version and a live status line, and has *Open sc-data-tunnel*
(same as left click), *Open debug page*, *Setup / diagnostics*, *Copy page address*,
*Pair a device…*, *Open log folder*, *Start with Windows* (off by default), *Check for updates* (installed copies
only), *Restart sc-data-tunnel* (applies edits to `settings.json`) and *Exit*. Started with
`dotnet run`, Ctrl+C in the terminal exits it too.

It finds the game by itself, from the running `StarCitizen.exe`, the RSI Launcher log, or the
default install folder. It reads the installed build from `build_manifest.id` and the gRPC port
from the channel's `USER.cfg`. While the game runs, it also reads the build of the running session
from the `Game.log` header, so it can tell when the launcher patched the game mid-session (the
running game keeps the old build until it is restarted).

### Phones, tablets and other devices

The desktop app listens on this PC and on your LAN at the same time (`httpHost` `0.0.0.0`: one
dual-stack socket serving `127.0.0.1`, `localhost`/`::1` and the PC's LAN address, all logged at
start). Only this PC gets in without pairing. The default port is `29100`. A `settings.json`
written by an earlier build is upgraded once (`settingsVersion` 3): the old defaults
`"httpHost": "127.0.0.1"` and `"httpPort": 3000` become `0.0.0.0` and `29100`.

To pair a device, choose *Pair a device…* in the tray menu. The `/devices` page shows a QR
code and a 6-digit code. Scan the QR code on the phone, or open the address shown there and enter
the code. The code works once and expires after 10 minutes. A paired device keeps a token in a
cookie, and `/devices` lists paired devices with *Revoke*. Unpaired devices only see the pairing
page (API calls get `401`). Fixes, pairing and the device list stay limited to this PC.

Windows Firewall has to let the app in on private networks. The firewall check on `/devices` and
`/setup` has an *Allow on private networks* fix, which adds the rule after a UAC prompt. It also
replaces the block rule Windows adds if its own prompt was cancelled. Your Wi-Fi or Ethernet network
must be set to *Private*. To keep the app on this PC only, set `httpHost` to `127.0.0.1`.

Scripts can pair too: `POST /pair/claim` with `{ "code": "123456", "name": "…" }` returns a
`token`. Send it as `Authorization: Bearer <token>`.

### Layouts and viewer

`/view` lists the layouts, and `/view/<id>` shows one full screen on a phone, tablet or PC, with live
telemetry (swipe or use the tabs to change pages). Layouts are JSON files in
`%APPDATA%\sc-data-tunnel\layouts\`. The first run writes a sample (`sample-cockpit.json`). Until the
editor exists, edit the files by hand: open viewers pick up a saved change straight away. The model
is described in [docs/PLAN.md](docs/PLAN.md) (2.3, 2.5), and the TypeScript types are in
[web/src/layout/types.ts](web/src/layout/types.ts). Every widget still uses a plain placeholder
look, and buttons don't press keys yet (phase 5).

A device sends its screen size when it pairs (and again whenever it opens the viewer). It is one
size per device, the whole screen, whatever the orientation or browser bars. On `/devices`,
*New layout…* creates an empty layout for it in portrait or landscape, with touch-sized cells. The
viewer keeps that orientation: in full screen it locks the screen where the browser allows it
(Android), and otherwise a phone or tablet held the other way shows the page turned a quarter turn.
On a screen of another shape, the viewer keeps the layout's proportions (letterboxed) and says
which screen the layout was made for.

The viewer talks to the PC over one WebSocket (SignalR, `/hub`). Telemetry arrives there the same
way as on the SSE stream, along with layout changes. The hub only accepts this PC and paired
devices, from the app's own pages.

### Install and updates

Download `sc-data-tunnel-win-Setup.exe` from the
[latest release](https://github.com/palatinus-sb/sc-data-tunnel/releases/latest) and run it. It
installs per user into `%LocalAppData%\sc-data-tunnel\` without admin rights, and starts the tray
app. The installer isn't code-signed yet, so Windows SmartScreen asks for confirmation
(*More info → Run anyway*). A portable zip is published next to it.

Installed copies check GitHub Releases 30 s after start and then every 6 hours, and download new
versions in the background. When one is ready, the tray menu shows *Restart to update to …*. A
downloaded update is also applied the next time the app starts. Set `checkForUpdates` to `false`
to turn the automatic checks off. Uninstall from *Settings → Apps*. This also removes the
*Start with Windows* entry. Settings and logs in `%APPDATA%\sc-data-tunnel\` are kept.

**Releasing:** push a version tag (`git tag v0.2.0 && git push origin v0.2.0`). The
[release workflow](.github/workflows/release.yml) builds the debug page, runs the tests, publishes,
packs with Velopack (including a delta from the previous release) and uploads the GitHub release.

Protos are taken from the game rather than from `proto/`. Reflection is tried once per start (the
game doesn't offer it as of 4.10). Otherwise the descriptors are extracted from `StarCitizen.exe`
once per game build and cached in `%APPDATA%\sc-data-tunnel\protos\<channel>\<buildId>\`. The protos
bundled at build time are only a fallback.

```sh
yarn build                                   # builds the debug page into dist/web (optional)
dotnet run --project server/src/ScDataTunnel.App               # tray app
dotnet run --project server/src/ScDataTunnel.App -- --headless # server only, logs to the console
dotnet test server
dotnet publish server/src/ScDataTunnel.App -c Release -r win-x64 --self-contained -o publish
```

Settings are read from `%APPDATA%\sc-data-tunnel\settings.json`, which is created with defaults on
first run:

| Setting            | Default    | Notes |
| ------------------ | ---------- | ----- |
| `grpcAddress`      | `auto`     | `auto` = `127.0.0.1` and the port from the active channel's `USER.cfg` (else LIVE 2942, others 50051), or an explicit `host:port` |
| `channel`          | `auto`     | `auto` = the running game's channel, else LIVE; or `PTU`, `EPTU`, … |
| `gameDir`          | `null`     | The `StarCitizen` folder (holding `LIVE`, `PTU`, …) when it isn't found automatically |
| `httpHost`         | `0.0.0.0`  | Listens on the LAN, where devices must pair first; `127.0.0.1` keeps it on this PC |
| `httpPort`, `eventsBuffer`, `webDir` | as below | |
| `protoCacheBuilds` | `3`        | Game builds kept per channel in the proto cache |
| `checkForUpdates`  | `true`     | Check GitHub Releases for updates (installed copies only) |

The environment variables from the table below override them, as do `GAME_CHANNEL`, `GAME_DIR` and
`CHECK_FOR_UPDATES`.
`PROTO_DIR` and `PROTO_FILE` don't apply. Logs are written to `%APPDATA%\sc-data-tunnel\logs\`.

`/status` also reports `protoSource` (`reflection`, `cache`, `extracted` or `bundled`), `protoBuild`
and a `game` block: `running`, `pid`, `channel`, `dir`, and the installed build (`branch`,
`version`, `buildId`, `changelist`). While the game runs, `sessionVersion` and `sessionChangelist`
give the running session's build from `Game.log`. `patchedSinceLaunch` is `true` when the installed
build is newer than the running one. The proto cache then keeps serving the running session's
protos, if it has them, until the game restarts.

To run the extraction test against a real exe:
`$env:SC_EXE='…\StarCitizen\LIVE\Bin64\StarCitizen.exe'; dotnet test server`.

There is one difference from the Node server: a section's unset nested messages are left out
instead of being sent as `null`.

## Debug page

A live view of every section (pretty-printed JSON), the event log, and connection status.

- **Production** (`yarn build && yarn start`): http://127.0.0.1:29100/debug/
- **Development** (`yarn dev`): http://localhost:5173/debug/ — Vite with hot reload, proxying API
  calls to the Node server on `HTTP_PORT`. To work on the setup page, run the .NET app headless
  instead and open http://localhost:5173/setup.

The source is a Vite + React app in [web/](web/), routed with React Router (`/debug/`, `/setup`, `/devices`, `/pair`)
and built with base `/`, so its files are served from `/assets/`. It receives live data from `/telemetry/stream`
(Server-Sent Events) and has a pause button to freeze the view while inspecting values.
Values that change are highlighted for 1 s. The ⛶ button on a card shows that section fullscreen
(also reachable directly via the URL hash, e.g. `/debug/#vehicle`); `Esc` or ✕ returns to the grid.

## Configuration

Environment variables, or a `.env` file in the working directory (see `.env.example`):

| Variable        | Default                           | Notes                                  |
| --------------- | --------------------------------- | -------------------------------------- |
| `GRPC_ADDRESS`  | `127.0.0.1:2942`                  | Game telemetry server                  |
| `HTTP_HOST`     | `127.0.0.1` (.NET app: `0.0.0.0`) | Use `0.0.0.0` to expose on your LAN (the Node server has no pairing) |
| `HTTP_PORT`     | `29100`                           | Not 3000, which web dev servers use    |
| `PROTO_DIR`     | `./proto`                         | Proto include root                     |
| `PROTO_FILE`    | `sc/game/telemetry/v1/api.proto`  | Entry proto, relative to `PROTO_DIR`   |
| `EVENTS_BUFFER` | `100`                             | Number of recent events kept           |
| `WEB_DIR`       | `./dist/web`                      | Built debug page                       |

## Endpoints

All responses are JSON with `Access-Control-Allow-Origin: *`, except the setup fixes, the
pairing endpoints, layout writes and the hub. In the .NET app, requests from other devices need a paired token (see above).

| Endpoint                          | Returns |
| --------------------------------- | ------- |
| `GET /`                           | List of available endpoints |
| `GET /status`                     | `connected`, `lastFrameAt`, `framesReceived`, `connectedSince`, `lastError` |
| `GET /telemetry`                  | Status plus every section |
| `GET /telemetry/<section>`        | `{ data, updatedAt, connected }` for one section, e.g. `vehicle`, `weapons`, `actor`, `turret`, `force-feedback` (snake_case also accepted) |
| `GET /telemetry/events?since=…`   | Buffered recent events, each with `seq` and `receivedAt`; `since` is epoch ms or an ISO date |
| `GET /telemetry/stream`           | Server-Sent Events: `snapshot` on connect, `update` (changed sections + new events, ≤ 10 Hz), `status` every 1 s |
| `?maxAge=…` (.NET app)            | On `/telemetry` and `/telemetry/<section>`: sections not updated within `maxAge` (`2000`, `500ms`, `2s`, `1m`) return `data: null` and `stale: true` |
| `GET /schema` (.NET app)          | Sections → message types, every message's fields (type, JSON type, repeated, optional) and enum values |
| `GET /setup/checks` (.NET app)    | The setup checklist: `checks` (each with `id`, `status` = `ok` / `failed` / `waiting` / `skipped`, `title`, `detail`, `manual` steps and an optional `fix`), `firstProblem`, `supported` |
| `POST /setup/fixes/<id>` (.NET app) | Applies a fix: `envVar`, `userCfg`, `restartLauncher`, `firewall` or `disable`. Returns `{ ok, message, report }`. Only from this PC, same-origin, with the header `X-Sc-Data-Tunnel: 1`; otherwise `403` |
| `GET /devices/list` (.NET app)    | This PC only: `lan`, `urls` (addresses for other devices), `pairing` (the active code and `expiresAt`, or `null`), `devices` (`id`, `name`, `pairedAt`, `lastSeen`, `screen`: `width` ≤ `height` in CSS px and `pixelRatio`, or `null` until the device reports it) |
| `POST /devices/pairing` (.NET app) | This PC only, with `X-Sc-Data-Tunnel: 1`: starts pairing, returns `{ code, expiresAt, urls }` |
| `DELETE /devices/<id>` (.NET app) | This PC only, with `X-Sc-Data-Tunnel: 1`: revokes a device (`204`) |
| `GET /pair/status` (.NET app)     | `client` (`local`, `paired` or `anonymous`), `name`, `suggestedName` |
| `POST /pair/claim` (.NET app)     | JSON `{ code, name?, screen? }` (`screen`: `screenWidth`, `screenHeight`, `pixelRatio`; a bad one is ignored). Sets the token cookie and returns `{ id, name, token }`, or `401` |
| `GET /debug/`                     | Debug page |
| `GET /setup` (.NET app)           | Setup page |
| `GET /devices`, `GET /pair` (.NET app) | Devices page (this PC), pairing page (other devices) |
| `GET /layouts` (.NET app)         | `layouts`: `id`, `name`, `pages` (count), `updatedAt` |
| `GET /layouts/<id>` (.NET app)    | The layout JSON, with an `ETag` (`If-None-Match` gives `304`) |
| `PUT /layouts/<id>`, `DELETE /layouts/<id>` (.NET app) | Saves (JSON with matching `id`, a `name`, an integer `version` and a `pages` array, up to 1 MB) or deletes a layout. For now only from this PC, same-origin, with `X-Sc-Data-Tunnel: 1` |
| `/hub` (.NET app)                 | SignalR hub for the viewer, same-origin only, this PC and paired devices. Sends `snapshot`, `update` and `status` (as on `/telemetry/stream`) and `layoutChanged` (`id`, `etag`, `deleted`); accepts `ReportScreen` |
| `GET /view`, `GET /view/<id>` (.NET app) | Layout list, viewer |

Sections keep their last received value when a frame omits them, and after the game disconnects.
The client reconnects automatically (backoff 1s → 15s).
