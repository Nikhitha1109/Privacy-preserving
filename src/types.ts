export type ViewId = 'chat' | 'documents' | 'privacy' | 'vault';

export type PiiCategory =
  | 'aadhaar'
  | 'pan'
  | 'ifsc'
  | 'upi'
  | 'phone'
  | 'email'
  | 'card'
  | 'ssn'
  | 'iban'
  | 'ipv4'
  | 'dob'
  | 'mrn'
  | 'name_context'
  | 'address_context'
  | 'custom';

export type CompliancePreset = 'all' | 'dpdp' | 'gdpr' | 'healthcare' | 'finance';

export type RedactionMode = 'reversible' | 'irreversible';

export type RetentionPolicy =
  | 'forever'
  | '1h'
  | '24h'
  | '7d'
  | '30d'
  | 'ephemeral';

export type InferenceProvider = 'builtin' | 'ollama' | 'openai_local';

export interface PiiMatch {
  id: string;
  category: PiiCategory;
  label: string;
  placeholder: string;
  original: string;
  start: number;
  end: number;
  confidence: 'high' | 'medium';
}

export interface PiiResult {
  original: string;
  masked: string;
  matches: PiiMatch[];
  tokenMap: Record<string, string>;
  countsByCategory: Record<string, number>;
}

export interface PiiSettings {
  enabled: boolean;
  maskBeforeInference: boolean;
  redactionMode: RedactionMode;
  strictChecksums: boolean;
  enabledCategories: Record<PiiCategory, boolean>;
  customTerms: string[];
}

export interface RetrievalSource {
  docId: string;
  docTitle: string;
  chunkIndex: number;
  score: number;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  maskedContent: string;
  piiMatches: PiiMatch[];
  tokenMap: Record<string, string>;
  sources?: RetrievalSource[];
  engineLabel?: string;
  latencyMs?: number;
  timestamp: number;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  retention: RetentionPolicy;
  expiresAt: number | null;
  messages: ChatMessage[];
}

export interface DocumentChunk {
  index: number;
  text: string;
  terms: Record<string, number>;
  tokenCount: number;
}

export interface IndexedDocument {
  id: string;
  title: string;
  filename: string;
  fileType: string;
  sizeBytes: number;
  uploadedAt: number;
  enabled: boolean;
  isSample: boolean;
  piiMaskedCount: number;
  piiCategories: string[];
  originalCharCount: number;
  maskedContent: string;
  chunks: DocumentChunk[];
  sha256: string;
}

export interface EngineSettings {
  provider: InferenceProvider;
  ollamaUrl: string;
  ollamaModel: string;
  openaiLocalUrl: string;
  openaiLocalModel: string;
  allowPrivateLan: boolean;
  temperature: number;
  useRag: boolean;
}

export interface VaultSettings {
  globalRetention: RetentionPolicy;
  autoLockMinutes: number;
  pii: PiiSettings;
  engine: EngineSettings;
}

export interface AuditEvent {
  id: string;
  timestamp: number;
  type:
    | 'vault_init'
    | 'vault_unlock'
    | 'vault_lock'
    | 'passphrase_change'
    | 'pii_masked'
    | 'doc_indexed'
    | 'doc_deleted'
    | 'retention_purge'
    | 'export_backup'
    | 'inference_local'
    | 'blocked_external';
  summary: string;
  detail: string;
}

export interface EncryptedEnvelope {
  id: string;
  kind: 'conversation' | 'document' | 'settings' | 'audit';
  iv: string;
  ciphertext: string;
  byteLength: number;
  updatedAt: number;
  expiresAt: number | null;
  sha256: string;
}

export interface VaultMeta {
  version: number;
  salt: string;
  iterations: number;
  keyFingerprint: string;
  usesPassphrase: boolean;
  verifierIv: string;
  verifierCiphertext: string;
  createdAt: number;
  deviceSecretB64?: string;
}

export interface EncryptedBackupBundle {
  format: 'enclave-aes-256-gcm-v1';
  exportedAt: number;
  meta: VaultMeta;
  records: EncryptedEnvelope[];
}
