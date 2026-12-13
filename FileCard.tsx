import React from 'react';
import {
  Download,
  Eye,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import { formatBytes, formatUploadDate } from '../lib/validation';
import type { ManagedFile } from '../types';
import { FileThumbnail } from './FileThumbnail';

interface FileCardProps {
  file: ManagedFile;
  onPreview: (file: ManagedFile) => void;
  onRename: (file: ManagedFile) => void;
  onDownload: (file: ManagedFile) => void;
  onToggleFavorite: (file: ManagedFile) => void;
  onTrash: (file: ManagedFile) => void;
  onRestore: (file: ManagedFile) => void;
  onDeletePermanently: (file: ManagedFile) => void;
}

export function FileCard({
  file,
  onPreview,
  onRename,
  onDownload,
  onToggleFavorite,
  onTrash,
  onRestore,
  onDeletePermanently,
}: FileCardProps) {
  return (
    <article className="group flex flex-col rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors overflow-hidden">
      {/* Clickable preview surface */}
      <div className="relative">
        <button
          type="button"
          onClick={() => onPreview(file)}
          aria-label={`Preview ${file.customName}`}
          className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 cursor-pointer"
        >
          <FileThumbnail file={file} />
        </button>

        {/* Favorite button on active files */}
        {!file.isTrashed && (
          <button
            type="button"
            onClick={() => onToggleFavorite(file)}
            aria-label={file.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            title={file.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            className={`absolute top-2.5 right-2.5 p-1.5 rounded-lg border transition-colors cursor-pointer ${
              file.isFavorite
                ? 'bg-white/95 dark:bg-slate-900/95 border-amber-200 dark:border-amber-800/70 text-amber-500 shadow-xs'
                : 'bg-white/85 dark:bg-slate-900/85 border-slate-200/80 dark:border-slate-700/80 text-slate-400 hover:text-amber-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
            }`}
          >
            <Star
              className="w-4 h-4"
              fill={file.isFavorite ? 'currentColor' : 'none'}
            />
          </button>
        )}
      </div>

      {/* Custom name & clean unboxed metadata */}
      <div className="px-3.5 pt-3 pb-2.5 flex-1 flex flex-col justify-between gap-1">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onPreview(file)}
            title={file.customName}
            className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors truncate cursor-pointer"
          >
            {file.customName}
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
          <span>{file.extension.toUpperCase()}</span>
          <span aria-hidden="true">·</span>
          <span>{formatBytes(file.sizeBytes)}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{formatUploadDate(file.createdAt)}</span>
        </div>
      </div>

      {/* Action bar */}
      <div className="px-2.5 py-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-1">
        {file.isTrashed ? (
          <>
            <button
              type="button"
              onClick={() => onRestore(file)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore</span>
            </button>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onPreview(file)}
                title="Preview"
                aria-label={`Preview ${file.customName}`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Eye className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onDeletePermanently(file)}
                title="Delete permanently"
                aria-label={`Delete ${file.customName} permanently`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onPreview(file)}
              className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onRename(file)}
                title="Rename file"
                aria-label={`Rename ${file.customName}`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDownload(file)}
                title="Download file"
                aria-label={`Download ${file.customName}`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onTrash(file)}
                title="Move to trash"
                aria-label={`Move ${file.customName} to trash`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
