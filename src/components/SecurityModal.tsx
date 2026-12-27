import { useState } from 'react';
import { Check, Copy, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { exportVaultKeyWithPassphrase, importVaultKeyWithPassphrase } from '../lib/crypto';

interface SecurityModalProps {
  open: boolean;
  onClose: () => void;
  uid: string;
  deviceFingerprint: string;
  vaultFingerprint: string;
  onVaultImported: (newFingerprint: string) => void;
}

export function SecurityModal({
  open,
  onClose,
  uid,
  deviceFingerprint,
  vaultFingerprint,
  onVaultImported,
}: SecurityModalProps) {
  const [passphrase, setPassphrase] = useState('');
  const [backupOutput, setBackupOutput] = useState('');
  const [importCode, setImportCode] = useState('');
  const [importPass, setImportPass] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleExport = async () => {
    setError(null);
    setStatus(null);
    if (passphrase.trim().length < 6) {
      setError('Choose a passphrase of at least 6 characters.');
      return;
    }
    try {
      const code = await exportVaultKeyWithPassphrase(uid, passphrase.trim());
      setBackupOutput(code);
      setStatus('Encrypted recovery bundle created. Store it somewhere safe.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export vault key.');
    }
  };

  const handleImport = async () => {
    setError(null);
    setStatus(null);
    if (!importCode.trim() || !importPass.trim()) {
      setError('Paste both your recovery bundle and passphrase.');
      return;
    }
    try {
      const fp = await importVaultKeyWithPassphrase(uid, importCode.trim(), importPass.trim());
      onVaultImported(fp);
      setStatus('Vault key restored. Reloading encrypted clouds.');
      setImportCode('');
      setImportPass('');
    } catch {
      setError('Could not unlock recovery bundle. Check your passphrase.');
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(backupOutput);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Encryption & Vault Key
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close security settings"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4 py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">Cipher suite</span>
              <span className="font-mono text-xs text-slate-900 dark:text-slate-100">
                ECDH P-256 · AES-256-GCM
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">Device key fingerprint</span>
              <span className="font-mono text-xs text-slate-900 dark:text-slate-100 tabular-nums">
                {deviceFingerprint}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">Cloud vault fingerprint</span>
              <span className="font-mono text-xs text-slate-900 dark:text-slate-100 tabular-nums">
                {vaultFingerprint}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              Back up your Cloud Vault Key
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Your Receiving Cloud and Preserve Cloud are encrypted locally. Export a passphrase-protected backup to unlock the same encrypted clouds on another browser or phone.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Backup passphrase (min 6 chars)"
                className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={handleExport}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
              >
                Export
              </button>
            </div>
            {backupOutput && (
              <div className="space-y-2">
                <textarea
                  readOnly
                  value={backupOutput}
                  rows={3}
                  className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy recovery bundle'}
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              Restore Cloud Vault Key
            </div>
            <textarea
              value={importCode}
              onChange={(e) => setImportCode(e.target.value)}
              placeholder="Paste recovery bundle JSON"
              rows={2}
              className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <div className="flex gap-2">
              <input
                type="password"
                value={importPass}
                onChange={(e) => setImportPass(e.target.value)}
                placeholder="Backup passphrase"
                className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={handleImport}
                className="px-4 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg whitespace-nowrap"
              >
                Restore
              </button>
            </div>
          </div>

          {status && (
            <p className="text-xs text-teal-700 dark:text-teal-400 font-medium">{status}</p>
          )}
          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>
          )}
        </div>
      </div>
    </div>
  );
}
