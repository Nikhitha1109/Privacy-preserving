import { sha256Hex } from '../crypto/vault';
import { detectAndMaskPii } from '../privacy/pii';
import { DocumentChunk, IndexedDocument, PiiSettings, RetrievalSource } from '../types';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her',
  'was', 'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'its',
  'may', 'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'let', 'put',
  'say', 'she', 'too', 'use', 'that', 'with', 'have', 'this', 'will', 'your',
  'from', 'they', 'been', 'call', 'come', 'each', 'find', 'here', 'into', 'like',
  'long', 'look', 'make', 'more', 'only', 'over', 'some', 'such', 'than', 'them',
  'then', 'time', 'very', 'when', 'what', 'which', 'about', 'would', 'there',
  'their', 'could', 'other', 'after', 'first', 'should', 'under', 'where', 'while',
  'these', 'those', 'being', 'using', 'must', 'shall', 'also', 'does', 'into',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function buildTermFreq(tokens: string[]): Record<string, number> {
  const tf: Record<string, number> = {};
  for (const tok of tokens) {
    tf[tok] = (tf[tok] ?? 0) + 1;
  }
  return tf;
}

export function chunkText(text: string, maxChars = 720, overlapChars = 110): DocumentChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (current.length + trimmed.length + 2 <= maxChars) {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
    } else {
      if (current) {
        chunks.push(current);
        const tail = current.slice(-overlapChars);
        current = `${tail}\n\n${trimmed}`;
      } else {
        // Split very long single paragraph
        let offset = 0;
        while (offset < trimmed.length) {
          chunks.push(trimmed.slice(offset, offset + maxChars));
          offset += Math.max(120, maxChars - overlapChars);
        }
        current = '';
      }
    }
  }
  if (current) {
    chunks.push(current);
  }

  return chunks.map((chunkStr, index) => {
    const tokens = tokenize(chunkStr);
    return {
      index,
      text: chunkStr,
      terms: buildTermFreq(tokens),
      tokenCount: tokens.length,
    };
  });
}

export async function indexDocumentLocally(params: {
  title: string;
  filename: string;
  fileType: string;
  rawContent: string;
  sizeBytes: number;
  piiSettings: PiiSettings;
  isSample?: boolean;
}): Promise<IndexedDocument> {
  // Always run PII masking before text enters the local index
  const pii = detectAndMaskPii(params.rawContent, {
    ...params.piiSettings,
    enabled: true,
    redactionMode: 'irreversible',
  });
  const chunks = chunkText(pii.masked);
  const hash = await sha256Hex(pii.masked);

  return {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: params.title,
    filename: params.filename,
    fileType: params.fileType,
    sizeBytes: params.sizeBytes,
    uploadedAt: Date.now(),
    enabled: true,
    isSample: Boolean(params.isSample),
    piiMaskedCount: pii.matches.length,
    piiCategories: Object.keys(pii.countsByCategory),
    originalCharCount: params.rawContent.length,
    maskedContent: pii.masked,
    chunks,
    sha256: hash,
  };
}

// BM25 ranking purely in memory on decrypted chunks
export function searchIndexedDocuments(
  query: string,
  documents: IndexedDocument[],
  topK = 4
): RetrievalSource[] {
  const activeDocs = documents.filter((d) => d.enabled && d.chunks.length > 0);
  if (activeDocs.length === 0) return [];

  const queryTerms = tokenize(query);
  if (queryTerms.length === 0) return [];

  const allChunks: { doc: IndexedDocument; chunk: DocumentChunk }[] = [];
  for (const doc of activeDocs) {
    for (const chunk of doc.chunks) {
      allChunks.push({ doc, chunk });
    }
  }

  const N = allChunks.length;
  if (N === 0) return [];

  const avgdl =
    allChunks.reduce((sum, item) => sum + Math.max(1, item.chunk.tokenCount), 0) / N;

  const docFreq: Record<string, number> = {};
  for (const qt of new Set(queryTerms)) {
    let df = 0;
    for (const item of allChunks) {
      if ((item.chunk.terms[qt] ?? 0) > 0) df += 1;
    }
    docFreq[qt] = df;
  }

  const k1 = 1.5;
  const b = 0.75;
  const scored: RetrievalSource[] = [];

  for (const item of allChunks) {
    const dl = Math.max(1, item.chunk.tokenCount);
    let score = 0;
    for (const qt of queryTerms) {
      const f = item.chunk.terms[qt] ?? 0;
      if (f === 0) continue;
      const df = docFreq[qt] ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const num = f * (k1 + 1);
      const den = f + k1 * (1 - b + (b * dl) / avgdl);
      score += idf * (num / den);
    }

    // Subtle boost when query hits document title
    const titleLower = item.doc.title.toLowerCase();
    for (const qt of queryTerms) {
      if (titleLower.includes(qt)) score += 0.45;
    }

    if (score > 0.15) {
      scored.push({
        docId: item.doc.id,
        docTitle: item.doc.title,
        chunkIndex: item.chunk.index,
        score: Number(score.toFixed(2)),
        excerpt: item.chunk.text.trim(),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}
