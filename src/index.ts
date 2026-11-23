import { config } from "./config.js";
import { loadProtos, TelemetryClient } from "./grpcClient.js";
import { createHttpServer } from "./http.js";
import { TelemetryStore } from "./store.js";

function main(): void {
  const { ServiceCtor, sectionNames } = loadProtos(config);
  console.log(`[proto] loaded ${config.protoFile}; sections: ${sectionNames.join(", ")}`);

  const store = new TelemetryStore(sectionNames, config.grpcAddress, config.eventsBuffer);
  const client = new TelemetryClient(ServiceCtor, config.grpcAddress, store);
  const server = createHttpServer(store, config.webDir);

  server.listen(config.httpPort, config.httpHost, () => {
    console.log(`[http] listening on http://${config.httpHost}:${config.httpPort} (debug page: /debug/)`);
  });
  console.log(`[grpc] connecting to ${config.grpcAddress}…`);
  client.start();

  const shutdown = () => {
    console.log("Shutting down…");
    client.stop();
    server.close(() => process.exit(0));
    server.closeAllConnections(); // includes long-lived SSE streams
    setTimeout(() => process.exit(0), 2_000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
