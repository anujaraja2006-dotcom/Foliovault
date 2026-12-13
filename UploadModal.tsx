import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiUploadFile } from '../lib/api';
import { renderPdfFirstPageThumbnail } from '../lib/pdfRenderer';
import {
  FILE_INPUT_ACCEPT,
  formatBytes,
  MAX_CUSTOM_NAME_LENGTH,
  suggestCustomName,
  validateUploadFile,
} from '../lib/validation';
import type { FileCategory, ManagedFile } from '../types';

interface QueuedItem {
  id: string;
  file: File;
  fileType: FileCategory;
  extension: string;
  customName: string;
  previewUrl: string | null;
  isObjectUrl: boolean;
  status: 'ready' | 'uploading' | 'done' | 'error';
  progress: number;
  errorMessage?: string;
}

interface RejectedFileNotice {
  name: string;
  reason: string;
}

interface UploadModalProps {
  open: boolean;
  initialFiles?: File[];
  onClose: () => void;
  onUploaded: (files: ManagedFile[]) => void;
}

export function UploadModal({
  open,
  initialFiles,
  onClose,
  onUploaded,
}: UploadModalProps) {
  const [queue, setQueue] = useState<QueuedItem[]>([]);
  const [rejected, setRejected] = useState<RejectedFileNotice[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const processedInitialRef = useRef<File[] | undefined>(undefined);

  const addFilesToQueue = useCallback((incoming: FileList | File[]) => {
    const fileArray = Array.from(incoming);
    if (fileArray.length === 0) return;

    const nextRejected: RejectedFileNotice[] = [];
    const nextItems: QueuedItem[] = [];

    for (const file of fileArray) {
      const check = validateUploadFile(file);
      if (!check.valid || !check.fileType || !check.extension) {
        nextRejected.push({
          name: file.name,
          reason: check.reason || 'Unsupported file format.',
        });
        continue;
      }

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const isPhoto = check.fileType === 'photo';
      const previewUrl = isPhoto ? URL.createObjectURL(file) : null;

      nextItems.push({
        id,
        file,
        fileType: check.fileType,
        extension: check.extension,
        customName: suggestCustomName(file.name),
        previewUrl,
        isObjectUrl: isPhoto,
        status: 'ready',
        progress: 0,
      });

      // Generate live page 1 preview for queued PDFs asynchronously
      if (!isPhoto) {
        renderPdfFirstPageThumbnail(file, undefined, 160)
          .then((result) => {
            setQueue((prev) =>
              prev.map((item) =>
                item.id === id ? { ...item, previewUrl: result.dataUrl } : item
              )
            );
          })
          .catch(() => {
            // Fallback PDF icon remains visible
          });
      }
    }

    if (nextRejected.length > 0) {
      setRejected((prev) => [...nextRejected, ...prev].slice(0, 8));
    }

    if (nextItems.length > 0) {
      setQueue((prev) => [...prev, ...nextItems]);
    }
  }, []);

  // Process files dropped directly on the dashboard canvas
  useEffect(() => {
    if (open && initialFiles && initialFiles.length > 0 && processedInitialRef.current !== initialFiles) {
      processedInitialRef.current = initialFiles;
      addFilesToQueue(initialFiles);
    }
  }, [open, initialFiles, addFilesToQueue]);

  // Clean up object URLs when modal closes
  useEffect(() => {
    if (!open) {
      setQueue((prev) => {
        for (const item of prev) {
          if (item.isObjectUrl && item.previewUrl) {
            URL.revokeObjectURL(item.previewUrl);
          }
        }
        return [];
      });
      setRejected([]);
      setDragActive(false);
      processedInitialRef.current = undefined;
    }
  }, [open]);

  if (!open) return null;

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.isObjectUrl && target.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const updateCustomName = (id: string, value: string) => {
    setQueue((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, customName: value, errorMessage: undefined } : item
      )
    );
  };

  const pendingItems = queue.filter((i) => i.status === 'ready' || i.status === 'error');
  const hasEmptyName = pendingItems.some((i) => i.customName.trim().length === 0);

  const handleUploadAll = async () => {
    if (uploading || pendingItems.length === 0) return;

    if (hasEmptyName) {
      setQueue((prev) =>
        prev.map((item) =>
          (item.status === 'ready' || item.status === 'error') &&
          item.customName.trim().length === 0
            ? { ...item, errorMessage: 'Please enter a custom name.' }
            : item
        )
      );
      return;
    }

    setUploading(true);
    const uploadedFiles: ManagedFile[] = [];

    for (const item of pendingItems) {
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: 'uploading', progress: 5, errorMessage: undefined }
            : q
        )
      );

      try {
        const saved = await apiUploadFile(
          item.file,
          item.customName.trim(),
          (pct) => {
            setQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
            );
          }
        );
        uploadedFiles.push(saved);
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'done', progress: 100 } : q
          )
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed.';
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? { ...q, status: 'error', progress: 0, errorMessage: message }
              : q
          )
        );
      }
    }

    setUploading(false);

    if (uploadedFiles.length > 0) {
      onUploaded(uploadedFiles);
      // Close automatically if every item succeeded
      const allSucceeded = uploadedFiles.length === pendingItems.length;
      if (allSucceeded) {
        window.setTimeout(() => {
          onClose();
        }, 450);
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (!uploading && e.dataTransfer.files?.length) {
      addFilesToQueue(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="upload-modal-title"
              className="font-display text-lg font-semibold text-slate-900 dark:text-white"
            >
              Upload Photos &amp; PDFs
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Accepted formats: JPG, JPEG, PNG, WEBP, and PDF (up to 25 MB each).
            </p>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            aria-label="Close upload dialog"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setDragActive(false);
            }}
            onDrop={handleDrop}
            onClick={() => !uploading && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`rounded-xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors cursor-pointer ${
              dragActive
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/10'
                : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500/70 bg-slate-50/70 dark:bg-slate-900/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={FILE_INPUT_ACCEPT}
              onChange={(e) => {
                if (e.target.files) {
                  addFilesToQueue(e.target.files);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />
            <div className="mx-auto w-11 h-11 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3">
              <Upload className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Drop photos or PDF files here, or{' '}
              <span className="text-blue-600 dark:text-blue-400 underline underline-offset-2">
                browse your device
              </span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
              Multiple files supported · Only JPG, JPEG, PNG, WEBP, and PDF allowed
            </p>
          </div>

          {/* Rejected Files Warning */}
          {rejected.length > 0 && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {rejected.length === 1
                      ? '1 unsupported file was rejected'
                      : `${rejected.length} unsupported files were rejected`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setRejected([])}
                  className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <ul className="space-y-1 text-xs text-red-700/90 dark:text-red-300/90">
                {rejected.map((item, idx) => (
                  <li key={`${item.name}-${idx}`} className="truncate">
                    <span className="font-medium">{item.name}</span> — {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Upload Queue with Previews & Mandatory Custom Naming */}
          {queue.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Files ready to name &amp; upload ({queue.length})
                </h3>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => {
                      for (const item of queue) {
                        if (item.isObjectUrl && item.previewUrl) {
                          URL.revokeObjectURL(item.previewUrl);
                        }
                      }
                      setQueue([]);
                    }}
                    className="text-xs text-slate-500 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                  >
                    Clear list
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900/60">
                {queue.map((item) => (
                  <div key={item.id} className="p-3.5 flex items-start gap-3.5">
                    {/* File Preview */}
                    <div className="w-16 h-16 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt={item.customName || item.file.name}
                          className="w-full h-full object-cover object-top"
                        />
                      ) : item.fileType === 'pdf' ? (
                        <FileText className="w-6 h-6 text-red-600 dark:text-red-400" />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-slate-400" />
                      )}
                    </div>

                    {/* Custom Name Input & Progress */}
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`custom-name-${item.id}`}
                          className="text-[11px] font-medium text-slate-600 dark:text-slate-400"
                        >
                          Custom file name <span className="text-red-500">*</span>
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          {item.extension.toUpperCase()} · {formatBytes(item.file.size)}
                        </span>
                      </div>

                      <input
                        id={`custom-name-${item.id}`}
                        type="text"
                        required
                        maxLength={MAX_CUSTOM_NAME_LENGTH}
                        disabled={item.status === 'uploading' || item.status === 'done'}
                        value={item.customName}
                        onChange={(e) => updateCustomName(item.id, e.target.value)}
                        placeholder="Enter a clear custom name..."
                        className={`w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-950 border text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:opacity-60 transition-colors ${
                          item.errorMessage
                            ? 'border-red-400 dark:border-red-500'
                            : 'border-slate-300 dark:border-slate-700 focus:border-blue-600'
                        }`}
                      />

                      {/* Status & Real Upload Progress Bar */}
                      {item.status === 'uploading' && (
                        <div className="space-y-1 pt-0.5">
                          <div className="flex items-center justify-between text-[11px] text-blue-600 dark:text-blue-400 font-mono tabular-nums">
                            <span className="inline-flex items-center gap-1.5">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Uploading...
                            </span>
                            <span>{item.progress}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-150"
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {item.status === 'done' && (
                        <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Saved to library</span>
                        </div>
                      )}

                      {item.errorMessage && (
                        <p className="text-xs text-red-600 dark:text-red-400">
                          {item.errorMessage}
                        </p>
                      )}
                    </div>

                    {/* Remove button */}
                    {item.status !== 'uploading' && item.status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        aria-label={`Remove ${item.file.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 mt-5"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/50 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {pendingItems.length > 0
              ? `${pendingItems.length} file${pendingItems.length === 1 ? '' : 's'} queued`
              : 'Select photos or PDFs to upload'}
          </span>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={uploading}
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={uploading || pendingItems.length === 0}
              onClick={handleUploadAll}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Uploading...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>
                    Upload {pendingItems.length > 1 ? `${pendingItems.length} Files` : 'File'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
