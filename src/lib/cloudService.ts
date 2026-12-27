import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  decryptChunksToBytes,
  decryptMetadata,
  derivePeerSharedKey,
  encryptBytesIntoChunks,
  encryptMetadata,
  generateDek,
  generateShareLinkKey,
  getOrCreateVaultKey,
  importDek,
  importShareLinkKey,
  unwrapKeyWithAes,
  wrapKeyWithAes,
} from './crypto';
import { makeSafeId } from './device';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  CloudItemRecord,
  CloudShareRecord,
  CloudType,
  DecryptedMeta,
  DeviceType,
  EncryptedChunkPayload,
  PairedDeviceRecord,
  ShareCloudType,
  SharedItemRecord,
  SharePayloadInput,
} from '../types/sharing';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export async function ensureUserProfile(params: {
  uid: string;
  displayName: string;
  email: string;
  vaultFingerprint: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  publicKeyJwk: string;
  deviceFingerprint: string;
  autoDownload: boolean;
}): Promise<void> {
  const userRef = doc(db, 'users', params.uid);
  try {
    const existing = await getDoc(userRef);
    const cleanDisplay = params.displayName.trim().slice(0, 80) || 'Sharing Caring User';
    if (!existing.exists()) {
      await setDoc(userRef, {
        uid: params.uid,
        displayName: cleanDisplay,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: cleanDisplay,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }

  const privateRef = doc(db, 'users', params.uid, 'private', 'profile');
  try {
    const existing = await getDoc(privateRef);
    if (!existing.exists()) {
      await setDoc(privateRef, {
        uid: params.uid,
        email: params.email.slice(0, 200),
        defaultAutoDownload: params.autoDownload,
        vaultFingerprint: params.vaultFingerprint.slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(privateRef, {
        email: params.email.slice(0, 200),
        defaultAutoDownload: params.autoDownload,
        vaultFingerprint: params.vaultFingerprint.slice(0, 128),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}/private/profile`);
  }

  const deviceRef = doc(db, 'users', params.uid, 'devices', params.deviceId);
  try {
    const existing = await getDoc(deviceRef);
    if (!existing.exists()) {
      await setDoc(deviceRef, {
        id: params.deviceId,
        ownerUid: params.uid,
        name: params.deviceName.slice(0, 80),
        deviceType: params.deviceType,
        publicKeyJwk: params.publicKeyJwk,
        fingerprint: params.deviceFingerprint,
        autoDownload: params.autoDownload,
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
    } else {
      await updateDoc(deviceRef, {
        name: params.deviceName.slice(0, 80),
        deviceType: params.deviceType,
        publicKeyJwk: params.publicKeyJwk,
        fingerprint: params.deviceFingerprint,
        autoDownload: params.autoDownload,
        lastSeenAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${params.uid}/devices/${params.deviceId}`
    );
  }
}

export async function updateDeviceSettingsInCloud(params: {
  uid: string;
  deviceId: string;
  name: string;
  deviceType: DeviceType;
  publicKeyJwk: string;
  fingerprint: string;
  autoDownload: boolean;
}): Promise<void> {
  const path = `users/${params.uid}/devices/${params.deviceId}`;
  try {
    await updateDoc(doc(db, path), {
      name: params.name.slice(0, 80),
      deviceType: params.deviceType,
      publicKeyJwk: params.publicKeyJwk,
      fingerprint: params.fingerprint,
      autoDownload: params.autoDownload,
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveEncryptedItemToCloud(params: {
  ownerUid: string;
  cloudType: CloudType;
  payload: SharePayloadInput;
  senderUid: string;
  senderDeviceId: string;
  senderName: string;
  senderDeviceName: string;
  autoDownloaded?: boolean;
}): Promise<CloudItemRecord> {
  const { key: vaultKey } = await getOrCreateVaultKey(params.ownerUid);
  const { raw: dekRaw, key: dek } = await generateDek();
  const itemId = makeSafeId('itm');

  const meta: DecryptedMeta = {
    title: params.payload.title.slice(0, 140),
    fileName: params.payload.fileName.slice(0, 180),
    mimeType: params.payload.mimeType || 'application/octet-stream',
    sizeBytes: params.payload.bytes.length,
    textPreview: params.payload.textPreview?.slice(0, 500),
    lat: params.payload.lat,
    lng: params.payload.lng,
    accuracyM: params.payload.accuracyM,
    locationLabel: params.payload.locationLabel?.slice(0, 120),
    senderName: params.senderName,
    senderDeviceName: params.senderDeviceName,
    originalCloud: params.cloudType,
  };

  const { encryptedMeta, metaIv } = await encryptMetadata(meta, dek);
  const wrappedKey = await wrapKeyWithAes(dekRaw, vaultKey);
  const chunks = await encryptBytesIntoChunks(params.payload.bytes, dek);

  const itemPath = `users/${params.ownerUid}/cloudItems/${itemId}`;
  try {
    await setDoc(doc(db, itemPath), {
      id: itemId,
      ownerUid: params.ownerUid,
      cloudType: params.cloudType,
      itemType: params.payload.itemType,
      encryptedMeta,
      metaIv,
      wrappedKey,
      keyAlgorithm: 'AES-GCM-256',
      senderUid: params.senderUid,
      senderDeviceId: params.senderDeviceId,
      sizeBytes: params.payload.bytes.length,
      chunkCount: chunks.length,
      autoDownloaded: Boolean(params.autoDownloaded),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, itemPath);
  }

  for (const chunk of chunks) {
    const chunkId = `chk_${String(chunk.index).padStart(4, '0')}`;
    const chunkPath = `${itemPath}/chunks/${chunkId}`;
    try {
      await setDoc(doc(db, chunkPath), {
        id: chunkId,
        parentId: itemId,
        ownerUid: params.ownerUid,
        index: chunk.index,
        iv: chunk.iv,
        ciphertext: chunk.ciphertext,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, chunkPath);
    }
  }

  return {
    id: itemId,
    ownerUid: params.ownerUid,
    cloudType: params.cloudType,
    itemType: params.payload.itemType,
    encryptedMeta,
    metaIv,
    wrappedKey,
    keyAlgorithm: 'AES-GCM-256',
    senderUid: params.senderUid,
    senderDeviceId: params.senderDeviceId,
    sizeBytes: params.payload.bytes.length,
    chunkCount: chunks.length,
    autoDownloaded: Boolean(params.autoDownloaded),
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
    meta,
  };
}

export async function decryptCloudItemRecord(
  record: CloudItemRecord,
  ownerUid: string
): Promise<CloudItemRecord> {
  try {
    const { key: vaultKey } = await getOrCreateVaultKey(ownerUid);
    const dekRaw = await unwrapKeyWithAes(record.wrappedKey, vaultKey);
    const dek = await importDek(dekRaw);
    const meta = await decryptMetadata(record.encryptedMeta, record.metaIv, dek);
    return { ...record, meta, decryptFailed: false };
  } catch {
    return { ...record, decryptFailed: true };
  }
}

export async function downloadAndDecryptCloudItem(
  item: CloudItemRecord,
  ownerUid: string
): Promise<{ bytes: Uint8Array; meta: DecryptedMeta }> {
  const { key: vaultKey } = await getOrCreateVaultKey(ownerUid);
  const dekRaw = await unwrapKeyWithAes(item.wrappedKey, vaultKey);
  const dek = await importDek(dekRaw);
  const meta = item.meta ?? (await decryptMetadata(item.encryptedMeta, item.metaIv, dek));

  const chunksPath = `users/${ownerUid}/cloudItems/${item.id}/chunks`;
  let chunks: EncryptedChunkPayload[] = [];
  try {
    const q = query(
      collection(db, chunksPath),
      where('ownerUid', '==', ownerUid),
      orderBy('index', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    chunks = snap.docs.map((d) => {
      const data = d.data();
      return {
        index: Number(data.index),
        iv: String(data.iv),
        ciphertext: String(data.ciphertext),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }

  const bytes = await decryptChunksToBytes(chunks, dek);
  return { bytes, meta };
}

export async function moveCloudItemBetweenClouds(
  ownerUid: string,
  itemId: string,
  targetCloud: CloudType
): Promise<void> {
  const path = `users/${ownerUid}/cloudItems/${itemId}`;
  try {
    await updateDoc(doc(db, path), {
      cloudType: targetCloud,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markCloudItemDownloaded(ownerUid: string, itemId: string): Promise<void> {
  const path = `users/${ownerUid}/cloudItems/${itemId}`;
  try {
    await updateDoc(doc(db, path), {
      autoDownloaded: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudItem(ownerUid: string, itemId: string): Promise<void> {
  const itemPath = `users/${ownerUid}/cloudItems/${itemId}`;
  const chunksPath = `${itemPath}/chunks`;
  try {
    const q = query(collection(db, chunksPath), where('ownerUid', '==', ownerUid), limit(200));
    const snap = await getDocs(q);
    for (const chunkDoc of snap.docs) {
      await deleteDoc(chunkDoc.ref);
    }
    await deleteDoc(doc(db, itemPath));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, itemPath);
  }
}

export async function fetchUserCloudItems(
  ownerUid: string,
  cloudType?: CloudType
): Promise<CloudItemRecord[]> {
  const path = `users/${ownerUid}/cloudItems`;
  try {
    const constraints = [where('ownerUid', '==', ownerUid)];
    if (cloudType) constraints.push(where('cloudType', '==', cloudType));
    const q = query(collection(db, path), ...constraints, limit(100));
    const snap = await getDocs(q);
    const items: CloudItemRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerUid: String(data.ownerUid),
        cloudType: data.cloudType as CloudType,
        itemType: data.itemType,
        encryptedMeta: String(data.encryptedMeta),
        metaIv: String(data.metaIv),
        wrappedKey: String(data.wrappedKey),
        keyAlgorithm: String(data.keyAlgorithm),
        senderUid: String(data.senderUid),
        senderDeviceId: String(data.senderDeviceId),
        senderPublicKeyJwk: data.senderPublicKeyJwk ? String(data.senderPublicKeyJwk) : undefined,
        sizeBytes: Number(data.sizeBytes || 0),
        chunkCount: Number(data.chunkCount || 1),
        autoDownloaded: Boolean(data.autoDownloaded),
        createdAtMs: tsToMs(data.createdAt),
        updatedAtMs: tsToMs(data.updatedAt),
      };
    });
    items.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return Promise.all(items.map((item) => decryptCloudItemRecord(item, ownerUid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ─── Encrypt Payload for Peer (ECDH P-256 + AES-256-GCM) ─────────────────────
export async function preparePeerEncryptedEnvelope(params: {
  payload: SharePayloadInput;
  myPrivateKeyJwk: string;
  peerPublicKeyJwk: string;
  senderName: string;
  senderDeviceName: string;
}): Promise<{
  transferId: string;
  encryptedMeta: string;
  metaIv: string;
  wrappedKey: string;
  chunks: EncryptedChunkPayload[];
  sizeBytes: number;
  meta: DecryptedMeta;
}> {
  const sharedKey = await derivePeerSharedKey(params.myPrivateKeyJwk, params.peerPublicKeyJwk);
  const { raw: dekRaw, key: dek } = await generateDek();
  const meta: DecryptedMeta = {
    title: params.payload.title.slice(0, 140),
    fileName: params.payload.fileName.slice(0, 180),
    mimeType: params.payload.mimeType || 'application/octet-stream',
    sizeBytes: params.payload.bytes.length,
    textPreview: params.payload.textPreview?.slice(0, 500),
    lat: params.payload.lat,
    lng: params.payload.lng,
    accuracyM: params.payload.accuracyM,
    locationLabel: params.payload.locationLabel?.slice(0, 120),
    senderName: params.senderName,
    senderDeviceName: params.senderDeviceName,
    originalCloud: 'receiving',
  };
  const { encryptedMeta, metaIv } = await encryptMetadata(meta, dek);
  const wrappedKey = await wrapKeyWithAes(dekRaw, sharedKey);
  const chunks = await encryptBytesIntoChunks(params.payload.bytes, dek);
  return {
    transferId: makeSafeId('trf'),
    encryptedMeta,
    metaIv,
    wrappedKey,
    chunks,
    sizeBytes: params.payload.bytes.length,
    meta,
  };
}

export async function decryptPeerEnvelope(params: {
  myPrivateKeyJwk: string;
  senderPublicKeyJwk: string;
  encryptedMeta: string;
  metaIv: string;
  wrappedKey: string;
  chunks: EncryptedChunkPayload[];
}): Promise<{ bytes: Uint8Array; meta: DecryptedMeta }> {
  const sharedKey = await derivePeerSharedKey(params.myPrivateKeyJwk, params.senderPublicKeyJwk);
  const dekRaw = await unwrapKeyWithAes(params.wrappedKey, sharedKey);
  const dek = await importDek(dekRaw);
  const meta = await decryptMetadata(params.encryptedMeta, params.metaIv, dek);
  const bytes = await decryptChunksToBytes(params.chunks, dek);
  return { bytes, meta };
}

// ─── Offline Transfer Queue (Saved for Recipient's Receiving Cloud) ──────────
export async function queueOfflineTransferInFirestore(params: {
  transferId: string;
  senderUid: string;
  senderDeviceId: string;
  senderDeviceName: string;
  senderPublicKeyJwk: string;
  recipientUid: string;
  recipientDeviceId: string;
  itemType: SharePayloadInput['itemType'];
  encryptedMeta: string;
  metaIv: string;
  wrappedKey: string;
  sizeBytes: number;
  chunks: EncryptedChunkPayload[];
}): Promise<void> {
  const transferPath = `transfers/${params.transferId}`;
  try {
    await setDoc(doc(db, transferPath), {
      id: params.transferId,
      senderUid: params.senderUid,
      senderDeviceId: params.senderDeviceId,
      senderDeviceName: params.senderDeviceName.slice(0, 80),
      senderPublicKeyJwk: params.senderPublicKeyJwk,
      recipientUid: params.recipientUid,
      recipientDeviceId: params.recipientDeviceId,
      itemType: params.itemType,
      encryptedMeta: params.encryptedMeta,
      metaIv: params.metaIv,
      wrappedKey: params.wrappedKey,
      sizeBytes: params.sizeBytes,
      chunkCount: params.chunks.length,
      status: 'queued',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, transferPath);
  }

  for (const chunk of params.chunks) {
    const chunkId = `chk_${String(chunk.index).padStart(4, '0')}`;
    const chunkPath = `${transferPath}/chunks/${chunkId}`;
    try {
      await setDoc(doc(db, chunkPath), {
        id: chunkId,
        parentId: params.transferId,
        ownerUid: params.senderUid,
        index: chunk.index,
        iv: chunk.iv,
        ciphertext: chunk.ciphertext,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, chunkPath);
    }
  }
}

export async function claimPendingTransfersIntoReceivingCloud(params: {
  uid: string;
  deviceId: string;
  myPrivateKeyJwk: string;
  onClaimedItem: (item: CloudItemRecord) => void;
}): Promise<number> {
  const transfersPath = 'transfers';
  let claimedCount = 0;
  try {
    const q = query(
      collection(db, transfersPath),
      where('recipientUid', '==', params.uid),
      where('status', '==', 'queued'),
      limit(30)
    );
    const snap = await getDocs(q);
    for (const transferDoc of snap.docs) {
      const data = transferDoc.data();
      // Only claim transfers addressed to this device OR fallback if matching user
      if (data.recipientDeviceId && data.recipientDeviceId !== params.deviceId) {
        continue;
      }
      const chunksPath = `transfers/${transferDoc.id}/chunks`;
      const chunkSnap = await getDocs(query(collection(db, chunksPath), limit(200)));
      const chunks: EncryptedChunkPayload[] = chunkSnap.docs.map((c) => {
        const cd = c.data();
        return {
          index: Number(cd.index),
          iv: String(cd.iv),
          ciphertext: String(cd.ciphertext),
        };
      });

      try {
        const { bytes, meta } = await decryptPeerEnvelope({
          myPrivateKeyJwk: params.myPrivateKeyJwk,
          senderPublicKeyJwk: String(data.senderPublicKeyJwk),
          encryptedMeta: String(data.encryptedMeta),
          metaIv: String(data.metaIv),
          wrappedKey: String(data.wrappedKey),
          chunks,
        });

        const savedItem = await saveEncryptedItemToCloud({
          ownerUid: params.uid,
          cloudType: 'receiving',
          payload: {
            itemType: data.itemType,
            title: meta.title,
            fileName: meta.fileName,
            mimeType: meta.mimeType,
            bytes,
            textPreview: meta.textPreview,
            lat: meta.lat,
            lng: meta.lng,
            accuracyM: meta.accuracyM,
            locationLabel: meta.locationLabel,
          },
          senderUid: String(data.senderUid),
          senderDeviceId: String(data.senderDeviceId),
          senderName: meta.senderName || String(data.senderDeviceName),
          senderDeviceName: meta.senderDeviceName || String(data.senderDeviceName),
          autoDownloaded: false,
        });

        await updateDoc(transferDoc.ref, {
          status: 'claimed',
          updatedAt: serverTimestamp(),
        });

        params.onClaimedItem(savedItem);
        claimedCount++;
      } catch (innerErr) {
        console.warn('Could not decrypt queued transfer:', transferDoc.id, innerErr);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, transfersPath);
  }
  return claimedCount;
}

// ─── Pairing Codes & Bidirectional Paired Devices ────────────────────────────
export async function createPairingCode(params: {
  uid: string;
  deviceId: string;
  deviceName: string;
  deviceType: DeviceType;
  publicKeyJwk: string;
}): Promise<string> {
  const randomDigits = crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
  const code = String(randomDigits);
  const expiresAt = Timestamp.fromMillis(Date.now() + 15 * 60 * 1000);
  const path = `pairingCodes/${code}`;
  try {
    await setDoc(doc(db, path), {
      code,
      ownerUid: params.uid,
      deviceId: params.deviceId,
      deviceName: params.deviceName.slice(0, 80),
      deviceType: params.deviceType,
      publicKeyJwk: params.publicKeyJwk,
      createdAt: serverTimestamp(),
      expiresAt,
    });
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function pairWithCode(params: {
  code: string;
  myUid: string;
  myDeviceId: string;
  myDeviceName: string;
  myPublicKeyJwk: string;
}): Promise<PairedDeviceRecord> {
  const cleanCode = params.code.replace(/\D/g, '').slice(0, 6);
  if (cleanCode.length !== 6) {
    throw new Error('Enter a valid 6-digit pairing code.');
  }

  const codePath = `pairingCodes/${cleanCode}`;
  let target: Record<string, unknown>;
  try {
    const snap = await getDoc(doc(db, codePath));
    if (!snap.exists()) {
      throw new Error('Pairing code not found or expired.');
    }
    target = snap.data();
  } catch (error) {
    if (error instanceof Error && error.message.includes('not found')) throw error;
    handleFirestoreError(error, OperationType.GET, codePath);
  }

  if (String(target.deviceId) === params.myDeviceId) {
    throw new Error('You cannot pair a device with itself.');
  }

  return createDevicePairRecord({
    initiatorUid: params.myUid,
    initiatorDeviceId: params.myDeviceId,
    initiatorDeviceName: params.myDeviceName,
    initiatorPublicKeyJwk: params.myPublicKeyJwk,
    peerUid: String(target.ownerUid),
    peerDeviceId: String(target.deviceId),
    peerDeviceName: String(target.deviceName),
    peerPublicKeyJwk: String(target.publicKeyJwk),
    status: 'paired',
  });
}

export async function createDevicePairRecord(params: {
  initiatorUid: string;
  initiatorDeviceId: string;
  initiatorDeviceName: string;
  initiatorPublicKeyJwk: string;
  peerUid: string;
  peerDeviceId: string;
  peerDeviceName: string;
  peerPublicKeyJwk: string;
  status: 'pending' | 'paired';
}): Promise<PairedDeviceRecord> {
  const sorted = [params.initiatorDeviceId, params.peerDeviceId].sort();
  const pairId = `pair_${sorted[0]}_${sorted[1]}`.slice(0, 128);
  const path = `pairedDevices/${pairId}`;
  try {
    const existing = await getDoc(doc(db, path));
    if (existing.exists() && existing.data().status !== 'revoked') {
      await updateDoc(doc(db, path), {
        status: params.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, path), {
        id: pairId,
        initiatorUid: params.initiatorUid,
        initiatorDeviceId: params.initiatorDeviceId,
        initiatorDeviceName: params.initiatorDeviceName.slice(0, 80),
        initiatorPublicKeyJwk: params.initiatorPublicKeyJwk,
        peerUid: params.peerUid,
        peerDeviceId: params.peerDeviceId,
        peerDeviceName: params.peerDeviceName.slice(0, 80),
        peerPublicKeyJwk: params.peerPublicKeyJwk,
        autoDownloadEnabled: true,
        status: params.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    id: pairId,
    initiatorUid: params.initiatorUid,
    initiatorDeviceId: params.initiatorDeviceId,
    initiatorDeviceName: params.initiatorDeviceName,
    initiatorPublicKeyJwk: params.initiatorPublicKeyJwk,
    peerUid: params.peerUid,
    peerDeviceId: params.peerDeviceId,
    peerDeviceName: params.peerDeviceName,
    peerPublicKeyJwk: params.peerPublicKeyJwk,
    autoDownloadEnabled: true,
    status: params.status,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
}

export async function fetchPairedDevices(uid: string): Promise<PairedDeviceRecord[]> {
  const map = new Map<string, PairedDeviceRecord>();
  const path = 'pairedDevices';
  const parseDoc = (id: string, d: Record<string, unknown>): PairedDeviceRecord => ({
    id,
    initiatorUid: String(d.initiatorUid),
    initiatorDeviceId: String(d.initiatorDeviceId),
    initiatorDeviceName: String(d.initiatorDeviceName),
    initiatorPublicKeyJwk: String(d.initiatorPublicKeyJwk),
    peerUid: String(d.peerUid),
    peerDeviceId: String(d.peerDeviceId),
    peerDeviceName: String(d.peerDeviceName),
    peerPublicKeyJwk: String(d.peerPublicKeyJwk),
    autoDownloadEnabled: Boolean(d.autoDownloadEnabled),
    status: d.status as PairedDeviceRecord['status'],
    createdAtMs: tsToMs(d.createdAt),
    updatedAtMs: tsToMs(d.updatedAt),
  });

  try {
    const q1 = query(collection(db, path), where('initiatorUid', '==', uid), limit(50));
    const q2 = query(collection(db, path), where('peerUid', '==', uid), limit(50));
    const [s1, s2] = await Promise.all([getDocs(q1), getDocs(q2)]);
    for (const d of s1.docs) map.set(d.id, parseDoc(d.id, d.data()));
    for (const d of s2.docs) map.set(d.id, parseDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  return Array.from(map.values()).filter((p) => p.status !== 'revoked');
}

export async function togglePairAutoDownload(pairId: string, enabled: boolean): Promise<void> {
  const path = `pairedDevices/${pairId}`;
  try {
    await updateDoc(doc(db, path), {
      autoDownloadEnabled: enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revokeDevicePair(pairId: string): Promise<void> {
  const path = `pairedDevices/${pairId}`;
  try {
    await updateDoc(doc(db, path), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ─── Cloud Shares (Share Receiving Cloud / Preserve Cloud / Both) ────────────
export async function createCloudShare(params: {
  ownerUid: string;
  ownerDeviceId: string;
  ownerDeviceName: string;
  ownerPublicKeyJwk: string;
  cloudType: ShareCloudType;
  label: string;
  items: CloudItemRecord[];
  shareMode: 'direct' | 'link';
  recipientUid?: string;
  recipientPublicKeyJwk?: string;
  myPrivateKeyJwk?: string;
}): Promise<{ share: CloudShareRecord; shareUrl?: string }> {
  const shareId = makeSafeId('shr');
  const sharePath = `cloudShares/${shareId}`;
  let wrapperKey: CryptoKey;
  let shareUrl: string | undefined;

  if (params.shareMode === 'link') {
    const generated = await generateShareLinkKey();
    wrapperKey = generated.key;
    shareUrl = `${window.location.origin}/?share=${shareId}#key=${generated.keyB64Url}`;
  } else {
    if (!params.recipientPublicKeyJwk || !params.myPrivateKeyJwk) {
      throw new Error('Recipient public key required for direct cloud share.');
    }
    wrapperKey = await derivePeerSharedKey(params.myPrivateKeyJwk, params.recipientPublicKeyJwk);
  }

  const totalBytes = params.items.reduce((sum, i) => sum + i.sizeBytes, 0);
  const recipientUid = params.shareMode === 'direct' ? params.recipientUid || '' : '';

  try {
    await setDoc(doc(db, sharePath), {
      id: shareId,
      ownerUid: params.ownerUid,
      ownerDeviceId: params.ownerDeviceId,
      ownerDeviceName: params.ownerDeviceName.slice(0, 80),
      ownerPublicKeyJwk: params.ownerPublicKeyJwk,
      cloudType: params.cloudType,
      label: params.label.trim().slice(0, 120) || 'Shared Cloud',
      recipientUid,
      itemCount: params.items.length,
      totalBytes,
      status: 'active',
      shareMode: params.shareMode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, sharePath);
  }

  // Re-wrap each item's DEK & copy encrypted chunks so recipient decrypts zero-knowledge
  const { key: vaultKey } = await getOrCreateVaultKey(params.ownerUid);
  for (const item of params.items) {
    const dekRaw = await unwrapKeyWithAes(item.wrappedKey, vaultKey);
    const reWrappedKey = await wrapKeyWithAes(dekRaw, wrapperKey);
    const sharedItemPath = `${sharePath}/items/${item.id}`;
    try {
      await setDoc(doc(db, sharedItemPath), {
        id: item.id,
        shareId,
        ownerUid: params.ownerUid,
        recipientUid,
        cloudType: item.cloudType,
        itemType: item.itemType,
        encryptedMeta: item.encryptedMeta,
        metaIv: item.metaIv,
        wrappedKey: reWrappedKey,
        sizeBytes: item.sizeBytes,
        chunkCount: item.chunkCount,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, sharedItemPath);
    }

    const srcChunks = await getDocs(
      query(
        collection(db, `users/${params.ownerUid}/cloudItems/${item.id}/chunks`),
        where('ownerUid', '==', params.ownerUid),
        limit(200)
      )
    );
    for (const chunkDoc of srcChunks.docs) {
      const cd = chunkDoc.data();
      const dstChunkPath = `${sharedItemPath}/chunks/${chunkDoc.id}`;
      try {
        await setDoc(doc(db, dstChunkPath), {
          id: chunkDoc.id,
          parentId: item.id,
          ownerUid: params.ownerUid,
          index: Number(cd.index),
          iv: String(cd.iv),
          ciphertext: String(cd.ciphertext),
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, dstChunkPath);
      }
    }
  }

  return {
    share: {
      id: shareId,
      ownerUid: params.ownerUid,
      ownerDeviceId: params.ownerDeviceId,
      ownerDeviceName: params.ownerDeviceName,
      ownerPublicKeyJwk: params.ownerPublicKeyJwk,
      cloudType: params.cloudType,
      label: params.label,
      recipientUid,
      itemCount: params.items.length,
      totalBytes,
      status: 'active',
      shareMode: params.shareMode,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    },
    shareUrl,
  };
}

export async function fetchCloudShares(uid: string): Promise<{
  outgoing: CloudShareRecord[];
  incoming: CloudShareRecord[];
}> {
  const path = 'cloudShares';
  const parse = (id: string, d: Record<string, unknown>): CloudShareRecord => ({
    id,
    ownerUid: String(d.ownerUid),
    ownerDeviceId: String(d.ownerDeviceId),
    ownerDeviceName: String(d.ownerDeviceName),
    ownerPublicKeyJwk: String(d.ownerPublicKeyJwk),
    cloudType: d.cloudType as ShareCloudType,
    label: String(d.label),
    recipientUid: String(d.recipientUid || ''),
    itemCount: Number(d.itemCount || 0),
    totalBytes: Number(d.totalBytes || 0),
    status: d.status as CloudShareRecord['status'],
    shareMode: d.shareMode as CloudShareRecord['shareMode'],
    createdAtMs: tsToMs(d.createdAt),
    updatedAtMs: tsToMs(d.updatedAt),
  });

  try {
    const [outSnap, inSnap] = await Promise.all([
      getDocs(query(collection(db, path), where('ownerUid', '==', uid), limit(50))),
      getDocs(query(collection(db, path), where('recipientUid', '==', uid), limit(50))),
    ]);
    return {
      outgoing: outSnap.docs.map((d) => parse(d.id, d.data())).sort((a, b) => b.createdAtMs - a.createdAtMs),
      incoming: inSnap.docs.map((d) => parse(d.id, d.data())).sort((a, b) => b.createdAtMs - a.createdAtMs),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function revokeCloudShare(shareId: string): Promise<void> {
  const path = `cloudShares/${shareId}`;
  try {
    await updateDoc(doc(db, path), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function openCloudShareItems(params: {
  shareId: string;
  linkKeyB64Url?: string;
  myPrivateKeyJwk?: string;
}): Promise<{ share: CloudShareRecord; items: SharedItemRecord[]; wrapperKey: CryptoKey }> {
  const sharePath = `cloudShares/${params.shareId}`;
  let share: CloudShareRecord;
  try {
    const snap = await getDoc(doc(db, sharePath));
    if (!snap.exists()) throw new Error('Shared cloud not found.');
    const d = snap.data();
    if (d.status === 'revoked') throw new Error('This cloud share has been revoked by its owner.');
    share = {
      id: snap.id,
      ownerUid: String(d.ownerUid),
      ownerDeviceId: String(d.ownerDeviceId),
      ownerDeviceName: String(d.ownerDeviceName),
      ownerPublicKeyJwk: String(d.ownerPublicKeyJwk),
      cloudType: d.cloudType as ShareCloudType,
      label: String(d.label),
      recipientUid: String(d.recipientUid || ''),
      itemCount: Number(d.itemCount || 0),
      totalBytes: Number(d.totalBytes || 0),
      status: d.status as CloudShareRecord['status'],
      shareMode: d.shareMode as CloudShareRecord['shareMode'],
      createdAtMs: tsToMs(d.createdAt),
      updatedAtMs: tsToMs(d.updatedAt),
    };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('not found') || error.message.includes('revoked'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, sharePath);
  }

  let wrapperKey: CryptoKey;
  if (share.shareMode === 'link') {
    if (!params.linkKeyB64Url) throw new Error('Missing encryption key fragment in share link.');
    wrapperKey = await importShareLinkKey(params.linkKeyB64Url);
  } else {
    if (!params.myPrivateKeyJwk) throw new Error('Device key required to decrypt shared cloud.');
    wrapperKey = await derivePeerSharedKey(params.myPrivateKeyJwk, share.ownerPublicKeyJwk);
  }

  const itemsPath = `${sharePath}/items`;
  let items: SharedItemRecord[] = [];
  try {
    const snap = await getDocs(query(collection(db, itemsPath), limit(100)));
    items = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data();
        const rec: SharedItemRecord = {
          id: d.id,
          shareId: share.id,
          ownerUid: String(data.ownerUid),
          recipientUid: String(data.recipientUid || ''),
          cloudType: data.cloudType as CloudType,
          itemType: data.itemType,
          encryptedMeta: String(data.encryptedMeta),
          metaIv: String(data.metaIv),
          wrappedKey: String(data.wrappedKey),
          sizeBytes: Number(data.sizeBytes || 0),
          chunkCount: Number(data.chunkCount || 1),
          createdAtMs: tsToMs(data.createdAt),
        };
        try {
          const dekRaw = await unwrapKeyWithAes(rec.wrappedKey, wrapperKey);
          const dek = await importDek(dekRaw);
          rec.meta = await decryptMetadata(rec.encryptedMeta, rec.metaIv, dek);
        } catch {
          // Leave meta undefined if key mismatch
        }
        return rec;
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, itemsPath);
  }

  return { share, items, wrapperKey };
}

export async function downloadSharedCloudItem(
  item: SharedItemRecord,
  wrapperKey: CryptoKey
): Promise<{ bytes: Uint8Array; meta: DecryptedMeta }> {
  const dekRaw = await unwrapKeyWithAes(item.wrappedKey, wrapperKey);
  const dek = await importDek(dekRaw);
  const meta = item.meta ?? (await decryptMetadata(item.encryptedMeta, item.metaIv, dek));
  const chunksPath = `cloudShares/${item.shareId}/items/${item.id}/chunks`;
  let chunks: EncryptedChunkPayload[] = [];
  try {
    const snap = await getDocs(query(collection(db, chunksPath), orderBy('index', 'asc'), limit(200)));
    chunks = snap.docs.map((d) => {
      const cd = d.data();
      return {
        index: Number(cd.index),
        iv: String(cd.iv),
        ciphertext: String(cd.ciphertext),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }
  const bytes = await decryptChunksToBytes(chunks, dek);
  return { bytes, meta };
}
