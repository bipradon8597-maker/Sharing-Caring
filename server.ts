import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface ConnectedDevice {
  socket: WebSocket;
  deviceId: string;
  uid: string;
  displayName: string;
  deviceName: string;
  deviceType: 'desktop' | 'laptop' | 'tablet' | 'phone';
  publicKeyJwk: string;
  fingerprint: string;
  autoDownload: boolean;
  lat: number | null;
  lng: number | null;
  connectedAt: number;
  lastHeartbeat: number;
}

const devicesById = new Map<string, ConnectedDevice>();

function isSafeString(val: unknown, maxLen: number): val is string {
  return typeof val === 'string' && val.length > 0 && val.length <= maxLen;
}

function isValidDeviceId(val: unknown): val is string {
  return typeof val === 'string' && /^[a-zA-Z0-9_\-]{1,128}$/.test(val);
}

function isValidDeviceType(val: unknown): val is ConnectedDevice['deviceType'] {
  return val === 'desktop' || val === 'laptop' || val === 'tablet' || val === 'phone';
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function serializeDeviceForPeer(target: ConnectedDevice, viewer: ConnectedDevice) {
  let distanceKm: number | null = null;
  if (
    target.lat !== null &&
    target.lng !== null &&
    viewer.lat !== null &&
    viewer.lng !== null
  ) {
    distanceKm = haversineKm(viewer.lat, viewer.lng, target.lat, target.lng);
  }
  return {
    deviceId: target.deviceId,
    uid: target.uid,
    displayName: target.displayName,
    deviceName: target.deviceName,
    deviceType: target.deviceType,
    publicKeyJwk: target.publicKeyJwk,
    fingerprint: target.fingerprint,
    autoDownload: target.autoDownload,
    distanceKm,
    online: true,
    sameAccount: target.uid === viewer.uid,
  };
}

function broadcastPresence() {
  const all = Array.from(devicesById.values());
  for (const viewer of all) {
    if (viewer.socket.readyState !== WebSocket.OPEN) continue;
    const peers = all
      .filter((d) => d.deviceId !== viewer.deviceId)
      .map((d) => serializeDeviceForPeer(d, viewer));
    viewer.socket.send(JSON.stringify({ type: 'presence:update', devices: peers }));
  }
}

function sendJson(socket: WebSocket, payload: Record<string, unknown>) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      connectedDevices: devicesById.size,
      timestamp: Date.now(),
    });
  });

  app.get('/api/presence/status/:deviceId', (req, res) => {
    const { deviceId } = req.params;
    if (!isValidDeviceId(deviceId)) {
      res.status(400).json({ error: 'Invalid device ID' });
      return;
    }
    const online = devicesById.has(deviceId);
    res.json({ deviceId, online });
  });

  const server = http.createServer(app);

  // Zero-knowledge WebSocket relay for live nearby discovery & encrypted delivery
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 2 * 1024 * 1024,
  });

  wss.on('connection', (socket) => {
    let registeredDeviceId: string | null = null;

    socket.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'device:register') {
        if (
          !isValidDeviceId(msg.deviceId) ||
          !isValidDeviceId(msg.uid) ||
          !isSafeString(msg.deviceName, 80) ||
          !isSafeString(msg.displayName, 80) ||
          !isValidDeviceType(msg.deviceType) ||
          !isSafeString(msg.publicKeyJwk, 1024) ||
          !isSafeString(msg.fingerprint, 128)
        ) {
          sendJson(socket, { type: 'error', message: 'Invalid device registration payload.' });
          return;
        }

        // Round coarse coordinates (~1km grid) to protect exact user location on the relay
        const lat =
          typeof msg.lat === 'number' && Number.isFinite(msg.lat) && msg.lat >= -90 && msg.lat <= 90
            ? Math.round(msg.lat * 100) / 100
            : null;
        const lng =
          typeof msg.lng === 'number' && Number.isFinite(msg.lng) && msg.lng >= -180 && msg.lng <= 180
            ? Math.round(msg.lng * 100) / 100
            : null;

        // Clean up any previous socket for this deviceId
        const previous = devicesById.get(msg.deviceId);
        if (previous && previous.socket !== socket) {
          previous.socket.terminate();
        }

        registeredDeviceId = msg.deviceId;
        const record: ConnectedDevice = {
          socket,
          deviceId: msg.deviceId,
          uid: msg.uid,
          displayName: msg.displayName,
          deviceName: msg.deviceName,
          deviceType: msg.deviceType,
          publicKeyJwk: msg.publicKeyJwk,
          fingerprint: msg.fingerprint,
          autoDownload: Boolean(msg.autoDownload),
          lat,
          lng,
          connectedAt: Date.now(),
          lastHeartbeat: Date.now(),
        };
        devicesById.set(msg.deviceId, record);
        sendJson(socket, { type: 'device:registered', deviceId: msg.deviceId });
        broadcastPresence();
        return;
      }

      if (!registeredDeviceId) return;
      const sender = devicesById.get(registeredDeviceId);
      if (!sender) return;
      sender.lastHeartbeat = Date.now();

      if (msg.type === 'device:ping') {
        sendJson(socket, { type: 'device:pong', ts: Date.now() });
        return;
      }

      if (msg.type === 'device:update') {
        if (isSafeString(msg.deviceName, 80)) sender.deviceName = msg.deviceName;
        if (isValidDeviceType(msg.deviceType)) sender.deviceType = msg.deviceType;
        if (typeof msg.autoDownload === 'boolean') sender.autoDownload = msg.autoDownload;
        if (
          typeof msg.lat === 'number' &&
          Number.isFinite(msg.lat) &&
          msg.lat >= -90 &&
          msg.lat <= 90
        ) {
          sender.lat = Math.round(msg.lat * 100) / 100;
        }
        if (
          typeof msg.lng === 'number' &&
          Number.isFinite(msg.lng) &&
          msg.lng >= -180 &&
          msg.lng <= 180
        ) {
          sender.lng = Math.round(msg.lng * 100) / 100;
        }
        broadcastPresence();
        return;
      }

      // Check whether recipient device currently has the app open
      if (msg.type === 'device:checkOnline') {
        if (!isValidDeviceId(msg.targetDeviceId) || !isSafeString(msg.requestId, 128)) return;
        const target = devicesById.get(msg.targetDeviceId);
        sendJson(socket, {
          type: 'device:onlineStatus',
          requestId: msg.requestId,
          targetDeviceId: msg.targetDeviceId,
          online: Boolean(target && target.socket.readyState === WebSocket.OPEN),
        });
        return;
      }

      // Relay an encrypted transfer start/metadata frame
      if (msg.type === 'transfer:start') {
        if (!isValidDeviceId(msg.recipientDeviceId) || !isSafeString(msg.transferId, 128)) return;
        const target = devicesById.get(msg.recipientDeviceId);
        if (!target || target.socket.readyState !== WebSocket.OPEN) {
          sendJson(socket, {
            type: 'transfer:ack',
            transferId: msg.transferId,
            deliveredLive: false,
            recipientOnline: false,
          });
          return;
        }

        sendJson(target.socket, {
          type: 'transfer:incomingStart',
          transferId: msg.transferId,
          senderUid: sender.uid,
          senderDeviceId: sender.deviceId,
          senderDeviceName: sender.deviceName,
          senderDisplayName: sender.displayName,
          senderPublicKeyJwk: sender.publicKeyJwk,
          itemType: msg.itemType,
          encryptedMeta: msg.encryptedMeta,
          metaIv: msg.metaIv,
          wrappedKey: msg.wrappedKey,
          sizeBytes: msg.sizeBytes,
          chunkCount: msg.chunkCount,
          isPaired: Boolean(msg.isPaired),
          autoDownload: Boolean(msg.autoDownload),
        });

        sendJson(socket, {
          type: 'transfer:ack',
          transferId: msg.transferId,
          deliveredLive: true,
          recipientOnline: true,
        });
        return;
      }

      // Relay an individual encrypted payload chunk
      if (msg.type === 'transfer:chunk') {
        if (!isValidDeviceId(msg.recipientDeviceId) || !isSafeString(msg.transferId, 128)) return;
        const target = devicesById.get(msg.recipientDeviceId);
        if (!target || target.socket.readyState !== WebSocket.OPEN) return;
        sendJson(target.socket, {
          type: 'transfer:incomingChunk',
          transferId: msg.transferId,
          index: msg.index,
          iv: msg.iv,
          ciphertext: msg.ciphertext,
        });
        return;
      }

      // Relay completion notice
      if (msg.type === 'transfer:complete') {
        if (!isValidDeviceId(msg.recipientDeviceId) || !isSafeString(msg.transferId, 128)) return;
        const target = devicesById.get(msg.recipientDeviceId);
        if (!target || target.socket.readyState !== WebSocket.OPEN) return;
        sendJson(target.socket, {
          type: 'transfer:incomingComplete',
          transferId: msg.transferId,
        });
        return;
      }

      // Pairing handshake notifications
      if (
        msg.type === 'pair:request' ||
        msg.type === 'pair:accept' ||
        msg.type === 'pair:reject'
      ) {
        if (!isValidDeviceId(msg.recipientDeviceId)) return;
        const target = devicesById.get(msg.recipientDeviceId);
        if (!target || target.socket.readyState !== WebSocket.OPEN) return;
        sendJson(target.socket, {
          type: msg.type,
          pairId: msg.pairId,
          senderUid: sender.uid,
          senderDeviceId: sender.deviceId,
          senderDeviceName: sender.deviceName,
          senderDisplayName: sender.displayName,
          senderPublicKeyJwk: sender.publicKeyJwk,
          autoDownloadEnabled: Boolean(msg.autoDownloadEnabled),
        });
        return;
      }

      // Real-time cloud share notification
      if (msg.type === 'cloud:shared') {
        if (!isValidDeviceId(msg.recipientDeviceId) || !isSafeString(msg.shareId, 128)) return;
        const target = devicesById.get(msg.recipientDeviceId);
        if (!target || target.socket.readyState !== WebSocket.OPEN) return;
        sendJson(target.socket, {
          type: 'cloud:shared',
          shareId: msg.shareId,
          cloudType: msg.cloudType,
          label: msg.label,
          senderDeviceName: sender.deviceName,
          senderDisplayName: sender.displayName,
        });
      }
    });

    socket.on('close', () => {
      if (registeredDeviceId) {
        const current = devicesById.get(registeredDeviceId);
        if (current && current.socket === socket) {
          devicesById.delete(registeredDeviceId);
          broadcastPresence();
        }
      }
    });

    socket.on('error', () => {
      if (registeredDeviceId) {
        const current = devicesById.get(registeredDeviceId);
        if (current && current.socket === socket) {
          devicesById.delete(registeredDeviceId);
          broadcastPresence();
        }
      }
    });
  });

  // Prune stale sockets every 30s so open-device state stays accurate
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - 75_000;
    let changed = false;
    for (const [id, device] of devicesById.entries()) {
      if (device.lastHeartbeat < cutoff || device.socket.readyState !== WebSocket.OPEN) {
        device.socket.terminate();
        devicesById.delete(id);
        changed = true;
      }
    }
    if (changed) broadcastPresence();
  }, 30_000);
  cleanupTimer.unref?.();

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Sharing Caring server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
