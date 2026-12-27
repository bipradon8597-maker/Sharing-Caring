import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  Trash2,
  X,
} from 'lucide-react';
import { formatBytes, formatRelativeTime, itemTypeLabel, triggerBrowserDownload } from '../lib/device';
import type { CloudItemRecord, DecryptedMeta } from '../types/sharing';

interface ItemPreviewModalProps {
  item: CloudItemRecord | null;
  onClose: () => void;
  onDecryptBytes: (item: CloudItemRecord) => Promise<{ bytes: Uint8Array; meta: DecryptedMeta }>;
  onMoveCloud: (item: CloudItemRecord) => Promise<void>;
  onDelete: (item: CloudItemRecord) => Promise<void>;
  onDownloaded: (item: CloudItemRecord) => void;
}

export function ItemPreviewModal({
  item,
  onClose,
  onDecryptBytes,
  onMoveCloud,
  onDelete,
  onDownloaded,
}: ItemPreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [meta, setMeta] = useState<DecryptedMeta | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!item) return;
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBytes(null);
    setMeta(item.meta ?? null);
    setObjectUrl(null);
    setTextContent(null);

    onDecryptBytes(item)
      .then((res) => {
        if (!active) return;
        setBytes(res.bytes);
        setMeta(res.meta);
        if (item.itemType === 'text' || item.itemType === 'location') {
          setTextContent(new TextDecoder().decode(res.bytes));
        }
        if (item.itemType === 'photo' || item.itemType === 'audio' || item.itemType === 'video') {
          const copy = new Uint8Array(res.bytes.byteLength);
          copy.set(res.bytes);
          const blob = new Blob([copy.buffer], { type: res.meta.mimeType });
          createdUrl = URL.createObjectURL(blob);
          setObjectUrl(createdUrl);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to decrypt item with this device key.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item?.id]);

  if (!item) return null;

  const displayTitle = meta?.title || item.meta?.title || 'Encrypted Item';
  const targetCloudLabel = item.cloudType === 'receiving' ? 'Preserve Cloud' : 'Receiving Cloud';

  const handleDownload = () => {
    if (!bytes || !meta) return;
    triggerBrowserDownload(bytes, meta.fileName, meta.mimeType);
    onDownloaded(item);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {displayTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {itemTypeLabel(item.itemType)} · {formatBytes(item.sizeBytes)} · {formatRelativeTime(item.createdAtMs)}
              {meta?.senderDeviceName ? ` · From ${meta.senderDeviceName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-teal-700 dark:text-teal-400" />
              <p className="text-sm">Decrypting locally with AES-256-GCM...</p>
            </div>
          ) : error ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                If this item was created on another browser, restore your Vault Key backup in Security settings.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {item.itemType === 'photo' && objectUrl && (
                <img
                  src={objectUrl}
                  alt={displayTitle}
                  className="w-full max-h-[55vh] object-contain rounded-lg bg-slate-100 dark:bg-slate-800"
                />
              )}
              {item.itemType === 'video' && objectUrl && (
                <video
                  controls
                  src={objectUrl}
                  className="w-full max-h-[55vh] rounded-lg bg-slate-950"
                />
              )}
              {item.itemType === 'audio' && objectUrl && (
                <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <audio controls src={objectUrl} className="w-full" />
                </div>
              )}
              {item.itemType === 'text' && textContent !== null && (
                <div className="space-y-2">
                  <pre className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words font-sans leading-relaxed max-h-[45vh] overflow-y-auto">
                    {textContent}
                  </pre>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(textContent);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied text' : 'Copy text'}
                  </button>
                </div>
              )}
              {item.itemType === 'location' && meta?.lat !== undefined && meta?.lng !== undefined && (
                <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="p-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400">
                        <MapPin className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {meta.locationLabel || displayTitle}
                        </p>
                        <p className="text-xs font-mono text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
                          {meta.lat}, {meta.lng}
                          {meta.accuracyM ? ` · ±${meta.accuracyM}m accuracy` : ''}
                        </p>
                      </div>
                    </div>
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${meta.lat}&mlon=${meta.lng}#map=16/${meta.lat}/${meta.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                    >
                      Open map
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <div className="h-44 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 relative overflow-hidden flex items-center justify-center">
                    <svg viewBox="0 0 400 180" className="w-full h-full" aria-hidden="true">
                      <g stroke="currentColor" strokeOpacity="0.1" strokeWidth="1" className="text-slate-600 dark:text-slate-400">
                        {Array.from({ length: 10 }).map((_, i) => (
                          <line key={`v-${i}`} x1={i * 44} y1="0" x2={i * 44} y2="180" />
                        ))}
                        {Array.from({ length: 5 }).map((_, i) => (
                          <line key={`h-${i}`} x1="0" y1={i * 40} x2="400" y2={i * 40} />
                        ))}
                      </g>
                      <circle cx="200" cy="90" r="34" fill="#0F766E" fillOpacity="0.12" />
                      <circle cx="200" cy="90" r="8" fill="#0F766E" />
                      <circle cx="200" cy="90" r="3" fill="#FFFFFF" />
                    </svg>
                    <span className="absolute bottom-2.5 right-3 text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                      GeoJSON ready for download
                    </span>
                  </div>
                </div>
              )}
              {item.itemType === 'file' && (
                <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {meta?.fileName || displayTitle}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {meta?.mimeType || 'Binary file'} · {item.chunkCount} encrypted chunk(s)
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onMoveCloud(item)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              Move to {targetCloudLabel}
            </button>
            <button
              type="button"
              onClick={() => void onDelete(item)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>
          <button
            type="button"
            disabled={!bytes || loading}
            onClick={handleDownload}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Download to Device
          </button>
        </div>
      </div>
    </div>
  );
}
