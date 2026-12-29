import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  FileText,
  Lock,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { ChatView } from './components/ChatView';
import { DocumentsView } from './components/DocumentsView';
import { LockScreen } from './components/LockScreen';
import { PrivacyView } from './components/PrivacyView';
import { VaultView } from './components/VaultView';
import {
  createVaultMeta,
  generateLocalDeviceSecret,
  verifyAndUnlockVault,
} from './crypto/vault';
import { runLocalInference } from './engine/localLlm';
import { indexDocumentLocally } from './engine/rag';
import { SAMPLE_LOCAL_DOCUMENTS } from './engine/sampleDocs';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { DEFAULT_PII_SETTINGS, detectAndMaskPii } from './privacy/pii';
import {
  deleteEncryptedRecord,
  getRetentionDurationMs,
  loadAllDecryptedState,
  loadVaultMeta,
  purgeExpiredRecords,
  reencryptVault,
  saveEncryptedAuditLog,
  saveEncryptedConversation,
  saveEncryptedDocument,
  saveEncryptedSettings,
  shredVaultDatabase,
} from './storage/db';
import {
  AuditEvent,
  ChatMessage,
  Conversation,
  IndexedDocument,
  RetentionPolicy,
  VaultMeta,
  VaultSettings,
  ViewId,
} from './types';

const DEFAULT_SETTINGS: VaultSettings = {
  globalRetention: '24h',
  autoLockMinutes: 0,
  pii: DEFAULT_PII_SETTINGS,
  engine: {
    provider: 'builtin',
    ollamaUrl: 'http://localhost:11434',
    ollamaModel: 'llama3.2:3b',
    openaiLocalUrl: 'http://localhost:1234',
    openaiLocalModel: 'local-model',
    allowPrivateLan: false,
    temperature: 0.2,
    useRag: true,
  },
};

function createConversation(retention: RetentionPolicy): Conversation {
  const now = Date.now();
  const dur = getRetentionDurationMs(retention);
  return {
    id: `conv_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'New local chat',
    createdAt: now,
    updatedAt: now,
    retention,
    expiresAt: dur ? now + dur : null,
    messages: [],
  };
}

function makeAudit(
  type: AuditEvent['type'],
  summary: string,
  detail: string
): AuditEvent {
  return {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    type,
    summary,
    detail,
  };
}

function retentionBadge(retention: RetentionPolicy): string | null {
  if (retention === 'forever') return null;
  if (retention === 'ephemeral') return 'RAM';
  return retention;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('enclave-theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [booting, setBooting] = useState(true);
  const [vaultMeta, setVaultMeta] = useState<VaultMeta | null>(null);
  const [cryptoKey, setCryptoKey] = useState<CryptoKey | null>(null);
  const [locked, setLocked] = useState(false);

  const [activeView, setActiveView] = useState<ViewId>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [convSearch, setConvSearch] = useState('');
  const [showOriginalView, setShowOriginalView] = useState(false);

  const [settings, setSettings] = useState<VaultSettings>(DEFAULT_SETTINGS);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>('');
  const [documents, setDocuments] = useState<IndexedDocument[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isIndexing, setIsIndexing] = useState(false);

  const keyRef = useRef<CryptoKey | null>(null);
  keyRef.current = cryptoKey;

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('enclave-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const appendAudit = useCallback(
    async (
      key: CryptoKey,
      type: AuditEvent['type'],
      summary: string,
      detail: string
    ) => {
      const ev = makeAudit(type, summary, detail);
      setAuditEvents((prev) => {
        const next = [ev, ...prev].slice(0, 120);
        void saveEncryptedAuditLog(key, next);
        return next;
      });
    },
    []
  );

  const initializeFreshVault = useCallback(async () => {
    await shredVaultDatabase();
    const deviceSecret = generateLocalDeviceSecret();
    const { meta, key } = await createVaultMeta(deviceSecret, false, deviceSecret);

    const sampleDocs: IndexedDocument[] = [];
    for (const raw of SAMPLE_LOCAL_DOCUMENTS) {
      const doc = await indexDocumentLocally({
        title: raw.title,
        filename: raw.filename,
        fileType: raw.fileType,
        rawContent: raw.content,
        sizeBytes: new TextEncoder().encode(raw.content).byteLength,
        piiSettings: DEFAULT_SETTINGS.pii,
        isSample: true,
      });
      sampleDocs.push(doc);
    }

    const firstConv = createConversation(DEFAULT_SETTINGS.globalRetention);
    const initialAudit = [
      makeAudit(
        'vault_init',
        'Encrypted vault initialized',
        `AES-256-GCM · ${sampleDocs.length} sample docs indexed locally`
      ),
    ];

    await reencryptVault(key, meta, {
      conversations: [firstConv],
      documents: sampleDocs,
      settings: DEFAULT_SETTINGS,
      auditEvents: initialAudit,
    });

    setVaultMeta(meta);
    setCryptoKey(key);
    setLocked(false);
    setSettings(DEFAULT_SETTINGS);
    setDocuments(sampleDocs);
    setConversations([firstConv]);
    setActiveConvId(firstConv.id);
    setAuditEvents(initialAudit);
  }, []);

  const hydrateFromKey = useCallback(
    async (meta: VaultMeta, key: CryptoKey) => {
      const loaded = await loadAllDecryptedState(key);
      const nextSettings = loaded.settings ?? DEFAULT_SETTINGS;
      const nextConvs =
        loaded.conversations.length > 0
          ? loaded.conversations
          : [createConversation(nextSettings.globalRetention)];

      setVaultMeta(meta);
      setCryptoKey(key);
      setLocked(false);
      setSettings(nextSettings);
      setDocuments(loaded.documents);
      setConversations(nextConvs);
      setActiveConvId(nextConvs[0].id);

      const baseAudit = loaded.auditEvents;
      if (loaded.purgedCount > 0) {
        const ev = makeAudit(
          'retention_purge',
          'Expired conversations purged',
          `${loaded.purgedCount} encrypted record${loaded.purgedCount === 1 ? '' : 's'} removed automatically`
        );
        const nextAudit = [ev, ...baseAudit].slice(0, 120);
        setAuditEvents(nextAudit);
        await saveEncryptedAuditLog(key, nextAudit);
      } else {
        setAuditEvents(baseAudit);
      }
    },
    []
  );

  // Boot vault on first load
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const existingMeta = await loadVaultMeta();
        if (!active) return;

        if (!existingMeta) {
          await initializeFreshVault();
        } else if (existingMeta.usesPassphrase || !existingMeta.deviceSecretB64) {
          setVaultMeta(existingMeta);
          setLocked(true);
        } else {
          const unlocked = await verifyAndUnlockVault(
            existingMeta,
            existingMeta.deviceSecretB64
          );
          if (!active) return;
          if (unlocked) {
            await hydrateFromKey(existingMeta, unlocked);
          } else {
            setVaultMeta(existingMeta);
            setLocked(true);
          }
        }
      } catch {
        if (active) await initializeFreshVault();
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [initializeFreshVault, hydrateFromKey]);

  // Automatic background retention sweep every 30s
  useEffect(() => {
    if (!cryptoKey || locked) return;
    const interval = setInterval(async () => {
      const purged = await purgeExpiredRecords();
      if (purged > 0 && keyRef.current) {
        const now = Date.now();
        setConversations((prev) => {
          const remaining = prev.filter(
            (c) => c.retention === 'ephemeral' || c.expiresAt === null || c.expiresAt > now
          );
          if (remaining.length === 0) {
            const fresh = createConversation(settings.globalRetention);
            setActiveConvId(fresh.id);
            return [fresh];
          }
          if (!remaining.some((c) => c.id === activeConvId)) {
            setActiveConvId(remaining[0].id);
          }
          return remaining;
        });
        await appendAudit(
          keyRef.current,
          'retention_purge',
          'Auto-delete sweep completed',
          `${purged} expired encrypted record${purged === 1 ? '' : 's'} removed`
        );
      }
    }, 30_000);
    return () => clearInterval(interval);
  }, [cryptoKey, locked, settings.globalRetention, activeConvId, appendAudit]);

  const activeConversation = useMemo(() => {
    return (
      conversations.find((c) => c.id === activeConvId) ??
      conversations[0] ??
      createConversation(settings.globalRetention)
    );
  }, [conversations, activeConvId, settings.globalRetention]);

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, convSearch]);

  const handleLockVault = () => {
    setCryptoKey(null);
    setLocked(true);
    setConversations([]);
    setDocuments([]);
    setShowOriginalView(false);
  };

  const handleUnlockVault = async (passphrase: string): Promise<boolean> => {
    if (!vaultMeta) return false;
    const secret = vaultMeta.usesPassphrase
      ? passphrase
      : vaultMeta.deviceSecretB64 ?? passphrase;
    const key = await verifyAndUnlockVault(vaultMeta, secret);
    if (!key) return false;
    await hydrateFromKey(vaultMeta, key);
    await appendAudit(key, 'vault_unlock', 'Vault unlocked locally', 'Key derived in memory');
    return true;
  };

  const handleSetPassphrase = async (passphrase: string) => {
    if (!cryptoKey) return;
    const { meta: newMeta, key: newKey } = await createVaultMeta(passphrase, true);
    const ev = makeAudit(
      'passphrase_change',
      'Passphrase updated',
      'All records re-encrypted with fresh AES-256-GCM salt & IVs'
    );
    const nextAudit = [ev, ...auditEvents].slice(0, 120);
    await reencryptVault(newKey, newMeta, {
      conversations,
      documents,
      settings,
      auditEvents: nextAudit,
    });
    setVaultMeta(newMeta);
    setCryptoKey(newKey);
    setAuditEvents(nextAudit);
  };

  const handleUpdateSettings = (next: VaultSettings) => {
    setSettings(next);
    if (cryptoKey) {
      void saveEncryptedSettings(cryptoKey, next);
    }
  };

  const handleNewChat = () => {
    const fresh = createConversation(settings.globalRetention);
    setConversations((prev) => [fresh, ...prev]);
    setActiveConvId(fresh.id);
    setActiveView('chat');
    setSidebarOpen(false);
    if (cryptoKey && fresh.retention !== 'ephemeral') {
      void saveEncryptedConversation(cryptoKey, fresh);
    }
  };

  const handleDeleteConversation = (convId: string) => {
    void deleteEncryptedRecord(`conv:${convId}`);
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== convId);
      if (remaining.length === 0) {
        const fresh = createConversation(settings.globalRetention);
        setActiveConvId(fresh.id);
        return [fresh];
      }
      if (activeConvId === convId) {
        setActiveConvId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleChangeRetention = (policy: RetentionPolicy) => {
    const now = Date.now();
    const dur = getRetentionDurationMs(policy);
    const updated: Conversation = {
      ...activeConversation,
      retention: policy,
      expiresAt: dur ? now + dur : null,
      updatedAt: now,
    };
    setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (cryptoKey) {
      void saveEncryptedConversation(cryptoKey, updated);
    }
  };

  const handleSendMessage = async (rawText: string) => {
    if (!cryptoKey || isGenerating) return;
    const pii = detectAndMaskPii(rawText, settings.pii);
    const promptForModel =
      settings.pii.enabled && settings.pii.maskBeforeInference
        ? pii.masked
        : rawText;

    const now = Date.now();
    const userMsg: ChatMessage = {
      id: `msg_${now}_u`,
      role: 'user',
      content:
        settings.pii.redactionMode === 'irreversible' ? pii.masked : rawText,
      maskedContent: pii.masked,
      piiMatches: pii.matches,
      tokenMap: settings.pii.redactionMode === 'irreversible' ? {} : pii.tokenMap,
      timestamp: now,
    };

    const dur = getRetentionDurationMs(activeConversation.retention);
    const titleSeed =
      activeConversation.messages.length === 0
        ? pii.masked.replace(/\s+/g, ' ').trim().slice(0, 46)
        : activeConversation.title;

    const convWithUser: Conversation = {
      ...activeConversation,
      title: titleSeed || 'Local conversation',
      updatedAt: now,
      expiresAt: dur ? now + dur : null,
      messages: [...activeConversation.messages, userMsg],
    };

    setConversations((prev) =>
      prev.map((c) => (c.id === convWithUser.id ? convWithUser : c))
    );
    setActiveConvId(convWithUser.id);
    if (convWithUser.retention !== 'ephemeral') {
      void saveEncryptedConversation(cryptoKey, convWithUser);
    }

    if (pii.matches.length > 0) {
      void appendAudit(
        cryptoKey,
        'pii_masked',
        'PII masked before inference',
        `${pii.matches.length} ${pii.matches.length === 1 ? 'entity' : 'entities'} replaced locally`
      );
    }

    setIsGenerating(true);
    try {
      const response = await runLocalInference({
        sanitizedPrompt: promptForModel,
        piiResult: pii,
        history: activeConversation.messages,
        documents,
        settings: settings.engine,
      });

      const assistantMsg: ChatMessage = {
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        content: response.text,
        maskedContent: response.text,
        piiMatches: [],
        tokenMap: {},
        sources: response.sources,
        engineLabel: response.engineLabel,
        latencyMs: response.latencyMs,
        timestamp: Date.now(),
      };

      const completed: Conversation = {
        ...convWithUser,
        updatedAt: Date.now(),
        messages: [...convWithUser.messages, assistantMsg],
      };

      setConversations((prev) =>
        prev.map((c) => (c.id === completed.id ? completed : c))
      );
      if (completed.retention !== 'ephemeral') {
        await saveEncryptedConversation(cryptoKey, completed);
      }
      await appendAudit(
        cryptoKey,
        'inference_local',
        'Local inference completed',
        `${response.engineLabel} · ${response.latencyMs} ms · 0 external bytes`
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleUploadFiles = async (files: FileList) => {
    if (!cryptoKey) return;
    setIsIndexing(true);
    try {
      const added: IndexedDocument[] = [];
      for (const file of Array.from(files)) {
        const text = await file.text();
        if (!text.trim()) continue;
        const doc = await indexDocumentLocally({
          title: file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '),
          filename: file.name,
          fileType: file.type || 'text/plain',
          rawContent: text,
          sizeBytes: file.size,
          piiSettings: settings.pii,
        });
        await saveEncryptedDocument(cryptoKey, doc);
        added.push(doc);
      }
      if (added.length > 0) {
        setDocuments((prev) => [...added, ...prev]);
        await appendAudit(
          cryptoKey,
          'doc_indexed',
          'Documents indexed & encrypted',
          `${added.length} local file${added.length === 1 ? '' : 's'} scrubbed of PII and stored`
        );
      }
    } finally {
      setIsIndexing(false);
    }
  };

  const handleAddManualNote = async (title: string, content: string) => {
    if (!cryptoKey) return;
    setIsIndexing(true);
    try {
      const doc = await indexDocumentLocally({
        title,
        filename: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'note'}.md`,
        fileType: 'text/markdown',
        rawContent: content,
        sizeBytes: new TextEncoder().encode(content).byteLength,
        piiSettings: settings.pii,
      });
      await saveEncryptedDocument(cryptoKey, doc);
      setDocuments((prev) => [doc, ...prev]);
      await appendAudit(
        cryptoKey,
        'doc_indexed',
        'Local note indexed',
        `${doc.piiMaskedCount} PII item${doc.piiMaskedCount === 1 ? '' : 's'} scrubbed before encryption`
      );
    } finally {
      setIsIndexing(false);
    }
  };

  const handleToggleDocument = (docId: string) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const updated = { ...d, enabled: !d.enabled };
        if (cryptoKey) void saveEncryptedDocument(cryptoKey, updated);
        return updated;
      })
    );
  };

  const handleDeleteDocument = (docId: string) => {
    void deleteEncryptedRecord(`doc:${docId}`);
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
    if (cryptoKey) {
      void appendAudit(cryptoKey, 'doc_deleted', 'Document removed', docId);
    }
  };

  const handleRestoreSamples = async () => {
    if (!cryptoKey) return;
    const restored: IndexedDocument[] = [];
    for (const raw of SAMPLE_LOCAL_DOCUMENTS) {
      const doc = await indexDocumentLocally({
        title: raw.title,
        filename: raw.filename,
        fileType: raw.fileType,
        rawContent: raw.content,
        sizeBytes: new TextEncoder().encode(raw.content).byteLength,
        piiSettings: settings.pii,
        isSample: true,
      });
      await saveEncryptedDocument(cryptoKey, doc);
      restored.push(doc);
    }
    setDocuments((prev) => [...restored, ...prev]);
  };

  const handlePurgeExpiredNow = async () => {
    const purged = await purgeExpiredRecords();
    const now = Date.now();
    setConversations((prev) => {
      const remaining = prev.filter(
        (c) => c.retention === 'ephemeral' || c.expiresAt === null || c.expiresAt > now
      );
      if (remaining.length === 0) {
        const fresh = createConversation(settings.globalRetention);
        setActiveConvId(fresh.id);
        return [fresh];
      }
      return remaining;
    });
    if (cryptoKey && purged > 0) {
      await appendAudit(
        cryptoKey,
        'retention_purge',
        'Manual retention sweep',
        `${purged} expired record${purged === 1 ? '' : 's'} removed`
      );
    }
    return purged;
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B0F17] text-slate-600 dark:text-slate-400 text-sm">
        Initializing local AES-256-GCM vault…
      </div>
    );
  }

  if (locked && vaultMeta) {
    return (
      <LockScreen
        meta={vaultMeta}
        onUnlock={handleUnlockVault}
        onResetVault={initializeFreshVault}
      />
    );
  }

  const navItems: { id: ViewId; label: string; icon: React.ReactNode }[] = [
    { id: 'chat', label: 'Chat', icon: <MessageSquare className="w-4 h-4 shrink-0" /> },
    { id: 'documents', label: 'Documents', icon: <FileText className="w-4 h-4 shrink-0" /> },
    { id: 'privacy', label: 'Privacy Rules', icon: <SlidersHorizontal className="w-4 h-4 shrink-0" /> },
    { id: 'vault', label: 'Vault & Audit', icon: <Shield className="w-4 h-4 shrink-0" /> },
  ];

  const viewTitle =
    activeView === 'chat'
      ? activeConversation.title
      : activeView === 'documents'
        ? 'Documents'
        : activeView === 'privacy'
          ? 'Privacy Rules'
          : 'Vault & Audit';

  return (
    <div className="h-screen flex overflow-hidden bg-[#F8FAFC] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[264px] shrink-0 flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand */}
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setActiveView('chat')}
            className="flex items-center gap-2.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <svg viewBox="0 0 32 32" className="w-6 h-6 shrink-0" fill="none" aria-hidden="true">
              <rect width="32" height="32" rx="7" fill="#0F766E" />
              <path
                d="M16 6L8 9.5V15.5C8 20.6 11.4 25.3 16 26.8C20.6 25.3 24 20.6 24 15.5V9.5L16 6Z"
                stroke="#F8FAFC"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <rect x="13" y="15.2" width="6" height="5" rx="1" fill="#F8FAFC" />
              <path
                d="M14.2 15.2V13.4C14.2 12.4 15 11.6 16 11.6C17 11.6 17.8 12.4 17.8 13.4V15.2"
                stroke="#F8FAFC"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-slate-100">
              Enclave
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Primary New Chat action */}
        <div className="p-3 shrink-0">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium py-2.5 px-3 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New local chat
          </button>
        </div>

        {/* Workspace Navigation */}
        <nav className="px-3 pb-3 space-y-0.5 shrink-0 border-b border-slate-200 dark:border-slate-800">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Encrypted Conversations */}
        <div className="flex-1 min-h-0 flex flex-col px-3 pt-3">
          <div className="relative mb-2 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Filter history…"
              className="w-full rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5 pb-3">
            {filteredConversations.map((conv) => {
              const selected = activeView === 'chat' && conv.id === activeConversation.id;
              const badge = retentionBadge(conv.retention);
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                    selected
                      ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConvId(conv.id);
                      setActiveView('chat');
                      setSidebarOpen(false);
                    }}
                    className="flex-1 min-w-0 text-left truncate cursor-pointer"
                  >
                    {conv.title}
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {badge && (
                      <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        {badge}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteConversation(conv.id);
                      }}
                      aria-label={`Delete ${conv.title}`}
                      className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom controls */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleLockVault}
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock vault
          </button>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean single-row Top Header */}
        <header className="h-14 shrink-0 flex items-center justify-between gap-4 px-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {viewTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeView === 'chat' && (
              <button
                type="button"
                onClick={() => setShowOriginalView((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                {showOriginalView ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Original view
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    Masked view
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveView('vault')}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              AES-256-GCM
            </button>
          </div>
        </header>

        {!isOnline && (
          <div className="px-5 py-1.5 text-xs bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200">
            Offline mode active — Enclave continues working locally with cached assets and on-device inference.
          </div>
        )}

        <main className="flex-1 min-h-0">
          {activeView === 'chat' && (
            <ChatView
              conversation={activeConversation}
              documents={documents}
              piiSettings={settings.pii}
              engineSettings={settings.engine}
              showOriginalView={showOriginalView}
              isGenerating={isGenerating}
              onSendMessage={(text) => void handleSendMessage(text)}
              onChangeRetention={handleChangeRetention}
              onDeleteConversation={() => handleDeleteConversation(activeConversation.id)}
              onOpenDocuments={() => setActiveView('documents')}
              onOpenPrivacy={() => setActiveView('privacy')}
            />
          )}

          {activeView === 'documents' && (
            <DocumentsView
              documents={documents}
              onUploadFiles={handleUploadFiles}
              onAddManualNote={handleAddManualNote}
              onToggleDocument={handleToggleDocument}
              onDeleteDocument={handleDeleteDocument}
              onRestoreSamples={handleRestoreSamples}
              isIndexing={isIndexing}
            />
          )}

          {activeView === 'privacy' && (
            <PrivacyView
              settings={settings.pii}
              onUpdateSettings={(pii) => handleUpdateSettings({ ...settings, pii })}
            />
          )}

          {activeView === 'vault' && vaultMeta && (
            <VaultView
              meta={vaultMeta}
              settings={settings}
              auditEvents={auditEvents}
              onUpdateSettings={handleUpdateSettings}
              onLockVault={handleLockVault}
              onSetPassphrase={handleSetPassphrase}
              onPurgeExpired={handlePurgeExpiredNow}
              onShredVault={initializeFreshVault}
              onBackupImported={async () => {
                const reloaded = await loadVaultMeta();
                if (reloaded) {
                  setVaultMeta(reloaded);
                  setCryptoKey(null);
                  setLocked(true);
                }
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
