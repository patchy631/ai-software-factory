import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname, join, normalize } from "node:path";
import { openDb, listPapers, setStatus, isStatus } from "./db.ts";

const PUBLIC_DIR = fileURLToPath(new URL("../public/", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

export interface ServerOptions {
  dbPath: string;
}

export function createApp({ dbPath }: ServerOptions): Server {
  const db = openDb(dbPath);

  const server = createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (err) {
      send(res, 500, { error: "internal error" });
      console.error(err);
    }
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (req.method === "GET" && url.pathname === "/api/papers") {
      return send(res, 200, listPapers(db));
    }

    const match = url.pathname.match(/^\/api\/papers\/([^/]+)$/);
    if (match && req.method === "PATCH") {
      const body = await readJson(req);
      const status = (body as { status?: unknown } | undefined)?.status;
      if (!isStatus(status)) return send(res, 400, { error: "status must be to-read, reading or read" });
      const paper = setStatus(db, decodeURIComponent(match[1]), status);
      return paper ? send(res, 200, paper) : send(res, 404, { error: "paper not found" });
    }

    if (req.method === "GET") return serveStatic(url.pathname, res);
    send(res, 404, { error: "not found" });
  }

  server.on("close", () => db.close());
  return server;
}

async function serveStatic(pathname: string, res: ServerResponse): Promise<void> {
  const file = pathname === "/" ? "index.html" : normalize(pathname).replace(/^[/\\]+/, "");
  if (file.includes("..")) return send(res, 404, { error: "not found" });
  try {
    const body = await readFile(join(PUBLIC_DIR, file));
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    send(res, 404, { error: "not found" });
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function send(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

// Run directly: `npm start`
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT ?? 3000);
  const dbPath = process.env.DB_PATH ?? fileURLToPath(new URL("../data/papers.db", import.meta.url));
  createApp({ dbPath }).listen(port, () => {
    console.log(`Paper tracker running on http://localhost:${port}`);
  });
}
