import type { DeviceType, ItemType } from '../types/sharing';

const DEVICE_ID_KEY = 'sc_device_id_v1';
const DEVICE_NAME_KEY = 'sc_device_name_v1';
const AUTO_DOWNLOAD_KEY = 'sc_auto_download_v1';

export function detectDeviceType(): DeviceType {
  const ua = navigator.userAgent.toLowerCase();
  if (/ipad|tablet/.test(ua)) return 'tablet';
  if (/iphone|android.*mobile|mobile/.test(ua)) return 'phone';
  if (/macintosh|windows|linux/.test(ua) && navigator.maxTouchPoints > 1) return 'tablet';
  if (/macbook|laptop/.test(ua) || window.innerWidth <= 1440) return 'laptop';
  return 'desktop';
}

function defaultDeviceLabel(type: DeviceType): string {
  const ua = navigator.userAgent;
  let os = 'Device';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac/i.test(ua)) os = 'Mac';
  else if (/Win/i.test(ua)) os = 'Windows PC';
  else if (/Linux/i.test(ua)) os = 'Linux PC';
  const suffix = Math.floor(100 + Math.random() * 899);
  if (type === 'phone') return `${os} ${suffix}`;
  if (type === 'tablet') return `${os} Tablet`;
  if (type === 'laptop') return `${os} Laptop`;
  return `${os} Desktop`;
}

export function getOrCreateDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id || !/^[a-zA-Z0-9_\-]{1,128}$/.test(id)) {
    const rand = crypto.getRandomValues(new Uint8Array(9));
    const hex = Array.from(rand)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    id = `dev_${hex}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

export function getDeviceName(deviceType: DeviceType): string {
  const existing = localStorage.getItem(DEVICE_NAME_KEY);
  if (existing && existing.trim().length > 0) return existing.trim().slice(0, 80);
  const generated = defaultDeviceLabel(deviceType);
  localStorage.setItem(DEVICE_NAME_KEY, generated);
  return generated;
}

export function setDeviceName(name: string): string {
  const clean = name.trim().slice(0, 80) || 'My Device';
  localStorage.setItem(DEVICE_NAME_KEY, clean);
  return clean;
}

export function getAutoDownloadPref(): boolean {
  const saved = localStorage.getItem(AUTO_DOWNLOAD_KEY);
  return saved === null ? true : saved === 'true';
}

export function setAutoDownloadPref(enabled: boolean): void {
  localStorage.setItem(AUTO_DOWNLOAD_KEY, String(enabled));
}

export function makeSafeId(prefix = 'id'): string {
  const rand = crypto.getRandomValues(new Uint8Array(10));
  const hex = Array.from(rand)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${hex}`;
}

export function inferItemTypeFromMime(mimeType: string, fileName: string): ItemType {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('text/plain') && /\.(txt|md|note)$/i.test(fileName)) return 'text';
  return 'file';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatRelativeTime(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 45_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function triggerBrowserDownload(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName || 'sharing-caring-file';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function itemTypeLabel(type: ItemType): string {
  switch (type) {
    case 'file':
      return 'File';
    case 'text':
      return 'Text';
    case 'audio':
      return 'Audio';
    case 'video':
      return 'Video';
    case 'location':
      return 'Location';
    case 'photo':
      return 'Photo';
  }
}
