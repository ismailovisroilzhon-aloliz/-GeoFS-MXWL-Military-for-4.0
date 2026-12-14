import http from "http";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";

const PORT = Number(process.env.PORT || 8080);

const ALLOWED_TYPES = new Set([
  "register",
  "heartbeat",
  "ping",
  "radar_lock",
  "radar_unlock",
  "missile_launch",
  "missile_update",
  "missile_result",
  "cms_deploy",
  "gun_hit",
]);

const MAX_PILOTS = 2000;
const MAX_MISSILES = 2000;
const MAX_EVENTS = 400;
const PILOT_TTL_MS = 30000;
const MISSILE_TTL_MS = 90000;
const EVENT_TTL_MS = 45000;

const app = express();
app.disable("x-powered-by");

// Cross-origin access so Tampermonkey scripts on geo-fs.com can reach the relay
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: "32kb" }));

const pilots = new Map();
const recentEvents = [];
const activeMissiles = new Map();
let eventSeq = 0;

function sanitizeStr(v, maxLen = 64) {
  return typeof v === "string" ? v.trim().slice(0, maxLen) : "";
}

function sanitizeRoom(v) {
  const raw = sanitizeStr(v, 32).replace(/[^a-zA-Z0-9_-]/g, "");
  return raw || "global";
}

function sanitizeFiniteNum(v, min = -1e7, max = 1e7) {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

function sanitizeLlaArray(arr) {
  if (!Array.isArray(arr) || arr.length < 2) return null;
  const lat = sanitizeFiniteNum(arr[0], -90, 90);
  const lon = sanitizeFiniteNum(arr[1], -180, 180);
  const alt = arr.length >= 3 ? sanitizeFiniteNum(arr[2], -1000, 1000000) : 0;
  if (lat === null || lon === null || alt === null) return null;
  return [lat, lon, alt];
}

function sanitizeLlaObj(obj) {
  if (!obj || typeof obj !== "object") return null;
  const lat = sanitizeFiniteNum(obj.lat, -90, 90);
  const lon = sanitizeFiniteNum(obj.lon, -180, 180);
  const altMeters = sanitizeFiniteNum(obj.altMeters ?? 0, -1000, 1000000);
  if (lat === null || lon === null || altMeters === null) return null;
  return { lat, lon, altMeters };
}

function sanitizeEventPayload(raw, pilotId, room) {
  const type = sanitizeStr(raw.type, 32);
  const clean = {
    type,
    pilotId,
    room,
    geoId: sanitizeStr(raw.geoId, 64),
    uid: sanitizeStr(raw.uid, 64),
    callsign: sanitizeStr(raw.callsign, 32) || "PILOT",
    targetId: sanitizeStr(raw.targetId, 64),
    targetUid: sanitizeStr(raw.targetUid, 64),
    targetCallsign: sanitizeStr(raw.targetCallsign, 32),
    missileId: sanitizeStr(raw.missileId, 80),
    missileName: sanitizeStr(raw.missileName, 24),
    seeker: sanitizeStr(raw.seeker, 16),
    counter: sanitizeStr(raw.counter, 16),
    kind: sanitizeStr(raw.kind, 16),
    outcome: sanitizeStr(raw.outcome, 32),
  };

  const fox = sanitizeFiniteNum(raw.fox, 1, 3);
  if (fox !== null) clean.fox = Math.round(fox);

  const etaSec = sanitizeFiniteNum(raw.etaSec, 0, 600);
  if (etaSec !== null) clean.etaSec = etaSec;

  const distM = sanitizeFiniteNum(raw.distM, 0, 500000);
  if (distM !== null) clean.distM = distM;

  const hits = sanitizeFiniteNum(raw.hits, 0, 100);
  if (hits !== null) clean.hits = Math.round(hits);

  if (typeof raw.isPitbull === "boolean") clean.isPitbull = raw.isPitbull;
  if (typeof raw.killed === "boolean") clean.killed = raw.killed;

  const llaArr = sanitizeLlaArray(raw.lla);
  if (llaArr) clean.lla = llaArr;

  const shooterLla = sanitizeLlaObj(raw.shooterLLA);
  if (shooterLla) clean.shooterLLA = shooterLla;

  const cmsLla = sanitizeLlaObj(raw.lla);
  if (cmsLla && !llaArr) clean.lla = cmsLla;

  return clean;
}

function getRoomPilotCount(room) {
  const cutoff = Date.now() - 25000;
  let count = 0;
  pilots.forEach((p) => {
    if (p.room === room && p.lastSeen >= cutoff) count++;
  });
  return count;
}

function appendAndBroadcastEvent(room, senderId, payload) {
  const rec = {
    seq: ++eventSeq,
    ts: Date.now(),
    room,
    senderId,
    payload: { ...payload, seq: eventSeq, serverTs: Date.now(), room },
  };
  recentEvents.push(rec);
  if (recentEvents.length > MAX_EVENTS) {
    recentEvents.splice(0, recentEvents.length - MAX_EVENTS);
  }

  const msgStr = JSON.stringify(rec.payload);
  pilots.forEach((pilot) => {
    if (pilot.room !== room || pilot.pilotId === senderId) return;
    if (pilot.ws && pilot.ws.readyState === WebSocket.OPEN) {
      try {
        pilot.ws.send(msgStr);
      } catch {
        // ignore broken socket
      }
    }
  });
}

function handleCombatPayload(raw, socket) {
  if (!raw || typeof raw !== "object") return null;
  const type = sanitizeStr(raw.type, 32);
  if (!ALLOWED_TYPES.has(type)) return null;

  const pilotId = sanitizeStr(raw.pilotId || raw.shooterId || raw.playerId, 64);
  if (!pilotId) return null;

  const room = sanitizeRoom(raw.room);
  const existing = pilots.get(pilotId);

  if (!existing && pilots.size >= MAX_PILOTS) {
    const oldestKey = pilots.keys().next().value;
    if (oldestKey) pilots.delete(oldestKey);
  }

  const pilot = {
    pilotId,
    geoId: sanitizeStr(raw.geoId ?? existing?.geoId ?? "", 64),
    uid: sanitizeStr(raw.uid ?? existing?.uid ?? "", 64),
    callsign: sanitizeStr(raw.callsign ?? existing?.callsign ?? "PILOT", 32) || "PILOT",
    room,
    lastSeen: Date.now(),
    ws: socket ?? existing?.ws,
  };
  pilots.set(pilotId, pilot);

  if (type === "register" || type === "heartbeat" || type === "ping") {
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(
          JSON.stringify({
            type: "sync_ack",
            pilotId,
            room,
            onlineCount: getRoomPilotCount(room),
            seq: eventSeq,
          })
        );
      } catch {
        // ignore
      }
    }
    return pilot;
  }

  const cleanPayload = sanitizeEventPayload(raw, pilotId, room);
  const missileId = cleanPayload.missileId;

  if ((type === "missile_launch" || type === "missile_update") && missileId) {
    if (!activeMissiles.has(missileId) && activeMissiles.size >= MAX_MISSILES) {
      const oldestMissile = activeMissiles.keys().next().value;
      if (oldestMissile) activeMissiles.delete(oldestMissile);
    }
    activeMissiles.set(missileId, {
      shooterId: pilotId,
      targetId: cleanPayload.targetId,
      room,
      updatedAt: Date.now(),
    });
  } else if (type === "missile_result" && missileId) {
    activeMissiles.delete(missileId);
  }

  appendAndBroadcastEvent(room, pilotId, cleanPayload);
  return pilot;
}

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "geofs-mxwl-combat-relay",
    wsPath: "/ws/combat",
    endpoints: ["/api/health", "/api/combat/status", "/api/combat/event", "/api/combat/poll"],
  });
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/combat/status", (req, res) => {
  const room = sanitizeRoom(req.query.room);
  res.json({
    ok: true,
    room,
    onlineCount: getRoomPilotCount(room),
    activeMissiles: activeMissiles.size,
    seq: eventSeq,
  });
});

app.post("/api/combat/event", (req, res) => {
  const pilot = handleCombatPayload(req.body);
  if (!pilot) {
    res.status(400).json({ ok: false, error: "Invalid combat payload" });
    return;
  }
  res.json({
    ok: true,
    room: pilot.room,
    onlineCount: getRoomPilotCount(pilot.room),
    seq: eventSeq,
  });
});

app.get("/api/combat/poll", (req, res) => {
  const room = sanitizeRoom(req.query.room);
  const pilotId = sanitizeStr(req.query.pilotId, 64);
  const sinceSeq = Number(req.query.since || 0) || 0;

  if (pilotId && pilots.has(pilotId)) {
    const p = pilots.get(pilotId);
    p.lastSeen = Date.now();
    p.room = room;
  }

  const events = recentEvents
    .filter((e) => e.room === room && e.seq > sinceSeq && e.senderId !== pilotId)
    .map((e) => e.payload);

  res.json({
    ok: true,
    room,
    onlineCount: getRoomPilotCount(room),
    seq: eventSeq,
    events,
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws/combat", maxPayload: 16384 });

wss.on("connection", (ws) => {
  let attachedPilotId = null;
  ws.isAlive = true;

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (data) => {
    try {
      const text = typeof data === "string" ? data : data.toString("utf8");
      if (text.length > 16384) return;
      const parsed = JSON.parse(text);
      const pilot = handleCombatPayload(parsed, ws);
      if (pilot) attachedPilotId = pilot.pilotId;
    } catch {
      // ignore malformed packets
    }
  });

  ws.on("close", () => {
    if (attachedPilotId) {
      const p = pilots.get(attachedPilotId);
      if (p && p.ws === ws) pilots.delete(attachedPilotId);
    }
  });
});

// Keep Cloud Run WebSockets alive & prune stale state
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  pilots.forEach((p, id) => {
    if (now - p.lastSeen > PILOT_TTL_MS && (!p.ws || p.ws.readyState !== WebSocket.OPEN)) {
      pilots.delete(id);
    }
  });
  activeMissiles.forEach((m, id) => {
    if (now - m.updatedAt > MISSILE_TTL_MS) activeMissiles.delete(id);
  });
  while (recentEvents.length > 0 && now - recentEvents[0].ts > EVENT_TTL_MS) {
    recentEvents.shift();
  }
}, 10000);

const wsHeartbeatTimer = setInterval(() => {
  wss.clients.forEach((client) => {
    if (client.isAlive === false) {
      client.terminate();
      return;
    }
    client.isAlive = false;
    try {
      client.ping();
    } catch {
      // ignore
    }
  });
}, 25000);

function shutdown() {
  clearInterval(cleanupTimer);
  clearInterval(wsHeartbeatTimer);
  wss.close(() => {
    server.close(() => process.exit(0));
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[GeoFS Combat Relay] Listening on port ${PORT}`);
});
