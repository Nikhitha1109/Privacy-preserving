import { decryptJson, encryptJson } from '../crypto/vault';
import {
  AuditEvent,
  Conversation,
  EncryptedBackupBundle,
  EncryptedEnvelope,
  IndexedDocument,
  RetentionPolicy,
  VaultMeta,
  VaultSettings,
} from '../types';

const DB_NAME = 'enclave-vault-v1';
const DB_VERSION = 1;
const META_STORE = 'meta';
const RECORDS_STORE = 'records';
const META_KEY = 'vault_meta';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
      if (!db.objectStoreNames.contains(RECORDS_STORE)) {
        const store = db.createObjectStore(RECORDS_STORE, { keyPath: 'id' });
        store.createIndex('kind', 'kind', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function getRetentionDurationMs(policy: RetentionPolicy): number | null {
  switch (policy) {
    case '1h':
      return 60 * 60 * 1000;
    case '24h':
      return 24 * 60 * 60 * 1000;
    case '7d':
      return 7 * 24 * 60 * 60 * 1000;
    case '30d':
      return 30 * 24 * 60 * 60 * 1000;
    case 'forever':
    case 'ephemeral':
    default:
      return null;
  }
}

export async function loadVaultMeta(): Promise<VaultMeta | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const req = tx.objectStore(META_STORE).get(META_KEY);
    req.onsuccess = () => resolve((req.result as VaultMeta | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveVaultMeta(meta: VaultMeta): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put(meta, META_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putEnvelope(envelope: EncryptedEnvelope): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECORDS_STORE, 'readwrite');
    tx.objectStore(RECORDS_STORE).put(envelope);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteEncryptedRecord(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECORDS_STORE, 'readwrite');
    tx.objectStore(RECORDS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllRawEnvelopes(): Promise<EncryptedEnvelope[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(RECORDS_STORE, 'readonly');
    const req = tx.objectStore(RECORDS_STORE).getAll();
    req.onsuccess = () => resolve((req.result as EncryptedEnvelope[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveEncryptedConversation(
  key: CryptoKey,
  conv: Conversation
): Promise<void> {
  if (conv.retention === 'ephemeral') {
    await deleteEncryptedRecord(`conv:${conv.id}`);
    return;
  }
  const encrypted = await encryptJson(key, conv);
  await putEnvelope({
    id: `conv:${conv.id}`,
    kind: 'conversation',
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    byteLength: encrypted.byteLength,
    updatedAt: Date.now(),
    expiresAt: conv.expiresAt,
    sha256: encrypted.sha256,
  });
}

export async function saveEncryptedDocument(
  key: CryptoKey,
  doc: IndexedDocument
): Promise<void> {
  const encrypted = await encryptJson(key, doc);
  await putEnvelope({
    id: `doc:${doc.id}`,
    kind: 'document',
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    byteLength: encrypted.byteLength,
    updatedAt: Date.now(),
    expiresAt: null,
    sha256: encrypted.sha256,
  });
}

export async function saveEncryptedSettings(
  key: CryptoKey,
  settings: VaultSettings
): Promise<void> {
  const encrypted = await encryptJson(key, settings);
  await putEnvelope({
    id: 'settings:main',
    kind: 'settings',
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    byteLength: encrypted.byteLength,
    updatedAt: Date.now(),
    expiresAt: null,
    sha256: encrypted.sha256,
  });
}

export async function saveEncryptedAuditLog(
  key: CryptoKey,
  events: AuditEvent[]
): Promise<void> {
  const trimmed = events.slice(0, 120);
  const encrypted = await encryptJson(key, trimmed);
  await putEnvelope({
    id: 'audit:log',
    kind: 'audit',
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    byteLength: encrypted.byteLength,
    updatedAt: Date.now(),
    expiresAt: null,
    sha256: encrypted.sha256,
  });
}

export async function purgeExpiredRecords(): Promise<number> {
  const now = Date.now();
  const envelopes = await getAllRawEnvelopes();
  const expired = envelopes.filter(
    (env) => env.expiresAt !== null && env.expiresAt <= now
  );
  for (const env of expired) {
    await deleteEncryptedRecord(env.id);
  }
  return expired.length;
}

export async function loadAllDecryptedState(key: CryptoKey): Promise<{
  conversations: Conversation[];
  documents: IndexedDocument[];
  settings: VaultSettings | null;
  auditEvents: AuditEvent[];
  purgedCount: number;
}> {
  const purgedCount = await purgeExpiredRecords();
  const envelopes = await getAllRawEnvelopes();
  const conversations: Conversation[] = [];
  const documents: IndexedDocument[] = [];
  let settings: VaultSettings | null = null;
  let auditEvents: AuditEvent[] = [];

  for (const env of envelopes) {
    try {
      if (env.kind === 'conversation') {
        const conv = await decryptJson<Conversation>(key, env.iv, env.ciphertext);
        conversations.push(conv);
      } else if (env.kind === 'document') {
        const doc = await decryptJson<IndexedDocument>(key, env.iv, env.ciphertext);
        documents.push(doc);
      } else if (env.kind === 'settings') {
        settings = await decryptJson<VaultSettings>(key, env.iv, env.ciphertext);
      } else if (env.kind === 'audit') {
        auditEvents = await decryptJson<AuditEvent[]>(key, env.iv, env.ciphertext);
      }
    } catch {
      // Skip corrupted or undecryptable individual record without crashing vault
    }
  }

  conversations.sort((a, b) => b.updatedAt - a.updatedAt);
  documents.sort((a, b) => b.uploadedAt - a.uploadedAt);
  return { conversations, documents, settings, auditEvents, purgedCount };
}

export async function reencryptVault(
  newKey: CryptoKey,
  newMeta: VaultMeta,
  state: {
    conversations: Conversation[];
    documents: IndexedDocument[];
    settings: VaultSettings;
    auditEvents: AuditEvent[];
  }
): Promise<void> {
  await saveVaultMeta(newMeta);
  await saveEncryptedSettings(newKey, state.settings);
  await saveEncryptedAuditLog(newKey, state.auditEvents);
  for (const conv of state.conversations) {
    await saveEncryptedConversation(newKey, conv);
  }
  for (const doc of state.documents) {
    await saveEncryptedDocument(newKey, doc);
  }
}

export async function exportEncryptedBackup(): Promise<EncryptedBackupBundle | null> {
  const meta = await loadVaultMeta();
  if (!meta) return null;
  const records = await getAllRawEnvelopes();
  return {
    format: 'enclave-aes-256-gcm-v1',
    exportedAt: Date.now(),
    meta,
    records,
  };
}

export async function importEncryptedBackup(bundle: EncryptedBackupBundle): Promise<void> {
  if (bundle.format !== 'enclave-aes-256-gcm-v1' || !bundle.meta || !Array.isArray(bundle.records)) {
    throw new Error('Invalid Enclave backup format.');
  }
  await shredVaultDatabase();
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE, RECORDS_STORE], 'readwrite');
    tx.objectStore(META_STORE).put(bundle.meta, META_KEY);
    const recStore = tx.objectStore(RECORDS_STORE);
    for (const rec of bundle.records) {
      recStore.put(rec);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function shredVaultDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}
