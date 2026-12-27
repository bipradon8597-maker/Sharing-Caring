import { useState } from 'react';
import { Check, Copy, Link2, Loader2, Send, Trash2 } from 'lucide-react';
import { DeviceIcon } from './DeviceIcon';
import type { CloudItemRecord, NearbyDevice, PairedDeviceRecord } from '../types/sharing';

interface PairedDevicesViewProps {
  myDeviceId: string;
  pairedRecords: PairedDeviceRecord[];
  nearbyDevices: NearbyDevice[];
  generatedCode: string | null;
  generatingCode: boolean;
  onGenerateCode: () => void;
  onPairWithCode: (code: string) => Promise<void>;
  onToggleAutoDownload: (pairId: string, enabled: boolean) => void;
  onUnpair: (pairId: string) => void;
  onSendToPaired: (target: {
    deviceId: string;
    deviceName: string;
    uid: string;
    publicKeyJwk: string;
    isPaired: true;
  }) => void;
  onDropFilesOnPaired: (
    target: { deviceId: string; deviceName: string; uid: string; publicKeyJwk: string; isPaired: true },
    files: FileList
  ) => void;
  onDropItemOnPaired: (
    target: { deviceId: string; deviceName: string; uid: string; publicKeyJwk: string; isPaired: true },
    item: CloudItemRecord
  ) => void;
  draggedItem: CloudItemRecord | null;
}

export function PairedDevicesView({
  myDeviceId,
  pairedRecords,
  nearbyDevices,
  generatedCode,
  generatingCode,
  onGenerateCode,
  onPairWithCode,
  onToggleAutoDownload,
  onUnpair,
  onSendToPaired,
  onDropFilesOnPaired,
  onDropItemOnPaired,
  draggedItem,
}: PairedDevicesViewProps) {
  const [codeInput, setCodeInput] = useState('');
  const [pairingBusy, setPairingBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [hoverPairId, setHoverPairId] = useState<string | null>(null);

  const onlineIds = new Set(nearbyDevices.map((d) => d.deviceId));

  const handleSubmitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPairingBusy(true);
    try {
      await onPairWithCode(codeInput);
      setCodeInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not pair with that code.');
    } finally {
      setPairingBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Paired Devices
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          When paired and the app is open, shared items auto-download immediately. If the app is closed, they save permanently in Receiving Cloud until you download them.
        </p>
      </div>

      {/* Pairing handshake grid */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Share a Pairing Code
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Generate a temporary 6-digit code and enter it on your other device to pair permanently.
          </p>
          {generatedCode ? (
            <div className="flex items-center justify-between gap-4 p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
              <span className="text-2xl font-mono font-semibold tracking-[0.25em] text-slate-900 dark:text-slate-100 tabular-nums">
                {generatedCode}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(generatedCode);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          ) : null}
          <button
            type="button"
            onClick={onGenerateCode}
            disabled={generatingCode}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
          >
            {generatingCode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
            {generatedCode ? 'Generate New Code' : 'Generate 6-Digit Code'}
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmitCode(e)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Enter Partner Code
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Enter the 6-digit code shown on another device running Sharing Caring.
          </p>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-full px-4 py-2.5 text-lg font-mono tracking-[0.25em] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 tabular-nums"
          />
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          <button
            type="submit"
            disabled={pairingBusy || codeInput.length !== 6}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-50 rounded-lg"
          >
            {pairingBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
            Pair Device
          </button>
        </form>
      </div>

      {/* Paired devices list */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Your Paired Devices ({pairedRecords.length})
        </h2>

        {pairedRecords.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No paired devices yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Generate a 6-digit code above, or tap Pair on any open nearby device.
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
            {pairedRecords.map((pair) => {
              const iAmInitiator = pair.initiatorDeviceId === myDeviceId;
              const target = {
                deviceId: iAmInitiator ? pair.peerDeviceId : pair.initiatorDeviceId,
                deviceName: iAmInitiator ? pair.peerDeviceName : pair.initiatorDeviceName,
                uid: iAmInitiator ? pair.peerUid : pair.initiatorUid,
                publicKeyJwk: iAmInitiator ? pair.peerPublicKeyJwk : pair.initiatorPublicKeyJwk,
                isPaired: true as const,
              };
              const isOpen = onlineIds.has(target.deviceId);
              const isHover = hoverPairId === pair.id;

              return (
                <div
                  key={pair.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setHoverPairId(pair.id);
                  }}
                  onDragLeave={() => setHoverPairId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setHoverPairId(null);
                    if (e.dataTransfer.files?.length > 0) {
                      onDropFilesOnPaired(target, e.dataTransfer.files);
                      return;
                    }
                    if (draggedItem) onDropItemOnPaired(target, draggedItem);
                  }}
                  className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                    isHover ? 'bg-teal-50/70 dark:bg-teal-950/40' : ''
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                      <DeviceIcon type="laptop" className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {target.deviceName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {isOpen
                          ? 'App open · Will auto-download'
                          : 'App closed · Will save to Receiving Cloud'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pair.autoDownloadEnabled}
                        onChange={(e) => onToggleAutoDownload(pair.id, e.target.checked)}
                        className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      Auto-download
                    </label>
                    <button
                      type="button"
                      onClick={() => onSendToPaired(target)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                    <button
                      type="button"
                      onClick={() => onUnpair(pair.id)}
                      title="Unpair device"
                      className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
