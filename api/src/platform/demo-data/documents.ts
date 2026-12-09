/**
 * Deterministic demo document library: folders, documents and their versions. Pure (no I/O, no
 * clock); the files themselves are small one-page PDFs made by samplePdf.
 */

import { mulberry32 } from './people';

export interface SeedFolder {
  name: string;
  /** Null for a top-level folder. Parents come before their subfolders. */
  parentName: string | null;
  /** Only on a top-level folder; subfolders take their parent's. Null: everyone sees it. */
  departmentSlug: string | null;
}

export interface SeedDocumentVersion {
  fileName: string;
  createdAt: Date;
}

export interface SeedDocument {
  title: string;
  description: string;
  folderName: string;
  /** Oldest first. */
  versions: SeedDocumentVersion[];
}

export interface SeedDocuments {
  folders: SeedFolder[];
  documents: SeedDocument[];
}

const DAY_MS = 86_400_000;

const FOLDERS: SeedFolder[] = [
  { name: 'Policies', parentName: null, departmentSlug: null },
  { name: 'HR policies', parentName: 'Policies', departmentSlug: null },
  { name: 'IT guides', parentName: null, departmentSlug: 'it-services' },
  { name: 'People & Culture forms', parentName: null, departmentSlug: 'people-culture' },
];

const DOCUMENTS: { title: string; description: string; folderName: string; versions: number }[] = [
  {
    title: 'Code of conduct',
    description: 'How we work with patients, visitors and each other.',
    folderName: 'Policies',
    versions: 1,
  },
  {
    title: 'Leave policy',
    description: 'Annual, sick, casual and study leave, and how to request it.',
    folderName: 'HR policies',
    versions: 2,
  },
  {
    title: 'Remote working policy',
    description: 'Who can work remotely, and what equipment is provided.',
    folderName: 'HR policies',
    versions: 1,
  },
  {
    title: 'Setting up the VPN',
    description: 'Connecting to the hospital network from home, step by step.',
    folderName: 'IT guides',
    versions: 1,
  },
  {
    title: 'Passwords and multi-factor sign-in',
    description: 'Choosing a strong password and setting up the authenticator app.',
    folderName: 'IT guides',
    versions: 1,
  },
  {
    title: 'Expense claim form',
    description: 'Fill in and attach receipts for travel and training expenses.',
    folderName: 'People & Culture forms',
    versions: 1,
  },
];

const fileNameOf = (title: string, version: number): string =>
  `${title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}${version > 1 ? `-v${String(version)}` : ''}.pdf`;

/** The demo folders and six documents (one with two versions), dated in the last 90 days. */
export function generateDocuments(seed: number, now: Date): SeedDocuments {
  const rand = mulberry32(seed ^ 0xd0c5);
  const int = (n: number): number => Math.floor(rand() * n);
  const nowMs = now.getTime();
  const documents = DOCUMENTS.map((d) => {
    let at = nowMs - (30 + int(60)) * DAY_MS;
    const versions: SeedDocumentVersion[] = [];
    for (let v = 1; v <= d.versions; v += 1) {
      versions.push({ fileName: fileNameOf(d.title, v), createdAt: new Date(at) });
      at = Math.min(at + (5 + int(20)) * DAY_MS, nowMs);
    }
    return { title: d.title, description: d.description, folderName: d.folderName, versions };
  });
  return { folders: FOLDERS.map((f) => ({ ...f })), documents };
}

/** Text safe inside a PDF string literal: printable ASCII with \, ( and ) escaped. */
function pdfText(text: string): string {
  return text
    .slice(0, 120)
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/[\\()]/g, (c) => `\\${c}`);
}

/** A valid one-page PDF showing the title, well under 2 KB. */
export function samplePdf(title: string): Buffer {
  const content =
    `BT /F1 18 Tf 72 770 Td (${pdfText(title)}) Tj ET\n` +
    'BT /F1 11 Tf 72 740 Td (A sample document in the StaffHub demo workspace.) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${String(Buffer.byteLength(content, 'latin1'))} >>\nstream\n${content}endstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${String(i + 1)} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\n`;
  out += `startxref\n${String(xrefAt)}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
