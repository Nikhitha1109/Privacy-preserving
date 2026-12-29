import React, { useMemo, useRef, useState } from 'react';
import { Eye, FileText, Plus, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { IndexedDocument } from '../types';
import { RichText } from './RichText';

interface DocumentsViewProps {
  documents: IndexedDocument[];
  onUploadFiles: (files: FileList) => Promise<void>;
  onAddManualNote: (title: string, content: string) => Promise<void>;
  onToggleDocument: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onRestoreSamples: () => Promise<void>;
  isIndexing: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  documents,
  onUploadFiles,
  onAddManualNote,
  onToggleDocument,
  onDeleteDocument,
  onRestoreSamples,
  isIndexing,
}) => {
  const [search, setSearch] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [showAddNote, setShowAddNote] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.filename.toLowerCase().includes(q) ||
        d.maskedContent.toLowerCase().includes(q)
    );
  }, [documents, search]);

  const selectedDoc = documents.find((d) => d.id === selectedDocId) ?? null;

  const totalChunks = documents.reduce((acc, d) => acc + d.chunks.length, 0);
  const totalMasked = documents.reduce((acc, d) => acc + d.piiMaskedCount, 0);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onUploadFiles(e.dataTransfer.files);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    await onAddManualNote(noteTitle.trim(), noteBody.trim());
    setNoteTitle('');
    setNoteBody('');
    setShowAddNote(false);
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Encrypted Document Index
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Files are parsed locally, scrubbed of PII before chunking, indexed for BM25
              retrieval, and stored with AES-256-GCM encryption inside IndexedDB.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAddNote((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Paste note
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isIndexing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3.5 py-2 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {isIndexing ? 'Encrypting…' : 'Upload local files'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.csv,.json,.log"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>
        </div>

        {/* Clean single-line summary strip (no pill sandwiches) */}
        <div className="grid grid-cols-3 gap-6 py-4 border-y border-slate-200 dark:border-slate-800 text-sm">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Indexed documents</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {documents.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Encrypted chunks</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {totalChunks}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">PII items scrubbed on ingest</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
              {totalMasked}
            </p>
          </div>
        </div>

        {showAddNote && (
          <form
            onSubmit={handleSaveNote}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Add local text note (masked &amp; encrypted on save)
              </h3>
              <button
                type="button"
                onClick={() => setShowAddNote(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Document title (e.g., Q4 Vendor Compliance Review)"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:border-teal-600"
            />
            <textarea
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              rows={5}
              placeholder="Paste confidential text here. Identifiers matching your active PII rules will be permanently redacted before indexing."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:border-teal-600 resize-y"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddNote(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                Mask, index &amp; encrypt
              </button>
            </div>
          </form>
        )}

        {/* Drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-xl border border-dashed px-6 py-7 text-center transition-colors cursor-pointer ${
            dragActive
              ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:border-teal-600/60'
          }`}
        >
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            Drop .txt, .md, .csv, .json, or .log files here to index locally
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Zero uploads leave your browser · Automatically PII-redacted before AES-256-GCM encryption
          </p>
        </div>

        {/* Search and table */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search indexed documents…"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            {documents.length === 0 && (
              <button
                type="button"
                onClick={() => void onRestoreSamples()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Load sample compliance docs
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No indexed documents match your search. Upload a local file or paste a note to get
                started.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Document</th>
                    <th className="py-3 px-4 text-right">Chunks</th>
                    <th className="py-3 px-4 text-right">PII scrubbed</th>
                    <th className="py-3 px-4 text-right">Size</th>
                    <th className="py-3 px-4 text-center">In RAG</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filtered.map((doc) => (
                    <tr
                      key={doc.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-start gap-2.5">
                          <FileText className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {doc.title}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                              {doc.filename}
                              {doc.isSample ? ' · sample' : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-xs text-slate-600 dark:text-slate-300">
                        {doc.chunks.length}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-xs text-teal-700 dark:text-teal-400 font-medium">
                        {doc.piiMaskedCount}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatBytes(doc.sizeBytes)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => onToggleDocument(doc.id)}
                          className={`text-xs font-medium px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                            doc.enabled
                              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {doc.enabled ? 'Active' : 'Paused'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setSelectedDocId(doc.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedDocId === doc.id) setSelectedDocId(null);
                              onDeleteDocument(doc.id);
                            }}
                            aria-label={`Delete ${doc.title}`}
                            className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Masked content & integrity inspector */}
        {selectedDoc && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {selectedDoc.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-1 break-all">
                  SHA-256: {selectedDoc.sha256}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDocId(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Showing PII-masked text indexed locally into {selectedDoc.chunks.length} BM25{' '}
              {selectedDoc.chunks.length === 1 ? 'chunk' : 'chunks'}. Raw unmasked file contents are
              not retained inside the index.
            </p>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-4 max-h-96 overflow-y-auto text-slate-800 dark:text-slate-200">
              <RichText text={selectedDoc.maskedContent} highlightTokens />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
