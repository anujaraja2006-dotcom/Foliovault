import type { FileCategory } from '../types';

export const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'pdf'] as const;
export const ALLOWED_PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'] as const;
export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_CUSTOM_NAME_LENGTH = 160;

export const FILE_INPUT_ACCEPT =
  '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/x-pdf',
]);

export interface FileValidationResult {
  valid: boolean;
  fileType?: FileCategory;
  extension?: string;
  reason?: string;
}

export function validateUploadFile(file: File): FileValidationResult {
  const parts = file.name.split('.');
  const ext = parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
  const mime = (file.type || '').toLowerCase();

  if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
    return {
      valid: false,
      reason: `".${ext || 'unknown'}" is not supported. Only JPG, JPEG, PNG, WEBP photos and PDF documents are allowed.`,
    };
  }

  if (mime && !ALLOWED_MIME_TYPES.has(mime)) {
    return {
      valid: false,
      reason: `Unsupported file type (${mime}). Only JPG, JPEG, PNG, WEBP photos and PDF documents are allowed.`,
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      reason: 'File is empty (0 bytes).',
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      reason: `Exceeds the 25 MB file size limit (${formatBytes(file.size)}).`,
    };
  }

  return {
    valid: true,
    fileType: ext === 'pdf' ? 'pdf' : 'photo',
    extension: ext,
  };
}

export function suggestCustomName(originalFilename: string): string {
  const withoutExt = originalFilename.replace(/\.[^/.]+$/, '');
  const normalized = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (normalized || 'Untitled file').slice(0, MAX_CUSTOM_NAME_LENGTH);
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function formatUploadDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

export function formatFullDateTime(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}
