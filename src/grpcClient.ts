import fs from "node:fs";
import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";
import type { Config } from "./config.js";
import type { TelemetryStore } from "./store.js";

const PACKAGE = "sc.game.telemetry.v1";
const SERVICE = "GameTelemetryService";
const RESPONSE_MESSAGE = `${PACKAGE}.TelemetryStreamResponse`;

const INITIAL_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 15_000;

type ServiceClient = grpc.Client & {
  TelemetryStream(request: object): grpc.ClientReadableStream<Record<string, unknown>>;
};

export interface LoadedProtos {
  ServiceCtor: grpc.ServiceClientConstructor;
  sectionNames: string[];
}

/** Loads the telemetry protos and discovers the response's section field names. */
export function loadProtos(config: Config): LoadedProtos {
  const entry = path.join(config.protoDir, config.protoFile);
  if (!fs.existsSync(entry)) {
    throw new Error(
      `Proto file not found: ${entry}\n` +
        `Copy the game's api.proto and types.proto into ${path.join(config.protoDir, "sc/game/telemetry/v1")} ` +
        `(or set PROTO_DIR / PROTO_FILE).`,
    );
  }

  const packageDefinition = protoLoader.loadSync(config.protoFile, {
    includeDirs: [config.protoDir],
    keepCase: true,
    longs: String,
    enums: String,
    // Include proto3 default values (0, false, "", []) so fields don't vanish when they hit zero.
    // Unset message fields come through as null; unset `optional` fields stay absent.
    defaults: true,
    // No oneofs: avoids virtual "_field" properties generated for proto3 `optional` fields.
    oneofs: false,
  });

  const responseDef = packageDefinition[RESPONSE_MESSAGE] as protoLoader.MessageTypeDefinition<object, object> | undefined;
  if (!responseDef) {
    throw new Error(`Message ${RESPONSE_MESSAGE} not found in ${entry}`);
  }
  const descriptor = responseDef.type as { field?: Array<{ name: string }> };
  const sectionNames = (descriptor.field ?? []).map((f) => f.name);

  const loaded = grpc.loadPackageDefinition(packageDefinition);
  const ServiceCtor = PACKAGE.split(".").reduce<unknown>(
    (obj, key) => (obj as Record<string, unknown> | undefined)?.[key],
    loaded,
  ) as Record<string, unknown> | undefined;
  const ctor = ServiceCtor?.[SERVICE] as grpc.ServiceClientConstructor | undefined;
  if (typeof ctor !== "function") {
    throw new Error(`Service ${PACKAGE}.${SERVICE} not found in ${entry}`);
  }

  return { ServiceCtor: ctor, sectionNames };
}

/** Keeps a TelemetryStream open, reconnecting with exponential backoff. */
export class TelemetryClient {
  private readonly client: ServiceClient;
  private call: grpc.ClientReadableStream<Record<string, unknown>> | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private backoffMs = INITIAL_BACKOFF_MS;
  private stopped = false;
  private lastLoggedError: string | null = null;

  constructor(
    ServiceCtor: grpc.ServiceClientConstructor,
    private readonly address: string,
    private readonly store: TelemetryStore,
  ) {
    this.client = new ServiceCtor(address, grpc.credentials.createInsecure()) as unknown as ServiceClient;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.call?.cancel();
    this.client.close();
  }

  private connect(): void {
    if (this.stopped) return;
    let receivedAny = false;
    let finished = false;

    const call = this.client.TelemetryStream({});
    this.call = call;

    call.on("data", (frame: Record<string, unknown>) => {
      if (!receivedAny) {
        receivedAny = true;
        this.backoffMs = INITIAL_BACKOFF_MS;
        this.lastLoggedError = null;
        console.log(`[grpc] streaming telemetry from ${this.address}`);
      }
      this.store.ingest(frame);
    });

    const finish = (reason: string) => {
      if (finished) return;
      finished = true;
      this.call = null;
      this.store.markDisconnected(reason);
      if (this.stopped) return;

      if (receivedAny || reason !== this.lastLoggedError) {
        console.log(`[grpc] stream closed (${reason}); retrying in ${this.backoffMs / 1000}s`);
        this.lastLoggedError = reason;
      }
      this.reconnectTimer = setTimeout(() => this.connect(), this.backoffMs);
      this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    };

    call.on("error", (err: grpc.ServiceError) => {
      const name = grpc.status[err.code] ?? String(err.code);
      finish(`${name}: ${err.details || err.message}`);
    });
    call.on("end", () => finish("server ended stream"));
  }
}
