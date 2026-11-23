import fs from "node:fs";
import type http from "node:http";
import path from "node:path";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendFile(res: http.ServerResponse, filePath: string, cacheControl: string): void {
  const type = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
  res.writeHead(200, { "Content-Type": type, "Cache-Control": cacheControl });
  fs.createReadStream(filePath).pipe(res);
}

function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Serves the built debug page from webDir. `relativePath` is the part after the mount prefix.
 * Unknown paths fall back to index.html; paths escaping webDir are rejected.
 */
export function serveStatic(
  res: http.ServerResponse,
  webDir: string,
  relativePath: string,
  sendJson: (res: http.ServerResponse, status: number, body: unknown) => void,
): void {
  const indexFile = path.join(webDir, "index.html");
  if (!isFile(indexFile)) {
    sendJson(res, 404, { error: `Debug page not built (no ${indexFile}). Run "yarn build".` });
    return;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(relativePath);
  } catch {
    sendJson(res, 400, { error: "Bad path" });
    return;
  }

  const resolved = path.resolve(webDir, "." + path.posix.normalize("/" + decoded));
  if (resolved !== webDir && !resolved.startsWith(webDir + path.sep)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  if (isFile(resolved)) {
    // Vite emits content-hashed file names under assets/, so those can be cached long-term.
    const immutable = resolved.startsWith(path.join(webDir, "assets") + path.sep);
    sendFile(res, resolved, immutable ? "public, max-age=31536000, immutable" : "no-cache");
    return;
  }
  sendFile(res, indexFile, "no-cache");
}
