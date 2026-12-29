export interface RawSampleDoc {
  title: string;
  filename: string;
  fileType: string;
  content: string;
}

export const SAMPLE_LOCAL_DOCUMENTS: RawSampleDoc[] = [
  {
    title: 'India DPDP Act 2023 Compliance Guide',
    filename: 'dpdp-act-2023-checklist.md',
    fileType: 'text/markdown',
    content: `# India Digital Personal Data Protection (DPDP) Act 2023 — Local AI Checklist

Data Fiduciary Obligations:
Under Section 4 and Section 6 of the DPDP Act 2023, personal data may only be processed for a lawful purpose after obtaining free, specific, informed, unconditional, and unambiguous consent from the Data Principal. Sending unmasked employee, patient, or customer records to external cloud AI APIs introduces cross-border transfer and unauthorized processing risks.

Data Minimization and Purpose Limitation:
Organizations should mask or tokenize direct identifiers such as Aadhaar numbers, PAN cards, IFSC codes, UPI handles, phone numbers, and street addresses before text reaches any language model or search index. On-device inference satisfies strict data minimization because raw prompts never leave controlled hardware.

Security Safeguards (Section 8(5)):
Every Data Fiduciary must protect personal data in its possession by taking reasonable security safeguards to prevent a personal data breach. Recommended technical controls include AES-256-GCM encryption at rest, PBKDF2 or Argon2 key derivation from user passphrases, local access locks, and encrypted backups.

Storage Limitation and Erasure (Section 8(7)):
Personal data must be erased as soon as the specified purpose is no longer served or when consent is withdrawn. Enclave enforces configurable retention timers (1 hour, 24 hours, 7 days, 30 days) and RAM-only ephemeral chats so stale transcripts are automatically purged from disk.`,
  },
  {
    title: 'GDPR Article 32 Technical Controls',
    filename: 'gdpr-article-32-summary.md',
    fileType: 'text/markdown',
    content: `# GDPR Article 32 — Security of Processing for AI Workloads

Core Principles (Article 5 & Article 32):
Article 32 requires controllers and processors to implement appropriate technical and organizational measures proportionate to risk. Key controls explicitly cited include pseudonymization, encryption of personal data, ongoing confidentiality and integrity, and regular testing of safeguards.

Pseudonymization Before Inference:
By replacing names, email addresses, IBANs, SSNs, IPv4 addresses, and dates of birth with reversible local placeholders ([PERSON_1], [EMAIL_1], [IBAN_1]), the inference layer never sees raw personal identifiers. The reversible lookup table remains sealed inside the user's AES-256-GCM encrypted local vault.

Zero Sub-Processor Exposure:
Using cloud LLM endpoints adds an external data processor requiring a Data Processing Agreement (DPA), Standard Contractual Clauses (SCCs), and retention assurances. Running local models on commodity hardware or an air-gapped private network eliminates third-party model vendor exposure entirely.

Data Subject Rights (Erasure & Portability):
Article 17 (Right to Erasure) and Article 20 (Data Portability) are straightforward when data stays local. Users can delete individual conversations, trigger automatic expiration sweeps, export redacted transcripts, or permanently shred the entire local IndexedDB database.`,
  },
  {
    title: 'Clinical Triage Privacy SOP',
    filename: 'clinical-triage-sop.txt',
    fileType: 'text/plain',
    content: `Clinical Intake & Local AI Summarization SOP

Scope:
Applies to nurses, physicians, and care coordinators drafting shift handovers, discharge notes, or literature lookups on local workstations.

Pre-Processing Requirement:
Before entering any clinical note into the local assistant, verify PII masking is enabled with Healthcare rules active. Medical Record Numbers (MRN/UHID/ABHA), patient names, phone numbers, dates of birth, and residential addresses must be replaced with tokens before indexing or summarizing.

Example Redacted Intake Note:
Patient: Dr. Meera Iyer reviewed Patient: Ramesh Kulkarni, MRN: UHID-884920, DOB: 1979-04-12, contact +91 98201 44551, email ramesh.kulkarni@example.org. Presenting with persistent dry cough for 5 days, SpO2 97% on room air, afebrile. Follow-up recommended in 72 hours if symptoms persist.

Retention Guidance:
Ad-hoc triage drafts should use 24-hour auto-delete or Ephemeral (RAM-only) mode. Finalized clinical summaries must be transferred only into the authorized hospital EHR and purged from personal chat history.`,
  },
];
