import type { DecryptedMeta, EncryptedChunkPayload } from '../types/sharing';

const DEVICE_KEYS_STORAGE = 'sc_device_ecdh_keys_v1';
const VAULT_KEY_PREFIX = 'sc_vault_master_key_v1_';
// ~360KB raw per chunk -> ~480KB base64, well below Firestore's 1MB doc limit
export const CHUNK_BYTE_SIZE = 360 * 1024;
export const MAX_CHUNKS_PER_ITEM = 200;

export interface DeviceKeyBundle {
  publicKeyJwk: string;
  privateKeyJwk: string;
  fingerprint: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, i + step);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
}

export async function computeFingerprint(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoded));
  return Array.from(digest.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

export async function getOrCreateDeviceKeys(): Promise<DeviceKeyBundle> {
  const cached = localStorage.getItem(DEVICE_KEYS_STORAGE);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as DeviceKeyBundle;
      if (parsed.publicKeyJwk && parsed.privateKeyJwk && parsed.fingerprint) {
        return parsed;
      }
    } catch {
      // Regenerate below
    }
  }

  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );

  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const publicKeyJwk = JSON.stringify(publicJwk);
  const privateKeyJwk = JSON.stringify(privateJwk);
  const fingerprint = await computeFingerprint(publicKeyJwk);

  const bundle: DeviceKeyBundle = { publicKeyJwk, privateKeyJwk, fingerprint };
  localStorage.setItem(DEVICE_KEYS_STORAGE, JSON.stringify(bundle));
  return bundle;
}

export async function getOrCreateVaultKey(uid: string): Promise<{ rawB64: string; key: CryptoKey; fingerprint: string }> {
  const storageKey = `${VAULT_KEY_PREFIX}${uid}`;
  let rawB64 = localStorage.getItem(storageKey);

  if (!rawB64) {
    // Deterministic fallback-free random 256-bit AES key stored locally per account on this device
    const raw = crypto.getRandomValues(new Uint8Array(32));
    rawB64 = bytesToBase64(raw);
    localStorage.setItem(storageKey, rawB64);
  }

  const rawBytes = base64ToBytes(rawB64);
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawBytes),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const fingerprint = await computeFingerprint(rawB64);
  return { rawB64, key, fingerprint };
}

export async function exportVaultKeyWithPassphrase(uid: string, passphrase: string): Promise<string> {
  const { rawB64 } = await getOrCreateVaultKey(uid);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const kek = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      kek,
      base64ToBytes(rawB64).slice()
    )
  );
  return JSON.stringify({
    v: 1,
    s: bytesToBase64(salt),
    i: bytesToBase64(iv),
    c: bytesToBase64(cipher),
  });
}

export async function importVaultKeyWithPassphrase(
  uid: string,
  backupCode: string,
  passphrase: string
): Promise<string> {
  const parsed = JSON.parse(backupCode) as { v: number; s: string; i: string; c: string };
  const salt = base64ToBytes(parsed.s);
  const iv = base64ToBytes(parsed.i);
  const cipher = base64ToBytes(parsed.c);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const kek = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, kek, toArrayBuffer(cipher))
  );
  const rawB64 = bytesToBase64(plain);
  localStorage.setItem(`${VAULT_KEY_PREFIX}${uid}`, rawB64);
  return computeFingerprint(rawB64);
}

export async function generateDek(): Promise<{ raw: Uint8Array; key: CryptoKey }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(raw),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  return { raw, key };
}

export async function importDek(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(raw),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function wrapKeyWithAes(dekRaw: Uint8Array, wrapperKey: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, wrapperKey, toArrayBuffer(dekRaw))
  );
  return `${bytesToBase64(iv)}.${bytesToBase64(cipher)}`;
}

export async function unwrapKeyWithAes(wrapped: string, wrapperKey: CryptoKey): Promise<Uint8Array> {
  const [ivB64, cipherB64] = wrapped.split('.');
  if (!ivB64 || !cipherB64) throw new Error('Invalid wrapped key format');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(ivB64)) },
    wrapperKey,
    toArrayBuffer(base64ToBytes(cipherB64))
  );
  return new Uint8Array(plain);
}

export async function derivePeerSharedKey(
  myPrivateKeyJwk: string,
  peerPublicKeyJwk: string
): Promise<CryptoKey> {
  const privKey = await crypto.subtle.importKey(
    'jwk',
    JSON.parse(myPrivateKeyJwk) as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey']
  );
  const pubKey = await crypto.subtle.importKey(
    'jwk',
    JSON.parse(peerPublicKeyJwk) as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: pubKey },
    privKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptMetadata(
  meta: DecryptedMeta,
  dek: CryptoKey
): Promise<{ encryptedMeta: string; metaIv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(meta));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, dek, encoded)
  );
  return {
    encryptedMeta: bytesToBase64(cipher),
    metaIv: bytesToBase64(iv),
  };
}

export async function decryptMetadata(
  encryptedMeta: string,
  metaIv: string,
  dek: CryptoKey
): Promise<DecryptedMeta> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(metaIv)) },
    dek,
    toArrayBuffer(base64ToBytes(encryptedMeta))
  );
  const text = new TextDecoder().decode(plain);
  return JSON.parse(text) as DecryptedMeta;
}

export async function encryptBytesIntoChunks(
  bytes: Uint8Array,
  dek: CryptoKey
): Promise<EncryptedChunkPayload[]> {
  const chunks: EncryptedChunkPayload[] = [];
  if (bytes.length === 0) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, dek, new Uint8Array(0))
    );
    return [{ index: 0, iv: bytesToBase64(iv), ciphertext: bytesToBase64(cipher) }];
  }

  let index = 0;
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTE_SIZE) {
    if (index >= MAX_CHUNKS_PER_ITEM) {
      throw new Error('Item exceeds the maximum supported chunk count (200 chunks, ~70 MB).');
    }
    const slice = bytes.subarray(offset, offset + CHUNK_BYTE_SIZE);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, dek, toArrayBuffer(slice))
    );
    chunks.push({
      index,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(cipher),
    });
    index++;
  }
  return chunks;
}

export async function decryptChunksToBytes(
  chunks: EncryptedChunkPayload[],
  dek: CryptoKey
): Promise<Uint8Array> {
  const sorted = [...chunks].sort((a, b) => a.index - b.index);
  const decryptedParts: Uint8Array[] = [];
  let totalLength = 0;

  for (const chunk of sorted) {
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(chunk.iv)) },
        dek,
        toArrayBuffer(base64ToBytes(chunk.ciphertext))
      )
    );
    decryptedParts.push(plain);
    totalLength += plain.length;
  }

  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of decryptedParts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

export async function generateShareLinkKey(): Promise<{ keyB64Url: string; key: CryptoKey }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(raw),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  return { keyB64Url: bytesToBase64Url(raw), key };
}

export async function importShareLinkKey(keyB64Url: string): Promise<CryptoKey> {
  const raw = base64UrlToBytes(keyB64Url);
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(raw),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}
