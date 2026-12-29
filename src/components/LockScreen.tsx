import React, { useState } from 'react';
import { Lock, ArrowRight, Trash2 } from 'lucide-react';
import { VaultMeta } from '../types';

interface LockScreenProps {
  meta: VaultMeta;
  onUnlock: (passphrase: string) => Promise<boolean>;
  onResetVault: () => Promise<void>;
}

export const LockScreen: React.FC<LockScreenProps> = ({ meta, onUnlock, onResetVault }) => {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmShred, setConfirmShred] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase.trim() && meta.usesPassphrase) {
      setError('Enter your vault passphrase to derive the AES-256-GCM key.');
      return;
    }
    setBusy(true);
    setError('');
    const ok = await onUnlock(passphrase);
    setBusy(false);
    if (!ok) {
      setError('Incorrect passphrase. Your encrypted records remain sealed.');
    } else {
      setPassphrase('');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-[#F8FAFC] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Enclave Vault Locked</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              AES-256-GCM · Key {meta.keyFingerprint}
            </p>
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
          {meta.usesPassphrase
            ? 'Your decryption key was wiped from memory. Enter your local passphrase to unlock conversations and indexed documents.'
            : 'Your quick-lock local vault key was cleared from memory. Unlock to restore access to encrypted records on this device.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {meta.usesPassphrase && (
            <div>
              <label
                htmlFor="unlock-passphrase"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Vault passphrase
              </label>
              <input
                id="unlock-passphrase"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoFocus
                placeholder="Enter passphrase"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/40 focus:border-teal-600"
              />
            </div>
          )}

          {error && (
            <p className="text-xs text-rose-700 dark:text-rose-400" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-medium text-sm px-4 py-2.5 transition-colors cursor-pointer"
          >
            {busy ? 'Deriving key…' : 'Unlock Vault'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>PBKDF2-SHA256 · {meta.iterations.toLocaleString()} iterations</span>
          {!confirmShred ? (
            <button
              type="button"
              onClick={() => setConfirmShred(true)}
              className="text-rose-700 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Shred vault
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetVault}
                className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium hover:underline cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmShred(false)}
                className="hover:underline cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
