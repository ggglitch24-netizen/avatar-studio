// Integration check for the phone signaling server (no real phone needed):
// health + page serving, wrong pairing code rejected, one phone + one PC,
// control/offer relay in both directions, ping/pong latency echo.
// Run: node scripts/test-phone-server.mjs   (exit 0 = pass)

import { startPhoneServer } from "../server/phone-server.mjs";

const PORT = 18443;
const CODE = "246810";
const failures = [];
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failures.push(name);
};

function connectClient() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/signaling`);
  const waiters = [];
  const queue = [];
  ws.addEventListener("message", (ev) => {
    let msg;
    try { msg = JSON.parse(String(ev.data)); } catch { return; }
    const i = waiters.findIndex((w) => w.pred(msg));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else queue.push(msg);
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const waitFor = (pred, timeoutMs = 3000) => {
    const i = queue.findIndex(pred);
    if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      waiters.push(w);
      setTimeout(() => reject(new Error("timeout waiting for message")), timeoutMs);
    });
  };
  return { ws, opened, waitFor };
}

const send = (ws, obj) => ws.send(JSON.stringify(obj));

const { server } = await startPhoneServer({ port: PORT, http: true, code: CODE, host: "127.0.0.1" });
try {
  const health = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
  check("health endpoint", health.ok === true);

  const page = await (await fetch(`http://127.0.0.1:${PORT}/phone`)).text();
  check("phone page served", page.includes("مايك الموبايل") && page.includes("getUserMedia"));

  // Wrong code must be rejected.
  const bad = connectClient();
  await bad.opened;
  send(bad.ws, { type: "auth", role: "phone", code: "000000" });
  const badReply = await bad.waitFor((m) => m.type === "auth-error");
  check("wrong pairing code rejected", badReply.error === "invalid-code");
  bad.ws.close();

  // PC and phone authenticate.
  const pcClient = connectClient();
  await pcClient.opened;
  send(pcClient.ws, { type: "hello", role: "pc" });
  send(pcClient.ws, { type: "auth", role: "pc", code: CODE });
  check("pc auth-ok", (await pcClient.waitFor((m) => m.type === "auth-ok")).role === "pc");

  const phoneClient = connectClient();
  await phoneClient.opened;
  send(phoneClient.ws, { type: "hello", role: "phone" });
  send(phoneClient.ws, { type: "auth", role: "phone", code: CODE });
  check("phone auth-ok", (await phoneClient.waitFor((m) => m.type === "auth-ok")).role === "phone");

  // Phone control reaches PC.
  send(phoneClient.ws, { type: "control", action: "gain", value: 1.5 });
  const ctrl = await pcClient.waitFor((m) => m.type === "control");
  check("phone control relayed to pc", ctrl.action === "gain" && ctrl.value === 1.5);

  // Phone offer reaches PC.
  send(phoneClient.ws, { type: "offer", sdp: "v=0 fake" });
  const offer = await pcClient.waitFor((m) => m.type === "offer");
  check("phone offer relayed to pc", offer.sdp === "v=0 fake");

  // PC ping gets pong with the same timestamp (latency measurement path).
  send(pcClient.ws, { type: "ping", ts: 424242 });
  const pong = await pcClient.waitFor((m) => m.type === "pong");
  check("ping/pong echo", pong.ts === 424242);

  // Second phone rejected while first is connected.
  const phone2 = connectClient();
  await phone2.opened;
  send(phone2.ws, { type: "auth", role: "phone", code: CODE });
  const second = await phone2.waitFor((m) => m.type === "auth-error");
  check("second phone rejected", second.error === "phone-already-connected");
  phone2.ws.close();

  pcClient.ws.close();
  phoneClient.ws.close();
} catch (err) {
  console.log(`FAIL exception: ${err instanceof Error ? err.message : String(err)}`);
  failures.push("exception");
} finally {
  server.close();
}

console.log(failures.length ? `RESULT: FAIL (${failures.length})` : "RESULT: PASS");
process.exit(failures.length ? 1 : 0);
