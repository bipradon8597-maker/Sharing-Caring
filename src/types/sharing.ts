export type CloudType = 'receiving' | 'preserve';
export type ShareCloudType = 'receiving' | 'preserve' | 'both';
export type ItemType = 'file' | 'text' | 'audio' | 'video' | 'location' | 'photo';
export type DeviceType = 'desktop' | 'laptop' | 'tablet' | 'phone';

export interface DecryptedMeta {
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  textPreview?: string;
  lat?: number;
  lng?: number;
  accuracyM?: number;
  locationLabel?: string;
  senderName?: string;
  senderDeviceName?: string;
  originalCloud?: CloudType;
}

export interface CloudItemRecord {
  id: string;
  ownerUid: string;
  cloudType: CloudType;
  itemType: ItemType;
  encryptedMeta: string;
  metaIv: string;
  wrappedKey: string;
  keyAlgorithm: string;
  senderUid: string;
  senderDeviceId: string;
  senderPublicKeyJwk?: string;
  sizeBytes: number;
  chunkCount: number;
  autoDownloaded: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  meta?: DecryptedMeta;
  decryptFailed?: boolean;
}

export interface NearbyDevice {
  deviceId: string;
  uid: string;
  displayName: string;
  deviceName: string;
  deviceType: DeviceType;
  publicKeyJwk: string;
  fingerprint: string;
  autoDownload: boolean;
  distanceKm: number | null;
  online: boolean;
  sameAccount: boolean;
}

export interface PairedDeviceRecord {
  id: string;
  initiatorUid: string;
  initiatorDeviceId: string;
  initiatorDeviceName: string;
  initiatorPublicKeyJwk: string;
  peerUid: string;
  peerDeviceId: string;
  peerDeviceName: string;
  peerPublicKeyJwk: string;
  autoDownloadEnabled: boolean;
  status: 'pending' | 'paired' | 'revoked';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CloudShareRecord {
  id: string;
  ownerUid: string;
  ownerDeviceId: string;
  ownerDeviceName: string;
  ownerPublicKeyJwk: string;
  cloudType: ShareCloudType;
  label: string;
  recipientUid: string;
  itemCount: number;
  totalBytes: number;
  status: 'active' | 'revoked';
  shareMode: 'direct' | 'link';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SharedItemRecord {
  id: string;
  shareId: string;
  ownerUid: string;
  recipientUid: string;
  cloudType: CloudType;
  itemType: ItemType;
  encryptedMeta: string;
  metaIv: string;
  wrappedKey: string;
  sizeBytes: number;
  chunkCount: number;
  createdAtMs: number;
  meta?: DecryptedMeta;
}

export interface EncryptedChunkPayload {
  index: number;
  iv: string;
  ciphertext: string;
}

export interface SharePayloadInput {
  itemType: ItemType;
  title: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  textPreview?: string;
  lat?: number;
  lng?: number;
  accuracyM?: number;
  locationLabel?: string;
}

export type DragPayload =
  | { kind: 'cloud-item'; item: CloudItemRecord }
  | { kind: 'external-files' };

export type AppSection =
  | 'nearby'
  | 'receiving'
  | 'preserve'
  | 'paired'
  | 'shares'
  | 'compose';
