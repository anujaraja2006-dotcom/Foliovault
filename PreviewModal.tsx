import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { apiFetchFileBlob } from '../lib/api';
import { loadPdfDocument } from '../lib/pdfRenderer';
import { formatBytes, formatFullDateTime } from '../lib/validation';
import type { ManagedFile } from '../types';

interface PreviewModalProps {
  file: ManagedFile | null;
  onClose: () => void;
  onRename: (file: ManagedFile) => void;
  onDownload: (file: ManagedFile) => void;
  onToggleFavorite: (file: ManagedFile) => void;
  onTrash: (file: ManagedFile) => void;
  onRestore: (file: ManagedFile) => void;
  onDeletePermanently: (file: ManagedFile) => void;
}

export function PreviewModal({
  file,
  onClose,
  onRename,
  onDownload,
  onToggleFavorite,
  onTrash,
  onRestore,
  onDeletePermanently,
}: PreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  // PDF viewer state
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [renderingPage, setRenderingPage] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);

  // Close on Escape
  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (file.fileType === 'pdf' && numPages > 1) {
        if (e.key === 'ArrowRight') {
          setPageNumber((p) => Math.min(numPages, p + 1));
        } else if (e.key === 'ArrowLeft') {
          setPageNumber((p) => Math.max(1, p - 1));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, numPages, onClose]);

  // Load file binary (Photo or PDF)
  useEffect(() => {
    if (!file) {
      setImageUrl(null);
      setPdfDoc(null);
      setNumPages(0);
      setPageNumber(1);
      setZoom(1);
      setError(null);
      return;
    }

    let active = true;
    let createdUrl: string | null = null;
    let loadedPdf: PDFDocumentProxy | null = null;

    setLoading(true);
    setError(null);
    setImageUrl(null);
    setPdfDoc(null);
    setPageNumber(1);
    setNumPages(0);
    setZoom(1);

    (async () => {
      try {
        const blob = await apiFetchFileBlob(file.id);
        if (!active) return;

        if (file.fileType === 'photo') {
          createdUrl = URL.createObjectURL(blob);
          setImageUrl(createdUrl);
          setLoading(false);
        } else {
          loadedPdf = await loadPdfDocument(blob);
          if (!active) {
            await loadedPdf.cleanup();
            return;
          }
          setPdfDoc(loadedPdf);
          setNumPages(loadedPdf.numPages);
          setPageNumber(1);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to preview file.');
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
      if (loadedPdf) {
        loadedPdf.cleanup().catch(() => {});
      }
    };
  }, [file?.id, file?.fileType]);

  // Render active PDF page onto canvas whenever pageNumber or zoom changes
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;

    let cancelled = false;
    setRenderingPage(true);

    (async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseScale = 1.35 * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: baseScale * dpr });
        const displayViewport = page.getViewport({ scale: baseScale });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.width = `${Math.floor(displayViewport.width)}px`;
        canvas.style.height = `${Math.floor(displayViewport.height)}px`;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) {
          setRenderingPage(false);
        }
      } catch (err: unknown) {
        const isCancel =
          err instanceof Error && err.name === 'RenderingCancelledException';
        if (!cancelled && !isCancel) {
          setRenderingPage(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, zoom]);

  if (!file) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/85 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-file-title"
    >
      {/* Top Preview Bar */}
      <header className="h-16 px-4 sm:px-6 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center shrink-0">
            {file.fileType === 'pdf' ? (
              <FileText className="w-4 h-4 text-red-400" />
            ) : (
              <ImageIcon className="w-4 h-4 text-blue-400" />
            )}
          </div>
          <div className="min-w-0">
            <h2
              id="preview-file-title"
              className="font-display text-sm sm:text-base font-semibold text-white truncate"
            >
              {file.customName}
            </h2>
            <p className="text-xs text-slate-400 font-mono tabular-nums truncate">
              {file.extension.toUpperCase()} · {formatBytes(file.sizeBytes)} · Uploaded{' '}
              {formatFullDateTime(file.createdAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!file.isTrashed && (
            <>
              <button
                type="button"
                onClick={() => onToggleFavorite(file)}
                title={file.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                aria-label={file.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  file.isFavorite
                    ? 'text-amber-400 bg-amber-500/15 hover:bg-amber-500/25'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Star className="w-4 h-4" fill={file.isFavorite ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                onClick={() => onRename(file)}
                title="Rename file"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Rename</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onDownload(file)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Download</span>
          </button>

          {file.isTrashed ? (
            <>
              <button
                type="button"
                onClick={() => onRestore(file)}
                title="Restore file"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-blue-300 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Restore</span>
              </button>
              <button
                type="button"
                onClick={() => onDeletePermanently(file)}
                title="Delete permanently"
                aria-label="Delete permanently"
                className="p-2 rounded-lg text-slate-300 hover:text-red-400 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onTrash(file)}
              title="Move to trash"
              aria-label="Move to trash"
              className="p-2 rounded-lg text-slate-300 hover:text-red-400 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <div className="w-px h-5 bg-slate-800 mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Viewport Canvas */}
      <div className="flex-1 overflow-auto flex items-center justify-center p-4 sm:p-8">
        {loading ? (
          <div className="flex flex-col items-center gap-3 text-slate-300">
            <Loader2 className="w-7 h-7 animate-spin text-blue-400" />
            <span className="text-sm">Loading preview...</span>
          </div>
        ) : error ? (
          <div className="max-w-sm text-center space-y-3 bg-slate-900 border border-slate-800 rounded-xl p-6">
            <p className="text-sm font-medium text-white">Preview unavailable</p>
            <p className="text-xs text-slate-400">{error}</p>
            <button
              type="button"
              onClick={() => onDownload(file)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download file instead</span>
            </button>
          </div>
        ) : file.fileType === 'photo' && imageUrl ? (
          <div className="flex items-center justify-center min-h-full min-w-full">
            <img
              src={imageUrl}
              alt={file.customName}
              referrerPolicy="no-referrer"
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
              }}
              className="max-h-[76vh] max-w-[90vw] object-contain rounded-lg shadow-2xl transition-transform duration-150"
            />
          </div>
        ) : file.fileType === 'pdf' && pdfDoc ? (
          <div className="relative flex flex-col items-center my-auto">
            <div className="relative bg-white rounded-lg shadow-2xl overflow-hidden">
              <canvas ref={canvasRef} className="block" />
              {renderingPage && (
                <div className="absolute inset-0 bg-white/50 flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom Controls Bar (Zoom + PDF Pagination) */}
      <footer className="h-14 px-4 sm:px-6 bg-slate-900/95 border-t border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="text-xs text-slate-400 truncate hidden sm:block">
          Original file: <span className="text-slate-300">{file.originalName}</span>
        </div>

        <div className="flex items-center gap-3 mx-auto sm:mx-0">
          {file.fileType === 'pdf' && numPages > 0 && (
            <div className="flex items-center gap-1.5 bg-slate-800/90 rounded-lg px-2 py-1">
              <button
                type="button"
                disabled={pageNumber <= 1}
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums text-slate-200 px-1.5 whitespace-nowrap">
                Page {pageNumber} / {numPages}
              </span>
              <button
                type="button"
                disabled={pageNumber >= numPages}
                onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
                aria-label="Next page"
                className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 bg-slate-800/90 rounded-lg px-2 py-1">
            <button
              type="button"
              disabled={zoom <= 0.5}
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="text-xs font-mono tabular-nums text-slate-200 px-1.5 hover:text-white cursor-pointer"
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              disabled={zoom >= 2.5}
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in"
              className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
