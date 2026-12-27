import {
  HttpTransportType,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
  type HubConnection,
  type RetryContext,
} from "@microsoft/signalr";
import { createContext, use, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { fetchPairStatus, forgetPairStatus } from "../ui/useClientKind";

/**
 * The viewer hub (server/src/HorizonMFD.Core/Realtime/ViewerHub.cs). Telemetry only comes to pages that
 * ask for it (useHubTelemetry); the others just hear about layout changes.
 */
export const HUB_URL = "/hub?telemetry=subscribe";

/**
 * - `connecting`: first connection, or retrying after the PC was unreachable;
 * - `open`: connected;
 * - `reconnecting`: lost, SignalR is reconnecting;
 * - `unpaired`: the server turned this device away (not paired, or revoked).
 */
export type HubState = "connecting" | "open" | "reconnecting" | "unpaired";

interface HubContextValue {
  connection: HubConnection | null;
  state: HubState;
}

const HubContext = createContext<HubContextValue>({ connection: null, state: "connecting" });

/** 0, 1, 2, 5 s, then every 10 s, forever: a phone on the desk waits for the PC to come back. */
const RETRY_DELAYS_MS = [0, 1000, 2000, 5000];
const RETRY_MAX_MS = 10_000;

function retryDelay(attempt: number): number {
  return RETRY_DELAYS_MS[attempt] ?? RETRY_MAX_MS;
}

/**
 * Whether the server turns this device away (never paired, or revoked). Asked for, because SignalR's
 * error for a refused connection doesn't carry the status code. No when the PC can't be reached.
 */
async function isTurnedAway(): Promise<boolean> {
  try {
    return (await fetchPairStatus()).client === "anonymous";
  } catch {
    return false;
  }
}

/** One hub connection for the page, kept open and reconnected for as long as it is mounted. */
export function HubProvider({ children }: { children: ReactNode }) {
  const [connection, setConnection] = useState<HubConnection | null>(null);
  const [state, setState] = useState<HubState>("connecting");

  useEffect(() => {
    // This effect's own: a remount has another connection, which mustn't bring this one back to life.
    let disposed = false;
    const hub = new HubConnectionBuilder()
      .withUrl(HUB_URL, { transport: HttpTransportType.WebSockets | HttpTransportType.LongPolling })
      .withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (ctx: RetryContext) => {
          // Revoked while connected: reconnecting is refused until the device pairs again.
          void isTurnedAway().then((turnedAway) => {
            if (turnedAway && !disposed && hub.state !== HubConnectionState.Connected) toUnpaired();
          });
          return retryDelay(ctx.previousRetryCount);
        },
      })
      .configureLogging(LogLevel.Warning)
      .build();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const toUnpaired = () => {
      forgetPairStatus();
      setState("unpaired");
    };

    // Automatic reconnect only covers a connection that was open once; this covers the first start,
    // and starting again after the reconnect attempts end.
    const start = async (attempt: number) => {
      if (disposed) return;
      try {
        await hub.start();
        if (!disposed) setState("open");
      } catch {
        const turnedAway = await isTurnedAway();
        if (disposed) return;
        if (turnedAway) toUnpaired();
        else setState("connecting");
        timer = setTimeout(() => void start(attempt + 1), retryDelay(attempt + 1));
      }
    };

    hub.onreconnecting(() => setState("reconnecting"));
    hub.onreconnected(() => setState("open"));
    hub.onclose(() => {
      if (disposed) return;
      setState("connecting");
      void start(0);
    });

    setConnection(hub);
    void start(0);
    return () => {
      disposed = true;
      clearTimeout(timer);
      setConnection(null);
      if (hub.state !== HubConnectionState.Disconnected) void hub.stop();
    };
  }, []);

  const value = { connection, state };
  return <HubContext value={value}>{children}</HubContext>;
}

export function useHub(): HubContextValue {
  return use(HubContext);
}

/**
 * Calls `handler` for every `method` message from the hub. The latest handler is used without
 * resubscribing, so it may use the current props and state.
 */
export function useHubEvent<T>(method: string, handler: (payload: T) => void) {
  const { connection } = useHub();
  const onMessage = useEffectEvent(handler);
  useEffect(() => {
    if (!connection) return;
    // Returns nothing on purpose: SignalR treats a handler's return value as a client result,
    // which the server isn't expecting for these messages.
    const listener = (payload: T): void => {
      onMessage(payload);
    };
    connection.on(method, listener);
    return () => connection.off(method, listener);
  }, [connection, method]);
}
