import React, { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  PII_CATEGORY_META,
  detectAndMaskPii,
  getPresetCategories,
} from '../privacy/pii';
import { CompliancePreset, PiiCategory, PiiSettings } from '../types';

interface PrivacyViewProps {
  settings: PiiSettings;
  onUpdateSettings: (next: PiiSettings) => void;
}

const SANDBOX_SAMPLES = [
  {
    label: 'DPDP banking memo',
    text: 'Client: Vikram Deshmukh requested an urgent limit upgrade for Project Kaveri. Aadhaar: 4567 8912 3456, PAN: ABCDE1234F, IFSC: HDFC0001234, UPI: vikram.d@okhdfcbank, Phone: +91 98201 44551, Email: vikram@deshmukh.in.',
  },
  {
    label: 'Clinical intake note',
    text: 'Dr. Ananya Nair examined Patient: Ramesh Kulkarni (MRN: UHID-884920, DOB: 1979-04-12). Address: 14 MG Road, Indiranagar, Bengaluru. Contact +91 98450 22119 or ramesh.k@example.org.',
  },
  {
    label: 'EU GDPR support ticket',
    text: 'Applicant: Clara Weber submitted SSN 123-45-6789, IBAN DE89370400440532013000, login IP 192.168.14.82, email clara.weber@example.de.',
  },
];

const GROUPS = [
  'DPDP Act 2023 (India)',
  'GDPR & Global',
  'Healthcare & Finance',
  'Contextual',
] as const;

export const PrivacyView: React.FC<PrivacyViewProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [newTerm, setNewTerm] = useState('');
  const [sandboxText, setSandboxText] = useState(SANDBOX_SAMPLES[0].text);

  const sandboxResult = useMemo(
    () => detectAndMaskPii(sandboxText, settings),
    [sandboxText, settings]
  );

  const applyPreset = (preset: CompliancePreset) => {
    onUpdateSettings({
      ...settings,
      enabled: true,
      enabledCategories: getPresetCategories(preset),
    });
  };

  const toggleCategory = (cat: PiiCategory) => {
    onUpdateSettings({
      ...settings,
      enabledCategories: {
        ...settings.enabledCategories,
        [cat]: !settings.enabledCategories[cat],
      },
    });
  };

  const addCustomTerm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTerm.trim();
    if (cleaned.length < 2) return;
    if (!settings.customTerms.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      onUpdateSettings({
        ...settings,
        customTerms: [...settings.customTerms, cleaned],
      });
    }
    setNewTerm('');
  };

  const removeCustomTerm = (term: string) => {
    onUpdateSettings({
      ...settings,
      customTerms: settings.customTerms.filter((t) => t !== term),
    });
  };

  const enabledCount = Object.values(settings.enabledCategories).filter(Boolean).length;

  return (
    <div className="h-full overflow-y-auto px-6 py-8">
      <div className="max-w-5xl mx-auto space-y-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              PII Detection &amp; Masking Rules
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Every prompt and uploaded file passes through this deterministic local sanitizer
              before reaching the model, search index, or storage logs.
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => onUpdateSettings({ ...settings, enabled: e.target.checked })}
              className="w-4 h-4 accent-teal-700 cursor-pointer"
            />
            Masking enabled ({enabledCount}/{PII_CATEGORY_META.length})
          </label>
        </div>

        {/* Mode & Presets */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 py-6 border-y border-slate-200 dark:border-slate-800">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Compliance presets
            </h3>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['all', 'All rules'],
                  ['dpdp', 'DPDP Act 2023'],
                  ['gdpr', 'GDPR'],
                  ['healthcare', 'Healthcare'],
                  ['finance', 'Finance'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => applyPreset(id)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:border-teal-600 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Redaction behavior
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, redactionMode: 'reversible' })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    settings.redactionMode === 'reversible'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Reversible tokens
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, redactionMode: 'irreversible' })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    settings.redactionMode === 'irreversible'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Permanent mask
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 ml-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.strictChecksums}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, strictChecksums: e.target.checked })
                  }
                  className="w-3.5 h-3.5 accent-teal-700 cursor-pointer"
                />
                Strict Verhoeff/Luhn checksums
              </label>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {settings.redactionMode === 'reversible'
                ? 'Model receives placeholders ([EMAIL_1], [AADHAAR_1]). Original map stays encrypted inside your vault for local unmasking.'
                : 'Identifiers are permanently replaced with [REDACTED_*]. Even your local vault never retains raw values.'}
            </p>
          </div>
        </div>

        {/* Live Sandbox */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Live masking sandbox
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Test any confidential memo locally. Zero characters leave this browser tab.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {SANDBOX_SAMPLES.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => setSandboxText(sample.text)}
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
              <label
                htmlFor="sandbox-input"
                className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2"
              >
                Raw input (stays local)
              </label>
              <textarea
                id="sandbox-input"
                value={sandboxText}
                onChange={(e) => setSandboxText(e.target.value)}
                rows={5}
                className="flex-1 w-full resize-none bg-transparent text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>

            <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
                <span className="font-medium">Sanitized output sent to model</span>
                <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                  {sandboxResult.matches.length}{' '}
                  {sandboxResult.matches.length === 1 ? 'entity' : 'entities'} masked
                </span>
              </div>
              <p className="flex-1 font-mono text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                {sandboxResult.masked}
              </p>
            </div>
          </div>

          {sandboxResult.matches.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-medium">Placeholder</th>
                    <th className="py-2.5 px-4 font-medium">Category</th>
                    <th className="py-2.5 px-4 font-medium">Matched value</th>
                    <th className="py-2.5 px-4 font-medium text-right">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sandboxResult.matches.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2 px-4 font-mono text-teal-700 dark:text-teal-400">
                        {m.placeholder}
                      </td>
                      <td className="py-2 px-4 text-slate-700 dark:text-slate-300">{m.label}</td>
                      <td className="py-2 px-4 font-mono text-slate-600 dark:text-slate-400">
                        {m.original}
                      </td>
                      <td className="py-2 px-4 text-right text-slate-500 dark:text-slate-400">
                        {m.confidence}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Rule catalog */}
        <section className="space-y-6">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Entity rule catalog
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {GROUPS.map((group) => {
              const items = PII_CATEGORY_META.filter((m) => m.group === group);
              return (
                <div key={group} className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200 dark:border-slate-800">
                    {group}
                  </h4>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((item) => {
                      const active = settings.enabledCategories[item.id];
                      return (
                        <label
                          key={item.id}
                          className="flex items-start justify-between gap-4 py-3 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {item.label}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {item.description}
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleCategory(item.id)}
                            className="mt-1 w-4 h-4 accent-teal-700 shrink-0 cursor-pointer"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Custom watchwords */}
        <section className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Custom watchwords
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Add internal project codenames, client names, or confidential phrases to mask as{' '}
              <code className="font-mono">[TERM_n]</code>.
            </p>
          </div>
          <form onSubmit={addCustomTerm} className="flex items-center gap-2 max-w-md">
            <input
              type="text"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              placeholder="e.g., Project Meridian"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-sm focus:outline-none focus:border-teal-600"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3.5 py-2 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add term
            </button>
          </form>
          {settings.customTerms.length > 0 && (
            <div className="flex flex-wrap gap-3 text-xs">
              {settings.customTerms.map((term) => (
                <span
                  key={term}
                  className="inline-flex items-center gap-1.5 font-mono text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-md px-2.5 py-1"
                >
                  {term}
                  <button
                    type="button"
                    onClick={() => removeCustomTerm(term)}
                    aria-label={`Remove ${term}`}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
