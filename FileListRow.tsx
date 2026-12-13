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

interface FileListRowProps {
  file: ManagedFile;
  onPreview: (file: ManagedFile) => void;
  onRename: (file: ManagedFile) => void;
  onDownload: (file: ManagedFile) => void;
  onToggleFavorite: (file: ManagedFile) => void;
  onTrash: (file: ManagedFile) => void;
  onRestore: (file: ManagedFile) => void;
  onDeletePermanently: (file: ManagedFile) => void;
}

export function FileListRow({
  file,
  onPreview,
  onRename,
  onDownload,
  onToggleFavorite,
  onTrash,
  onRestore,
  onDeletePermanently,
}: FileListRowProps) {
  return (
    <tr className="group border-b border-slate-100 dark:border-slate-800/80 last:border-b-0 hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors">
      <td className="py-2.5 pl-4 pr-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onPreview(file)}
            className="shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg"
            aria-label={`Preview ${file.customName}`}
          >
            <FileThumbnail file={file} compact />
          </button>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onPreview(file)}
              className="block text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors truncate max-w-full cursor-pointer"
              title={file.customName}
            >
              {file.customName}
            </button>
            <p className="text-xs text-slate-400 dark:text-slate-500 truncate">
              {file.originalName}
            </p>
          </div>
        </div>
      </td>

      <td className="py-2.5 px-3 text-xs font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap hidden sm:table-cell">
        {file.fileType === 'pdf' ? 'PDF' : file.extension.toUpperCase()}
      </td>

      <td className="py-2.5 px-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 text-right whitespace-nowrap hidden md:table-cell">
        {formatBytes(file.sizeBytes)}
      </td>

      <td className="py-2.5 px-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 text-right whitespace-nowrap hidden sm:table-cell">
        {formatUploadDate(file.createdAt)}
      </td>

      <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
        <div className="inline-flex items-center justify-end gap-0.5">
          {!file.isTrashed && (
            <button
              type="button"
              onClick={() => onToggleFavorite(file)}
              title={file.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              aria-label={file.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                file.isFavorite
                  ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                  : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Star className="w-4 h-4" fill={file.isFavorite ? 'currentColor' : 'none'} />
            </button>
          )}

          <button
            type="button"
            onClick={() => onPreview(file)}
            title="Preview"
            aria-label={`Preview ${file.customName}`}
            className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Eye className="w-4 h-4" />
          </button>

          {file.isTrashed ? (
            <>
              <button
                type="button"
                onClick={() => onRestore(file)}
                title="Restore file"
                aria-label={`Restore ${file.customName}`}
                className="p-1.5 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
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
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onRename(file)}
                title="Rename"
                aria-label={`Rename ${file.customName}`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onDownload(file)}
                title="Download"
                aria-label={`Download ${file.customName}`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onTrash(file)}
                title="Move to trash"
                aria-label={`Move ${file.customName} to trash`}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}
