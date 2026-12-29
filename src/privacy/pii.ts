import { CompliancePreset, PiiCategory, PiiMatch, PiiResult, PiiSettings } from '../types';

export interface PiiCategoryMeta {
  id: PiiCategory;
  label: string;
  tokenPrefix: string;
  group: 'DPDP Act 2023 (India)' | 'GDPR & Global' | 'Healthcare & Finance' | 'Contextual';
  description: string;
}

export const PII_CATEGORY_META: PiiCategoryMeta[] = [
  {
    id: 'aadhaar',
    label: 'Aadhaar Number',
    tokenPrefix: 'AADHAAR',
    group: 'DPDP Act 2023 (India)',
    description: '12-digit Indian UID with optional Verhoeff checksum validation',
  },
  {
    id: 'pan',
    label: 'PAN Card',
    tokenPrefix: 'PAN',
    group: 'DPDP Act 2023 (India)',
    description: 'Permanent Account Number (ABCDE1234F format)',
  },
  {
    id: 'ifsc',
    label: 'IFSC Code',
    tokenPrefix: 'IFSC',
    group: 'DPDP Act 2023 (India)',
    description: 'Indian bank branch routing code (e.g. HDFC0001234)',
  },
  {
    id: 'upi',
    label: 'UPI Handle',
    tokenPrefix: 'UPI',
    group: 'DPDP Act 2023 (India)',
    description: 'Unified Payments Interface virtual payment address',
  },
  {
    id: 'phone',
    label: 'Phone Number',
    tokenPrefix: 'PHONE',
    group: 'GDPR & Global',
    description: 'Indian (+91 / 10-digit) and international telephone numbers',
  },
  {
    id: 'email',
    label: 'Email Address',
    tokenPrefix: 'EMAIL',
    group: 'GDPR & Global',
    description: 'Personal and corporate email addresses',
  },
  {
    id: 'ipv4',
    label: 'IPv4 Address',
    tokenPrefix: 'IP_ADDR',
    group: 'GDPR & Global',
    description: 'Device or network IPv4 identifiers',
  },
  {
    id: 'ssn',
    label: 'SSN / Tax ID',
    tokenPrefix: 'SSN',
    group: 'GDPR & Global',
    description: 'National Social Security format (XXX-XX-XXXX)',
  },
  {
    id: 'card',
    label: 'Payment Card',
    tokenPrefix: 'CARD',
    group: 'Healthcare & Finance',
    description: 'Credit/debit card numbers with optional Luhn verification',
  },
  {
    id: 'iban',
    label: 'IBAN / Account',
    tokenPrefix: 'IBAN',
    group: 'Healthcare & Finance',
    description: 'International bank account numbers',
  },
  {
    id: 'mrn',
    label: 'Medical Record / Patient ID',
    tokenPrefix: 'MRN',
    group: 'Healthcare & Finance',
    description: 'Hospital MRN, UHID, ABHA, and Patient ID references',
  },
  {
    id: 'dob',
    label: 'Date of Birth',
    tokenPrefix: 'DOB',
    group: 'Contextual',
    description: 'Birth dates preceded by DOB / Born / Date of Birth cues',
  },
  {
    id: 'name_context',
    label: 'Personal Names (Contextual)',
    tokenPrefix: 'PERSON',
    group: 'Contextual',
    description: 'Names preceded by titles (Mr./Ms./Dr.) or role labels (Patient:, Client:)',
  },
  {
    id: 'address_context',
    label: 'Street Address (Contextual)',
    tokenPrefix: 'ADDRESS',
    group: 'Contextual',
    description: 'Residential or office addresses after address keywords',
  },
  {
    id: 'custom',
    label: 'Custom Watchwords',
    tokenPrefix: 'TERM',
    group: 'Contextual',
    description: 'User-defined project codes, client names, or internal secrets',
  },
];

export const DEFAULT_ENABLED_CATEGORIES: Record<PiiCategory, boolean> = {
  aadhaar: true,
  pan: true,
  ifsc: true,
  upi: true,
  phone: true,
  email: true,
  card: true,
  ssn: true,
  iban: true,
  ipv4: true,
  dob: true,
  mrn: true,
  name_context: true,
  address_context: true,
  custom: true,
};

export const DEFAULT_PII_SETTINGS: PiiSettings = {
  enabled: true,
  maskBeforeInference: true,
  redactionMode: 'reversible',
  strictChecksums: false,
  enabledCategories: { ...DEFAULT_ENABLED_CATEGORIES },
  customTerms: ['Project Kaveri', 'Apollo-Internal'],
};

export function getPresetCategories(preset: CompliancePreset): Record<PiiCategory, boolean> {
  const base: Record<PiiCategory, boolean> = {
    aadhaar: false,
    pan: false,
    ifsc: false,
    upi: false,
    phone: false,
    email: false,
    card: false,
    ssn: false,
    iban: false,
    ipv4: false,
    dob: false,
    mrn: false,
    name_context: false,
    address_context: false,
    custom: true,
  };
  if (preset === 'all') return { ...DEFAULT_ENABLED_CATEGORIES };
  if (preset === 'dpdp') {
    return {
      ...base,
      aadhaar: true,
      pan: true,
      ifsc: true,
      upi: true,
      phone: true,
      email: true,
      dob: true,
      name_context: true,
      address_context: true,
    };
  }
  if (preset === 'gdpr') {
    return {
      ...base,
      email: true,
      phone: true,
      ipv4: true,
      iban: true,
      ssn: true,
      dob: true,
      name_context: true,
      address_context: true,
    };
  }
  if (preset === 'healthcare') {
    return {
      ...base,
      mrn: true,
      aadhaar: true,
      phone: true,
      email: true,
      dob: true,
      name_context: true,
      address_context: true,
      ssn: true,
    };
  }
  return {
    ...base,
    card: true,
    iban: true,
    pan: true,
    ifsc: true,
    upi: true,
    ssn: true,
    phone: true,
    email: true,
  };
}

// Luhn algorithm for payment card validation
function passesLuhn(numStr: string): boolean {
  const digits = numStr.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits[i], 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

// Verhoeff checksum for Aadhaar validation
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

function passesVerhoeff(numStr: string): boolean {
  const digits = numStr.replace(/\D/g, '');
  if (digits.length !== 12 || /^[01]/.test(digits)) return false;
  let c = 0;
  const rev = digits.split('').reverse();
  for (let i = 0; i < rev.length; i++) {
    c = VERHOEFF_D[c][VERHOEFF_P[i % 8][parseInt(rev[i], 10)]];
  }
  return c === 0;
}

interface RawCandidate {
  category: PiiCategory;
  label: string;
  tokenPrefix: string;
  start: number;
  end: number;
  value: string;
  confidence: 'high' | 'medium';
  priority: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function addRegexMatches(
  text: string,
  regex: RegExp,
  category: PiiCategory,
  label: string,
  tokenPrefix: string,
  priority: number,
  confidence: 'high' | 'medium',
  out: RawCandidate[],
  options?: { group?: number; filter?: (val: string) => boolean }
) {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const groupIdx = options?.group ?? 0;
    const val = match[groupIdx];
    if (!val) continue;
    const offsetInFull = groupIdx === 0 ? 0 : match[0].indexOf(val);
    const start = match.index + offsetInFull;
    const end = start + val.length;
    if (options?.filter && !options.filter(val)) continue;
    out.push({
      category,
      label,
      tokenPrefix,
      start,
      end,
      value: val,
      confidence,
      priority,
    });
  }
}

export function detectAndMaskPii(text: string, settings: PiiSettings): PiiResult {
  if (!settings.enabled || !text) {
    return {
      original: text,
      masked: text,
      matches: [],
      tokenMap: {},
      countsByCategory: {},
    };
  }

  const cat = settings.enabledCategories;
  const candidates: RawCandidate[] = [];

  if (cat.email) {
    addRegexMatches(
      text,
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
      'email',
      'Email',
      'EMAIL',
      100,
      'high',
      candidates
    );
  }

  if (cat.upi) {
    addRegexMatches(
      text,
      /\b[a-zA-Z0-9._-]{2,64}@(okaxis|okhdfcbank|okicici|oksbi|ybl|ibl|axl|paytm|upi|apl|fbl|jio|kotak|icici|hdfcbank|sbi|barodampay)\b/gi,
      'upi',
      'UPI ID',
      'UPI',
      99,
      'high',
      candidates
    );
  }

  if (cat.pan) {
    addRegexMatches(
      text,
      /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g,
      'pan',
      'PAN Card',
      'PAN',
      98,
      'high',
      candidates
    );
  }

  if (cat.ifsc) {
    addRegexMatches(
      text,
      /\b[A-Z]{4}0[A-Z0-9]{6}\b/g,
      'ifsc',
      'IFSC Code',
      'IFSC',
      97,
      'high',
      candidates
    );
  }

  if (cat.iban) {
    addRegexMatches(
      text,
      /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g,
      'iban',
      'IBAN',
      'IBAN',
      96,
      'high',
      candidates
    );
  }

  if (cat.card) {
    addRegexMatches(
      text,
      /\b(?:\d[ -]*?){13,19}\b/g,
      'card',
      'Payment Card',
      'CARD',
      95,
      'high',
      candidates,
      {
        filter: (val) => {
          const digits = val.replace(/\D/g, '');
          if (digits.length < 13 || digits.length > 19) return false;
          if (digits.length === 12) return false;
          return settings.strictChecksums ? passesLuhn(val) : true;
        },
      }
    );
  }

  if (cat.aadhaar) {
    addRegexMatches(
      text,
      /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g,
      'aadhaar',
      'Aadhaar',
      'AADHAAR',
      94,
      settings.strictChecksums ? 'high' : 'medium',
      candidates,
      {
        filter: (val) => {
          const digits = val.replace(/\D/g, '');
          if (digits.length !== 12) return false;
          return settings.strictChecksums ? passesVerhoeff(val) : true;
        },
      }
    );
  }

  if (cat.ssn) {
    addRegexMatches(
      text,
      /\b\d{3}-\d{2}-\d{4}\b/g,
      'ssn',
      'SSN',
      'SSN',
      93,
      'high',
      candidates
    );
  }

  if (cat.mrn) {
    addRegexMatches(
      text,
      /\b(?:MRN|UHID|ABHA|Patient\s*ID|Case\s*No\.?)[:\s#-]*([A-Z0-9-]{6,18})\b/gi,
      'mrn',
      'Medical ID',
      'MRN',
      92,
      'high',
      candidates,
      { group: 1 }
    );
  }

  if (cat.ipv4) {
    addRegexMatches(
      text,
      /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g,
      'ipv4',
      'IPv4 Address',
      'IP_ADDR',
      85,
      'high',
      candidates
    );
  }

  if (cat.phone) {
    addRegexMatches(
      text,
      /(?:\+91[\s-]?|0)?[6-9]\d{9}\b|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g,
      'phone',
      'Phone',
      'PHONE',
      82,
      'medium',
      candidates,
      {
        filter: (val) => {
          const digits = val.replace(/\D/g, '');
          return digits.length >= 10 && digits.length <= 15;
        },
      }
    );
  }

  if (cat.dob) {
    addRegexMatches(
      text,
      /(?:DOB|Date of Birth|Born(?: on)?)[:\s]+(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})/gi,
      'dob',
      'Date of Birth',
      'DOB',
      80,
      'high',
      candidates,
      { group: 1 }
    );
  }

  if (cat.name_context) {
    addRegexMatches(
      text,
      /(?:\b(?:Mr|Mrs|Ms|Dr|Prof)\.\s+)([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/g,
      'name_context',
      'Person Name',
      'PERSON',
      75,
      'medium',
      candidates,
      { group: 1 }
    );
    addRegexMatches(
      text,
      /\b(?:Patient|Client|Applicant|Employee|Customer|Name)[:\s]+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\b/g,
      'name_context',
      'Person Name',
      'PERSON',
      74,
      'medium',
      candidates,
      { group: 1 }
    );
  }

  if (cat.address_context) {
    addRegexMatches(
      text,
      /\b(?:Address|Residing at|Lives at)[:\s]+([^\n.;]{8,80})/gi,
      'address_context',
      'Address',
      'ADDRESS',
      70,
      'medium',
      candidates,
      { group: 1 }
    );
  }

  if (cat.custom && settings.customTerms.length > 0) {
    for (const term of settings.customTerms) {
      const cleaned = term.trim();
      if (cleaned.length < 2) continue;
      addRegexMatches(
        text,
        new RegExp(`\\b${escapeRegex(cleaned)}\\b`, 'gi'),
        'custom',
        'Custom Term',
        'TERM',
        105,
        'high',
        candidates
      );
    }
  }

  // Resolve overlaps: higher priority first, then longer match
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.end - b.start - (a.end - a.start);
  });

  const accepted: RawCandidate[] = [];
  for (const cand of candidates) {
    const overlaps = accepted.some(
      (existing) => !(cand.end <= existing.start || cand.start >= existing.end)
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  accepted.sort((a, b) => a.start - b.start);

  const prefixCounters: Record<string, number> = {};
  const valueToPlaceholder: Record<string, string> = {};
  const tokenMap: Record<string, string> = {};
  const countsByCategory: Record<string, number> = {};
  const matches: PiiMatch[] = [];

  let masked = '';
  let cursor = 0;

  for (let i = 0; i < accepted.length; i++) {
    const cand = accepted[i];
    masked += text.slice(cursor, cand.start);

    const lookupKey = `${cand.category}:${cand.value.toLowerCase()}`;
    let placeholder: string;

    if (settings.redactionMode === 'irreversible') {
      placeholder = `[REDACTED_${cand.tokenPrefix}]`;
    } else {
      if (valueToPlaceholder[lookupKey]) {
        placeholder = valueToPlaceholder[lookupKey];
      } else {
        const nextNum = (prefixCounters[cand.tokenPrefix] ?? 0) + 1;
        prefixCounters[cand.tokenPrefix] = nextNum;
        placeholder = `[${cand.tokenPrefix}_${nextNum}]`;
        valueToPlaceholder[lookupKey] = placeholder;
        tokenMap[placeholder] = cand.value;
      }
    }

    masked += placeholder;
    cursor = cand.end;
    countsByCategory[cand.label] = (countsByCategory[cand.label] ?? 0) + 1;

    matches.push({
      id: `pii_${i}_${cand.start}`,
      category: cand.category,
      label: cand.label,
      placeholder,
      original: settings.redactionMode === 'irreversible' ? '[redacted]' : cand.value,
      start: cand.start,
      end: cand.end,
      confidence: cand.confidence,
    });
  }

  masked += text.slice(cursor);

  return {
    original: text,
    masked,
    matches,
    tokenMap,
    countsByCategory,
  };
}

export function unmaskTextLocally(
  text: string,
  tokenMap: Record<string, string>
): string {
  let out = text;
  const entries = Object.entries(tokenMap);
  for (const [token, original] of entries) {
    out = out.split(token).join(original);
  }
  return out;
}
