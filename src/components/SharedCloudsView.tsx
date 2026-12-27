import { useState } from 'react';
import { Check, Cloud, Copy, Download, FolderOpen, Loader2, Share2, ShieldOff, X } from 'lucide-react';
import { formatBytes, formatRelativeTime, itemTypeLabel } from '../lib/device';
import { ItemTypeIcon } from './DeviceIcon';
import type {
  CloudShareRecord,
  NearbyDevice,
  PairedDeviceRecord,
  ShareCloudType,
  SharedItemRecord,
} from '../types/sharing';

interface SharedCloudsViewProps {
  myDeviceId: string;
  receivingCount: number;
  preserveCount: number;
  outgoingShares: CloudShareRecord[];
  incomingShares: CloudShareRecord[];
  nearbyDevices: NearbyDevice[];
  pairedRecords: PairedDeviceRecord[];
  defaultCloudSelection: ShareCloudType;
  onCreateShare: (params: {
    cloudType: ShareCloudType;
    label: string;
    shareMode: 'direct' | 'link';
    recipientUid?: string;
    recipientDeviceId?: string;
    recipientPublicKeyJwk?: string;
  }) => Promise<{ shareUrl?: string }>;
  onRevokeShare: (shareId: string) => Promise<void>;
  openedShare: { share: CloudShareRecord; items: SharedItemRecord[]; wrapperKey: CryptoKey } | null;
  openingShare: boolean;
  onOpenShare: (shareId: string, linkKey?: string) => Promise<void>;
  onCloseOpenedShare: () => void;
  onDownloadSharedItem: (item: SharedItemRecord, wrapperKey: CryptoKey) => Promise<void>;
  onSaveSharedItemToPreserve: (item: SharedItemRecord, wrapperKey: CryptoKey) => Promise<void>;
}

function cloudTypeLabel(t: ShareCloudType): string {
  if (t === 'receiving') return 'Receiving Cloud';
  if (t === 'preserve') return 'Preserve Cloud';
  return 'Both Clouds';
}

export function SharedCloudsView({
  myDeviceId,
  receivingCount,
  preserveCount,
  outgoingShares,
  incomingShares,
  nearbyDevices,
  pairedRecords,
  defaultCloudSelection,
  onCreateShare,
  onRevokeShare,
  openedShare,
  openingShare,
  onOpenShare,
  onCloseOpenedShare,
  onDownloadSharedItem,
  onSaveSharedItemToPreserve,
}: SharedCloudsViewProps) {
  const [cloudType, setCloudType] = useState<ShareCloudType>(defaultCloudSelection);
  const [label, setLabel] = useState('');
  const [shareMode, setShareMode] = useState<'link' | 'direct'>('link');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shareTargets = [
    ...nearbyDevices.map((d) => ({
      deviceId: d.deviceId,
      deviceName: `${d.deviceName} (Nearby)`,
      uid: d.uid,
      publicKeyJwk: d.publicKeyJwk,
    })),
    ...pairedRecords
      .map((p) => {
        const iAmInit = p.initiatorDeviceId === myDeviceId;
        return {
          deviceId: iAmInit ? p.peerDeviceId : p.initiatorDeviceId,
          deviceName: `${iAmInit ? p.peerDeviceName : p.initiatorDeviceName} (Paired)`,
          uid: iAmInit ? p.peerUid : p.initiatorUid,
          publicKeyJwk: iAmInit ? p.peerPublicKeyJwk : p.initiatorPublicKeyJwk,
        };
      })
      .filter((p) => !nearbyDevices.some((n) => n.deviceId === p.deviceId)),
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLastShareUrl(null);
    setBusy(true);
    try {
      const target = shareTargets.find((t) => t.deviceId === targetDeviceId);
      if (shareMode === 'direct' && !target) {
        throw new Error('Select a nearby or paired device to share with directly.');
      }
      const res = await onCreateShare({
        cloudType,
        label: label.trim() || `${cloudTypeLabel(cloudType)} Share`,
        shareMode,
        recipientUid: target?.uid,
        recipientDeviceId: target?.deviceId,
        recipientPublicKeyJwk: target?.publicKeyJwk,
      });
      if (res.shareUrl) setLastShareUrl(res.shareUrl);
      setLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create cloud share.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Shared Clouds
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Share your Receiving Cloud, Preserve Cloud, or both with other devices using zero-knowledge encryption.
        </p>
      </div>

      {/* Create Cloud Share */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Share a Cloud
        </h2>

        <div className="grid sm:grid-cols-3 gap-3">
          {([
            { id: 'receiving', name: 'Receiving Cloud', count: receivingCount },
            { id: 'preserve', name: 'Preserve Cloud', count: preserveCount },
            { id: 'both', name: 'Both Clouds', count: receivingCount + preserveCount },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setCloudType(opt.id)}
              className={`p-4 rounded-xl border text-left transition-colors ${
                cloudType === opt.id
                  ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Cloud className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                {opt.name}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                {opt.count} item{opt.count === 1 ? '' : 's'} · Unlimited
              </p>
            </button>
          ))}
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Share label (e.g., Weekend trip photos)"
            className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setShareMode('link')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                shareMode === 'link'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Encrypted Link
            </button>
            <button
              type="button"
              onClick={() => setShareMode('direct')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                shareMode === 'direct'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Direct to Device
            </button>
          </div>
        </div>

        {shareMode === 'direct' && (
          <select
            value={targetDeviceId}
            onChange={(e) => setTargetDeviceId(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="">Choose a nearby or paired device...</option>
            {shareTargets.map((t) => (
              <option key={t.deviceId} value={t.deviceId}>
                {t.deviceName}
              </option>
            ))}
          </select>
        )}

        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

        {lastShareUrl && (
          <div className="p-4 rounded-lg bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900 space-y-2">
            <p className="text-xs font-medium text-teal-900 dark:text-teal-200">
              End-to-end encrypted link ready (decryption key stays strictly after # and never touches the server):
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={lastShareUrl}
                className="flex-1 px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
              />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(lastShareUrl);
                  setCopiedUrl(true);
                  window.setTimeout(() => setCopiedUrl(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md whitespace-nowrap"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl ? 'Copied' : 'Copy Link'}
              </button>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
          {busy ? 'Encrypting share...' : `Share ${cloudTypeLabel(cloudType)}`}
        </button>
      </form>

      {/* Opened Share Viewer */}
      {(openingShare || openedShare) && (
        <div className="bg-white dark:bg-slate-900 border border-teal-600/40 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {openedShare ? openedShare.share.label : 'Opening encrypted share...'}
              </h3>
              {openedShare && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {cloudTypeLabel(openedShare.share.cloudType)} · From {openedShare.share.ownerDeviceName} · {openedShare.items.length} item(s)
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onCloseOpenedShare}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {openingShare ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
              Decrypting shared cloud...
            </div>
          ) : openedShare && openedShare.items.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">This shared cloud contains no items.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {openedShare?.items.map((item) => (
                <div key={item.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                      <ItemTypeIcon type={item.itemType} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.meta?.title || 'Encrypted Item'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {itemTypeLabel(item.itemType)} · {formatBytes(item.sizeBytes)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onSaveSharedItemToPreserve(item, openedShare.wrapperKey)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
                    >
                      Save to Preserve
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDownloadSharedItem(item, openedShare.wrapperKey)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Incoming & Outgoing Shares */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Shared With You ({incomingShares.length})
          </h2>
          {incomingShares.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Clouds shared directly with your device will appear here.
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              {incomingShares.map((s) => (
                <div key={s.id} className="px-5 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {s.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {cloudTypeLabel(s.cloudType)} · {s.itemCount} items · From {s.ownerDeviceName}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={s.status === 'revoked'}
                    onClick={() => void onOpenShare(s.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 border border-teal-200 dark:border-teal-900 hover:bg-teal-50 dark:hover:bg-teal-950/50 rounded-lg whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Shares You Created ({outgoingShares.length})
          </h2>
          {outgoingShares.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Create a share above to give another device access to either cloud.
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              {outgoingShares.map((s) => (
                <div key={s.id} className="px-5 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {s.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {cloudTypeLabel(s.cloudType)} · {s.itemCount} items · {formatBytes(s.totalBytes)} · {s.status === 'revoked' ? 'Revoked' : formatRelativeTime(s.createdAtMs)}
                    </p>
                  </div>
                  {s.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void onRevokeShare(s.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg whitespace-nowrap"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
