import { detectImageType, IMAGE_FILE_TYPES } from './image-type';

export type FileType = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'png' | 'jpeg' | 'webp';

/** How each accepted file type is stored: its file extension and the content type it is served with. */
export const FILE_TYPES: Record<FileType, { extension: string; contentType: string }> = {
  pdf: { extension: 'pdf', contentType: 'application/pdf' },
  docx: {
    extension: 'docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  xlsx: {
    extension: 'xlsx',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  pptx: {
    extension: 'pptx',
    contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  ...IMAGE_FILE_TYPES,
};

const ZIP_SIGNATURE = 'PK\x03\x04';
const OFFICE_PARTS: [string, FileType][] = [
  ['word/document.xml', 'docx'],
  ['xl/workbook.xml', 'xlsx'],
  ['ppt/presentation.xml', 'pptx'],
];

/**
 * Identifies a file by its bytes. Names and declared content types are never trusted. An Office file
 * is a zip holding [Content_Types].xml and the part that names its kind; the part names sit
 * uncompressed in the zip's headers.
 */
export function detectFileType(buf: Buffer): FileType | null {
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  if (buf.length >= 4 && buf.toString('latin1', 0, 4) === ZIP_SIGNATURE) {
    const text = buf.toString('latin1');
    if (!text.includes('[Content_Types].xml')) return null;
    for (const [part, type] of OFFICE_PARTS) {
      if (text.includes(part)) return type;
    }
    return null;
  }
  return detectImageType(buf);
}

const MAX_FILE_NAME = 255;

/**
 * The name a stored file is shown and downloaded under: the last path part of what the client sent,
 * without control characters, at most 255 characters with its extension kept.
 */
export function safeFileName(name: string | undefined, type: FileType): string {
  const extension = FILE_TYPES[type].extension;
  const parts = (name ?? '').split(/[/\\]/);
  const base = (parts[parts.length - 1] ?? '').replace(/\p{Cc}/gu, '').trim();
  if (!base) return `file.${extension}`;
  if (base.length <= MAX_FILE_NAME) return base;
  const dot = base.lastIndexOf('.');
  const suffix = dot > 0 && base.length - dot <= 16 ? base.slice(dot) : '';
  return base.slice(0, MAX_FILE_NAME - suffix.length) + suffix;
}
