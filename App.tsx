import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpDown,
  CheckCircle2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Menu,
  Search,
  Star,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { ConfirmDialog } from './components/ConfirmDialog';
import { FileCard } from './components/FileCard';
import { FileListRow } from './components/FileListRow';
import { PreviewModal } from './components/PreviewModal';
import { RenameModal } from './components/RenameModal';
import { Sidebar } from './components/Sidebar';
import { UploadModal } from './components/UploadModal';
import { useTheme } from './hooks/useTheme';
import {
  apiDeleteFilePermanently,
  apiDownloadFile,
  apiEmptyTrash,
  apiFetchMe,
  apiListFiles,
  apiLogout,
  apiUpdateFile,
  clearBlobCache,
  evictBlobFromCache,
} from './lib/api';
import { clearPdfThumbnailCache } from './lib/pdfRenderer';
import { formatBytes } from './lib/validation';
import type {
  LayoutMode,
  LibraryStats,
  ManagedFile,
  SidebarView,
  SortField,
  SortOrder,
  TypeFilter,
  User,
} from './types';

const INITIAL_STATS: LibraryStats = {
  totalActive: 0,
  photoCount: 0,
  pdfCount: 0,
  favoriteCount: 0,
  trashCount: 0,
  totalBytes: 0,
  photoBytes: 0,
  pdfBytes: 0,
};

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
}

export default function App() {
  const { theme, toggleTheme } = useTheme();

  // Authentication state
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  // Navigation, search, filter, sort, layout state
  const [activeView, setActiveView] = useState<SidebarView>('dashboard');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('date');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grid');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Data state
  const [files, setFiles] = useState<ManagedFile[]>([]);
  const [stats, setStats] = useState<LibraryStats>(INITIAL_STATS);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modals & Drag-Drop state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[] | undefined>(undefined);
  const [globalDragOver, setGlobalDragOver] = useState(false);
  const [previewFile, setPreviewFile] = useState<ManagedFile | null>(null);
  const [renameTarget, setRenameTarget] = useState<ManagedFile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ManagedFile | null>(null);
  const [emptyTrashConfirm, setEmptyTrashConfirm] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3400);
  }, []);

  // Verify existing session on mount
  useEffect(() => {
    let active = true;
    apiFetchMe()
      .then((u) => {
        if (active) setUser(u);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Keyboard shortcut `/` to focus top search bar
  useEffect(() => {
    if (!user) return;
    const handleKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        !uploadOpen &&
        !renameTarget &&
        !previewFile
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [user, uploadOpen, renameTarget, previewFile]);

  // Fetch files for the current view & sort (instant client-side filtering also runs on searchQuery)
  const effectiveTypeFilter: TypeFilter =
    activeView === 'photos'
      ? 'photo'
      : activeView === 'pdfs'
        ? 'pdf'
        : typeFilter;

  const fetchLibrary = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setLoadingFiles(true);
      setLoadError(null);
      try {
        const res = await apiListFiles({
          view: activeView,
          type: effectiveTypeFilter,
          search: '',
          sortBy,
          sortOrder,
        });
        setFiles(res.files);
        setStats(res.stats);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load files.';
        setLoadError(msg);
      } finally {
        if (!silent) setLoadingFiles(false);
      }
    },
    [user, activeView, effectiveTypeFilter, sortBy, sortOrder]
  );

  useEffect(() => {
    if (user) {
      fetchLibrary();
    }
  }, [user, fetchLibrary]);

  // Instant as-you-type search by custom file name + client-side sort guarantee
  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? files.filter((f) => f.customName.toLowerCase().includes(q))
      : files;

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'name') {
        const cmp = a.customName.localeCompare(b.customName, undefined, {
          sensitivity: 'base',
        });
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortOrder === 'asc' ? diff : -diff;
    });

    return sorted;
  }, [files, searchQuery, sortBy, sortOrder]);

  // Global drag-and-drop onto workspace
  const handleWindowDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setGlobalDragOver(true);
  };

  const handleWindowDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setGlobalDragOver(false);
    }
  };

  const handleWindowDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.files?.length) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setGlobalDragOver(false);
    if (!uploadOpen) {
      setDroppedFiles(Array.from(e.dataTransfer.files));
      setUploadOpen(true);
    }
  };

  // File Actions
  const handleSelectView = (view: SidebarView) => {
    setActiveView(view);
    if (view === 'photos' || view === 'pdfs') {
      setTypeFilter('all');
    }
  };

  const handleLogout = async () => {
    await apiLogout();
    clearBlobCache();
    clearPdfThumbnailCache();
    setUser(null);
    setFiles([]);
    setStats(INITIAL_STATS);
    setSearchQuery('');
    setActiveView('dashboard');
  };

  const handleUploaded = (uploaded: ManagedFile[]) => {
    fetchLibrary(true);
    showToast(
      uploaded.length === 1
        ? `Uploaded "${uploaded[0].customName}".`
        : `Uploaded ${uploaded.length} files to your library.`
    );
  };

  const handleRenameSave = async (file: ManagedFile, newName: string) => {
    const updated = await apiUpdateFile(file.id, { customName: newName });
    setFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
    setPreviewFile((curr) => (curr?.id === updated.id ? updated : curr));
    showToast(`Renamed to "${updated.customName}".`);
  };

  const handleToggleFavorite = async (file: ManagedFile) => {
    const nextFav = !file.isFavorite;
    // Optimistic update
    setFiles((prev) =>
      prev
        .map((f) => (f.id === file.id ? { ...f, isFavorite: nextFav } : f))
        .filter((f) => (activeView === 'favorites' ? f.isFavorite : true))
    );
    setPreviewFile((curr) =>
      curr?.id === file.id ? { ...curr, isFavorite: nextFav } : curr
    );

    try {
      await apiUpdateFile(file.id, { isFavorite: nextFav });
      fetchLibrary(true);
    } catch (err) {
      fetchLibrary(true);
      showToast(
        err instanceof Error ? err.message : 'Could not update favorite.',
        'error'
      );
    }
  };

  const handleMoveToTrash = async (file: ManagedFile) => {
    try {
      await apiUpdateFile(file.id, { isTrashed: true });
      if (previewFile?.id === file.id) setPreviewFile(null);
      await fetchLibrary(true);
      showToast(`Moved "${file.customName}" to Trash.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not move file to Trash.',
        'error'
      );
    }
  };

  const handleRestore = async (file: ManagedFile) => {
    try {
      await apiUpdateFile(file.id, { isTrashed: false });
      if (previewFile?.id === file.id) setPreviewFile(null);
      await fetchLibrary(true);
      showToast(`Restored "${file.customName}".`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not restore file.',
        'error'
      );
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!deleteTarget) return;
    setConfirmBusy(true);
    try {
      await apiDeleteFilePermanently(deleteTarget.id);
      evictBlobFromCache(deleteTarget.id);
      if (previewFile?.id === deleteTarget.id) setPreviewFile(null);
      const deletedName = deleteTarget.customName;
      setDeleteTarget(null);
      await fetchLibrary(true);
      showToast(`Permanently deleted "${deletedName}".`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not delete file.',
        'error'
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleConfirmEmptyTrash = async () => {
    setConfirmBusy(true);
    try {
      const { deletedCount } = await apiEmptyTrash();
      clearBlobCache();
      setEmptyTrashConfirm(false);
      await fetchLibrary(true);
      showToast(
        deletedCount === 1
          ? 'Permanently deleted 1 file from Trash.'
          : `Permanently deleted ${deletedCount} files from Trash.`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not empty Trash.',
        'error'
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleDownload = async (file: ManagedFile) => {
    try {
      await apiDownloadFile(file);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Download failed.',
        'error'
      );
    }
  };

  // Initial auth loading screen
  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
          <span className="text-sm font-medium">Loading your workspace...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated view
  if (!user) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={(loggedInUser) => {
          setUser(loggedInUser);
        }}
      />
    );
  }

  const viewMeta: Record<
    SidebarView,
    { title: string; subtitle: string; emptyTitle: string; emptyHint: string }
  > = {
    dashboard: {
      title: 'Dashboard',
      subtitle: 'Overview of your photos, PDF documents, and recent uploads.',
      emptyTitle: 'Your vault is ready for your first file',
      emptyHint:
        'Upload JPG, JPEG, PNG, or WEBP photos and PDF documents, give each one a custom name, and search them instantly.',
    },
    all: {
      title: 'All Files',
      subtitle: 'Every photo and PDF saved in your library.',
      emptyTitle: 'No files uploaded yet',
      emptyHint: 'Upload photos or PDF documents to start building your library.',
    },
    photos: {
      title: 'Photos',
      subtitle: 'JPG, JPEG, PNG, and WEBP image library.',
      emptyTitle: 'No photos yet',
      emptyHint: 'Upload JPG, JPEG, PNG, or WEBP images to view thumbnails here.',
    },
    pdfs: {
      title: 'PDF Documents',
      subtitle: 'All uploaded PDF documents with instant page previews.',
      emptyTitle: 'No PDF documents yet',
      emptyHint: 'Upload PDF files to preview, search, and manage them here.',
    },
    favorites: {
      title: 'Favorites',
      subtitle: 'Starred photos and PDFs for quick access.',
      emptyTitle: 'No favorites yet',
      emptyHint: 'Click the star icon on any photo or PDF to pin it to Favorites.',
    },
    trash: {
      title: 'Trash',
      subtitle: 'Deleted items stay here until you restore or permanently remove them.',
      emptyTitle: 'Trash is empty',
      emptyHint: 'Files you move to Trash will appear here.',
    },
  };

  const currentMeta = viewMeta[activeView];
  const showTypeFilterButtons =
    activeView === 'dashboard' ||
    activeView === 'all' ||
    activeView === 'favorites' ||
    activeView === 'trash';

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div
      className="min-h-screen flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100"
      onDragEnter={handleWindowDragEnter}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
    >
      {/* Left Workspace Sidebar */}
      <Sidebar
        user={user}
        activeView={activeView}
        stats={stats}
        theme={theme}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSelectView={handleSelectView}
        onOpenUpload={() => {
          setDroppedFiles(undefined);
          setUploadOpen(true);
        }}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Top Bar with Prominent Live Search & Upload CTA */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800/90 flex items-center justify-between gap-3 sm:gap-5">
          {/* Mobile sidebar button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Powerful Live Search Bar */}
          <div className="flex-1 max-w-2xl relative">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search photos and PDFs by custom name..."
              aria-label="Search files by custom name"
              className="w-full h-10 pl-10 pr-16 rounded-lg bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 dark:focus:border-blue-500 transition-colors [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[11px] font-mono text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-800 pointer-events-none">
                /
              </kbd>
            )}
          </div>

          {/* Primary Top Action */}
          <button
            type="button"
            onClick={() => {
              setDroppedFiles(undefined);
              setUploadOpen(true);
            }}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Upload Files</span>
            <span className="sm:hidden">Upload</span>
          </button>
        </header>

        {/* Scrollable Workspace Body */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <h1 className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight text-slate-900 dark:text-white">
                {isSearching ? `Search results` : currentMeta.title}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {isSearching
                  ? `Showing ${visibleFiles.length} matching ${
                      visibleFiles.length === 1 ? 'file' : 'files'
                    } for "${searchQuery.trim()}" in ${currentMeta.title}`
                  : currentMeta.subtitle}
              </p>
            </div>

            {activeView === 'trash' && stats.trashCount > 0 && (
              <button
                type="button"
                onClick={() => setEmptyTrashConfirm(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Empty Trash ({stats.trashCount})</span>
              </button>
            )}
          </div>

          {/* Dashboard Summary Strip + Quick Dropzone (only on Dashboard when not actively searching) */}
          {activeView === 'dashboard' && !isSearching && (
            <section className="space-y-6">
              {/* Unboxed horizontal metric strip separated by crisp hairlines */}
              <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 divide-y lg:divide-y-0 divide-x-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleSelectView('all')}
                  className="p-4 sm:p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Total Files
                  </p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
                    {stats.totalActive}
                  </p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                    Active in vault
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectView('photos')}
                  className="p-4 sm:p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Photos
                  </p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
                    {stats.photoCount}
                  </p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                    {formatBytes(stats.photoBytes)} · JPG, PNG, WEBP
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectView('pdfs')}
                  className="p-4 sm:p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    PDF Documents
                  </p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
                    {stats.pdfCount}
                  </p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                    {formatBytes(stats.pdfBytes)} · Document previews
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectView('favorites')}
                  className="p-4 sm:p-5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Favorites
                  </p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
                    {stats.favoriteCount}
                  </p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                    {formatBytes(stats.totalBytes)} total storage
                  </p>
                </button>
              </div>

              {/* Compact Quick Upload Strip */}
              <div
                onClick={() => {
                  setDroppedFiles(undefined);
                  setUploadOpen(true);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDroppedFiles(undefined);
                    setUploadOpen(true);
                  }
                }}
                className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 bg-white dark:bg-[#0F172A]/80 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      Drop photos or PDFs anywhere to upload
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Supports JPG, JPEG, PNG, WEBP, and PDF with custom naming &amp; live previews
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
                  Select files →
                </span>
              </div>
            </section>
          )}

          {/* Filter, Sort & Layout Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              {/* Type Filter Segmented Control */}
              {showTypeFilterButtons && (
                <div
                  role="group"
                  aria-label="Filter by file type"
                  className="inline-flex items-center p-1 rounded-lg bg-slate-200/75 dark:bg-slate-800/90"
                >
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'photo', label: 'Photos' },
                      { id: 'pdf', label: 'PDFs' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTypeFilter(opt.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        typeFilter === opt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {visibleFiles.length} {visibleFiles.length === 1 ? 'file' : 'files'}
              </span>
            </div>

            {/* Sort & View Controls */}
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
                <label htmlFor="sort-select" className="sr-only">
                  Sort files
                </label>
                <div className="pl-2.5 text-slate-400 dark:text-slate-500 pointer-events-none">
                  {sortBy === 'name' ? (
                    <ArrowDownAZ className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowUpDown className="w-3.5 h-3.5" />
                  )}
                </div>
                <select
                  id="sort-select"
                  value={`${sortBy}:${sortOrder}`}
                  onChange={(e) => {
                    const [field, order] = e.target.value.split(':') as [
                      SortField,
                      SortOrder,
                    ];
                    setSortBy(field);
                    setSortOrder(order);
                  }}
                  className="h-9 pl-2 pr-7 bg-transparent text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                >
                  <option value="date:desc" className="bg-white dark:bg-slate-900">
                    Newest first
                  </option>
                  <option value="date:asc" className="bg-white dark:bg-slate-900">
                    Oldest first
                  </option>
                  <option value="name:asc" className="bg-white dark:bg-slate-900">
                    Name (A–Z)
                  </option>
                  <option value="name:desc" className="bg-white dark:bg-slate-900">
                    Name (Z–A)
                  </option>
                </select>
              </div>

              <div
                role="group"
                aria-label="Layout view"
                className="inline-flex items-center p-1 rounded-lg bg-slate-200/75 dark:bg-slate-800/90"
              >
                <button
                  type="button"
                  onClick={() => setLayoutMode('grid')}
                  title="Grid view"
                  aria-label="Grid view"
                  aria-pressed={layoutMode === 'grid'}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    layoutMode === 'grid'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('list')}
                  title="List view"
                  aria-label="List view"
                  aria-pressed={layoutMode === 'list'}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    layoutMode === 'list'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Error State */}
          {loadError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-sm text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() => fetchLibrary()}
                className="text-xs font-medium text-red-700 dark:text-red-300 underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* File Grid / List / Loading / Empty State */}
          {loadingFiles ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-5">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden animate-pulse"
                >
                  <div className="aspect-[4/3] bg-slate-200/70 dark:bg-slate-800" />
                  <div className="p-3.5 space-y-2">
                    <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleFiles.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 py-16 px-6 text-center">
              <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center mb-4">
                {isSearching ? (
                  <Search className="w-5 h-5" />
                ) : activeView === 'photos' ? (
                  <ImageIcon className="w-5 h-5" />
                ) : activeView === 'pdfs' ? (
                  <FileText className="w-5 h-5" />
                ) : activeView === 'favorites' ? (
                  <Star className="w-5 h-5" />
                ) : activeView === 'trash' ? (
                  <Trash2 className="w-5 h-5" />
                ) : (
                  <FolderOpen className="w-5 h-5" />
                )}
              </div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {isSearching ? 'No matching files found' : currentMeta.emptyTitle}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {isSearching
                  ? `No photos or PDFs matched "${searchQuery.trim()}". Try a different custom name or clear your filter.`
                  : currentMeta.emptyHint}
              </p>

              <div className="mt-6 flex items-center justify-center gap-3">
                {isSearching ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setTypeFilter('all');
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Clear search &amp; filters
                  </button>
                ) : (
                  activeView !== 'trash' &&
                  activeView !== 'favorites' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDroppedFiles(undefined);
                        setUploadOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Upload Photos or PDFs</span>
                    </button>
                  )
                )}
              </div>
            </div>
          ) : layoutMode === 'grid' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-5">
              {visibleFiles.map((file) => (
                <FileCard
                  key={file.id}
                  file={file}
                  onPreview={setPreviewFile}
                  onRename={setRenameTarget}
                  onDownload={handleDownload}
                  onToggleFavorite={handleToggleFavorite}
                  onTrash={handleMoveToTrash}
                  onRestore={handleRestore}
                  onDeletePermanently={setDeleteTarget}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-4 pr-3 font-medium">Custom Name</th>
                    <th className="py-3 px-3 font-medium hidden sm:table-cell">Format</th>
                    <th className="py-3 px-3 font-medium text-right hidden md:table-cell">
                      Size
                    </th>
                    <th className="py-3 px-3 font-medium text-right hidden sm:table-cell">
                      Uploaded
                    </th>
                    <th className="py-3 pl-3 pr-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFiles.map((file) => (
                    <FileListRow
                      key={file.id}
                      file={file}
                      onPreview={setPreviewFile}
                      onRename={setRenameTarget}
                      onDownload={handleDownload}
                      onToggleFavorite={handleToggleFavorite}
                      onTrash={handleMoveToTrash}
                      onRestore={handleRestore}
                      onDeletePermanently={setDeleteTarget}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      {/* Global Drag Overlay */}
      {globalDragOver && !uploadOpen && (
        <div className="fixed inset-0 z-40 bg-blue-600/15 dark:bg-blue-500/20 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border-2 border-dashed border-blue-500 px-10 py-8 text-center shadow-2xl space-y-2">
            <Upload className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto" />
            <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Drop photos or PDFs to upload
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              JPG, JPEG, PNG, WEBP, and PDF files only
            </p>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      <UploadModal
        open={uploadOpen}
        initialFiles={droppedFiles}
        onClose={() => {
          setUploadOpen(false);
          setDroppedFiles(undefined);
        }}
        onUploaded={handleUploaded}
      />

      {/* Preview Studio Modal */}
      <PreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onRename={(f) => setRenameTarget(f)}
        onDownload={handleDownload}
        onToggleFavorite={handleToggleFavorite}
        onTrash={handleMoveToTrash}
        onRestore={handleRestore}
        onDeletePermanently={(f) => setDeleteTarget(f)}
      />

      {/* Rename File Modal */}
      <RenameModal
        file={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSave={handleRenameSave}
      />

      {/* Permanent Single Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete file permanently?"
        description={
          deleteTarget
            ? `"${deleteTarget.customName}" will be permanently removed from your vault and cannot be recovered.`
            : ''
        }
        confirmLabel="Delete Permanently"
        busy={confirmBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmPermanentDelete}
      />

      {/* Empty Trash Confirmation */}
      <ConfirmDialog
        open={emptyTrashConfirm}
        title="Empty Trash?"
        description={`All ${stats.trashCount} ${
          stats.trashCount === 1 ? 'file' : 'files'
        } in Trash will be permanently deleted and cannot be recovered.`}
        confirmLabel="Empty Trash"
        busy={confirmBusy}
        onCancel={() => setEmptyTrashConfirm(false)}
        onConfirm={handleConfirmEmptyTrash}
      />

      {/* Transient Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium ${
            toast.tone === 'error'
              ? 'bg-red-600 text-white border-red-500'
              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
