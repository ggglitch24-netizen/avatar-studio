// Phone microphone signaling server (standalone for now; the app will host
// this in-process in T6). Serves the phone page over HTTPS with a locally
// generated self-signed certificate and relays WebRTC signaling + control
// JSON between the phone and the PC over WebSocket.
//
// Usage:
//   npm run phone -- [--port 8443] [--http] [--code 123456]
// The pairing code is printed at startup; the phone must send it as its
// first WebSocket message ({type:'auth', role:'phone', code}).

import https from "node:https";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { WebSocketServer } from "ws";
import selfsigned from "selfsigned";
import { PairingGate, routeMessage } from "./signaling.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const defaultPhonePagePath = join(here, "..", "phone", "index.html");
let phonePagePath = defaultPhonePagePath;

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const port = Number(argValue("--port", "8443"));
const host = argValue("--host", "0.0.0.0");
const useHttp = args.includes("--http");
const code = argValue("--code", String(Math.floor(100000 + Math.random() * 900000)));

let gate = new PairingGate(code);
const clients = new Map(); // ws -> role
const roleSocket = new Map(); // role -> ws

function lanIp() {
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "127.0.0.1";
}

async function buildHttpsOptions() {
  const ip = lanIp();
  const pems = await selfsigned.generate([{ name: "commonName", value: "localhost" }], {
    extensions: [
      { name: "basicConstraints", cA: true },
      {
        name: "subjectAltName",
        altNames: [
          { type: 2, value: "localhost" },
          { type: 7, ip: "127.0.0.1" },
          { type: 7, ip: ip },
        ],
      },
    ],
  });
  return { key: pems.private, cert: pems.cert };
}

async function handleRequest(req, res) {
  const url = new URL(req.url ?? "/", "http://local");
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, phoneConnected: gate.has("phone"), pcConnected: gate.has("pc") }));
    return;
  }
  if (url.pathname === "/peerjs.min.js") {
    try {
      const js = await readFile(join(here, "..", "phone", "peerjs.min.js"), "utf8");
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
      res.end(js);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("peerjs.min.js missing");
    }
    return;
  }
  if (url.pathname === "/" || url.pathname === "/phone") {
    try {
      const html = await readFile(phonePagePath, "utf8");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    } catch {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("phone/index.html missing");
    }
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
}

function attachSignaling(server) {
  const wss = new WebSocketServer({ server, path: "/signaling" });
  wss.on("connection", (ws) => {
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      const role = clients.get(ws);
      if (!role) {
        if (msg.type === "hello" && (msg.role === "phone" || msg.role === "pc")) {
          return; // waiting for auth next
        }
        if (msg.type === "auth") {
          const result = gate.authenticate(msg.role, msg.code, ws);
          if (!result.ok) {
            ws.send(JSON.stringify({ type: "auth-error", error: result.error }));
            ws.close(4401, result.error);
            return;
          }
          clients.set(ws, msg.role);
          roleSocket.set(msg.role, ws);
          ws.send(JSON.stringify({ type: "auth-ok", role: msg.role }));
          return;
        }
        ws.send(JSON.stringify({ type: "auth-error", error: "expected-auth" }));
        ws.close(4401, "expected-auth");
        return;
      }
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", ts: msg.ts }));
        return;
      }
      const routed = routeMessage(role, msg);
      if (routed) {
        const target = roleSocket.get(routed.toRole);
        if (target && target.readyState === target.OPEN) {
          target.send(JSON.stringify(routed.message));
        }
      }
    });
    ws.on("close", () => {
      const role = clients.get(ws);
      if (role) {
        gate.release(role);
        roleSocket.delete(role);
        clients.delete(ws);
      }
    });
  });
  return wss;
}

export async function startPhoneServer(options = {}) {
  const listenPort = options.port ?? port;
  const listenHost = options.host ?? host;
  const httpOnly = options.http ?? useHttp;
  const pairingCode = options.code ?? code;
  if (options.phonePagePath) phonePagePath = options.phonePagePath;
  gate = new PairingGate(pairingCode);
  clients.clear();
  roleSocket.clear();

  let server;
  if (httpOnly) {
    server = http.createServer(handleRequest);
  } else {
    const tls = await buildHttpsOptions();
    server = https.createServer(tls, handleRequest);
  }
  const wss = attachSignaling(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, listenHost, () => {
      server.removeListener("error", reject);
      resolve(undefined);
    });
  });
  const ip = lanIp();
  const scheme = httpOnly ? "http" : "https";
  const urls = [`${scheme}://localhost:${listenPort}/phone`, `${scheme}://${ip}:${listenPort}/phone`];
  const close = async () => {
    for (const ws of clients.keys()) {
      try { ws.terminate(); } catch { /* already gone */ }
    }
    await new Promise((resolve) => wss.close(() => resolve(undefined)));
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve(undefined)));
  };
  return { server, code: pairingCode, urls, port: listenPort, close };
}

// Run directly: `node server/phone-server.mjs`
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const { urls } = await startPhoneServer();
  console.log("Avatar Studio phone server");
  console.log(`Pairing code: ${code}`);
  for (const u of urls) console.log(`Phone page: ${u}`);
  console.log("Open the page on your phone (same Wi-Fi), enter the code, start the mic.");
}
