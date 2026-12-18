import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import WebSocket, { WebSocketServer } from "ws";
import { chartUrl } from "./charts.mjs";
import { z } from "zod";

const protocol = "chiplot.discovery.v1";
const host = "127.0.0.1";
const grant = z.strictObject({ port: z.int().min(1024).max(65535), token: z.string().regex(/^[a-f0-9]{48}$/) });
const registration = z.strictObject({
  id: z.uuid(), client: z.string().max(40), name: z.string().max(24),
  started: z.int().positive(), connected: z.boolean(), origin: z.string().max(128)
});
const confirmation = z.strictObject({ type: z.literal("confirm"), id: z.uuid() });
const result = z.strictObject({ type: z.literal("result"), request: z.uuid(), grant: grant.nullable() });
const options = { perMessageDeflate: false, maxPayload: 1024 };
const send = (ws, data) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
};
function receive(ws, handle) {
  ws.on("error", () => ws.terminate());
  ws.on("message", (bytes, binary) => {
    try {
      if (binary) throw new Error();
      handle(JSON.parse(bytes.toString()));
    } catch { ws.terminate(); }
  });
}

// Only the process that owns the TCP listener may replace a stale IPC endpoint.
// Use a short private directory for Unix socket path limits. On Windows the
// random pipe name is shared via the user's private temporary directory.
function endpoint(port, owner) {
  if (process.platform === "win32") {
    const file = path.join(tmpdir(), "chiplot-ipc-" + port);
    const key = owner ? randomUUID() : z.uuid().parse(readFileSync(file, "utf8"));
    if (owner) writeFileSync(file, key, { mode: 0o600 });
    return "\\\\.\\pipe\\chiplot-" + key;
  }
  const dir = "/tmp/chiplot-mcp-" + process.getuid();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) {
    throw new Error("Unsafe IPC directory");
  }
  const file = path.join(dir, port + ".sock");
  if (owner) {
    try {
      if (!lstatSync(file).isSocket()) throw new Error("Unexpected IPC file");
      unlinkSync(file);
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  return file;
}

const names = ["青竹", "云杉", "星河", "白桦", "松柏", "银杏", "海棠", "青枫"];

function serve(web, ipc, local, issue) {
  const entries = new Map();
  const pending = new Map();
  function list(ws) {
    const instances = [];
    for (const { info } of entries.values()) {
      const { origin, ...visible } = info;
      if (origin === ws.site) instances.push(visible);
    }
    send(ws, { type: "instances", instances });
  }
  function notify() { for (const ws of web.clients) list(ws); }
  function update() {
    entries.set(local.id, { info: { ...local } });
    notify();
  }
  update();

  function complete(request, value) {
    const { ws, timer, id } = pending.get(request);
    pending.delete(request);
    clearTimeout(timer);
    send(ws, value ? { type: "grant", id, ...value } : { type: "unavailable", id });
  }
  ipc.on("connection", peer => {
    let id;
    const timeout = setTimeout(() => peer.terminate(), 3000);
    peer.on("close", () => {
      clearTimeout(timeout);
      if (entries.get(id)?.peer !== peer) return;
      entries.delete(id);
      for (const [key, item] of pending) if (item.peer === peer) complete(key, null);
      notify();
    });
    receive(peer, message => {
      if (message.type === "result") {
        const reply = result.parse(message);
        if (pending.get(reply.request)?.peer === peer) complete(reply.request, reply.grant);
        return;
      }
      const info = registration.parse(message);
      if ((id && info.id !== id) || (!id && entries.has(info.id))) return peer.terminate();
      clearTimeout(timeout);
      id = info.id;
      // Keep names stable across leader elections, resolving duplicate names locally.
      const taken = new Set([...entries.values()].filter(e => e.info.id !== id).map(e => e.info.name));
      if (taken.has(info.name)) {
        info.name = names.find(name => !taken.has(name)) ?? "画布 " + id.slice(0, 8);
      }
      entries.set(id, { info, peer });
      send(peer, { type: "registered", name: info.name });
      notify();
    });
  });

  web.on("connection", (ws, req) => {
    ws.site = req.headers.origin;
    list(ws);
    receive(ws, message => {
      const { id } = confirmation.parse(message);
      const entry = entries.get(id);
      if (!entry || entry.info.origin !== ws.site || entry.info.connected || ws.claimed) {
        return send(ws, { type: "unavailable", id });
      }
      ws.claimed = true;
      if (!entry.peer) return send(ws, { type: "grant", id, ...issue() });
      const request = randomUUID();
      const timer = setTimeout(() => complete(request, null), 3000);
      pending.set(request, { ws, timer, id, peer: entry.peer });
      send(entry.peer, { type: "issue", request });
    });
  });
  return { update, accepts: site => [...entries.values()].some(entry => entry.info.origin === site) };
}

// Election uses exclusive loopback bind. Discovery never proxies a drawing.
export async function startDiscovery(origin, canvas, port = 17860) {
  const id = randomUUID();
  const local = {
    id, origin, started: Date.now(), client: "Agent", connected: false,
    name: names[parseInt(id[0], 16) % names.length]
  };
  let status = "starting", stopped = false, retry, attempts = 0;
  let publish = () => {}, shutdown = () => {};
  function schedule() {
    if (stopped) return;
    publish = () => {};
    status = ++attempts >= 3 ? "port_conflict" : "starting";
    retry = setTimeout(elect, attempts >= 3 ? 3000 : 250);
  }

  async function elect() {
    if (stopped) return;
    let registry;
    const web = new WebSocketServer({
      ...options, host, port,
      verifyClient: ({ req }) => req.url === "/discover" && req.headers.host === host + ":" + port &&
        req.headers["sec-websocket-protocol"] === protocol && !!registry?.accepts(req.headers.origin)
    });
    shutdown = () => web.close();
    try { await once(web, "listening"); }
    catch (error) {
      if (stopped) return;
      if (error.code !== "EADDRINUSE") { status = "unavailable"; return; }
      let socket;
      try { socket = endpoint(port, false); } catch { schedule(); return; }
      const peer = new WebSocket("ws://localhost/register", protocol, {
        ...options, createConnection: () => connect(socket), handshakeTimeout: 2000
      });
      const timer = setTimeout(() => peer.terminate(), 3000);
      shutdown = () => peer.terminate();
      peer.on("close", () => { clearTimeout(timer); schedule(); });
      const ready = new Promise(resolve => {
        peer.once("message", resolve);
        peer.once("close", resolve);
      });
      peer.on("open", () => { publish = () => send(peer, local); publish(); });
      receive(peer, message => {
        if (message.type === "registered") {
          clearTimeout(timer);
          if (message.name) local.name = registration.shape.name.parse(message.name);
          attempts = 0;
          status = "ready";
        } else if (message.type === "issue" && z.uuid().safeParse(message.request).success) {
          send(peer, { type: "result", request: message.request, grant: local.connected ? null : canvas.issueGrant() });
        } else peer.terminate();
      });
      await ready;
      return;
    }
    if (stopped) return;
    const http = createServer((req, res) => res.writeHead(404).end());
    const ipc = new WebSocketServer({
      server: http, ...options,
      verifyClient: ({ req }) => req.url === "/register" && req.headers.host === "localhost" &&
        !req.headers.origin && req.headers["sec-websocket-protocol"] === protocol
    });
    shutdown = () => {
      for (const ws of [...web.clients, ...ipc.clients]) ws.terminate();
      ipc.close();
      http.close();
      web.close();
    };
    try {
      registry = serve(web, ipc, local, () => canvas.issueGrant());
      http.listen(endpoint(port, true));
      await once(ipc, "listening");
      attempts = 0;
      publish = registry.update;
      publish();
      status = "ready";
    } catch {
      shutdown();
      status = "ipc_error";
    }
  }
  canvas.onConnectionChange(() => { local.connected = canvas.status().connected; publish(); });
  await elect();
  return {
    identify(name) {
      const label = String(name || "");
      local.client = /codex/i.test(label) ? "Codex" : /claude.?code/i.test(label) ? "Claude Code" :
        /^[\p{L}\p{N}_. -]{1,40}$/u.test(label) ? label : "Agent";
      publish();
    },
    status: () => ({
      instance: { id, name: local.name, started: local.started, client: local.client },
      discovery: status, url: chartUrl(origin, canvas.status().chartType)
    }),
    close() {
      stopped = true;
      clearTimeout(retry);
      shutdown();
    }
  };
}
