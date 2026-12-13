import React, { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon } from 'lucide-react';
import { apiFetchFileBlob } from '../lib/api';
import {
  getCachedPdfThumbnail,
  renderPdfFirstPageThumbnail,
} from '../lib/pdfRenderer';
import type { ManagedFile } from '../types';

interface FileThumbnailProps {
  file: ManagedFile;
  compact?: boolean;
}

export function FileThumbnail({ file, compact = false }: FileThumbnailProps) {
  const [srcUrl, setSrcUrl] = useState<string | null>(() => {
    if (file.fileType === 'pdf') {
      return getCachedPdfThumbnail(file.id)?.dataUrl ?? null;
    }
    return null;
  });
  const [pdfPages, setPdfPages] = useState<number | null>(() => {
    if (file.fileType === 'pdf') {
      return getCachedPdfThumbnail(file.id)?.numPages ?? null;
    }
    return null;
  });
  const [loading, setLoading] = useState(!srcUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (file.fileType === 'pdf') {
      const cached = getCachedPdfThumbnail(file.id);
      if (cached) {
        setSrcUrl(cached.dataUrl);
        setPdfPages(cached.numPages);
        setLoading(false);
        setFailed(false);
        return;
      }
    }

    setLoading(true);
    setFailed(false);

    (async () => {
      try {
        const blob = await apiFetchFileBlob(file.id);
        if (!active) return;

        if (file.fileType === 'photo') {
          objectUrl = URL.createObjectURL(blob);
          setSrcUrl(objectUrl);
          setLoading(false);
        } else {
          const rendered = await renderPdfFirstPageThumbnail(
            blob,
            file.id,
            compact ? 140 : 420
          );
          if (!active) return;
          setSrcUrl(rendered.dataUrl);
          setPdfPages(rendered.numPages);
          setLoading(false);
        }
      } catch {
        if (active) {
          setFailed(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [file.id, file.fileType, compact]);

  if (compact) {
    if (file.fileType === 'photo') {
      return (
        <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center shrink-0">
          {loading ? (
            <div className="w-full h-full animate-pulse bg-slate-200 dark:bg-slate-700" />
          ) : srcUrl && !failed ? (
            <img
              src={srcUrl}
              alt={file.customName}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <ImageIcon className="w-4 h-4 text-slate-400" />
          )}
        </div>
      );
    }

    return (
      <div className="w-10 h-10 rounded-lg overflow-hidden bg-red-50 dark:bg-red-950/40 border border-red-200/70 dark:border-red-900/60 flex items-center justify-center shrink-0 relative">
        {srcUrl && !failed ? (
          <img
            src={srcUrl}
            alt={`${file.customName} PDF preview`}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover object-top"
          />
        ) : (
          <FileText className="w-4 h-4 text-red-600 dark:text-red-400" />
        )}
      </div>
    );
  }

  // Grid Card Thumbnail (4:3)
  if (file.fileType === 'photo') {
    return (
      <div className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
        {loading ? (
          <div className="w-full h-full animate-pulse bg-slate-200/70 dark:bg-slate-800" />
        ) : srcUrl && !failed ? (
          <img
            src={srcUrl}
            alt={file.customName}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400 dark:text-slate-500 p-4">
            <ImageIcon className="w-8 h-8" />
            <span className="text-xs text-center truncate max-w-full">
              {file.extension.toUpperCase()} Photo
            </span>
          </div>
        )}
      </div>
    );
  }

  // PDF Grid Card Preview: real first-page sheet + crisp PDF icon marker
  return (
    <div className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800/70 overflow-hidden flex items-center justify-center p-3">
      {loading ? (
        <div className="w-[68%] h-full rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 animate-pulse flex flex-col p-3 gap-2 shadow-xs">
          <div className="h-2 w-2/3 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-1.5 w-full rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-1.5 w-5/6 rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-1.5 w-4/5 rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : srcUrl && !failed ? (
        <div className="relative h-full w-auto max-w-[78%] rounded-md overflow-hidden bg-white shadow-sm border border-slate-200/90 dark:border-slate-700 transition-transform duration-200 ease-out group-hover:scale-[1.03]">
          <img
            src={srcUrl}
            alt={`${file.customName} page 1 preview`}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover object-top"
          />
        </div>
      ) : (
        <div className="w-[68%] h-full rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center gap-2 p-3 shadow-xs">
          <FileText className="w-9 h-9 text-red-600 dark:text-red-400" />
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            PDF Document
          </span>
        </div>
      )}

      {/* Subtle bottom-left PDF icon & page count */}
      <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200/90 dark:border-slate-700/90 shadow-xs text-[11px] font-medium text-slate-700 dark:text-slate-200">
        <FileText className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
        <span>PDF</span>
        {pdfPages !== null && (
          <span className="text-slate-400 dark:text-slate-500 font-mono tabular-nums">
            · {pdfPages}p
          </span>
        )}
      </div>
    </div>
  );
}
