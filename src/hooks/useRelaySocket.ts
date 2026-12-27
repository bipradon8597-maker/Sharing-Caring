import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceType, EncryptedChunkPayload, ItemType, NearbyDevice } from '../types/sharing';

export interface IncomingLiveTransfer {
  transferId: string;
  senderUid: string;
  senderDeviceId: string;
  senderDeviceName: string;
  senderDisplayName: string;
  senderPublicKeyJwk: string;
  itemType: ItemType;
  encryptedMeta: string;
  metaIv: string;
  wrappedKey: string;
  sizeBytes: number;
  chunkCount: number;
  isPaired: boolean;
  autoDownload: boolean;
  chunks: EncryptedChunkPayload[];
}

export interface IncomingPairEvent {
  type: 'pair:request' | 'pair:accept' | 'pair:reject';
  pairId: string;
  senderUid: string;
  senderDeviceId: string;
  senderDeviceName: string;
  senderDisplayName: string;
  senderPublicKeyJwk: string;
  autoDownloadEnabled: boolean;
}

export interface IncomingCloudShareEvent {
  shareId: string;
  cloudType: string;
  label: string;
  senderDeviceName: string;
  senderDisplayName: string;
}

interface UseRelaySocketOptions {
  enabled: boolean;
  uid: string | null;
  displayName: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  publicKeyJwk: string | null;
  fingerprint: string | null;
  autoDownload: boolean;
  coords: { lat: number; lng: number } | null;
  onLiveTransferComplete: (transfer: IncomingLiveTransfer) => void;
  onPairEvent: (event: IncomingPairEvent) => void;
  onCloudShared: (event: IncomingCloudShareEvent) => void;
}

export function useRelaySocket(options: UseRelaySocketOptions) {
  const {
    enabled,
    uid,
    displayName,
    deviceId,
    deviceName,
    deviceType,
    publicKeyJwk,
    fingerprint,
    autoDownload,
    coords,
    onLiveTransferComplete,
    onPairEvent,
    onCloudShared,
  } = options;

  const [connected, setConnected] = useState(false);
  const [nearbyDevices, setNearbyDevices] = useState<NearbyDevice[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const incomingBuffersRef = useRef<Map<string, IncomingLiveTransfer>>(new Map());
  const pendingAcksRef = useRef<Map<string, (res: { deliveredLive: boolean; recipientOnline: boolean }) => void>>(new Map());
  const pendingOnlineChecksRef = useRef<Map<string, (online: boolean) => void>>(new Map());

  const callbacksRef = useRef({ onLiveTransferComplete, onPairEvent, onCloudShared });
  callbacksRef.current = { onLiveTransferComplete, onPairEvent, onCloudShared };

  const deviceMetaRef = useRef({ uid, displayName, deviceId, deviceName, deviceType, publicKeyJwk, fingerprint, autoDownload, coords });
  deviceMetaRef.current = { uid, displayName, deviceId, deviceName, deviceType, publicKeyJwk, fingerprint, autoDownload, coords };

  const sendRaw = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!enabled || !uid || !publicKeyJwk || !fingerprint) {
      setConnected(false);
      setNearbyDevices([]);
      return;
    }

    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(url);
      wsRef.current = socket;

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        setConnected(true);
        const m = deviceMetaRef.current;
        socket.send(
          JSON.stringify({
            type: 'device:register',
            deviceId: m.deviceId,
            uid: m.uid,
            displayName: m.displayName,
            deviceName: m.deviceName,
            deviceType: m.deviceType,
            publicKeyJwk: m.publicKeyJwk,
            fingerprint: m.fingerprint,
            autoDownload: m.autoDownload,
            lat: m.coords?.lat ?? null,
            lng: m.coords?.lng ?? null,
          })
        );
        pingTimerRef.current = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'device:ping' }));
          }
        }, 25_000);
      };

      socket.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'presence:update' && Array.isArray(msg.devices)) {
          setNearbyDevices(msg.devices as NearbyDevice[]);
          return;
        }

        if (msg.type === 'device:onlineStatus' && typeof msg.requestId === 'string') {
          const resolver = pendingOnlineChecksRef.current.get(msg.requestId);
          if (resolver) {
            pendingOnlineChecksRef.current.delete(msg.requestId);
            resolver(Boolean(msg.online));
          }
          return;
        }

        if (msg.type === 'transfer:ack' && typeof msg.transferId === 'string') {
          const resolver = pendingAcksRef.current.get(msg.transferId);
          if (resolver) {
            pendingAcksRef.current.delete(msg.transferId);
            resolver({
              deliveredLive: Boolean(msg.deliveredLive),
              recipientOnline: Boolean(msg.recipientOnline),
            });
          }
          return;
        }

        if (msg.type === 'transfer:incomingStart' && typeof msg.transferId === 'string') {
          incomingBuffersRef.current.set(msg.transferId, {
            transferId: msg.transferId,
            senderUid: String(msg.senderUid),
            senderDeviceId: String(msg.senderDeviceId),
            senderDeviceName: String(msg.senderDeviceName),
            senderDisplayName: String(msg.senderDisplayName),
            senderPublicKeyJwk: String(msg.senderPublicKeyJwk),
            itemType: msg.itemType as ItemType,
            encryptedMeta: String(msg.encryptedMeta),
            metaIv: String(msg.metaIv),
            wrappedKey: String(msg.wrappedKey),
            sizeBytes: Number(msg.sizeBytes || 0),
            chunkCount: Number(msg.chunkCount || 1),
            isPaired: Boolean(msg.isPaired),
            autoDownload: Boolean(msg.autoDownload),
            chunks: [],
          });
          return;
        }

        if (msg.type === 'transfer:incomingChunk' && typeof msg.transferId === 'string') {
          const buffer = incomingBuffersRef.current.get(msg.transferId);
          if (buffer) {
            buffer.chunks.push({
              index: Number(msg.index),
              iv: String(msg.iv),
              ciphertext: String(msg.ciphertext),
            });
          }
          return;
        }

        if (msg.type === 'transfer:incomingComplete' && typeof msg.transferId === 'string') {
          const buffer = incomingBuffersRef.current.get(msg.transferId);
          if (buffer) {
            incomingBuffersRef.current.delete(msg.transferId);
            callbacksRef.current.onLiveTransferComplete(buffer);
          }
          return;
        }

        if (msg.type === 'pair:request' || msg.type === 'pair:accept' || msg.type === 'pair:reject') {
          callbacksRef.current.onPairEvent(msg as unknown as IncomingPairEvent);
          return;
        }

        if (msg.type === 'cloud:shared') {
          callbacksRef.current.onCloudShared(msg as unknown as IncomingCloudShareEvent);
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (pingTimerRef.current) {
          clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (!disposed) {
          reconnectTimerRef.current = window.setTimeout(connect, 2500);
        }
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      if (pingTimerRef.current) clearInterval(pingTimerRef.current);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [enabled, uid, publicKeyJwk, fingerprint]);

  // Push device metadata updates live when name/autoDownload/coords change
  useEffect(() => {
    if (!connected) return;
    sendRaw({
      type: 'device:update',
      deviceName,
      deviceType,
      autoDownload,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
    });
  }, [connected, deviceName, deviceType, autoDownload, coords?.lat, coords?.lng, sendRaw]);

  const checkDeviceOnline = useCallback(
    (targetDeviceId: string): Promise<boolean> => {
      return new Promise((resolve) => {
        const requestId = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const timer = window.setTimeout(() => {
          pendingOnlineChecksRef.current.delete(requestId);
          resolve(false);
        }, 2000);
        pendingOnlineChecksRef.current.set(requestId, (online) => {
          clearTimeout(timer);
          resolve(online);
        });
        const sent = sendRaw({ type: 'device:checkOnline', targetDeviceId, requestId });
        if (!sent) {
          clearTimeout(timer);
          pendingOnlineChecksRef.current.delete(requestId);
          resolve(false);
        }
      });
    },
    [sendRaw]
  );

  const sendLiveEncryptedTransfer = useCallback(
    async (params: {
      transferId: string;
      recipientDeviceId: string;
      itemType: ItemType;
      encryptedMeta: string;
      metaIv: string;
      wrappedKey: string;
      sizeBytes: number;
      chunks: EncryptedChunkPayload[];
      isPaired: boolean;
      autoDownload: boolean;
    }): Promise<{ deliveredLive: boolean; recipientOnline: boolean }> => {
      const ackPromise = new Promise<{ deliveredLive: boolean; recipientOnline: boolean }>((resolve) => {
        const timer = window.setTimeout(() => {
          pendingAcksRef.current.delete(params.transferId);
          resolve({ deliveredLive: false, recipientOnline: false });
        }, 3000);
        pendingAcksRef.current.set(params.transferId, (res) => {
          clearTimeout(timer);
          resolve(res);
        });
      });

      const sent = sendRaw({
        type: 'transfer:start',
        transferId: params.transferId,
        recipientDeviceId: params.recipientDeviceId,
        itemType: params.itemType,
        encryptedMeta: params.encryptedMeta,
        metaIv: params.metaIv,
        wrappedKey: params.wrappedKey,
        sizeBytes: params.sizeBytes,
        chunkCount: params.chunks.length,
        isPaired: params.isPaired,
        autoDownload: params.autoDownload,
      });

      if (!sent) {
        pendingAcksRef.current.delete(params.transferId);
        return { deliveredLive: false, recipientOnline: false };
      }

      const ack = await ackPromise;
      if (!ack.deliveredLive) return ack;

      for (const chunk of params.chunks) {
        sendRaw({
          type: 'transfer:chunk',
          transferId: params.transferId,
          recipientDeviceId: params.recipientDeviceId,
          index: chunk.index,
          iv: chunk.iv,
          ciphertext: chunk.ciphertext,
        });
      }

      sendRaw({
        type: 'transfer:complete',
        transferId: params.transferId,
        recipientDeviceId: params.recipientDeviceId,
      });

      return ack;
    },
    [sendRaw]
  );

  const sendPairSignal = useCallback(
    (
      type: 'pair:request' | 'pair:accept' | 'pair:reject',
      recipientDeviceId: string,
      pairId: string,
      autoDownloadEnabled: boolean
    ) => {
      sendRaw({ type, recipientDeviceId, pairId, autoDownloadEnabled });
    },
    [sendRaw]
  );

  const notifyCloudShared = useCallback(
    (recipientDeviceId: string, shareId: string, cloudType: string, label: string) => {
      sendRaw({ type: 'cloud:shared', recipientDeviceId, shareId, cloudType, label });
    },
    [sendRaw]
  );

  return {
    connected,
    nearbyDevices,
    checkDeviceOnline,
    sendLiveEncryptedTransfer,
    sendPairSignal,
    notifyCloudShared,
  };
}
