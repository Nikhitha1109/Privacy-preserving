import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Lock,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { probeLocalEndpoint, validateLocalEndpoint } from '../engine/localLlm';
import {
  exportEncryptedBackup,
  getAllRawEnvelopes,
  importEncryptedBackup,
} from '../storage/db';
import {
  AuditEvent,
  EncryptedBackupBundle,
  EncryptedEnvelope,
  EngineSettings,
  InferenceProvider,
  RetentionPolicy,
  VaultMeta,
  VaultSettings,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface VaultViewProps {
  meta: VaultMeta;
  settings: VaultSettings;
  auditEvents: AuditEvent[];
  onUpdateSettings: (next: VaultSettings) => void;
  onLockVault: () => void;
  onSetPassphrase: (passphrase: string) => Promise<void>;
  onPurgeExpired: () => Promise<number>;
  onShredVault: () => Promise<void>;
  onBackupImported: () => Promise<void>;
}

const RETENTION_OPTIONS: { id: RetentionPolicy; label: string; hint: string }[] = [
  { id: 'forever', label: 'Keep until deleted', hint: 'Retain encrypted locally until manual deletion' },
  { id: '30d', label: '30 days', hint: 'Auto-purge conversations 30 days after last message' },
  { id: '7d', label: '7 days', hint: 'Weekly automatic cleanup of older chats' },
  { id: '24h', label: '24 hours', hint: 'Recommended for clinical/legal triage drafts' },
  { id: '1h', label: '1 hour', hint: 'High-sensitivity short session window' },
  { id: 'ephemeral', label: 'Ephemeral (RAM only)', hint: 'Never write new conversations to IndexedDB' },
];

export const VaultView: React.FC<VaultViewProps> = ({
  meta,
  settings,
  auditEvents,
  onUpdateSettings,
  onLockVault,
  onSetPassphrase,
  onPurgeExpired,
  onShredVault,
  onBackupImported,
}) => {
  const [envelopes, setEnvelopes] = useState<EncryptedEnvelope[]>([]);
  const [passphraseInput, setPassphraseInput] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [passStatus, setPassStatus] = useState('');
  const [purgeStatus, setPurgeStatus] = useState('');
  const [backupStatus, setBackupStatus] = useState('');
  const [confirmShred, setConfirmShred] = useState(false);
  const [probeState, setProbeState] = useState<{
    busy: boolean;
    message: string;
    ok?: boolean;
    models: string[];
  }>({ busy: false, message: '', models: [] });
  const [resourceOrigins, setResourceOrigins] = useState<{
    total: number;
    external: string[];
    sameOriginCount: number;
  }>({ total: 0, external: [], sameOriginCount: 0 });
  const [selectedEnv, setSelectedEnv] = useState<EncryptedEnvelope | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadEnvelopes = async () => {
    const list = await getAllRawEnvelopes();
    list.sort((a, b) => b.updatedAt - a.updatedAt);
    setEnvelopes(list);
  };

  const inspectNetworkResources = () => {
    try {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const externalSet = new Set<string>();
      let sameOrigin = 0;
      for (const entry of entries) {
        try {
          const url = new URL(entry.name);
          if (url.origin === window.location.origin) {
            sameOrigin += 1;
          } else {
            externalSet.add(url.origin);
          }
        } catch {
          sameOrigin += 1;
        }
      }
      setResourceOrigins({
        total: entries.length,
        sameOriginCount: sameOrigin,
        external: Array.from(externalSet),
      });
    } catch {
      setResourceOrigins({ total: 0, sameOriginCount: 0, external: [] });
    }
  };

  useEffect(() => {
    void loadEnvelopes();
    inspectNetworkResources();
  }, [auditEvents.length]);

  const handleSetPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphraseInput.length < 8) {
      setPassStatus('Choose a passphrase of at least 8 characters.');
      return;
    }
    if (passphraseInput !== passphraseConfirm) {
      setPassStatus('Passphrases do not match.');
      return;
    }
    setPassStatus('Re-encrypting all local records with AES-256-GCM…');
    await onSetPassphrase(passphraseInput);
    setPassphraseInput('');
    setPassphraseConfirm('');
    setPassStatus('Vault re-encrypted with your new passphrase.');
    await loadEnvelopes();
  };

  const handlePurge = async () => {
    const count = await onPurgeExpired();
    setPurgeStatus(
      count === 0
        ? 'No expired records found.'
        : `Purged ${count} expired encrypted ${count === 1 ? 'record' : 'records'} from IndexedDB.`
    );
    await loadEnvelopes();
  };

  const handleExportBackup = async () => {
    const bundle = await exportEncryptedBackup();
    if (!bundle) return;
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `enclave-vault-backup-${new Date().toISOString().slice(0, 10)}.enclave.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupStatus('Encrypted backup downloaded. Contains only AES-256-GCM ciphertext.');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EncryptedBackupBundle;
      await importEncryptedBackup(parsed);
      setBackupStatus('Encrypted backup imported. Reloading vault state…');
      await onBackupImported();
    } catch (err) {
      setBackupStatus(
        err instanceof Error ? err.message : 'Could not import backup file.'
      );
    }
  };

  const updateEngine = (patch: Partial<EngineSettings>) => {
    onUpdateSettings({
      ...settings,
      engine: { ...settings.engine, ...patch },
    });
  };

  const handleTestEndpoint = async (provider: 'ollama' | 'openai_local') => {
    setProbeState({ busy: true, message: 'Checking local endpoint…', models: [] });
    const res = await probeLocalEndpoint(provider, settings.engine);
    setProbeState({ busy: false, message: res.message, ok: res.ok, models: res.models });
    if (res.ok && res.models.length > 0) {
      if (provider === 'ollama') updateEngine({ ollamaModel: res.models[0] });
      if (provider === 'openai_local') updateEngine({ openaiLocalModel: res.models[0] });
    }
  };

  const totalCipherBytes = envelopes.reduce((sum, e) => sum + e.byteLength, 0);
  const endpointCheck =
    settings.engine.provider === 'ollama'
      ? validateLocalEndpoint(settings.engine.ollamaUrl, settings.engine.allowPrivateLan)
      : settings.engine.provider === 'openai_local'
        ? validateLocalEndpoint(settings.engine.openaiLocalUrl, settings.engine.allowPrivateLan)
        : { valid: true };

  return (
    <div className="h-full overflow-y-auto px-6 py-8">
      <div className="max-w-5xl mx-auto space-y-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Vault, Retention &amp; Local Engine
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Manage AES-256-GCM encryption keys, auto-delete policies, optional localhost model
              connections, and verify zero external network requests.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onLockVault}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock vault now
            </button>
          </div>
        </div>

        {/* Section 1: Encryption summary + Passphrase */}
        <section className="space-y-6 py-6 border-y border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-sm">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Cipher</p>
              <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                AES-256-GCM
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Key fingerprint</p>
              <p className="mt-1 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {meta.keyFingerprint}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Encrypted records</p>
              <p className="mt-1 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {envelopes.length} ({(totalCipherBytes / 1024).toFixed(1)} KB)
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Key protection</p>
              <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {meta.usesPassphrase ? 'Custom passphrase' : 'Quick local key'}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSetPassphrase}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-2"
          >
            <div>
              <label
                htmlFor="new-passphrase"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                {meta.usesPassphrase ? 'Change vault passphrase' : 'Protect vault with passphrase'}
              </label>
              <input
                id="new-passphrase"
                type="password"
                value={passphraseInput}
                onChange={(e) => setPassphraseInput(e.target.value)}
                placeholder="Min. 8 characters"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-sm focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label
                htmlFor="confirm-passphrase"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Confirm passphrase
              </label>
              <input
                id="confirm-passphrase"
                type="password"
                value={passphraseConfirm}
                onChange={(e) => setPassphraseConfirm(e.target.value)}
                placeholder="Re-enter passphrase"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-sm focus:outline-none focus:border-teal-600"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-medium text-white h-[38px] cursor-pointer whitespace-nowrap"
            >
              Re-encrypt vault
            </button>
          </form>
          {passStatus && (
            <p className="text-xs text-teal-700 dark:text-teal-400">{passStatus}</p>
          )}
        </section>

        {/* Section 2: Local Inference Engine */}
        <section className="space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Local inference engine
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Strict loopback guard prevents outbound internet hosts. Prompts never leave your
              device or approved private LAN.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'builtin' as InferenceProvider,
                  title: 'Built-in Offline Engine',
                  desc: 'Zero download, instant BM25 RAG & local summarization with zero network calls.',
                },
                {
                  id: 'ollama' as InferenceProvider,
                  title: 'Local Ollama',
                  desc: 'Connect directly to open-weights models running on localhost:11434.',
                },
                {
                  id: 'openai_local' as InferenceProvider,
                  title: 'LM Studio / llama.cpp',
                  desc: 'Connect to any OpenAI-compatible server on localhost:1234 or private LAN.',
                },
              ]
            ).map((opt) => {
              const active = settings.engine.provider === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateEngine({ provider: opt.id })}
                  className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                    active
                      ? 'border-teal-700 dark:border-teal-500 bg-teal-50/50 dark:bg-teal-950/25'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {opt.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {settings.engine.provider === 'ollama' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Ollama endpoint
                  </label>
                  <input
                    type="text"
                    value={settings.engine.ollamaUrl}
                    onChange={(e) => updateEngine({ ollamaUrl: e.target.value })}
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Model tag
                  </label>
                  <input
                    type="text"
                    value={settings.engine.ollamaModel}
                    onChange={(e) => updateEngine({ ollamaModel: e.target.value })}
                    placeholder="llama3.2:3b"
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>
              {!endpointCheck.valid && (
                <p className="text-xs text-rose-700 dark:text-rose-400">
                  {endpointCheck.reason}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.engine.allowPrivateLan}
                    onChange={(e) => updateEngine({ allowPrivateLan: e.target.checked })}
                    className="w-3.5 h-3.5 accent-teal-700"
                  />
                  Allow private LAN (10.x / 192.168.x / .local)
                </label>
                <button
                  type="button"
                  onClick={() => void handleTestEndpoint('ollama')}
                  disabled={probeState.busy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Test local connection
                </button>
              </div>
              {probeState.message && (
                <p className={`text-xs ${probeState.ok ? 'text-teal-700 dark:text-teal-400' : 'text-slate-600 dark:text-slate-400'}`}>
                  {probeState.message}
                </p>
              )}
            </div>
          )}

          {settings.engine.provider === 'openai_local' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Local server base URL
                  </label>
                  <input
                    type="text"
                    value={settings.engine.openaiLocalUrl}
                    onChange={(e) => updateEngine({ openaiLocalUrl: e.target.value })}
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Model name
                  </label>
                  <input
                    type="text"
                    value={settings.engine.openaiLocalModel}
                    onChange={(e) => updateEngine({ openaiLocalModel: e.target.value })}
                    placeholder="local-model"
                    className="w-full font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>
              {!endpointCheck.valid && (
                <p className="text-xs text-rose-700 dark:text-rose-400">
                  {endpointCheck.reason}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.engine.allowPrivateLan}
                    onChange={(e) => updateEngine({ allowPrivateLan: e.target.checked })}
                    className="w-3.5 h-3.5 accent-teal-700"
                  />
                  Allow private LAN (10.x / 192.168.x / .local)
                </label>
                <button
                  type="button"
                  onClick={() => void handleTestEndpoint('openai_local')}
                  disabled={probeState.busy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Test local connection
                </button>
              </div>
              {probeState.message && (
                <p className={`text-xs ${probeState.ok ? 'text-teal-700 dark:text-teal-400' : 'text-slate-600 dark:text-slate-400'}`}>
                  {probeState.message}
                </p>
              )}
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.engine.useRag}
              onChange={(e) => updateEngine({ useRag: e.target.checked })}
              className="w-3.5 h-3.5 accent-teal-700"
            />
            Retrieve relevant chunks from locally indexed documents during inference
          </label>
        </section>

        {/* Section 3: Retention & Auto-delete */}
        <section className="space-y-4 pt-6 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Data retention &amp; auto-delete
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Default retention policy applied to new conversations. Expired items are purged
                automatically every 30 seconds and on unlock.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handlePurge()}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Purge expired now
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {RETENTION_OPTIONS.map((opt) => {
              const active = settings.globalRetention === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, globalRetention: opt.id })}
                  className={`text-left rounded-lg border px-3.5 py-3 transition-colors cursor-pointer ${
                    active
                      ? 'border-teal-700 dark:border-teal-500 bg-teal-50/50 dark:bg-teal-950/25'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {opt.label}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {opt.hint}
                  </p>
                </button>
              );
            })}
          </div>
          {purgeStatus && (
            <p className="text-xs text-slate-600 dark:text-slate-400">{purgeStatus}</p>
          )}
        </section>

        {/* Section 4: Network Verification (real Performance Resource Timing API) */}
        <section className="space-y-3 pt-6 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Outbound network verification
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Measured directly from the browser Resource Timing API for this session.
              </p>
            </div>
            <button
              type="button"
              onClick={inspectNetworkResources}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Re-check
            </button>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 text-xs flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                External API origins contacted:{' '}
                <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                  {resourceOrigins.external.length}
                </span>
              </p>
              <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                {resourceOrigins.sameOriginCount} local same-origin app assets loaded
                {resourceOrigins.external.length > 0
                  ? ` · External: ${resourceOrigins.external.join(', ')}`
                  : ' · Fonts, icons, PII engine, and inference are bundled locally'}
              </p>
            </div>
          </div>
        </section>

        {/* Section 5: Raw Encrypted Storage Inspector */}
        <section className="space-y-4 pt-6 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Raw encrypted storage inspector
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live view of ciphertext envelopes stored inside IndexedDB (<code className="font-mono">enclave-vault-v1</code>).
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadEnvelopes()}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
            >
              Refresh
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Record ID</th>
                  <th className="py-2.5 px-4 font-medium">Kind</th>
                  <th className="py-2.5 px-4 font-medium">IV (Base64)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Bytes</th>
                  <th className="py-2.5 px-4 font-medium">Expires</th>
                  <th className="py-2.5 px-4 font-medium text-right">Ciphertext</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {envelopes.map((env) => (
                  <tr key={env.id}>
                    <td className="py-2 px-4 text-slate-800 dark:text-slate-200 truncate max-w-[180px]">
                      {env.id}
                    </td>
                    <td className="py-2 px-4 font-sans text-slate-600 dark:text-slate-400">
                      {env.kind}
                    </td>
                    <td className="py-2 px-4 text-slate-500 dark:text-slate-400">{env.iv}</td>
                    <td className="py-2 px-4 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {env.byteLength}
                    </td>
                    <td className="py-2 px-4 font-sans text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {env.expiresAt ? new Date(env.expiresAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedEnv(env)}
                        className="font-sans font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        View raw
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedEnv && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {selectedEnv.id}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedEnv(null)}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="font-mono text-[11px] text-slate-500 break-all">
                SHA-256: {selectedEnv.sha256}
              </p>
              <p className="font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all max-h-36 overflow-y-auto leading-relaxed">
                {selectedEnv.ciphertext.slice(0, 1200)}
                {selectedEnv.ciphertext.length > 1200 ? '…' : ''}
              </p>
            </div>
          )}
        </section>

        {/* Section 6: Backup & Destruction */}
        <section className="space-y-4 pt-6 border-t border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Backup &amp; complete erasure
          </h3>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export encrypted backup
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import backup
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleImportBackup(file);
                  e.target.value = '';
                }
              }}
            />

            {!confirmShred ? (
              <button
                type="button"
                onClick={() => setConfirmShred(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900/70 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Shred all local data
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmShred(false);
                    void onShredVault();
                  }}
                  className="rounded-lg bg-rose-700 hover:bg-rose-800 text-white px-3.5 py-2 font-medium cursor-pointer"
                >
                  Confirm permanent delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmShred(false)}
                  className="text-slate-500 hover:underline px-2 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
          {backupStatus && (
            <p className="text-xs text-slate-600 dark:text-slate-400">{backupStatus}</p>
          )}
        </section>

        {/* Section 7: Encrypted local audit log */}
        <section className="space-y-3 pt-6 border-t border-slate-200 dark:border-slate-800 pb-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Local privacy activity log
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stored encrypted inside your device. Raw prompts and unmasked PII are never logged.
          </p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 text-xs">
            {auditEvents.slice(0, 15).map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-baseline justify-between gap-4">
                <div className="min-w-0">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {ev.summary}
                  </span>
                  <span className="ml-2 text-slate-500 dark:text-slate-400">{ev.detail}</span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                  {new Date(ev.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
