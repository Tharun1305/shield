import path from 'node:path';

export interface DocumentAnalysisResult {
  docType: string;
  ocrStatus: 'extracted' | 'partial_pdf' | 'needs_ocr_provider';
  ocrNote: string;
  extractedDates: string[];
  expiryDate?: string;
  actionItems: string[];
  missingChecklist: string[];
  summary: string;
  textSnippet?: string;
}

const CHECKLIST_TEMPLATES: Record<string, string[]> = {
  'Official Letter': ['Verify reference number', 'Check response deadline', 'Archive signed copy'],
  Receipt: ['Verify total amount & date', 'Record category for reimbursement/tax', 'Confirm payment method'],
  'Application Form': ['Verify applicant details', 'Confirm supporting attachments', 'Review submission deadline'],
  'ID / Passport Notice': ['Confirm exact expiry date on physical document', 'Check minimum validity requirement (often 6 months for travel)', 'Keep renewal receipt'],
  'Invoice / Bill': ['Confirm due date & amount', 'Verify vendor name', 'Schedule payment reminder (manual approval)'],
  'Meeting Notes': ['Review extracted action items', 'Confirm owners and dates'],
  Other: ['Verify key dates against original file'],
};

function extractBestEffortPdfText(buffer: Buffer): string {
  // Lightweight safe ASCII text-stream extraction for uncompressed PDF text operators.
  // Never fabricates text for scanned/image-only or compressed PDFs.
  const latin = buffer.toString('latin1');
  const matches: string[] = [];
  const tjRegex = /\(([^()\\]{3,160})\)\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = tjRegex.exec(latin)) !== null && matches.length < 150) {
    const cleaned = m[1].replace(/[^\x20-\x7E]/g, ' ').trim();
    if (cleaned.length >= 3) matches.push(cleaned);
  }
  return matches.join(' ').replace(/\s+/g, ' ').trim();
}

function classifyDocument(filename: string, text: string): string {
  const hay = `${filename} ${text}`.toLowerCase();
  if (/\b(passport|emirates id|visa|residency|national id|aadhaar|license)\b/.test(hay)) {
    return 'ID / Passport Notice';
  }
  if (/\b(receipt|paid|total paid|pos|merchant|cashier)\b/.test(hay)) return 'Receipt';
  if (/\b(invoice|bill|amount due|tax invoice|payment due)\b/.test(hay)) return 'Invoice / Bill';
  if (/\b(application|form|applicant|declaration|submission)\b/.test(hay)) return 'Application Form';
  if (/\b(letter|notice|authority|dear sir|reference no|ministry|department)\b/.test(hay)) {
    return 'Official Letter';
  }
  if (/\b(meeting|sync|minutes|agenda|action items|standup)\b/.test(hay)) return 'Meeting Notes';
  return 'Other';
}

function extractDates(text: string): string[] {
  const found = new Set<string>();
  const isoRegex = /\b(20\d{2}[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01]))\b/g;
  const dmyRegex = /\b((?:0?[1-9]|[12]\d|3[01])[-/](?:0?[1-9]|1[0-2])[-/](?:20\d{2}))\b/g;
  const monthRegex =
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+20\d{2})\b/gi;

  let m: RegExpExecArray | null;
  while ((m = isoRegex.exec(text)) !== null) found.add(m[1]);
  while ((m = dmyRegex.exec(text)) !== null) found.add(m[1]);
  while ((m = monthRegex.exec(text)) !== null) found.add(m[1]);
  return Array.from(found).slice(0, 10);
}

function extractExpiryDate(text: string): string | undefined {
  const regex =
    /\b(?:expir(?:y|es|ation)|valid\s+(?:until|thru|through))\s*[:\-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+20\d{2})/i;
  const match = regex.exec(text);
  return match?.[1];
}

function extractActionItems(text: string): string[] {
  const lines = text
    .split(/[\n.;]+/)
    .map((l) => l.trim().replace(/^[-*•\d.)]+\s*/, ''))
    .filter((l) => l.length >= 8 && l.length <= 120);

  const actionHits: string[] = [];
  for (const line of lines) {
    if (
      /\b(please|submit|renew|pay|send|attach|sign|review|bring|schedule|update|verify|follow up|complete|upload|need to)\b/i.test(
        line
      )
    ) {
      actionHits.push(line.charAt(0).toUpperCase() + line.slice(1));
      if (actionHits.length >= 5) break;
    }
  }
  return actionHits;
}

export function analyzeDocumentPayload(params: {
  filename: string;
  mimeType: string;
  base64Data?: string;
  plainText?: string;
  retainContent: boolean;
  ocrProviderConfigured: boolean;
}): DocumentAnalysisResult {
  const { filename, mimeType, base64Data, plainText, retainContent, ocrProviderConfigured } = params;
  const ext = path.extname(filename).toLowerCase();

  let extractedText = (plainText ?? '').trim();
  let ocrStatus: DocumentAnalysisResult['ocrStatus'] = 'extracted';
  let ocrNote = 'Text extracted locally. Please verify all fields against the original file.';

  if (!extractedText && base64Data) {
    const buffer = Buffer.from(base64Data, 'base64');
    if (mimeType.startsWith('text/') || ['.txt', '.md', '.csv', '.json', '.log'].includes(ext)) {
      extractedText = buffer.toString('utf8').slice(0, 12000).trim();
    } else if (ext === '.pdf' || mimeType === 'application/pdf') {
      const pdfText = extractBestEffortPdfText(buffer);
      if (pdfText.length >= 20) {
        extractedText = pdfText.slice(0, 12000);
        ocrStatus = 'partial_pdf';
        ocrNote =
          'Extracted uncompressed text streams from PDF. Compressed or scanned PDFs require a configured OCR/Vision provider for full extraction.';
      } else {
        ocrStatus = 'needs_ocr_provider';
        ocrNote = ocrProviderConfigured
          ? 'No plain text streams found in this PDF. Configure OCR endpoint or paste transcript to inspect.'
          : 'Scanned/compressed PDF detected. Configure a Vision/OCR provider in Settings (Security & Integrations) or paste the document text to extract dates and action items — SHIELD does not fabricate OCR output.';
      }
    } else if (mimeType.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      ocrStatus = 'needs_ocr_provider';
      ocrNote =
        'Image uploaded safely. Real OCR on images requires a Vision/OCR provider key in Settings (or pasting the text below) — SHIELD never guesses text from unreadable images.';
    }
  }

  const docType = classifyDocument(filename, extractedText);
  const extractedDates = extractedText ? extractDates(extractedText) : [];
  const expiryDate = extractedText ? extractExpiryDate(extractedText) : undefined;
  const actionItems = extractedText ? extractActionItems(extractedText) : [];
  const missingChecklist = [...(CHECKLIST_TEMPLATES[docType] ?? CHECKLIST_TEMPLATES.Other)];

  if (docType === 'ID / Passport Notice' && !expiryDate) {
    missingChecklist.unshift('Expiry date not detected — confirm manually from physical document');
  }
  if (docType === 'Invoice / Bill' && extractedDates.length === 0) {
    missingChecklist.unshift('Due date not detected — confirm manually');
  }

  const summary =
    extractedText.length > 0
      ? `Classified as ${docType}. Found ${extractedDates.length} date(s)${
          expiryDate ? ` (expiry: ${expiryDate})` : ''
        } and ${actionItems.length} possible action item(s). Pending user confirmation.`
      : `Classified by filename as ${docType}. ${ocrNote}`;

  return {
    docType,
    ocrStatus,
    ocrNote,
    extractedDates,
    expiryDate,
    actionItems,
    missingChecklist,
    summary,
    textSnippet: retainContent && extractedText ? extractedText.slice(0, 800) : undefined,
  };
}
