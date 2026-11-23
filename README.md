# sc-data-tunnel

Connects to Star Citizen's local gRPC telemetry stream
(`sc.game.telemetry.v1.GameTelemetryService/TelemetryStream`), keeps the latest data in memory,
and serves it as JSON over plain HTTP GET endpoints.

> The telemetry service is undocumented by CIG and build-specific. Protos and behaviour may change with patches.

## Game setup (LIVE)

1. Set a Windows user environment variable so the game starts its gRPC server:
   ```powershell
   [Environment]::SetEnvironmentVariable('GRPC_CLIENT_SERVER_ENABLED', 'true', 'User')
   ```
2. Fully quit the RSI Launcher (including the tray icon) and start it again so it picks up the variable.
3. Launch the game. `Game.log` should contain
   `Service 'sc.game.telemetry.v1.GameTelemetryService' registered`.
   Frames start flowing once you've spawned.

LIVE listens on `127.0.0.1:2942`. (PTU builds have used the console cvars
`grpc.client.server.port 50051` and `server.game.telemetry.enabled 1`; set `GRPC_ADDRESS` accordingly.)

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

## Debug page

A live view of every section (pretty-printed JSON), the event log, and connection status.

- **Production** (`yarn build && yarn start`): http://127.0.0.1:3000/debug/
- **Development** (`yarn dev`): http://localhost:5173/debug/ — Vite with hot reload, proxying API
  calls to the Node server on `HTTP_PORT`.

The source is a Vite + React app in [web/](web/). It receives live data from `/telemetry/stream`
(Server-Sent Events) and has a pause button to freeze the view while inspecting values.
Values that change are highlighted for 1 s. The ⛶ button on a card shows that section fullscreen
(also reachable directly via the URL hash, e.g. `/debug/#vehicle`); `Esc` or ✕ returns to the grid.

## Configuration

Environment variables, or a `.env` file in the working directory (see `.env.example`):

| Variable        | Default                           | Notes                                  |
| --------------- | --------------------------------- | -------------------------------------- |
| `GRPC_ADDRESS`  | `127.0.0.1:2942`                  | Game telemetry server                  |
| `HTTP_HOST`     | `127.0.0.1`                       | Use `0.0.0.0` to expose on your LAN    |
| `HTTP_PORT`     | `3000`                            |                                        |
| `PROTO_DIR`     | `./proto`                         | Proto include root                     |
| `PROTO_FILE`    | `sc/game/telemetry/v1/api.proto`  | Entry proto, relative to `PROTO_DIR`   |
| `EVENTS_BUFFER` | `100`                             | Number of recent events kept           |
| `WEB_DIR`       | `./dist/web`                      | Built debug page                       |

## Endpoints

All responses are JSON with `Access-Control-Allow-Origin: *`.

| Endpoint                          | Returns |
| --------------------------------- | ------- |
| `GET /`                           | List of available endpoints |
| `GET /status`                     | `connected`, `lastFrameAt`, `framesReceived`, `connectedSince`, `lastError` |
| `GET /telemetry`                  | Status plus every section |
| `GET /telemetry/<section>`        | `{ data, updatedAt, connected }` for one section, e.g. `vehicle`, `weapons`, `actor`, `turret`, `force-feedback` (snake_case also accepted) |
| `GET /telemetry/events?since=…`   | Buffered recent events, each with `seq` and `receivedAt`; `since` is epoch ms or an ISO date |
| `GET /telemetry/stream`           | Server-Sent Events: `snapshot` on connect, `update` (changed sections + new events, ≤ 10 Hz), `status` every 1 s |
| `GET /debug/`                     | Debug page |

Sections keep their last received value when a frame omits them, and after the game disconnects.
The client reconnects automatically (backoff 1s → 15s).
