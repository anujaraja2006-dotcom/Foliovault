import React, { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { MAX_CUSTOM_NAME_LENGTH } from '../lib/validation';
import type { ManagedFile } from '../types';

interface RenameModalProps {
  file: ManagedFile | null;
  onClose: () => void;
  onSave: (file: ManagedFile, newCustomName: string) => Promise<void>;
}

export function RenameModal({ file, onClose, onSave }: RenameModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (file) {
      setName(file.customName);
      setError(null);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
    }
  }, [file]);

  if (!file) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a custom file name.');
      return;
    }
    if (trimmed === file.customName) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(file, trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename file.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rename-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2
            id="rename-modal-title"
            className="font-display text-base font-semibold text-slate-900 dark:text-white"
          >
            Rename File
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close rename dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="rename-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Custom file name
            </label>
            <input
              ref={inputRef}
              id="rename-input"
              type="text"
              required
              maxLength={MAX_CUSTOM_NAME_LENGTH}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              className="w-full h-10 px-3.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Format: {file.extension.toUpperCase()} · Original: {file.originalName}
            </p>
          </div>

          {error && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>Save Name</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
