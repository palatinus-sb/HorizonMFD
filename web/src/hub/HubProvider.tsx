import {
  HttpTransportType,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
  type HubConnection,
  type RetryContext,
} from "@microsoft/signalr";
import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/** The viewer hub (server/src/ScDataTunnel.Core/Realtime/ViewerHub.cs). */
export const HUB_URL = "/hub";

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

function isUnauthorized(error: unknown): boolean {
  return typeof error === "object" && error !== null && "statusCode" in error && (error as { statusCode: unknown }).statusCode === 401;
}

/** One hub connection for the page, kept open and reconnected for as long as it is mounted. */
export function HubProvider({ children }: { children: ReactNode }) {
  const [connection, setConnection] = useState<HubConnection | null>(null);
  const [state, setState] = useState<HubState>("connecting");
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    const hub = new HubConnectionBuilder()
      .withUrl(HUB_URL, { transport: HttpTransportType.WebSockets | HttpTransportType.LongPolling })
      .withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (ctx: RetryContext) => {
          // Revoked while connected: reconnecting is refused until the device pairs again.
          if (isUnauthorized(ctx.retryReason)) setState("unpaired");
          return retryDelay(ctx.previousRetryCount);
        },
      })
      .configureLogging(LogLevel.Warning)
      .build();
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Automatic reconnect only covers a connection that was open once; this covers the first start,
    // and starting again after the reconnect attempts end.
    const start = async (attempt: number) => {
      if (disposed.current) return;
      try {
        await hub.start();
        if (!disposed.current) setState("open");
      } catch (error) {
        if (disposed.current) return;
        setState(isUnauthorized(error) ? "unpaired" : "connecting");
        timer = setTimeout(() => void start(attempt + 1), retryDelay(attempt + 1));
      }
    };

    hub.onreconnecting(() => setState("reconnecting"));
    hub.onreconnected(() => setState("open"));
    hub.onclose(() => {
      if (disposed.current) return;
      setState("connecting");
      void start(0);
    });

    setConnection(hub);
    void start(0);
    return () => {
      disposed.current = true;
      clearTimeout(timer);
      setConnection(null);
      if (hub.state !== HubConnectionState.Disconnected) void hub.stop();
    };
  }, []);

  const value = useMemo(() => ({ connection, state }), [connection, state]);
  return <HubContext value={value}>{children}</HubContext>;
}

export function useHub(): HubContextValue {
  return use(HubContext);
}

/**
 * Calls `handler` for every `method` message from the hub. The latest handler is used without
 * resubscribing, so it may close over fresh state.
 */
export function useHubEvent<T>(method: string, handler: (payload: T) => void) {
  const { connection } = useHub();
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!connection) return;
    // Returns nothing on purpose: SignalR treats a handler's return value as a client result,
    // which the server isn't expecting for these messages.
    const listener = (payload: T): void => {
      latest.current(payload);
    };
    connection.on(method, listener);
    return () => connection.off(method, listener);
  }, [connection, method]);
}
