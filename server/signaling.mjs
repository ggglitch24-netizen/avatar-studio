// Pure pairing + routing logic for the phone signaling server.
// Kept transport-free so it can be unit-tested without sockets.

export const RELAY_TYPES = new Set([
  "offer",
  "answer",
  "candidate",
  "control",
  "ping",
  "pong",
  "status",
]);

export class PairingGate {
  constructor(code) {
    this.code = String(code);
    this.roles = new Map(); // role -> clientId
  }

  authenticate(role, code, clientId = role) {
    if (String(code ?? "") !== this.code) {
      return { ok: false, error: "invalid-code" };
    }
    if (role !== "phone" && role !== "pc") {
      return { ok: false, error: "invalid-role" };
    }
    if (this.roles.has(role)) {
      return { ok: false, error: `${role}-already-connected` };
    }
    this.roles.set(role, clientId);
    return { ok: true };
  }

  release(role) {
    this.roles.delete(role);
  }

  has(role) {
    return this.roles.has(role);
  }
}

export function routeMessage(fromRole, message) {
  if (!message || typeof message !== "object") return null;
  if (typeof message.type !== "string" || !RELAY_TYPES.has(message.type)) return null;
  const toRole = fromRole === "phone" ? "pc" : fromRole === "pc" ? "phone" : null;
  if (!toRole) return null;
  return { toRole, message };
}
