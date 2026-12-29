import {
  ChatMessage,
  EngineSettings,
  IndexedDocument,
  PiiResult,
  RetrievalSource,
} from '../types';
import { searchIndexedDocuments } from './rag';

export interface LocalEngineResponse {
  text: string;
  sources: RetrievalSource[];
  engineLabel: string;
  latencyMs: number;
}

export function validateLocalEndpoint(
  rawUrl: string,
  allowPrivateLan: boolean
): { valid: boolean; reason?: string; normalized?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only http:// or https:// endpoints are permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback =
    host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  const isPrivateLan =
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host) ||
    host.endsWith('.local');

  if (isLoopback) {
    return { valid: true, normalized: parsed.origin };
  }

  if (allowPrivateLan && isPrivateLan) {
    return { valid: true, normalized: parsed.origin };
  }

  return {
    valid: false,
    reason: allowPrivateLan
      ? 'Blocked: only localhost or private LAN addresses (10.x, 172.16-31.x, 192.168.x, .local) are allowed.'
      : 'Blocked: outbound internet hosts are forbidden in strict on-device mode. Use http://localhost or enable Private LAN.',
  };
}

export async function probeLocalEndpoint(
  provider: 'ollama' | 'openai_local',
  settings: EngineSettings
): Promise<{ ok: boolean; models: string[]; message: string }> {
  const url = provider === 'ollama' ? settings.ollamaUrl : settings.openaiLocalUrl;
  const check = validateLocalEndpoint(url, settings.allowPrivateLan);
  if (!check.valid || !check.normalized) {
    return { ok: false, models: [], message: check.reason ?? 'Invalid endpoint.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const endpoint =
      provider === 'ollama'
        ? `${check.normalized}/api/tags`
        : `${check.normalized}/v1/models`;
    const res = await fetch(endpoint, { signal: controller.signal });
    if (!res.ok) {
      return { ok: false, models: [], message: `Server returned HTTP ${res.status}.` };
    }
    const data = await res.json();
    const models: string[] =
      provider === 'ollama'
        ? Array.isArray(data.models)
          ? data.models.map((m: { name?: string }) => m.name ?? '').filter(Boolean)
          : []
        : Array.isArray(data.data)
          ? data.data.map((m: { id?: string }) => m.id ?? '').filter(Boolean)
          : [];
    return {
      ok: true,
      models,
      message:
        models.length > 0
          ? `Connected locally. Found ${models.length} model${models.length === 1 ? '' : 's'}.`
          : 'Connected locally, no models reported yet.',
    };
  } catch {
    return {
      ok: false,
      models: [],
      message:
        provider === 'ollama'
          ? 'No local Ollama server detected at that address. You can continue using the Built-in Offline Engine.'
          : 'No local OpenAI-compatible server detected at that address. You can continue using the Built-in Offline Engine.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildSystemPrompt(sources: RetrievalSource[]): string {
  const base =
    'You are Enclave, a privacy-preserving local assistant. Sensitive personal identifiers in the user prompt have already been masked as placeholders like [PERSON_1], [EMAIL_1], [AADHAAR_1]. Keep those placeholders intact and do not invent personal data.';
  if (sources.length === 0) return base;
  const ctx = sources
    .map((s, i) => `[Source ${i + 1}: ${s.docTitle}]\n${s.excerpt}`)
    .join('\n\n');
  return `${base}\n\nUse the following local indexed excerpts when relevant:\n${ctx}`;
}

async function runOllamaInference(
  sanitizedPrompt: string,
  history: ChatMessage[],
  sources: RetrievalSource[],
  settings: EngineSettings
): Promise<string> {
  const check = validateLocalEndpoint(settings.ollamaUrl, settings.allowPrivateLan);
  if (!check.valid || !check.normalized) {
    throw new Error(check.reason ?? 'Blocked external endpoint');
  }

  const messages = [
    { role: 'system', content: buildSystemPrompt(sources) },
    ...history.slice(-6).map((m) => ({
      role: m.role,
      content: m.role === 'user' ? m.maskedContent : m.content,
    })),
    { role: 'user', content: sanitizedPrompt },
  ];

  const res = await fetch(`${check.normalized}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: settings.ollamaModel || 'llama3.2:3b',
      messages,
      stream: false,
      options: { temperature: settings.temperature },
    }),
  });
  if (!res.ok) {
    throw new Error(`Local Ollama returned HTTP ${res.status}.`);
  }
  const data = await res.json();
  return data?.message?.content ?? 'No response returned by the local model.';
}

async function runOpenAiLocalInference(
  sanitizedPrompt: string,
  history: ChatMessage[],
  sources: RetrievalSource[],
  settings: EngineSettings
): Promise<string> {
  const check = validateLocalEndpoint(settings.openaiLocalUrl, settings.allowPrivateLan);
  if (!check.valid || !check.normalized) {
    throw new Error(check.reason ?? 'Blocked external endpoint');
  }

  const messages = [
    { role: 'system', content: buildSystemPrompt(sources) },
    ...history.slice(-6).map((m) => ({
      role: m.role,
      content: m.role === 'user' ? m.maskedContent : m.content,
    })),
    { role: 'user', content: sanitizedPrompt },
  ];

  const res = await fetch(`${check.normalized}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: settings.openaiLocalModel || 'local-model',
      messages,
      temperature: settings.temperature,
      stream: false,
    }),
  });
  if (!res.ok) {
    throw new Error(`Local endpoint returned HTTP ${res.status}.`);
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? 'No response returned by the local model.';
}

// Extract sentences from text safely for extractive summarization
function splitSentences(text: string): string[] {
  return text
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 18);
}

function generateBuiltinOfflineResponse(
  sanitizedPrompt: string,
  pii: PiiResult,
  sources: RetrievalSource[],
  documents: IndexedDocument[]
): string {
  const q = sanitizedPrompt.toLowerCase();
  const maskedCount = pii.matches.length;
  const maskedSummary =
    maskedCount > 0
      ? Object.entries(pii.countsByCategory)
          .map(([label, n]) => `${n} ${label}${n === 1 ? '' : 's'}`)
          .join(', ')
      : '';

  const piiHeader =
    maskedCount > 0
      ? `Before local processing, Enclave masked **${maskedCount} sensitive item${maskedCount === 1 ? '' : 's'}** (${maskedSummary}). Only tokenized placeholders were passed into inference.\n\n`
      : '';

  // 1. User asked to summarize / review / redact text they pasted
  if (
    (q.includes('summarize') ||
      q.includes('summary') ||
      q.includes('redact') ||
      q.includes('mask') ||
      q.includes('extract') ||
      q.includes('draft')) &&
    (maskedCount > 0 || sanitizedPrompt.length > 160)
  ) {
    const sentences = splitSentences(sanitizedPrompt);
    const cleanedBody = sentences.slice(0, 4).join(' ');
    const actionItems: string[] = [];

    if (q.includes('follow-up') || q.includes('72 hour') || q.includes('review')) {
      actionItems.push('Confirm follow-up timeline and owner without storing raw identifiers outside authorized systems.');
    }
    if (maskedCount > 0) {
      actionItems.push(`Keep the ${maskedCount} masked placeholder${maskedCount === 1 ? '' : 's'} redacted before exporting or sharing this record.`);
    }
    actionItems.push('Set this conversation to 24-hour auto-delete or Ephemeral mode once the summary is transferred.');

    if (sources.length > 0) {
      actionItems.push(`Cross-check retention guidance in "${sources[0].docTitle}".`);
    }

    return `${piiHeader}**Sanitized Summary (Generated On-Device)**\n${cleanedBody || sanitizedPrompt}\n\n**Key Takeaways & Safeguards**\n${actionItems.map((a) => `- ${a}`).join('\n')}\n\n**Safe Placeholder Text Ready to Share**\n> ${sanitizedPrompt.replace(/^(please\s+)?(summarize|redact|mask|review|draft\s+a\s+reply\s+for)[^:\n]*[:\n]\s*/i, '').trim()}`;
  }

  // 2. User asked a compliance / document question with BM25 RAG hits
  if (sources.length > 0) {
    const bullets = sources.slice(0, 3).map((src) => {
      const cleaned = src.excerpt.replace(/^#+\s*/gm, '').replace(/\n+/g, ' ').trim();
      const snippet = cleaned.length > 260 ? `${cleaned.slice(0, 260).trim()}…` : cleaned;
      return `- **${src.docTitle}** (relevance ${src.score}): ${snippet}`;
    });

    let directTakeaway = '';
    if (q.includes('dpdp') || q.includes('aadhaar') || q.includes('india')) {
      directTakeaway =
        'Under India’s DPDP Act 2023, personal data processing requires informed consent (Sections 4 & 6), reasonable security safeguards such as encryption (Section 8(5)), and erasure once purpose is complete (Section 8(7)). Keeping prompts masked and encrypted locally directly reduces cross-border transfer and breach risk.';
    } else if (q.includes('gdpr') || q.includes('article 32') || q.includes('europe')) {
      directTakeaway =
        'GDPR Article 32 highlights pseudonymization, encryption, and confidentiality controls. By tokenizing identifiers before inference and storing history with AES-256-GCM inside your browser, Enclave minimizes third-party sub-processor exposure and simplifies erasure requests.';
    } else if (q.includes('clinical') || q.includes('patient') || q.includes('health') || q.includes('hipaa') || q.includes('triage')) {
      directTakeaway =
        'For clinical notes, keep Healthcare PII rules active so MRN/UHID, patient names, birth dates, and contact numbers are masked before summarization. Use 24-hour auto-delete or Ephemeral mode for ad-hoc intake drafts.';
    } else if (q.includes('encrypt') || q.includes('aes') || q.includes('storage') || q.includes('retention')) {
      directTakeaway =
        'All chats, settings, and indexed document chunks are encrypted on your device using Web Crypto AES-256-GCM with a PBKDF2-SHA256 derived key and unique random 12-byte IV per record. Ephemeral threads stay strictly in RAM and are never written to IndexedDB.';
    } else {
      directTakeaway = `I searched ${documents.filter((d) => d.enabled).length} locally indexed document${documents.filter((d) => d.enabled).length === 1 ? '' : 's'} and found ${sources.length} relevant excerpt${sources.length === 1 ? '' : 's'} without sending any query outside this device.`;
    }

    return `${piiHeader}${directTakeaway}\n\n**Matched Local Document Excerpts**\n${bullets.join('\n')}`;
  }

  // 3. PII-only inspection or general prompt
  if (maskedCount > 0) {
    const tokenList = pii.matches
      .slice(0, 8)
      .map((m) => `- \`${m.placeholder}\` (${m.label}, ${m.confidence} confidence)`)
      .join('\n');
    return `${piiHeader}I received only the sanitized version of your prompt:\n\n> ${sanitizedPrompt}\n\n**Masked Entities Detected Locally**\n${tokenList}\n\nYou can switch the workspace view between **Masked** and **Original** in the top bar (original values remain AES-256-GCM encrypted in your local vault unless permanent redaction is enabled).`;
  }

  // 4. General helpful offline guidance
  if (q.includes('hello') || q.includes('hi') || q.includes('hey') || q.includes('help')) {
    return `Enclave is running completely offline on your device. No prompts, documents, or analytics leave this machine.\n\n**Things you can test right now**\n- Paste text containing fake Aadhaar, PAN, email, phone, card, or MRN details to see real-time local PII masking.\n- Ask questions about **DPDP Act 2023**, **GDPR Article 32**, or **clinical triage privacy** using the pre-indexed local documents.\n- Upload your own \`.txt\`, \`.md\`, \`.csv\`, or \`.json\` files in the **Documents** tab — they are PII-masked and AES-256-GCM encrypted before indexing.\n- Connect a local **Ollama** or **LM Studio** server in **Vault & Audit** for open-weights neural generation on localhost.`;
  }

  if (q.includes('offline') || q.includes('ollama') || q.includes('lm studio') || q.includes('model')) {
    return `Enclave works in two local-first ways:\n\n1. **Built-in Offline Engine (Active):** Zero download, deterministic BM25 retrieval over your encrypted documents, real-time PII masking, and extractive summarization with zero network calls.\n2. **Local Model Daemon (Optional):** Run open-weights models such as Llama 3.2, Qwen 2.5, Mistral, or Gemma locally via **Ollama** (\`http://localhost:11434\`) or **LM Studio** (\`http://localhost:1234\`). Enclave enforces a strict loopback-only check before sending any request.\n\nOpen **Vault & Audit → Local Inference Engine** to test and select your local model.`;
  }

  const activeDocCount = documents.filter((d) => d.enabled).length;
  return `Processed locally with **zero external API calls**.\n\nYour prompt did not trigger any PII rules or strong matches inside your **${activeDocCount} active local document${activeDocCount === 1 ? '' : 's'}**.\n\n**Suggestions**\n- Try pasting a sample note with sensitive identifiers (email, phone, Aadhaar, PAN, card number, or MRN) to verify masking before inference.\n- Ask about *DPDP Act 2023 safeguards*, *GDPR Article 32 pseudonymization*, or *clinical triage retention* to query the encrypted local knowledge base.\n- Upload your own private files in **Documents** for instant offline Q&A, or connect **Ollama / LM Studio** on \`localhost\` in **Vault & Audit** for full generative responses.`;
}

export async function runLocalInference(params: {
  sanitizedPrompt: string;
  piiResult: PiiResult;
  history: ChatMessage[];
  documents: IndexedDocument[];
  settings: EngineSettings;
}): Promise<LocalEngineResponse> {
  const start = performance.now();
  const sources = params.settings.useRag
    ? searchIndexedDocuments(params.sanitizedPrompt, params.documents, 4)
    : [];

  if (params.settings.provider === 'ollama') {
    try {
      const text = await runOllamaInference(
        params.sanitizedPrompt,
        params.history,
        sources,
        params.settings
      );
      return {
        text,
        sources,
        engineLabel: `Local Ollama (${params.settings.ollamaModel || 'llama3.2:3b'})`,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      const fallback = generateBuiltinOfflineResponse(
        params.sanitizedPrompt,
        params.piiResult,
        sources,
        params.documents
      );
      const msg = err instanceof Error ? err.message : 'Local server unavailable.';
      return {
        text: `*Local Ollama unreachable (${msg}) — answered safely using the Built-in Offline Engine without calling any external API.*\n\n${fallback}`,
        sources,
        engineLabel: 'Built-in Offline Engine (fallback)',
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  if (params.settings.provider === 'openai_local') {
    try {
      const text = await runOpenAiLocalInference(
        params.sanitizedPrompt,
        params.history,
        sources,
        params.settings
      );
      return {
        text,
        sources,
        engineLabel: `Local OpenAI Endpoint (${params.settings.openaiLocalModel || 'local-model'})`,
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      const fallback = generateBuiltinOfflineResponse(
        params.sanitizedPrompt,
        params.piiResult,
        sources,
        params.documents
      );
      const msg = err instanceof Error ? err.message : 'Local server unavailable.';
      return {
        text: `*Local endpoint unreachable (${msg}) — answered safely using the Built-in Offline Engine without calling any external API.*\n\n${fallback}`,
        sources,
        engineLabel: 'Built-in Offline Engine (fallback)',
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  // Simulate crisp local inference settle under 220ms
  const elapsed = Math.round(performance.now() - start);
  if (elapsed < 120) {
    await new Promise((r) => setTimeout(r, 120 - elapsed));
  }

  const text = generateBuiltinOfflineResponse(
    params.sanitizedPrompt,
    params.piiResult,
    sources,
    params.documents
  );

  return {
    text,
    sources,
    engineLabel: 'Built-in Offline Engine',
    latencyMs: Math.round(performance.now() - start),
  };
}
