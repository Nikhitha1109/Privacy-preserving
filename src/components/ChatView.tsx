import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileText,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { detectAndMaskPii } from '../privacy/pii';
import {
  ChatMessage,
  Conversation,
  EngineSettings,
  IndexedDocument,
  PiiSettings,
  RetentionPolicy,
} from '../types';
import { RichText } from './RichText';

interface ChatViewProps {
  conversation: Conversation;
  documents: IndexedDocument[];
  piiSettings: PiiSettings;
  engineSettings: EngineSettings;
  showOriginalView: boolean;
  isGenerating: boolean;
  onSendMessage: (rawText: string) => void;
  onChangeRetention: (policy: RetentionPolicy) => void;
  onDeleteConversation: () => void;
  onOpenDocuments: () => void;
  onOpenPrivacy: () => void;
}

const SAMPLE_PROMPTS = [
  {
    title: 'Test DPDP Act PII masking',
    body: 'Summarize this client note for Applicant: Arjun Mehta, Aadhaar 4567 8912 3456, PAN ABCDE1234F, email arjun.mehta@example.in, phone +91 98201 44551, UPI arjun@okhdfcbank.',
  },
  {
    title: 'Query GDPR Article 32 controls',
    body: 'What technical controls does GDPR Article 32 require for AI workloads, and how does pseudonymization reduce sub-processor exposure?',
  },
  {
    title: 'Summarize a clinical triage note',
    body: 'Summarize this intake note safely: Patient: Kavita Rao, MRN: UHID-442198, DOB: 1986-11-03, email kavita.rao@clinic.org. Mild fever for 2 days, SpO2 98%, follow-up review in 72 hours.',
  },
  {
    title: 'Check DPDP storage & erasure rules',
    body: 'What does India DPDP Act 2023 require for security safeguards and storage limitation or erasure?',
  },
];

const RETENTION_LABELS: Record<RetentionPolicy, string> = {
  forever: 'Keep until deleted',
  '1h': 'Auto-delete: 1 hour',
  '24h': 'Auto-delete: 24 hours',
  '7d': 'Auto-delete: 7 days',
  '30d': 'Auto-delete: 30 days',
  ephemeral: 'Ephemeral (RAM only)',
};

export const ChatView: React.FC<ChatViewProps> = ({
  conversation,
  documents,
  piiSettings,
  engineSettings,
  showOriginalView,
  isGenerating,
  onSendMessage,
  onChangeRetention,
  onDeleteConversation,
  onOpenDocuments,
  onOpenPrivacy,
}) => {
  const [draft, setDraft] = useState('');
  const [showMaskedPreview, setShowMaskedPreview] = useState(false);
  const [expandedInspections, setExpandedInspections] = useState<Record<string, boolean>>({});
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const livePii = useMemo(
    () => detectAndMaskPii(draft, piiSettings),
    [draft, piiSettings]
  );

  const activeDocCount = documents.filter((d) => d.enabled).length;

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.messages.length, isGenerating]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isGenerating) return;
    onSendMessage(trimmed);
    setDraft('');
    setShowMaskedPreview(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleExportRedacted = () => {
    const lines = [
      `# ${conversation.title}`,
      `Exported from Enclave (Local Redacted Transcript)`,
      `Retention policy: ${RETENTION_LABELS[conversation.retention]}`,
      `Exported at: ${new Date().toISOString()}`,
      '',
      ...conversation.messages.map((m) => {
        const who = m.role === 'user' ? 'User (Masked)' : 'Assistant';
        const body = m.role === 'user' ? m.maskedContent : m.content;
        return `## ${who}\n${body}\n`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conversation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'enclave-chat'}-redacted.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleInspect = (msgId: string) => {
    setExpandedInspections((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const renderMessage = (msg: ChatMessage) => {
    const isUser = msg.role === 'user';
    const hasPii = msg.piiMatches.length > 0;
    const isExpanded = Boolean(expandedInspections[msg.id]);
    const displayText =
      isUser && !showOriginalView ? msg.maskedContent : msg.content;

    if (isUser) {
      return (
        <div key={msg.id} className="flex flex-col items-end">
          <div className="max-w-[85%] rounded-2xl bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 px-4 py-3 text-[15px] leading-relaxed">
            <RichText text={displayText} highlightTokens={!showOriginalView} />
          </div>

          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {new Date(msg.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            {hasPii && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => toggleInspect(msg.id)}
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline font-medium cursor-pointer whitespace-nowrap"
                >
                  {msg.piiMatches.length} {msg.piiMatches.length === 1 ? 'identifier' : 'identifiers'} masked
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </>
            )}
          </div>

          {hasPii && isExpanded && (
            <div className="mt-2 w-full max-w-[85%] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 text-xs space-y-3">
              <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  Sanitized prompt passed to local inference
                </span>
                <span className="font-mono tabular-nums">
                  {piiSettings.redactionMode === 'irreversible' ? 'Permanent mask' : 'Reversible token'}
                </span>
              </div>
              <p className="font-mono text-[12px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 rounded-lg p-3 break-words">
                {msg.maskedContent}
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {msg.piiMatches.map((m) => (
                  <div
                    key={m.id}
                    className="py-1.5 flex items-center justify-between gap-3 font-mono"
                  >
                    <span className="text-teal-700 dark:text-teal-400">{m.placeholder}</span>
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      {m.label} · {m.confidence}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    return (
      <div key={msg.id} className="space-y-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-slate-100">Enclave</span>
          <span aria-hidden="true">·</span>
          <span>{msg.engineLabel || 'Built-in Offline Engine'}</span>
          {typeof msg.latencyMs === 'number' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{msg.latencyMs} ms</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>0 bytes sent externally</span>
        </div>

        <div className="text-slate-800 dark:text-slate-200 max-w-[68ch]">
          <RichText text={msg.content} highlightTokens />
        </div>

        {msg.sources && msg.sources.length > 0 && (
          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Retrieved from local encrypted documents
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {msg.sources.map((src, idx) => (
                <button
                  key={`${src.docId}-${src.chunkIndex}-${idx}`}
                  type="button"
                  onClick={onOpenDocuments}
                  className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[240px]">{src.docTitle}</span>
                  <span className="font-mono tabular-nums text-slate-400">
                    ({src.score.toFixed(2)})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Compact conversation toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#0F1520]/70">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <label htmlFor="conv-retention" className="sr-only">
            Conversation retention
          </label>
          <select
            id="conv-retention"
            value={conversation.retention}
            onChange={(e) => onChangeRetention(e.target.value as RetentionPolicy)}
            className="bg-transparent text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer pr-1"
          >
            {(Object.keys(RETENTION_LABELS) as RetentionPolicy[]).map((pol) => (
              <option key={pol} value={pol} className="bg-white dark:bg-slate-900">
                {RETENTION_LABELS[pol]}
              </option>
            ))}
          </select>
          {conversation.retention === 'ephemeral' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 dark:text-amber-400 font-medium whitespace-nowrap">
                Not written to disk
              </span>
            </>
          )}
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline whitespace-nowrap tabular-nums">
            {activeDocCount} local {activeDocCount === 1 ? 'doc' : 'docs'} indexed
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleExportRedacted}
            disabled={conversation.messages.length === 0}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export redacted
          </button>
          <button
            type="button"
            onClick={onDeleteConversation}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>
      </div>

      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-6 py-8">
        <div className="max-w-3xl mx-auto">
          {conversation.messages.length === 0 ? (
            <div className="py-6 sm:py-12">
              <div className="max-w-xl mb-10">
                <h2
                  className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100"
                  style={{ textWrap: 'balance' }}
                >
                  Private local reasoning with zero cloud exposure.
                </h2>
                <p className="mt-3 text-[15px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Prompts are scanned and masked on your device before inference, and saved with
                  AES-256-GCM encryption in local storage. Try a prompt below or upload your own
                  documents for offline Q&amp;A.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Engine:{' '}
                    <strong className="font-medium text-slate-700 dark:text-slate-300">
                      {engineSettings.provider === 'builtin'
                        ? 'Built-in Offline'
                        : engineSettings.provider === 'ollama'
                          ? `Ollama (${engineSettings.ollamaModel})`
                          : `Local OpenAI (${engineSettings.openaiLocalModel})`}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onOpenPrivacy}
                    className="text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    PII masking {piiSettings.enabled ? 'active' : 'off'}
                  </button>
                  <span aria-hidden="true">·</span>
                  <span>No telemetry</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SAMPLE_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => {
                      setDraft(item.body);
                      setShowMaskedPreview(true);
                      textareaRef.current?.focus();
                    }}
                    className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-teal-600/60 dark:hover:border-teal-500/60 p-4 transition-colors cursor-pointer"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </p>
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {item.body}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              {conversation.messages.map(renderMessage)}
              {isGenerating && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Processing locally on device…</span>
                </div>
              )}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] px-6 py-4">
        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto space-y-2.5">
          {livePii.matches.length > 0 && (
            <div className="rounded-lg border border-teal-200/80 dark:border-teal-900/80 bg-teal-50/70 dark:bg-teal-950/30 px-3.5 py-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-teal-900 dark:text-teal-200 font-medium">
                  {livePii.matches.length}{' '}
                  {livePii.matches.length === 1 ? 'sensitive item' : 'sensitive items'} will be
                  masked locally:{' '}
                  <span className="font-normal text-teal-800 dark:text-teal-300">
                    {Object.entries(livePii.countsByCategory)
                      .map(([k, v]) => `${v} ${k}`)
                      .join(', ')}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowMaskedPreview((v) => !v)}
                  className="inline-flex items-center gap-1 text-teal-800 dark:text-teal-300 font-medium hover:underline cursor-pointer whitespace-nowrap"
                >
                  {showMaskedPreview ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      Hide preview
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      Preview masked
                    </>
                  )}
                </button>
              </div>
              {showMaskedPreview && (
                <p className="mt-2 pt-2 border-t border-teal-200/70 dark:border-teal-900/70 font-mono text-[12px] text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                  {livePii.masked}
                </p>
              )}
            </div>
          )}

          <div className="flex items-end gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2.5 focus-within:border-teal-600 dark:focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-600/20">
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`;
              }}
              onKeyDown={handleKeyDown}
              rows={2}
              placeholder="Ask a question or paste text to mask & summarize locally…"
              className="flex-1 resize-none bg-transparent text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none leading-relaxed max-h-[180px]"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isGenerating}
              aria-label="Send local prompt"
              className="w-9 h-9 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Enter to send · Shift+Enter for new line</span>
            <span>All processing stays on this device</span>
          </div>
        </form>
      </div>
    </div>
  );
};
