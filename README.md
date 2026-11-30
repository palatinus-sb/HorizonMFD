# sc-data-tunnel

A Windows tray app that connects to Star Citizen's local gRPC telemetry stream
(`sc.game.telemetry.v1.GameTelemetryService/TelemetryStream`), keeps the latest data in memory,
and serves it as JSON over plain HTTP GET endpoints, plus a live viewer for phones and tablets.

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

## Desktop app

The app is a .NET 10 program in [server/](server/) (see [docs/PLAN.md](docs/PLAN.md), feature 2)
that runs in the system tray. The tray icon
is green while frames arrive, amber when connected without recent frames, and red while waiting for
the game. Its tooltip shows the detected channel and build; while red, it names the first failing
setup check. Left click opens the setup page while a setup check fails, otherwise the home page
(`/`), which links to every other page. The right-click menu shows the app version and a live status line, and has *Open sc-data-tunnel*
(same as left click), *Open editor*, *Open viewer*, *Settings…*, *Open debug page*, *Setup / diagnostics*, *Copy page address*,
*Pair a device…*, *Open log folder*, *Start with Windows* (off by default), *Check for updates* (installed copies
only), *Restart sc-data-tunnel* (applies changed settings) and *Exit*. Started with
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
`%APPDATA%\sc-data-tunnel\layouts\`. The first run writes a sample (`sample-cockpit.json`). Open
viewers pick up a saved change straight away, from the editor or from a hand edit of the file. Widgets
always show the last value received; when frames stop coming for 5 s, the page says so on top. The
TypeScript types are in [web/src/layout/types.ts](web/src/layout/types.ts). Each widget is a *kind*
with only its own options; each kind (its defaults, drawing and editor) is one file in
[web/src/widgets/](web/src/widgets/).

| Group | Kinds |
|---|---|
| Controls | Touch button, split-legend button, lit-frame key, autopilot key, rocker switch (one or two) |
| Readouts | Edge lamp, HUD tag, icon lamp, annunciator (master warning / caution), memo, character LCD, gauge, label |

A widget's kind can't be changed; to try another one, add it and remove the old one. Layouts saved
before widget kinds (layout version 1) open without their widgets, with a note saying how many were
left out; so do gauges and readouts, which were removed. The viewer shows no context menu (right-click
or long press), so holding a button keeps it held.

#### Editing layouts

`/edit` lists the layouts, with *Duplicate*, *Export* (a JSON file), *Delete*, *Import a file…* and a
new blank layout for a paired device's screen (either way round) or a size typed in. `/edit/<id>` is the editor, made for a PC or tablet:
- Add widgets from the palette (click, or drag onto the grid). Drag a widget to move it, and the
  handles of the selected one to resize it. Widgets can't overlap; a red outline shows where one
  can't go.
- The side panel edits the selected widget: *Options* (only that kind's own: e.g. a lamp's label,
  color and *Lit when*, a memo's lines, an LCD's two lines and backlight, a bar's field, range and
  zones) and, for controls, *Action* (the key to press, with *Record key*). With nothing selected it
  edits the layout's name, grid and theme. Text fields take placeholders: `{vehicle.some.field:1}`
  shows a field with 1 decimal, `{value}` the widget's own value.
- Conditions (a lamp's *Lit when*, a button's *Active* and *Processing*, a memo line, a split legend)
  are rules over any telemetry fields, joined by *all* or *any*, each one negatable, with a live ✓/✗.
  Fields come from a searchable field picker with live values.
- Buttons are *pressed* while held. Given *Active* or *Processing* conditions, they also show an
  in-game state: *processing* or *active* (checked in that order) when the condition matches,
  *standby* otherwise, and they can show processing for a *pending* time after a press. Without
  conditions they're plain push buttons. A touch button's states each set their own label, second
  line, frame color and animation. The split-legend button's upper and lower legends are lamps of
  their own: each has its text and color, *Light while held*, *Lit when* and *Blinking when*
  conditions, and a time to blink after a press (until it runs out or that legend's conditions
  change), so the lower legend can stay lit while the upper one blinks; a legend can have a box
  around it. The lit-frame and autopilot keys, rockers and split buttons can show processing (or a
  pending press) steadily instead of blinking. The preview strip at the
  top of the panel shows any state on the canvas without changing the layout.
- A label is one line: fixed text (with placeholders) or a value, written with the value's format
  (decimals, unit, labels for the choices), with its own alignment (across and up/down), size and color.
- An edge lamp's bar sits on any side (the text aligns to it), and is as long as the cell, the text
  or a percentage, at any thickness. A memo's lines are rows that open to edit and reorder by dragging.
- Groups: drag over empty cells to draw one, or Ctrl/Shift-click widgets and choose *Group*. Click an
  empty spot inside a group to select it; dragging it moves its widgets along, its handles resize
  only the frame. Its panel sets the frame (line, none, chamfer, brackets, plate or hazard stripes)
  with its colors and line width, the title (text, place, color, font, size, stencil capitals), and *Dimmed when* (a condition that
  dims the group and ignores presses inside it). *Ungroup* (or Del) removes only the frame.
- Icons are images (a symbol or emoji can go in the text instead): *Upload…* adds PNG, JPEG, GIF, WebP or SVG files (up
  to 1 MB) to the PC, in `%APPDATA%\sc-data-tunnel\layouts\images\`, shared by all layouts. Layouts
  refer to them by name (`"icon": { "image": "gear.png" }`). Uploading and removing work on this PC only.
- Gauges fill a track drawn as lines, checker squares or solid, in the body color (the theme's
  active by default), with optional colored caps at either end (dim, bright where filled) and a line
  at the value. They glide between values, and their numbers change at most about 5 times a second
  so they stay readable. *Smooth changes* turns this off per gauge (`"smooth": false`).
- The physical cockpit buttons behave like the touch button (held, and optional Active / Processing
  conditions and a pending time). The *lit-frame key*'s frame glows when on, and its legend can be
  white paint or lit. The *autopilot key* has a light under the legend, as LED cells or a solid bar.
  A *rocker switch* cell holds one switch (aligned left, center or right) or two, each with its own
  label, action and states; the Action tab has one section per switch.
- Themes: the colors the viewer draws with (background, group frames, text, dim text, the
  standby, active, processing and not-sent states, and *available*, a green for success states;
  active is also the viewer's highlight), plus
  named colors of the layout's own. Each kind picks its default colors from the theme (a touch
  button's frame is standby, a lamp is active) and can set its own. The first swatches in any color field are the theme's: picking
  one stores a reference (shown as `theme: standby`, saved as `var(--theme-standby)`), so the widget
  follows the theme when that color changes. A custom color can be picked or typed as a hex code.
- Theme presets after the ship manufacturers (RSI, Drake, Aegis, Anvil, Origin, MISC, Crusader,
  ARGO, Consolidated Outland, Greycat, Aopoa, Gatac, Esperia, Banu, Mirai). CIG publishes no
  per-manufacturer HUD colors, so each is read off in-game screenshots of that manufacturer's MFDs. *Match the ship you're in* draws the layout with the
  preset of the current ship's manufacturer (from live telemetry: the vehicle's manufacturer, else its
  class name or name), and with its own colors outside a ship.
- Pages: add, rename (double-click a tab), move and delete.
- Undo and redo (Ctrl+Z, Ctrl+Y), Delete, Ctrl+D (duplicate), arrow keys (move; with Shift, resize).
- **Save** (Ctrl+S) writes the layout to the PC. If it was changed elsewhere in the meantime
  (another editor or a hand edit), the save is refused and the editor offers to load that version
  or overwrite it. Saving only works on this PC; a paired device can open the editor but not save.

The settings page, `/settings` (tray → *Settings…*, this PC only), edits `settings.json`: the
channel, game folder and telemetry address, LAN access and port, bringing the game to the front,
sending key presses when the game isn't focused, and update checks. Most changes apply after a restart, which *Restart now* does from the page.
It also has:
- *Protos*: which protos decode the telemetry and for which build, *Re-extract now* (scans the game's
  exe again, for when the telemetry looks wrong after a patch) and *Export protos in use* (a zip of
  the `.proto` files rebuilt from the protos in use, plus `descriptors.binpb` for
  `protoc --descriptor_set_in`). Each cached build (LIVE, PTU, …) has its own *Export* in the table.
- *Backups*: *Back up now* writes a zip of the layouts, their images and `settings.json` to
  `Documents\sc-data-tunnel\backups\`, named with the date and time. Paired devices aren't included.
  The list has *Restore*, which asks first, then replaces the current layouts and settings. Backups are
  only made when asked for, and uninstalling never deletes them.


#### Key presses

Buttons press keys on the PC. An `action` names keys with Star Citizen's names (`n`, `f1`, `np_1`,
`space`, modifiers `lalt`, `rctrl`, …), for example
`{ "kind": "tap", "keys": { "modifiers": ["lalt"], "key": "c" } }`. The kinds are `tap`, `hold`,
`longPress` and `sequence`; Star Citizen actions by name (`scAction`) come with the keybinds later.
- Keys only go to Star Citizen when it is the **focused window** on the PC. Otherwise the press is
  dropped, so nothing gets typed into another app. While the focus check is on, the viewer's toolbar
  shows whether the game is focused (it flashes when a press is dropped for it). A phone or tablet
  doesn't take focus away from the game; a browser on the same PC does. With
  *Bring the game to the front* on the settings page (`"bringGameToFront": true`) the app tries to bring the game to the front first,
  which Windows doesn't always allow.
- *Send key presses even when Star Citizen isn't the active window* (`"sendWhenNotFocused": true`,
  off by default) skips the focus check: presses go to whichever window is in front, so keys can
  land in another app. The game must still be running, and the administrator check still applies.
- If Star Citizen runs as administrator, Windows blocks key presses from a normal app. The viewer
  warns about it; run SC Data Tunnel as administrator too.
- When a viewer disconnects (tab closed, Wi-Fi lost), every key it still held is released.
- Key presses use `SendInput`, as Stream Deck and similar tools do; nothing is injected into the game.

A device sends its screen size when it pairs (and again whenever it opens the viewer). It is one
size per device, the whole screen, whatever the orientation or browser bars. On `/devices`,
*New layout…* creates an empty layout for it in portrait or landscape, with touch-sized cells. The
viewer keeps that orientation: in full screen it locks the screen where the browser allows it
(Android), and otherwise a phone or tablet held the other way shows the page turned a quarter turn.
On a screen of another shape, the viewer keeps the layout's proportions (letterboxed) and says
which screen the layout was made for.

On a phone or tablet, *Add to Home Screen* (Safari's share menu, or Chrome's menu) installs the viewer
as an app that opens full screen on `/view`. The home screen app keeps its own cookies, so pair it
once more from there. The viewer keeps the screen on while it is open: with the Wake Lock API where
the browser allows it (only on the PC itself, since the LAN address isn't HTTPS), and otherwise by
playing a tiny silent video in a loop, which starts with the first tap. A ☀ in the toolbar shows
it is working.

The viewer talks to the PC over one WebSocket (SignalR, `/hub`). Telemetry arrives there the same
way as on the SSE stream, along with layout changes and key presses. The hub only accepts this PC and paired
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
*Start with Windows* entry, and asks whether to remove the firewall rule, the game setup changes
(the environment variable and the `user.cfg` lines) and the app data in
`%APPDATA%\sc-data-tunnel\` (layouts, settings, paired devices, logs, proto cache). Nothing is ticked
at first, and the question closes after 22 s, keeping everything. Backups in Documents are kept.

**Releasing:** push a version tag (`git tag v0.2.0 && git push origin v0.2.0`). The
[release workflow](.github/workflows/release.yml) builds the debug page, runs the tests, publishes,
packs with Velopack (including a delta from the previous release) and uploads the GitHub release.
A tag with a pre-release suffix (`git tag v0.2.0-beta.1 && git push origin v0.2.0-beta.1`) is
published as a GitHub pre-release. Stable installs ignore it and stay on stable releases; a
pre-release install updates to newer pre-releases and to stable ones. A pre-release version sorts
before the final one (`0.2.0-beta.1` < `0.2.0`), so a beta tester moves on to the final release.

### Protos

Protos are taken from the game rather than from `proto/`. Reflection is tried once per start (the
game doesn't offer it as of 4.10). Otherwise the descriptors are extracted from `StarCitizen.exe`
once per game build and cached in `%APPDATA%\sc-data-tunnel\protos\<channel>\<buildId>\`. The protos
in `proto/sc/game/telemetry/v1/` are compiled in at build time and are only a fallback. The settings
page can extract them again and export them as `.proto` files. Endpoint
sections are derived from the fields of `TelemetryStreamResponse`.

### Build and run

```sh
yarn install && yarn build                   # builds the web pages into dist/web
dotnet run --project server/src/ScDataTunnel.App               # tray app
dotnet run --project server/src/ScDataTunnel.App -- --headless # server only, logs to the console
dotnet test server
dotnet publish server/src/ScDataTunnel.App -c Release -r win-x64 --self-contained -o publish
```

Settings are read from `%APPDATA%\sc-data-tunnel\settings.json` (the `/settings` page edits most of them), which is created with defaults on
first run:

| Setting            | Default    | Notes |
| ------------------ | ---------- | ----- |
| `grpcAddress`      | `auto`     | `auto` = `127.0.0.1` and the port from the active channel's `USER.cfg` (else LIVE 2942, others 50051), or an explicit `host:port` |
| `channel`          | `auto`     | `auto` = the running game's channel, else LIVE; or `PTU`, `EPTU`, … |
| `gameDir`          | `null`     | The `StarCitizen` folder (holding `LIVE`, `PTU`, …) when it isn't found automatically |
| `httpHost`         | `0.0.0.0`  | Listens on the LAN, where devices must pair first; `127.0.0.1` keeps it on this PC |
| `httpPort`         | `29100`    | Not 3000, which web dev servers use |
| `eventsBuffer`     | `100`      | Number of recent events kept |
| `webDir`           | `dist/web` | Built web pages |
| `protoCacheBuilds` | `3`        | Game builds kept per channel in the proto cache |
| `checkForUpdates`  | `true`     | Check GitHub Releases for updates (installed copies only) |
| `bringGameToFront` | `false`    | On a button press while another window has focus, try to bring Star Citizen to the front instead of dropping the press |
| `sendWhenNotFocused` | `false`  | Send key presses even when Star Citizen isn't the active window (they go to whichever window is in front) |

For development, the environment variables `GRPC_ADDRESS`, `GAME_CHANNEL`, `GAME_DIR`, `HTTP_HOST`,
`HTTP_PORT`, `EVENTS_BUFFER`, `WEB_DIR` and `CHECK_FOR_UPDATES` override the file. Logs are written
to `%APPDATA%\sc-data-tunnel\logs\`.

`/status` also reports `protoSource` (`reflection`, `cache`, `extracted` or `bundled`), `protoBuild`
and a `game` block: `running`, `pid`, `channel`, `dir`, and the installed build (`branch`,
`version`, `buildId`, `changelist`). While the game runs, `sessionVersion` and `sessionChangelist`
give the running session's build from `Game.log`. `patchedSinceLaunch` is `true` when the installed
build is newer than the running one. The proto cache then keeps serving the running session's
protos, if it has them, until the game restarts. The `input` block says whether key presses can
reach the game: `supported`, `gameFocused`, `gameElevated`, and `focusCheck` (`false` while
`sendWhenNotFocused` is on).

To run the extraction test against a real exe:
`$env:SC_EXE='…\StarCitizen\LIVE\Bin64\StarCitizen.exe'; dotnet test server`.

## Debug page

A live view of every section (pretty-printed JSON), the event log, and connection status.

- **Production** (after `yarn build`, served by the app): http://127.0.0.1:29100/debug/
- **Development** (`yarn dev`): http://localhost:5173/debug/ — Vite with hot reload, proxying API
  calls to the app on `HTTP_PORT` (run it with `--headless`). `yarn typecheck` and `yarn test`
  check the web code.

The source is a Vite + React app in [web/](web/), routed with React Router (`/`, `/debug/`, `/setup`, `/devices`, `/pair`, `/view`, `/edit`, `/settings`)
and built with base `/`, so its files are served from `/assets/`. Every page is loaded when opened. The pages use
[Ant Design](https://ant.design) components with one dark theme ([web/src/ui/](web/src/ui/)); widgets don't.
The home page (`/`) has a card for each page, and the pages on the PC share a header with the app's menu.
Phones and tablets only see the layouts there.

The debug page receives live data from `/telemetry/stream`
(Server-Sent Events) and has a pause button to freeze the view while inspecting values.
Values that change are highlighted for 1 s. The fullscreen button on a card shows that section fullscreen
(also reachable directly via the URL hash, e.g. `/debug/#vehicle`); `Esc` or ✕ returns to the grid.

## Endpoints

All responses are JSON with `Access-Control-Allow-Origin: *`, except the setup fixes, the
pairing endpoints, layout writes and the hub. Requests from other devices need a paired token (see above).
A section's unset nested messages are left out rather than sent as `null`.

| Endpoint                          | Returns |
| --------------------------------- | ------- |
| `GET /api`                        | List of available endpoints |
| `GET /status`                     | `connected`, `lastFrameAt`, `framesReceived`, `connectedSince`, `lastError` |
| `GET /telemetry`                  | Status plus every section |
| `GET /telemetry/<section>`        | `{ data, updatedAt, connected }` for one section, e.g. `vehicle`, `weapons`, `actor`, `turret`, `force-feedback` (snake_case also accepted) |
| `GET /telemetry/events?since=…`   | Buffered recent events, each with `seq` and `receivedAt`; `since` is epoch ms or an ISO date |
| `GET /telemetry/stream`           | Server-Sent Events: `snapshot` on connect, `update` (changed sections + new events, ≤ 10 Hz), `status` every 1 s |
| `?maxAge=…`            | On `/telemetry` and `/telemetry/<section>`: sections not updated within `maxAge` (`2000`, `500ms`, `2s`, `1m`) return `data: null` and `stale: true` |
| `GET /schema`          | Sections → message types, every message's fields (type, JSON type, repeated, optional) and enum values |
| `GET /input/keys`      | `keys`: the key names layouts can press; `modifiers`: the ones a combo may hold |
| `GET /setup/checks`    | The setup checklist: `checks` (each with `id`, `status` = `ok` / `failed` / `waiting` / `skipped`, `title`, `detail`, `manual` steps and an optional `fix`), `firstProblem`, `supported` |
| `POST /setup/fixes/<id>` | Applies a fix: `envVar`, `userCfg`, `restartLauncher`, `firewall` or `disable`. Returns `{ ok, message, report }`. Only from this PC, same-origin, with the header `X-Sc-Data-Tunnel: 1`; otherwise `403` |
| `GET /devices/list`    | This PC only: `lan`, `urls` (addresses for other devices), `pairing` (the active code and `expiresAt`, or `null`), `devices` (`id`, `name`, `pairedAt`, `lastSeen`, `screen`: `width` ≤ `height` in CSS px and `pixelRatio`, or `null` until the device reports it) |
| `POST /devices/pairing` | This PC only, with `X-Sc-Data-Tunnel: 1`: starts pairing, returns `{ code, expiresAt, urls }` |
| `DELETE /devices/<id>` | This PC only, with `X-Sc-Data-Tunnel: 1`: revokes a device (`204`) |
| `GET /pair/status`     | `client` (`local`, `paired` or `anonymous`), `name`, `deviceId` (both when paired), `suggestedName` |
| `POST /pair/claim`     | JSON `{ code, name?, screen? }` (`screen`: `screenWidth`, `screenHeight`, `pixelRatio`; a bad one is ignored). Sets the token cookie and returns `{ id, name, token }`, or `401` |
| `GET /`                           | Home page: a card for each page |
| `GET /debug/`                     | Debug page |
| `GET /setup`           | Setup page |
| `GET /devices`, `GET /pair` | Devices page (this PC), pairing page (other devices) |
| `GET /layouts`         | `layouts`: `id`, `name`, `pages` (count), `updatedAt` |
| `GET /layouts/<id>`    | The layout JSON, with an `ETag` (`If-None-Match` gives `304`) |
| `PUT /layouts/<id>`, `DELETE /layouts/<id>` | Saves (JSON with matching `id`, a `name`, an integer `version` and a `pages` array, up to 1 MB) or deletes a layout. Only from this PC, same-origin, with `X-Sc-Data-Tunnel: 1`. A save returns the new `ETag`. With `If-Match` it is refused (`412 { error, etag }`) unless the stored layout still has that ETag; with `If-None-Match: *`, unless there is none yet |
| `GET /images`, `GET /images/<name>` | `images`: `name`, `url`, `size`, `updatedAt`; or the image itself, with an `ETag`. SVGs come with a sandboxing `Content-Security-Policy` |
| `POST /images?name=<file name>`, `DELETE /images/<name>` | Uploads an image as the request body (PNG, JPEG, GIF, WebP or SVG, detected from the bytes; up to 1 MB) and returns `201 { name, url }`, or deletes one. The name comes from the file name; the same bytes again return the existing image. Only from this PC, same-origin, with `X-Sc-Data-Tunnel: 1` |
| `/hub`                 | SignalR hub for the viewer, same-origin only, this PC and paired devices. Sends `snapshot`, `update` and `status` (as on `/telemetry/stream`) and `layoutChanged` (`id`, `etag`, `deleted`); accepts `ReportScreen` |
| `GET /view`, `GET /view/<id>` | Layout list, viewer |
| `GET /edit`, `GET /edit/<id>` | Layout list for editing, editor |
| `GET /settings`        | Settings page (this PC) |
| `GET /settings/values` | This PC only, same-origin: `file` (the edited settings as in `settings.json`), `running` (what the app runs on), `next` (what a restart would use), `envOverrides`, `restartPending`, `liveSettings`, `canRestart`, `path` |
| `PUT /settings/values` | This PC only, with `X-Sc-Data-Tunnel: 1`: JSON `{ grpcAddress, channel, gameDir, httpHost, httpPort, bringGameToFront, checkForUpdates, sendWhenNotFocused }`. Returns `{ restartRequired, warnings }`, or `400 { error, errors }` naming each bad setting. Other settings in the file are kept |
| `POST /settings/restart` | This PC only, with `X-Sc-Data-Tunnel: 1`: restarts the tray app (`202`), or `409` when it can't (headless) |
| `GET /settings/protos` | This PC only: `source`, `build`, `extracting`, `lastError`, `lastExtractedAt`, `install` (`channel`, `exePath`), `cached` builds, `cacheDir` |
| `POST /settings/protos/reextract` | This PC only, with `X-Sc-Data-Tunnel: 1`: scans the game's exe again (`202`; `409` while one runs). Poll `GET /settings/protos` for the result |
| `GET /settings/protos/export` | This PC only: a zip of the `.proto` files rebuilt from the protos in use (or a cached build's, with `?channel=&buildKey=`), and `descriptors.binpb` |
| `GET /settings/backups` | This PC only: `folder`, `canOpenFolder`, `backups` (`name`, `size`, `createdAt`, newest first) |
| `POST /settings/backups` | This PC only, with `X-Sc-Data-Tunnel: 1`: writes a backup, `201 { backup }` |
| `POST /settings/backups/<name>/restore` | This PC only, with `X-Sc-Data-Tunnel: 1`: replaces the layouts, images and settings with the backup's. `{ restartRequired, layouts, images }`, or `400 { error }` with nothing changed |
| `POST /settings/backups/open-folder` | This PC only, with `X-Sc-Data-Tunnel: 1`: opens the backups folder in Explorer (`409` when headless) |
| `GET /manifest.webmanifest`, `/icons/…`, `/sw.js` | The installable app's manifest and icons (open to unpaired devices) and service worker |

Sections keep their last received value when a frame omits them, and after the game disconnects.
The client reconnects automatically (backoff 1s → 15s).
